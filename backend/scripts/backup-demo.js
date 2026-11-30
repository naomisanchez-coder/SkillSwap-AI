import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm,
  stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const expectedDatabase = 'skillswap_ai_demo';
const expectedAccount = 'skillswap_demo_app@127.0.0.1';
const storageKeyPattern = /^[0-9a-f]{64}$/;

export function escapeOptionValue(value) {
  if (typeof value !== 'string' || !value || /[\r\n\0]/.test(value)) throw new Error('Invalid private option');
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

export function validateOutputRoot(workspace, outputRoot) {
  const root = resolve(outputRoot);
  const relation = relative(resolve(workspace), root);
  if (!relation || (!relation.startsWith('..') && !relation.startsWith('/'))) {
    throw new Error('Backup output must be outside the repository');
  }
  return root;
}

async function sha256File(path) {
  const digest = createHash('sha256');
  await new Promise((done, fail) => createReadStream(path).on('data', chunk => digest.update(chunk))
    .once('error', fail).once('end', done));
  return digest.digest('hex');
}

function storagePath(root, key) {
  if (!storageKeyPattern.test(key)) throw new Error('Invalid private storage inventory');
  return join(root, 'objects', key.slice(0, 2), key);
}

async function snapshot(connection, database) {
  const [tables] = await connection.execute(`SELECT TABLE_NAME name FROM information_schema.TABLES
    WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME`, [database]);
  const counts = {};
  for (const { name } of tables) {
    if (!/^[a-z_]+$/.test(name)) throw new Error('Unexpected table identifier');
    const [[row]] = await connection.query(`SELECT COUNT(*) count FROM \`${name}\``);
    counts[name] = Number(row.count);
  }
  const [migrations] = await connection.query('SELECT version,checksum FROM schema_migrations ORDER BY version');
  const [files] = await connection.query(`SELECT storage_key storageKey,size_bytes sizeBytes,
    LOWER(HEX(sha256)) sha256 FROM private_files WHERE status='READY' ORDER BY storage_key`);
  const [[foreignKeys]] = await connection.execute(`SELECT COUNT(*) count FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA=?`, [database]);
  const [[objects]] = await connection.execute(`SELECT
    (SELECT COUNT(*) FROM information_schema.VIEWS WHERE TABLE_SCHEMA=?) views,
    (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=?) routines,
    (SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA=?) events,
    (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=?) triggers`,
  [database, database, database, database]);
  return { tables: tables.map(row => row.name), counts, migrations,
    files: files.map(row => ({ storageKey: row.storageKey, sizeBytes: Number(row.sizeBytes), sha256: row.sha256 })),
    foreignKeys: Number(foreignKeys.count), objects: Object.fromEntries(Object.entries(objects)
      .map(([key, value]) => [key, Number(value)])) };
}

function stableSnapshot(value) {
  return JSON.stringify(value);
}

async function runDump(config, optionFile, outputFile) {
  const handle = await open(outputFile, 'wx', 0o600);
  try {
    const args = [`--defaults-extra-file=${optionFile}`, '--host=127.0.0.1', '--port=3306',
      `--user=${config.user}`, '--single-transaction', '--quick', '--hex-blob',
      '--set-gtid-purged=OFF', '--no-tablespaces', '--skip-triggers', '--default-character-set=utf8mb4',
      '--skip-comments', '--skip-add-drop-table', '--skip-add-locks', '--skip-disable-keys', config.database];
    const child = spawn('/usr/local/mysql/bin/mysqldump', args, { stdio: ['ignore', handle.fd, 'pipe'] });
    let diagnosticBytes = 0;
    child.stderr.on('data', chunk => { diagnosticBytes += chunk.length; });
    const code = await new Promise((done, fail) => child.once('error', fail).once('close', done));
    if (code !== 0) throw Object.assign(new Error('mysqldump failed'), { code: 'BACKUP_DUMP_FAILED', diagnosticBytes });
    await handle.sync();
  } finally { await handle.close(); }
}

async function copyPrivateFiles(storageRoot, destination, inventory) {
  let staging = [];
  try { staging = await readdir(join(storageRoot, '.staging')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (staging.length) throw new Error('Private storage has in-flight files');
  const objectRoot = join(storageRoot, 'objects');
  let stored = [];
  try {
    stored = (await readdir(objectRoot, { recursive: true, withFileTypes: true }))
      .filter(entry => entry.isFile()).map(entry => entry.name).sort();
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const expected = inventory.map(item => item.storageKey).sort();
  if (JSON.stringify(stored) !== JSON.stringify(expected)) throw new Error('Private storage contains untracked objects');
  const result = [];
  for (const item of inventory) {
    const source = storagePath(storageRoot, item.storageKey);
    const target = join(destination, 'objects', item.storageKey.slice(0, 2), item.storageKey);
    const sourceStatus = await lstat(source);
    if (!sourceStatus.isFile() || sourceStatus.isSymbolicLink() || sourceStatus.size !== item.sizeBytes) {
      throw new Error('Private storage inventory mismatch');
    }
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await copyFile(source, target);
    await chmod(target, 0o600);
    const digest = await sha256File(target);
    if (digest !== item.sha256) throw new Error('Private storage checksum mismatch');
    result.push({ path: relative(destination, target), sizeBytes: item.sizeBytes, sha256: digest });
  }
  return result;
}

export async function createDemoBackup({ envPath, outputRoot, workspace }) {
  const env = dotenv.config({ path: resolve(envPath), override: false, quiet: true }).parsed ?? {};
  const config = { host: env.DB_HOST, port: Number(env.DB_PORT), database: env.DB_NAME,
    user: env.DB_USER, password: env.DB_PASSWORD };
  if (config.host !== '127.0.0.1' || config.port !== 3306 || config.database !== expectedDatabase ||
      config.user !== 'skillswap_demo_app' || !config.password || !env.PRIVATE_STORAGE_ROOT) {
    throw new Error('Invalid demo backup configuration');
  }
  const root = validateOutputRoot(workspace, outputRoot);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const rootStatus = await lstat(root);
  if (!rootStatus.isDirectory() || rootStatus.isSymbolicLink() || (rootStatus.mode & 0o077) !== 0) {
    throw new Error('Backup root must be a private real directory');
  }
  const stamp = new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
  const incomplete = join(root, `.incomplete-${stamp}-${randomBytes(4).toString('hex')}`);
  await mkdir(incomplete, { mode: 0o700 });
  const privateDestination = join(incomplete, 'private-files');
  await mkdir(privateDestination, { mode: 0o700 });
  const temporary = await mkdtemp(join(tmpdir(), 'skillswap-backup-'));
  await chmod(temporary, 0o700);
  const optionFile = join(temporary, 'client.cnf');
  const sqlFile = join(incomplete, 'skillswap_ai_demo.sql');
  let connection;
  try {
    await writeFile(optionFile, `[client]\npassword=${escapeOptionValue(config.password)}\n`, { mode: 0o600, flag: 'wx' });
    connection = await mysql.createConnection({ ...config, timezone: 'Z', dateStrings: true });
    const [[identity]] = await connection.query('SELECT CURRENT_USER() account,DATABASE() db,@@version version');
    if (identity.account !== expectedAccount || identity.db !== expectedDatabase || !/^8\.4\./.test(identity.version)) {
      throw new Error('Unexpected backup identity');
    }
    const before = await snapshot(connection, config.database);
    if (Object.values(before.objects).some(Boolean)) throw new Error('Unsupported non-table database objects');
    const privateFiles = await copyPrivateFiles(resolve(env.PRIVATE_STORAGE_ROOT), privateDestination, before.files);
    await runDump(config, optionFile, sqlFile);
    const after = await snapshot(connection, config.database);
    if (stableSnapshot(before) !== stableSnapshot(after)) throw new Error('Demo data changed during backup');
    for (const item of before.files) {
      const source = storagePath(resolve(env.PRIVATE_STORAGE_ROOT), item.storageKey);
      if ((await stat(source)).size !== item.sizeBytes || await sha256File(source) !== item.sha256) {
        throw new Error('Private files changed during backup');
      }
    }
    const sqlStatus = await stat(sqlFile);
    if (!sqlStatus.isFile() || sqlStatus.size === 0) throw new Error('Empty SQL backup');
    const manifest = { formatVersion: 1, createdAt: new Date().toISOString(), source: {
      database: expectedDatabase, mysqlVersion: identity.version, account: expectedAccount,
    }, database: { tableCount: before.tables.length, tables: before.tables, rowCounts: before.counts,
      foreignKeyCount: before.foreignKeys, migrations: before.migrations }, sql: {
      path: basename(sqlFile), sizeBytes: sqlStatus.size, sha256: await sha256File(sqlFile),
    }, privateFiles: { count: privateFiles.length,
      totalBytes: privateFiles.reduce((sum, item) => sum + item.sizeBytes, 0), files: privateFiles } };
    const manifestPath = join(incomplete, 'manifest.json');
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await writeFile(join(incomplete, 'manifest.sha256'), `${await sha256File(manifestPath)}  manifest.json\n`,
      { mode: 0o600, flag: 'wx' });
    const complete = join(root, `skillswap-ai-demo-${stamp}`);
    await rename(incomplete, complete);
    return { backupDirectory: complete, tableCount: manifest.database.tableCount,
      privateFileCount: manifest.privateFiles.count, migrationCount: manifest.database.migrations.length,
      sqlSha256: manifest.sql.sha256 };
  } catch (error) {
    try { await writeFile(join(incomplete, 'INCOMPLETE'), 'Backup incompleto; no utilizar para restaurar.\n',
      { mode: 0o600, flag: 'wx' }); } catch {}
    throw error;
  } finally {
    await connection?.end();
    await rm(temporary, { recursive: true, force: true });
  }
}

const direct = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (direct) {
  try {
    const [envPath, outputRoot, ...extra] = process.argv.slice(2);
    if (!envPath || !outputRoot || extra.length) throw new Error('Usage error');
    const result = await createDemoBackup({ envPath, outputRoot, workspace: resolve('..') });
    console.info(JSON.stringify(result));
  } catch (error) {
    console.error(`Demo backup failed (${/^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'BACKUP_FAILED'}); no secrets exposed.`);
    process.exitCode = 1;
  }
}

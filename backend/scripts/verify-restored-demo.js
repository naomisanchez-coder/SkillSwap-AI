import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyDemoBackup } from './verify-demo-backup.js';

async function sha256File(path) {
  const digest = createHash('sha256');
  await new Promise((done, fail) => createReadStream(path).on('data', chunk => digest.update(chunk))
    .once('error', fail).once('end', done));
  return digest.digest('hex');
}

export function validateRestoreConfig(env) {
  const config = { host: env.RESTORE_DB_HOST, port: Number(env.RESTORE_DB_PORT),
    database: env.RESTORE_DB_NAME, user: env.RESTORE_DB_USER, password: env.RESTORE_DB_PASSWORD };
  if (config.host !== '127.0.0.1' || config.port !== 3306 ||
      !/^skillswap_ai_restore_[0-9]{8}(?:_[0-9]{6})?$/.test(config.database ?? '') ||
      !config.user || ['root', 'skillswap_app', 'skillswap_test_app', 'skillswap_demo_app'].includes(config.user) ||
      !config.password) throw new Error('Invalid isolated restore configuration');
  return config;
}

export async function verifyRestoredDemo({ backupDirectory, envPath, privateRoot }) {
  await verifyDemoBackup(backupDirectory);
  const manifest = JSON.parse(await readFile(join(resolve(backupDirectory), 'manifest.json'), 'utf8'));
  const env = dotenv.config({ path: resolve(envPath), override: false, quiet: true }).parsed ?? {};
  const config = validateRestoreConfig(env);
  const connection = await mysql.createConnection({ ...config, timezone: 'Z', dateStrings: true });
  try {
    const [[identity]] = await connection.query('SELECT CURRENT_USER() account,DATABASE() db,@@version version');
    if (identity.db !== config.database || identity.account.slice(0, identity.account.lastIndexOf('@')) !== config.user ||
        !/^8\.4\./.test(identity.version)) throw new Error('Unexpected restore identity');
    const [tables] = await connection.execute(`SELECT TABLE_NAME name FROM information_schema.TABLES
      WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME`, [config.database]);
    if (JSON.stringify(tables.map(row => row.name)) !== JSON.stringify(manifest.database.tables)) {
      throw new Error('Restored tables mismatch');
    }
    for (const [table, expected] of Object.entries(manifest.database.rowCounts)) {
      if (!/^[a-z_]+$/.test(table)) throw new Error('Invalid manifest table');
      const [[row]] = await connection.query(`SELECT COUNT(*) count FROM \`${table}\``);
      if (Number(row.count) !== expected) throw new Error('Restored row count mismatch');
    }
    const [history] = await connection.query('SELECT version,checksum FROM schema_migrations ORDER BY version');
    if (JSON.stringify(history) !== JSON.stringify(manifest.database.migrations)) {
      throw new Error('Restored migration history mismatch');
    }
    const [[foreignKeys]] = await connection.execute(`SELECT COUNT(*) count FROM information_schema.REFERENTIAL_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA=?`, [config.database]);
    if (Number(foreignKeys.count) !== manifest.database.foreignKeyCount) throw new Error('Restored foreign keys mismatch');
    const privateStatus = await lstat(resolve(privateRoot));
    if (!privateStatus.isDirectory() || privateStatus.isSymbolicLink() || (privateStatus.mode & 0o077) !== 0) {
      throw new Error('Restored private root is not private');
    }
    for (const item of manifest.privateFiles.files) {
      const path = join(resolve(privateRoot), item.path);
      const status = await lstat(path);
      if (!status.isFile() || status.isSymbolicLink() || status.size !== item.sizeBytes ||
          await sha256File(path) !== item.sha256) throw new Error('Restored private file mismatch');
    }
    return { valid: true, database: config.database, tableCount: tables.length,
      migrationCount: history.length, privateFileCount: manifest.privateFiles.count };
  } finally { await connection.end(); }
}

const direct = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (direct) {
  try {
    const [backupDirectory, envPath, privateRoot, ...extra] = process.argv.slice(2);
    if (!backupDirectory || !envPath || !privateRoot || extra.length) throw new Error('Usage error');
    console.info(JSON.stringify(await verifyRestoredDemo({ backupDirectory, envPath, privateRoot })));
  } catch {
    console.error('Restored demo verification failed; no private content exposed.');
    process.exitCode = 1;
  }
}

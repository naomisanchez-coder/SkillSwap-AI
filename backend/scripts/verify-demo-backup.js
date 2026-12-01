import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { latestMigration, readMigrations } from '../database/migrate.js';

async function sha256File(path) {
  const digest = createHash('sha256');
  await new Promise((done, fail) => createReadStream(path).on('data', chunk => digest.update(chunk))
    .once('error', fail).once('end', done));
  return digest.digest('hex');
}

function exactObject(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...keys].sort());
}

export async function validateMigrationHistory(manifestHistory, sql) {
  if (!Array.isArray(manifestHistory) || manifestHistory.length === 0 ||
      manifestHistory.some(item => !exactObject(item, ['version', 'checksum']) ||
        !/^\d{3}_[a-z0-9_]+$/.test(item.version) || !/^[0-9a-f]{64}$/.test(item.checksum))) {
    throw new Error('Invalid migration manifest');
  }
  const official = (await readMigrations(latestMigration)).map(({ version, checksum }) => ({ version, checksum }));
  if (manifestHistory.length > official.length || manifestHistory.some((item, index) =>
    item.version !== official[index]?.version || item.checksum !== official[index]?.checksum)) {
    throw new Error('Incompatible migration history');
  }
  const statements = [...sql.matchAll(/^INSERT INTO `schema_migrations` VALUES (.+);$/gm)];
  if (statements.length !== 1) throw new Error('Dump migration history missing or ambiguous');
  const payload = statements[0][1];
  const tuplePattern = /\('([^']+)','([0-9a-f]{64})','[^']+'\)/g;
  const tuples = [...payload.matchAll(tuplePattern)];
  if (!tuples.length || tuples.map(match => match[0]).join(',') !== payload) {
    throw new Error('Invalid dump migration history');
  }
  const dumped = tuples.map(match => ({ version: match[1], checksum: match[2] }));
  if (JSON.stringify(dumped) !== JSON.stringify(manifestHistory)) {
    throw new Error('Dump migration history mismatch');
  }
  return { latestMigration: manifestHistory.at(-1).version, repositoryLatestMigration: latestMigration,
    migrationState: manifestHistory.length === official.length ? 'CURRENT' : 'HISTORICAL' };
}

export async function verifyDemoBackup(directory) {
  const root = resolve(directory);
  const rootStatus = await lstat(root);
  if (!rootStatus.isDirectory() || rootStatus.isSymbolicLink() || (rootStatus.mode & 0o077) !== 0) {
    throw new Error('Backup directory is not private');
  }
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  if (entries.some(entry => /(?:^|\.)env(?:\.|$)|\.pem$|\.key$|credentials?/i.test(entry.name))) {
    throw new Error('Backup contains a forbidden configuration file');
  }
  const manifestPath = join(root, 'manifest.json');
  const checksumLine = (await readFile(join(root, 'manifest.sha256'), 'utf8')).trim();
  const manifestDigest = await sha256File(manifestPath);
  if (checksumLine !== `${manifestDigest}  manifest.json`) throw new Error('Manifest checksum mismatch');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.formatVersion !== 1 || manifest.source?.database !== 'skillswap_ai_demo' ||
      !/^8\.4\./.test(manifest.source?.mysqlVersion ?? '') || !Array.isArray(manifest.database?.tables) ||
      manifest.database.tableCount !== manifest.database.tables.length ||
      !exactObject(manifest.database?.rowCounts, manifest.database.tables) ||
      manifest.database.tables.some((table, index, values) => !/^[a-z_]+$/.test(table) ||
        (index > 0 && values[index - 1] >= table)) ||
      Object.values(manifest.database.rowCounts).some(count => !Number.isSafeInteger(count) || count < 0) ||
      !Number.isSafeInteger(manifest.database.foreignKeyCount) || manifest.database.foreignKeyCount < 0) {
    throw new Error('Invalid backup manifest');
  }
  const sqlPath = join(root, manifest.sql.path);
  const sqlStatus = await stat(sqlPath);
  if (!sqlStatus.isFile() || sqlStatus.size !== manifest.sql.sizeBytes || sqlStatus.size === 0 ||
      await sha256File(sqlPath) !== manifest.sql.sha256) throw new Error('SQL checksum mismatch');
  const sql = await readFile(sqlPath, 'utf8');
  const migration = await validateMigrationHistory(manifest.database.migrations, sql);
  const tables = [...sql.matchAll(/^CREATE TABLE `([a-z_]+)`/gm)].map(match => match[1]).sort();
  if (JSON.stringify(tables) !== JSON.stringify([...manifest.database.tables].sort()) ||
      !sql.includes('INSERT INTO `schema_migrations`') ||
      (sql.match(/FOREIGN KEY/g) ?? []).length !== manifest.database.foreignKeyCount ||
      /^\s*(?:DROP|TRUNCATE|CREATE DATABASE|USE|LOCK TABLES|UNLOCK TABLES)\b/im.test(sql) ||
      /\b(?:DISABLE|ENABLE) KEYS\b/i.test(sql) ||
      /(?:DB_PASSWORD|SMTP_PASSWORD|GEMINI_API_KEY|AI_API_KEY|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY)/.test(sql)) {
    throw new Error('SQL content validation failed');
  }
  if (!manifest.privateFiles || !Array.isArray(manifest.privateFiles.files) ||
      !Number.isSafeInteger(manifest.privateFiles.count) || manifest.privateFiles.count < 0 ||
      !Number.isSafeInteger(manifest.privateFiles.totalBytes) || manifest.privateFiles.totalBytes < 0 ||
      manifest.privateFiles.count !== manifest.privateFiles.files.length ||
      new Set(manifest.privateFiles.files.map(item => item.path)).size !== manifest.privateFiles.files.length) {
    throw new Error('Invalid private inventory');
  }
  let privateBytes = 0;
  for (const item of manifest.privateFiles.files) {
    if (!/^objects\/[0-9a-f]{2}\/[0-9a-f]{64}$/.test(item.path)) throw new Error('Invalid private path');
    const path = join(root, 'private-files', item.path);
    if (relative(join(root, 'private-files'), path).startsWith('..')) throw new Error('Unsafe private path');
    const status = await lstat(path);
    if (!status.isFile() || status.isSymbolicLink() || (status.mode & 0o077) !== 0 ||
        status.size !== item.sizeBytes || await sha256File(path) !== item.sha256) {
      throw new Error('Private file checksum mismatch');
    }
    privateBytes += status.size;
  }
  if (privateBytes !== manifest.privateFiles.totalBytes) throw new Error('Private inventory mismatch');
  return { valid: true, tableCount: tables.length, migrationCount: manifest.database.migrations.length,
    privateFileCount: manifest.privateFiles.count, sqlSha256: manifest.sql.sha256, ...migration };
}

const direct = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (direct) {
  try {
    const [directory, ...extra] = process.argv.slice(2);
    if (!directory || extra.length) throw new Error('Usage error');
    console.info(JSON.stringify(await verifyDemoBackup(directory)));
  } catch {
    console.error('Backup verification failed; no private content exposed.');
    process.exitCode = 1;
  }
}

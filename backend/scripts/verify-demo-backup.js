import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function sha256File(path) {
  const digest = createHash('sha256');
  await new Promise((done, fail) => createReadStream(path).on('data', chunk => digest.update(chunk))
    .once('error', fail).once('end', done));
  return digest.digest('hex');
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
      manifest.database.migrations?.length !== 8) throw new Error('Invalid backup manifest');
  const sqlPath = join(root, manifest.sql.path);
  const sqlStatus = await stat(sqlPath);
  if (!sqlStatus.isFile() || sqlStatus.size !== manifest.sql.sizeBytes || sqlStatus.size === 0 ||
      await sha256File(sqlPath) !== manifest.sql.sha256) throw new Error('SQL checksum mismatch');
  const sql = await readFile(sqlPath, 'utf8');
  const tables = [...sql.matchAll(/^CREATE TABLE `([a-z_]+)`/gm)].map(match => match[1]).sort();
  if (JSON.stringify(tables) !== JSON.stringify([...manifest.database.tables].sort()) ||
      !sql.includes('INSERT INTO `schema_migrations`') ||
      (sql.match(/FOREIGN KEY/g) ?? []).length !== manifest.database.foreignKeyCount ||
      /^\s*(?:DROP|TRUNCATE|CREATE DATABASE|USE|LOCK TABLES|UNLOCK TABLES)\b/im.test(sql) ||
      /\b(?:DISABLE|ENABLE) KEYS\b/i.test(sql) ||
      /(?:DB_PASSWORD|SMTP_PASSWORD|GEMINI_API_KEY|AI_API_KEY|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY)/.test(sql)) {
    throw new Error('SQL content validation failed');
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
  if (manifest.privateFiles.count !== manifest.privateFiles.files.length ||
      privateBytes !== manifest.privateFiles.totalBytes) throw new Error('Private inventory mismatch');
  return { valid: true, tableCount: tables.length, migrationCount: manifest.database.migrations.length,
    privateFileCount: manifest.privateFiles.count, sqlSha256: manifest.sql.sha256 };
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

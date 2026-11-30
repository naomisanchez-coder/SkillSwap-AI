import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { escapeOptionValue, validateOutputRoot } from '../scripts/backup-demo.js';
import { verifyDemoBackup } from '../scripts/verify-demo-backup.js';
import { validateRestoreConfig } from '../scripts/verify-restored-demo.js';

const sha = value => createHash('sha256').update(value).digest('hex');

test('backup target must remain outside repository and option values never accept control lines', () => {
  assert.throws(() => validateOutputRoot('/workspace/project', '/workspace/project/backups'));
  assert.equal(validateOutputRoot('/workspace/project', '/private/backups'), '/private/backups');
  assert.equal(escapeOptionValue('safe# value'), '"safe# value"');
  assert.equal(escapeOptionValue('a\\"b'), '"a\\\\\\"b"');
  for (const value of ['', 'line\nnext', 'zero\0byte']) assert.throws(() => escapeOptionValue(value));
});

test('restore verification accepts only a new isolated schema and a separate account', () => {
  assert.deepEqual(validateRestoreConfig({ RESTORE_DB_HOST: '127.0.0.1', RESTORE_DB_PORT: '3306',
    RESTORE_DB_NAME: 'skillswap_ai_restore_20261130', RESTORE_DB_USER: 'skillswap_restore_app',
    RESTORE_DB_PASSWORD: 'private' }), { host: '127.0.0.1', port: 3306,
    database: 'skillswap_ai_restore_20261130', user: 'skillswap_restore_app', password: 'private' });
  for (const patch of [{ RESTORE_DB_NAME: 'skillswap_ai_demo' }, { RESTORE_DB_USER: 'root' },
    { RESTORE_DB_HOST: 'localhost' }, { RESTORE_DB_PASSWORD: '' }]) {
    assert.throws(() => validateRestoreConfig({ RESTORE_DB_HOST: '127.0.0.1', RESTORE_DB_PORT: '3306',
      RESTORE_DB_NAME: 'skillswap_ai_restore_20261130', RESTORE_DB_USER: 'skillswap_restore_app',
      RESTORE_DB_PASSWORD: 'private', ...patch }));
  }
});

test('backup verifier checks SQL, manifest and exact private checksums without exposing content', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skillswap-backup-test-'));
  await mkdir(join(root, 'private-files', 'objects', 'aa'), { recursive: true, mode: 0o700 });
  const privateBody = Buffer.from('private fixture');
  const privatePath = join(root, 'private-files', 'objects', 'aa', 'a'.repeat(64));
  await writeFile(privatePath, privateBody, { mode: 0o600 });
  const sql = 'CREATE TABLE `schema_migrations` (id INT);\nINSERT INTO `schema_migrations` VALUES (1);\n';
  await writeFile(join(root, 'skillswap_ai_demo.sql'), sql, { mode: 0o600 });
  const migrations = Array.from({ length: 8 }, (_, index) => ({ version: `00${index + 1}_fixture`, checksum: '0'.repeat(64) }));
  const manifest = { formatVersion: 1, createdAt: new Date().toISOString(), source: {
    database: 'skillswap_ai_demo', mysqlVersion: '8.4.13', account: 'skillswap_demo_app@127.0.0.1',
  }, database: { tableCount: 1, tables: ['schema_migrations'], rowCounts: { schema_migrations: 1 },
    foreignKeyCount: 0, migrations }, sql: { path: 'skillswap_ai_demo.sql', sizeBytes: Buffer.byteLength(sql),
    sha256: sha(sql) }, privateFiles: { count: 1, totalBytes: privateBody.length, files: [{
    path: `objects/aa/${'a'.repeat(64)}`, sizeBytes: privateBody.length, sha256: sha(privateBody),
  }] } };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(root, 'manifest.json'), manifestText, { mode: 0o600 });
  await writeFile(join(root, 'manifest.sha256'), `${sha(manifestText)}  manifest.json\n`, { mode: 0o600 });
  assert.deepEqual(await verifyDemoBackup(root), { valid: true, tableCount: 1, migrationCount: 8,
    privateFileCount: 1, sqlSha256: sha(sql) });
  await writeFile(privatePath, 'changed', { mode: 0o600 });
  await assert.rejects(verifyDemoBackup(root), /Private file checksum mismatch/);
});

test('backup verifier rejects dumps that could replace or select a schema', async () => {
  const root = await mkdtemp(join(tmpdir(), 'skillswap-backup-unsafe-'));
  await mkdir(join(root, 'private-files'), { mode: 0o700 });
  const sql = 'DROP TABLE IF EXISTS `schema_migrations`;\nCREATE TABLE `schema_migrations` (id INT);\nINSERT INTO `schema_migrations` VALUES (1);\n';
  await writeFile(join(root, 'skillswap_ai_demo.sql'), sql, { mode: 0o600 });
  const manifest = { formatVersion: 1, createdAt: new Date().toISOString(), source: {
    database: 'skillswap_ai_demo', mysqlVersion: '8.4.13', account: 'skillswap_demo_app@127.0.0.1',
  }, database: { tableCount: 1, tables: ['schema_migrations'], rowCounts: { schema_migrations: 1 },
    foreignKeyCount: 0, migrations: Array.from({ length: 8 }, (_, index) => ({
      version: `00${index + 1}_fixture`, checksum: '0'.repeat(64),
    })) }, sql: { path: 'skillswap_ai_demo.sql', sizeBytes: Buffer.byteLength(sql), sha256: sha(sql) },
  privateFiles: { count: 0, totalBytes: 0, files: [] } };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(root, 'manifest.json'), manifestText, { mode: 0o600 });
  await writeFile(join(root, 'manifest.sha256'), `${sha(manifestText)}  manifest.json\n`, { mode: 0o600 });
  await assert.rejects(verifyDemoBackup(root), /SQL content validation failed/);
});

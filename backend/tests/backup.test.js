import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { latestMigration, readMigrations } from '../database/migrate.js';
import { escapeOptionValue, validateOutputRoot } from '../scripts/backup-demo.js';
import { validateMigrationHistory, verifyDemoBackup } from '../scripts/verify-demo-backup.js';
import { validateRestoreConfig } from '../scripts/verify-restored-demo.js';

const sha = value => createHash('sha256').update(value).digest('hex');

async function writeManifest(root, manifest) {
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(root, 'manifest.json'), text, { mode: 0o600 });
  await writeFile(join(root, 'manifest.sha256'), `${sha(text)}  manifest.json\n`, { mode: 0o600 });
}

function historySql(migrations) {
  const rows = migrations.map((item, index) => `('${item.version}','${item.checksum}',` +
    `'2026-01-01 00:00:${String(index).padStart(2, '0')}.000000')`).join(',');
  return `CREATE TABLE \`schema_migrations\` (\n  \`version\` varchar(100) NOT NULL,\n` +
    '  `checksum` char(64) NOT NULL,\n  `applied_at` datetime(6) NOT NULL,\n' +
    '  PRIMARY KEY (`version`)\n) ENGINE=InnoDB;\n' +
    `INSERT INTO \`schema_migrations\` VALUES ${rows};\n`;
}

async function fixture(through, { privateFile = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'skillswap-backup-test-'));
  await mkdir(join(root, 'private-files'), { mode: 0o700 });
  const migrations = (await readMigrations(through)).map(({ version, checksum }) => ({ version, checksum }));
  const sql = historySql(migrations);
  await writeFile(join(root, 'skillswap_ai_demo.sql'), sql, { mode: 0o600 });
  const files = [];
  if (privateFile) {
    await mkdir(join(root, 'private-files', 'objects', 'aa'), { recursive: true, mode: 0o700 });
    const body = Buffer.from('private fixture');
    const path = `objects/aa/${'a'.repeat(64)}`;
    await writeFile(join(root, 'private-files', path), body, { mode: 0o600 });
    files.push({ path, sizeBytes: body.length, sha256: sha(body) });
  }
  const manifest = { formatVersion: 1, createdAt: new Date().toISOString(), source: {
    database: 'skillswap_ai_demo', mysqlVersion: '8.4.13', account: 'skillswap_demo_app@127.0.0.1',
  }, database: { tableCount: 1, tables: ['schema_migrations'], rowCounts: { schema_migrations: migrations.length },
    foreignKeyCount: 0, migrations }, sql: { path: 'skillswap_ai_demo.sql', sizeBytes: Buffer.byteLength(sql),
    sha256: sha(sql) }, privateFiles: { count: files.length,
    totalBytes: files.reduce((sum, item) => sum + item.sizeBytes, 0), files } };
  await writeManifest(root, manifest);
  return { root, manifest, sql };
}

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

test('backup verifier supports historical 001-008 and current-demo 001-010 histories', async () => {
  for (const [through, count] of [['008_mentor_skill_levels', 8], ['010_initial_credit_policy', 10]]) {
    const { root, manifest, sql } = await fixture(through);
    assert.deepEqual(await validateMigrationHistory(manifest.database.migrations, sql), {
      latestMigration: through, repositoryLatestMigration: latestMigration, migrationState: 'HISTORICAL',
    });
    const result = await verifyDemoBackup(root);
    assert.deepEqual({ valid: result.valid, migrations: result.migrationCount, files: result.privateFileCount,
      latest: result.latestMigration, state: result.migrationState },
    { valid: true, migrations: count, files: 1, latest: through, state: 'HISTORICAL' });
  }
});

test('backup verifier rejects altered manifests and incompatible migration histories', async () => {
  const altered = await fixture('010_initial_credit_policy', { privateFile: false });
  altered.manifest.database.migrations[4].checksum = '0'.repeat(64);
  await writeManifest(altered.root, altered.manifest);
  await assert.rejects(verifyDemoBackup(altered.root), /Incompatible migration history/);

  const incompatible = await fixture('010_initial_credit_policy', { privateFile: false });
  incompatible.manifest.database.migrations.push({ version: '012_unknown', checksum: '1'.repeat(64) });
  incompatible.manifest.database.rowCounts.schema_migrations += 1;
  await writeManifest(incompatible.root, incompatible.manifest);
  await assert.rejects(verifyDemoBackup(incompatible.root), /Incompatible migration history/);
});

test('backup verifier rejects SQL checksum changes and dump history mismatches', async () => {
  const changed = await fixture('010_initial_credit_policy', { privateFile: false });
  await writeFile(join(changed.root, 'skillswap_ai_demo.sql'), `${changed.sql}-- altered\n`, { mode: 0o600 });
  await assert.rejects(verifyDemoBackup(changed.root), /SQL checksum mismatch/);

  const inconsistent = await fixture('010_initial_credit_policy', { privateFile: false });
  const shortened = historySql(inconsistent.manifest.database.migrations.slice(0, -1));
  await writeFile(join(inconsistent.root, 'skillswap_ai_demo.sql'), shortened, { mode: 0o600 });
  inconsistent.manifest.sql.sizeBytes = Buffer.byteLength(shortened);
  inconsistent.manifest.sql.sha256 = sha(shortened);
  await writeManifest(inconsistent.root, inconsistent.manifest);
  await assert.rejects(verifyDemoBackup(inconsistent.root), /Dump migration history mismatch/);
});

test('backup verifier rejects missing or altered private files', async () => {
  const missing = await fixture('008_mentor_skill_levels');
  await unlink(join(missing.root, 'private-files', missing.manifest.privateFiles.files[0].path));
  await assert.rejects(verifyDemoBackup(missing.root), error => error.code === 'ENOENT');

  const changed = await fixture('008_mentor_skill_levels');
  await writeFile(join(changed.root, 'private-files', changed.manifest.privateFiles.files[0].path),
    'changed', { mode: 0o600 });
  await assert.rejects(verifyDemoBackup(changed.root), /Private file checksum mismatch/);
});

test('backup verifier rejects dumps that could replace or select a schema', async () => {
  const value = await fixture('008_mentor_skill_levels', { privateFile: false });
  const unsafe = `DROP TABLE IF EXISTS \`schema_migrations\`;\n${value.sql}`;
  await writeFile(join(value.root, 'skillswap_ai_demo.sql'), unsafe, { mode: 0o600 });
  value.manifest.sql.sizeBytes = Buffer.byteLength(unsafe); value.manifest.sql.sha256 = sha(unsafe);
  await writeManifest(value.root, value.manifest);
  await assert.rejects(verifyDemoBackup(value.root), /SQL content validation failed/);
});

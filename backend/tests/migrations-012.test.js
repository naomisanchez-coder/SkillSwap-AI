import test from 'node:test';
import assert from 'node:assert/strict';
import { latestMigration, parseMigrationArguments, readMigration, readMigrations } from '../database/migrate.js';

test('012 es aditiva, conserva 001 a 011 y tiene checksum inmutable', async () => {
  assert.equal(latestMigration, '012_legal_acceptance_history');
  const migrations = await readMigrations(latestMigration);
  assert.equal(migrations.length, 12);
  assert.equal(migrations.at(-1).checksum,
    'e6df3fa85995df0e2ffd474f497a4eaa3173d41ebc20b159b48ec1ecc11371ae');
  assert.deepEqual(parseMigrationArguments(['--check', '--through=012_legal_acceptance_history']),
    { apply: false, through: '012_legal_acceptance_history' });
  assert.ok(!migrations.at(-1).statements.some(statement => /^(DROP|ALTER|DELETE|UPDATE|TRUNCATE)\b/.test(statement)));
});

test('012 preserva consentimientos registrados y restringe tipo y versión', async () => {
  const migration = await readMigration('012_legal_acceptance_history');
  const sql = migration.statements.join('\n');
  assert.match(sql, /CREATE TABLE user_legal_acceptances/);
  assert.match(sql, /UNIQUE KEY uq_user_legal_acceptance \(user_id, document_type, document_version\)/);
  assert.match(sql, /document_type IN \('TERMS', 'PRIVACY'\)/);
  assert.match(sql, /SELECT UUID\(\), id, 'TERMS', terms_version, terms_accepted_at/);
  assert.match(sql, /SELECT UUID\(\), id, 'PRIVACY', privacy_version, terms_accepted_at/);
  assert.doesNotMatch(sql, /1\.2\.0|UPDATE users/);
});

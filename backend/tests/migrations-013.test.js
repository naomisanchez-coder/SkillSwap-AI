import test from 'node:test';
import assert from 'node:assert/strict';
import { latestMigration, parseMigrationArguments, readMigration, readMigrations,
  checkMigrationPrivileges } from '../database/migrate.js';

test('013 preserva checksums anteriores y versiona reservas sin crear tablas paralelas', async () => {
  assert.equal(latestMigration, '013_session_legal_terms');
  const migrations = await readMigrations(latestMigration);
  assert.equal(migrations.length, 13);
  assert.equal(migrations.at(-1).checksum,
    '4f8177f45195fd730d9caad3059077ba98d476a60c47e32d266d4d710266a2a5');
  assert.deepEqual(parseMigrationArguments(['--check', '--through=013_session_legal_terms']),
    { apply: false, through: '013_session_legal_terms' });
});

test('013 asigna 1.1.0 solo al historial y obliga versión explícita en nuevas reservas', async () => {
  const migration = await readMigration('013_session_legal_terms');
  const sql = migration.statements.join('\n');
  assert.match(sql, /ADD COLUMN terms_version VARCHAR\(100\).*DEFAULT '1\.1\.0'/s);
  assert.match(sql, /ALTER COLUMN terms_version DROP DEFAULT/);
  assert.match(sql, /classification IN \('EARLY', 'LATE', 'MENTOR', 'LEGACY'\)/);
  assert.doesNotMatch(sql, /UPDATE mentoring_sessions|DELETE FROM|DROP TABLE|TRUNCATE/);
});

test('013 exige ALTER puntual sobre las dos tablas y rechaza privilegios ambiguos', () => {
  const base = [
    { Grants: 'GRANT USAGE ON *.* TO `migrator`@`127.0.0.1`' },
    { Grants: 'GRANT SELECT, INSERT, CREATE, REFERENCES ON `skillswap_ai_test_auth`.* TO `migrator`@`127.0.0.1`' },
    { Grants: 'GRANT ALTER ON `skillswap_ai_test_auth`.`mentoring_sessions` TO `migrator`@`127.0.0.1`' },
  ];
  assert.throws(() => checkMigrationPrivileges(base, 'skillswap_ai_test_auth', 1,
    { requireSessionTermsAlter: true, allowSessionTermsAlter: true }),
  error => error.code === 'MIGRATION_PRIVILEGES_MISSING');
  checkMigrationPrivileges([...base,
    { Grants: 'GRANT ALTER ON `skillswap_ai_test_auth`.`session_cancellations` TO `migrator`@`127.0.0.1`' }],
  'skillswap_ai_test_auth', 1, { requireSessionTermsAlter: true, allowSessionTermsAlter: true });
});

test('postcheck conserva comparación estricta descontando solo la adición declarada por 013', async () => {
  const migration = await readMigration('013_session_legal_terms');
  assert.match(migration.statements[2], /^ALTER TABLE mentoring_sessions\n  ADD COLUMN terms_version /);
  assert.equal(migration.statements.filter(statement => /ADD COLUMN/.test(statement)).length, 1);
  assert.equal(migration.statements.filter(statement => /ADD CONSTRAINT chk_session_terms_version/.test(statement)).length, 1);
});

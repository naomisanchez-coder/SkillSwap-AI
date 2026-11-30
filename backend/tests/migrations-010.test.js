import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMigrationPrivileges, latestMigration, parseMigrationArguments, readMigration,
  readMigrations } from '../database/migrate.js';
import { INITIAL_VERIFICATION_CREDITS } from '../src/modules/auth/credit-policy.js';

const schemaGrant = { grant: 'GRANT SELECT, INSERT, CREATE, REFERENCES ON `skillswap\\_ai\\_test\\_auth`.* TO `migrator`@`127.0.0.1`' };
const creditAlter = { grant: 'GRANT ALTER ON `skillswap_ai_test_auth`.`credit_transactions` TO `migrator`@`127.0.0.1`' };

test('010 conserva concesiones historicas y habilita exactamente la politica vigente', async () => {
  const migrations = await readMigrations(latestMigration);
  const migration = migrations.at(-1);
  assert.equal(migration.version, '010_initial_credit_policy');
  assert.equal(migration.checksum, '488ddab912480f496f68a3a28eeaca79f97a0cad5f29895b3058568b6d072757');
  assert.equal(INITIAL_VERIFICATION_CREDITS, 40);
  assert.equal(migration.statements.length, 4);
  assert.match(migration.statements[2], /^ALTER TABLE credit_transactions/);
  assert.match(migration.statements[2], /amount IN \(20, 40\)/);
  assert.doesNotMatch(migration.statements.join('\n'), /\b(?:UPDATE|DELETE|DROP TABLE|TRUNCATE)\b/);
  assert.deepEqual(parseMigrationArguments(['--check', '--through=010_initial_credit_policy']),
    { apply: false, through: '010_initial_credit_policy' });
  assert.equal((await readMigration()).version, '001_auth_foundation');
});

test('010 exige ALTER puntual sobre credit_transactions y rechaza alcances amplios', () => {
  checkMigrationPrivileges([schemaGrant, creditAlter], 'skillswap_ai_test_auth', 0,
    { requireCreditAlter: true, requireAlter: false });
  assert.throws(() => checkMigrationPrivileges([schemaGrant], 'skillswap_ai_test_auth', 0,
    { requireCreditAlter: true }), error => error.code === 'MIGRATION_PRIVILEGES_MISSING');
  for (const grant of [
    'GRANT ALTER ON *.* TO `migrator`@`127.0.0.1`',
    'GRANT ALTER ON `skillswap\\_ai\\_test\\_auth`.* TO `migrator`@`127.0.0.1`',
    'GRANT ALTER ON `skillswap_ai_test_auth`.`users` TO `migrator`@`127.0.0.1`',
  ]) {
    assert.throws(() => checkMigrationPrivileges([schemaGrant, creditAlter, { grant }],
      'skillswap_ai_test_auth', 0, { requireCreditAlter: true }));
  }
});

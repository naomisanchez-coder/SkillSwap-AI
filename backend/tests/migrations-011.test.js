import test from 'node:test';
import assert from 'node:assert/strict';
import { latestMigration, parseMigrationArguments, readMigration, readMigrations } from '../database/migrate.js';

test('011 es aditiva, ordenada y conserva checksums de 001 a 010', async () => {
  assert.equal(latestMigration, '011_operations_safety');
  const migrations = await readMigrations(latestMigration);
  assert.equal(migrations.length, 11);
  assert.equal(migrations.at(-1).checksum, 'eb5b78a5a53185168d4b2ecca5637b95490c1135f89542ef942f7a7f8a400c2b');
  assert.deepEqual(parseMigrationArguments(['--check', '--through=011_operations_safety']),
    { apply: false, through: '011_operations_safety' });
  assert.ok(!migrations.at(-1).statements.some(statement => /^(DROP|ALTER|DELETE|UPDATE|TRUNCATE)\b/.test(statement)));
});

test('011 modela cancelaciones, incidencias, auditoria de cuentas y observaciones sin billetera paralela', async () => {
  const migration = await readMigration('011_operations_safety');
  const sql = migration.statements.join('\n');
  for (const table of ['session_cancellations', 'session_incidents', 'session_incident_events', 'admin_provision_events',
    'account_status_events', 'mentor_application_observations', 'mentor_offer_details']) {
    assert.match(sql, new RegExp(`CREATE TABLE ${table}`));
  }
  assert.match(sql, /refunded_amount \+ settled_amount = held_amount/);
  assert.match(sql, /UNIQUE KEY uq_session_incident_active \(session_id, active_marker\)/);
  assert.match(sql, /user_id <> administrator_user_id/);
  assert.doesNotMatch(sql, /CREATE TABLE .*wallet|UPDATE credit_transactions|UPDATE users/);
});

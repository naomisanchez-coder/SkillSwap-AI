import test from 'node:test';
import assert from 'node:assert/strict';
import { demoMentorRetirementTargets, demoRetirementConfiguration,
  retireDemoMentors } from '../database/demo-mentor-retirement.js';

function fakeConnection({ retired = false, activeSessions = [] } = {}) {
  let offerStatus = retired ? 'PAUSED' : 'ACTIVE';
  let availability = retired ? 0 : 1;
  const calls = [];
  return { calls, committed: false, rolledBack: false,
    async beginTransaction() { calls.push('BEGIN'); },
    async commit() { this.committed = true; calls.push('COMMIT'); },
    async rollback() { this.rolledBack = true; calls.push('ROLLBACK'); },
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith('SELECT DATABASE()')) return [[{ db: 'skillswap_ai_demo', account: 'skillswap_demo_app@127.0.0.1' }]];
      if (sql.startsWith('SELECT UTC_TIMESTAMP')) return [[{ completedAt: '2026-11-30 12:00:00.000000' }]];
      throw new Error(`Unexpected query: ${sql}`);
    },
    async execute(sql) {
      calls.push(sql);
      if (sql.includes('FROM users u JOIN student_profiles')) return [demoMentorRetirementTargets.map(target => ({
        id: target.id, first_name: target.firstName, last_name: target.lastName, role: 'STUDENT', status: 'ACTIVE',
        email_verified_at: '2026-01-01', career: target.career, cycle: target.cycle,
      }))];
      if (sql.includes('FROM mentor_applications ma JOIN skill_catalog')) return [demoMentorRetirementTargets.map(target => ({
        user_id: target.id, status: 'APPROVED', skill: target.skill,
      }))];
      if (sql.startsWith('SELECT mo.id')) return [demoMentorRetirementTargets.map(target => ({
        id: `${target.id}:offer`, mentor_user_id: target.id, status: offerStatus, skill: target.skill,
      }))];
      if (sql.startsWith('SELECT id,mentor_user_id,is_active')) return [demoMentorRetirementTargets.map(target => ({
        id: `${target.id}:slot`, mentor_user_id: target.id, is_active: availability,
      }))];
      if (sql.startsWith('SELECT id FROM mentoring_sessions')) return [activeSessions];
      if (sql.startsWith('SELECT status,COUNT(*)')) return [[{ status: 'CANCELLED', count: 1 }]];
      if (sql.startsWith('SELECT COUNT(*) count,COALESCE(SUM(amount)')) return [[{ count: 3, net: 60 }]];
      if (sql.startsWith('SELECT COUNT(*) count FROM private_files')) return [[{ count: 6 }]];
      if (sql.startsWith("UPDATE mentor_offers SET status='PAUSED'")) {
        const affectedRows = offerStatus === 'ACTIVE' ? 3 : 0; offerStatus = 'PAUSED'; return [{ affectedRows }];
      }
      if (sql.startsWith('UPDATE mentor_availability SET is_active=FALSE')) {
        const affectedRows = availability === 1 ? 3 : 0; availability = 0; return [{ affectedRows }];
      }
      if (sql.startsWith('SELECT mentor_user_id,status FROM mentor_offers')) return [demoMentorRetirementTargets.map(target => ({
        mentor_user_id: target.id, status: offerStatus,
      }))];
      if (sql.startsWith('SELECT mentor_user_id,is_active FROM mentor_availability')) return [demoMentorRetirementTargets.map(target => ({
        mentor_user_id: target.id, is_active: availability,
      }))];
      throw new Error(`Unexpected execute: ${sql}`);
    } };
}

test('configuración de retirada solo admite la identidad DML y el esquema demo exactos', () => {
  const valid = { DB_HOST: '127.0.0.1', DB_PORT: '3306', DB_NAME: 'skillswap_ai_demo',
    DB_USER: 'skillswap_demo_app', DB_PASSWORD: 'private-test-value' };
  assert.equal(demoRetirementConfiguration(valid).database, 'skillswap_ai_demo');
  for (const patch of [{ DB_NAME: 'skillswap_ai' }, { DB_NAME: 'skillswap_ai_test_auth' },
    { DB_USER: 'skillswap_app' }, { DB_HOST: 'localhost' }, { DB_PASSWORD: '' }]) {
    assert.throws(() => demoRetirementConfiguration({ ...valid, ...patch }));
  }
});

test('retirada pausa ofertas y horarios en una transacción sin tocar entidades protegidas', async () => {
  const connection = fakeConnection();
  const result = await retireDemoMentors(connection);
  assert.equal(result.offersChanged, 3);
  assert.equal(result.availabilityChanged, 3);
  assert.equal(result.protectedCreditRows, 3);
  assert.equal(result.protectedFiles, 6);
  assert.equal(connection.committed, true);
  assert.ok(!connection.calls.some(sql => /\b(?:DELETE|DROP|TRUNCATE)\b/.test(sql)));
  assert.ok(connection.calls.filter(sql => sql.startsWith('UPDATE ')).every(sql =>
    /UPDATE mentor_(?:offers|availability)/.test(sql)));
});

test('retirada es idempotente y revierte si existe una sesión activa', async () => {
  const retired = fakeConnection({ retired: true });
  const repeated = await retireDemoMentors(retired);
  assert.equal(repeated.offersChanged, 0);
  assert.equal(repeated.availabilityChanged, 0);
  const blocked = fakeConnection({ activeSessions: [{ id: 'active-session' }] });
  await assert.rejects(retireDemoMentors(blocked), error => error.code === 'DEMO_RETIRE_ACTIVE_SESSIONS');
  assert.equal(blocked.committed, false);
  assert.equal(blocked.rolledBack, true);
});

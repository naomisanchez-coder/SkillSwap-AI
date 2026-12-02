import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdminService } from '../src/modules/admin/admin.service.js';

const admin = '123e4567-e89b-12d3-a456-426614174000';
const application = '223e4567-e89b-12d3-a456-426614174000';
const offer = '323e4567-e89b-12d3-a456-426614174000';

test('admin service validates exact decisions, levels, pagination and private document types', async () => {
  const calls = [];
  const service = createAdminService({ async dashboard() { calls.push(['dashboard']); return { users: { students: 0 } }; },
    async applications(query) { calls.push(['applications', query]); return []; },
    async application(id) { calls.push(['application', id]); return { id }; },
    async applicationEvents(id, limit) { calls.push(['events', id, limit]); return []; },
    async users(query) { calls.push(['users', query]); return []; }, async user(id) { calls.push(['user', id]); return { id }; },
    async offers(query) { calls.push(['offers', query]); return []; }, async availability(query) { calls.push(['availability', query]); return []; },
    async sessions(query) { calls.push(['sessions', query]); return []; }, async session(id) { calls.push(['session', id]); return { id }; },
    async credits(query) { calls.push(['credits', query]); return []; },
    async audit(query) { calls.push(['audit', query]); return []; },
    async document(id, type) { calls.push(['document', id, type]); return { storage_key: 'x' }; },
    async decide(...args) { calls.push(['decide', ...args]); return {}; },
    async assignLevel(...args) { calls.push(['level', ...args]); return {}; } }, async value => value);
  assert.deepEqual(await service.dashboard(), { users: { students: 0 } });
  await service.pending({ limit: '5' });
  await service.application(application);
  await service.applicationEvents(application, { limit: '10' });
  await service.users({ role: 'student', mentor: 'true', limit: '10' });
  await service.user(admin);
  await service.offers({ status: 'active', limit: '5' });
  await service.availability({ mentorId: admin });
  await service.sessions({ status: 'completed', userId: admin });
  await service.session(application);
  await service.credits({ reason: 'session_earning', userId: admin });
  await service.credits({ reason: 'historical_initial_credit_complement', userId: admin });
  await service.audit({ scope: 'mentor_application', actorId: admin });
  await service.document(application, 'certificate');
  await service.decide(admin, application, { decision: 'approved', reason: ' Evidencia válida. ' });
  await service.assignLevel(admin, offer, { levelCode: 'demo-advanced' });
  assert.deepEqual(calls[0], ['dashboard']);
  assert.deepEqual(calls[1], ['applications', { limit: 5, offset: 0, status: 'PENDING', skillId: null, search: null }]);
  assert.deepEqual(calls[2], ['application', application]);
  assert.deepEqual(calls[3], ['events', application, 10]);
  assert.deepEqual(calls[4], ['users', { limit: 10, offset: 0, role: 'STUDENT', status: null, mentor: true, search: null }]);
  assert.deepEqual(calls[5], ['user', admin]);
  assert.deepEqual(calls[6], ['offers', { limit: 5, offset: 0, status: 'ACTIVE', mentorId: null }]);
  assert.deepEqual(calls[7][0], 'availability');
  assert.deepEqual(calls[8][0], 'sessions');
  assert.deepEqual(calls[9], ['session', application]);
  assert.deepEqual(calls[10][0], 'credits');
  assert.deepEqual(calls[11], ['credits', { limit: 20, offset: 0, userId: admin,
    reason: 'HISTORICAL_INITIAL_CREDIT_COMPLEMENT' }]);
  assert.deepEqual(calls[12][0], 'audit');
  assert.deepEqual(calls[13], ['document', application, 'CERTIFICATE']);
  assert.deepEqual(calls[14].slice(0, 5), ['decide', admin, application, 'APPROVED', 'Evidencia válida.']);
  assert.deepEqual(calls[15], ['level', admin, offer, 'demo-advanced']);
  for (const work of [() => service.pending({ unknown: '1' }),
    () => service.document(application, 'notes'),
    () => service.decide(admin, application, { decision: 'PENDING', reason: 'No' }),
    () => service.assignLevel(admin, offer, { levelCode: '../private' })]) {
    assert.throws(work, error => error.code === 'VALIDATION_ERROR');
  }
});

test('admin user filters preserve every account status defined by MySQL', async () => {
  const received = [];
  const service = createAdminService({ async users(query) { received.push(query); return []; } }, async value => value);
  for (const status of ['pending_verification', 'active', 'suspended', 'disabled']) {
    await service.users({ status });
  }
  assert.deepEqual(received.map(query => query.status),
    ['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DISABLED']);
  assert.throws(() => service.users({ status: 'deleted' }), error => error.code === 'VALIDATION_ERROR');
});

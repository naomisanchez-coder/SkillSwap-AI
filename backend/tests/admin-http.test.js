import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { PublicError } from '../src/errors/PublicError.js';

const token = 'a'.repeat(64), csrf = 'b'.repeat(64);
async function withApp(role, work) {
  const calls = [];
  const sessionService = { async authenticate() { return { user: { id: 'admin-id', role }, session: {} }; },
    async validateCsrf(_auth, _token, value) { if (value !== csrf) throw new PublicError('CSRF_INVALID'); } };
  const adminService = { async pending(query) { calls.push(['pending', query]); return []; },
    async application(id) { calls.push(['application', id]); return { id, status: 'PENDING' }; },
    async applicationEvents(id, query) { calls.push(['events', id, query]); return []; },
    async users(query) { calls.push(['users', query]); return []; }, async user(id) { calls.push(['user', id]); return { id }; },
    async offers(query) { calls.push(['offers', query]); return []; }, async availability(query) { calls.push(['availability', query]); return []; },
    async sessions(query) { calls.push(['sessions', query]); return []; }, async session(id) { calls.push(['session', id]); return { id }; },
    async credits(query) { calls.push(['credits', query]); return []; },
    async audit(query) { calls.push(['audit', query]); return []; },
    async changeUserStatus(id, userId, body) { calls.push(['status', id, userId, body]); return { id: userId, ...body }; },
    async incidents(query) { calls.push(['incidents', query]); return []; },
    async incident(id) { calls.push(['incident', id]); return { id, status: 'OPEN' }; },
    async reviewIncident(id, incidentId) { calls.push(['review-incident', id, incidentId]); return { id: incidentId, status: 'IN_REVIEW' }; },
    async resolveIncident(id, incidentId, body) { calls.push(['resolve-incident', id, incidentId, body]);
      return { id: incidentId, status: 'RESOLVED', ...body }; },
    async dashboard() { calls.push(['dashboard']); return { users: { students: 0 }, incidents: { available: false } }; },
    async document(id, type) { calls.push(['document', id, type]); return { buffer: Buffer.from('PDF'), mediaType: 'application/pdf' }; },
    async decide(id, applicationId, body) { calls.push(['decide', id, applicationId, body]); return { id: applicationId }; },
    async assignLevel(id, offerId, body) { calls.push(['level', id, offerId, body]); return { offerId }; } };
  const app = createApp({ database: { check: async () => {} }, origins: ['http://localhost:5173'],
    sessionService, adminService, cookie: { name: 'skillswap_session' } });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  try { await work(`http://127.0.0.1:${server.address().port}`, calls); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
const headers = (extra = {}) => ({ Cookie: `skillswap_session=${token}`, Origin: 'http://localhost:5173', ...extra });

test('ADMIN routes reject anonymous and STUDENT sessions while private documents remain download-only', async () => {
  await withApp('admin', async base => {
    assert.equal((await fetch(`${base}/api/admin/mentor-applications`)).status, 401);
    const dashboard = await fetch(`${base}/api/admin/dashboard`, { headers: headers() });
    assert.equal(dashboard.status, 200);
    assert.equal((await dashboard.json()).dashboard.incidents.available, false);
    const pending = await fetch(`${base}/api/admin/mentor-applications?limit=10`, { headers: headers() });
    assert.equal(pending.status, 200);
    assert.equal(pending.headers.get('cache-control'), 'no-store');
    const id = '123e4567-e89b-12d3-a456-426614174000';
    assert.equal((await fetch(`${base}/api/admin/mentor-applications/${id}`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/mentor-applications/${id}/events?limit=10`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/users?role=student&mentor=true`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/users/${id}`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/mentor-offers?status=active`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/mentor-availability?mentorId=${id}`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/sessions?status=completed`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/sessions/${id}`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/incidents?status=open`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/incidents/${id}`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/credit-transactions?userId=${id}`, { headers: headers() })).status, 200);
    assert.equal((await fetch(`${base}/api/admin/audit-events?scope=mentor_application`, { headers: headers() })).status, 200);
    const document = await fetch(`${base}/api/admin/mentor-applications/123e4567-e89b-12d3-a456-426614174000/documents/certificate`,
      { headers: headers() });
    assert.equal(document.status, 200);
    assert.equal(document.headers.get('content-type'), 'application/pdf');
    assert.equal(document.headers.get('content-security-policy'), 'sandbox');
  });
  await withApp('student', async base => assert.equal((await fetch(`${base}/api/admin/mentor-applications`,
    { headers: headers() })).status, 403));
});

test('ADMIN decisions and level assignments require approved origin, JSON and session CSRF', async () => {
  await withApp('admin', async (base, calls) => {
    const applicationId = '123e4567-e89b-12d3-a456-426614174000';
    const offerId = '223e4567-e89b-12d3-a456-426614174000';
    const decision = { decision: 'APPROVED', reason: 'Evidencia revisada.' };
    const request = (path, method, body, extra = {}) => fetch(`${base}${path}`, { method,
      headers: headers({ 'Content-Type': 'application/json', ...extra }), body: JSON.stringify(body) });
    assert.equal((await request(`/api/admin/mentor-applications/${applicationId}/decision`, 'POST', decision)).status, 403);
    assert.equal((await request(`/api/admin/mentor-applications/${applicationId}/decision`, 'POST', decision,
      { 'X-CSRF-Token': csrf, Origin: 'https://evil.invalid' })).status, 403);
    assert.equal((await request(`/api/admin/mentor-applications/${applicationId}/decision`, 'POST', decision,
      { 'X-CSRF-Token': csrf })).status, 200);
    assert.equal((await request(`/api/admin/mentor-offers/${offerId}/level`, 'PUT', { levelCode: 'demo-advanced' },
      { 'X-CSRF-Token': csrf })).status, 200);
    assert.equal((await request(`/api/admin/users/${offerId}/status`, 'PUT',
      { status: 'SUSPENDED', reason: 'Incumplimiento revisado.' }, { 'X-CSRF-Token': csrf })).status, 200);
    assert.equal((await request(`/api/admin/incidents/${applicationId}/review`, 'POST', {},
      { 'X-CSRF-Token': csrf })).status, 200);
    assert.equal((await request(`/api/admin/incidents/${applicationId}/resolve`, 'POST',
      { resolution: 'REFUND', reason: 'Se devuelve la retención al estudiante.' },
      { 'X-CSRF-Token': csrf })).status, 200);
    assert.deepEqual(calls.filter(call => ['decide', 'level'].includes(call[0])), [
      ['decide', 'admin-id', applicationId, decision], ['level', 'admin-id', offerId, { levelCode: 'demo-advanced' }],
    ]);
    assert.ok(calls.some(call => call[0] === 'status'));
    assert.ok(calls.some(call => call[0] === 'review-incident'));
    assert.ok(calls.some(call => call[0] === 'resolve-incident'));
  });
});

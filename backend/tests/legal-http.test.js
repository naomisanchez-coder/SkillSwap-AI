import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { PublicError } from '../src/errors/PublicError.js';

async function withApp(options, work) {
  const app = createApp({ database: { check: async () => {} }, origins: ['http://localhost:5173'],
    cookie: { name: 'skillswap_session' }, ...options });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try { await work(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

const token = 'a'.repeat(64);
const csrf = 'b'.repeat(64);
const sessionService = {
  async authenticate(value) { assert.equal(value, token); return { user: { id: 'user', role: 'student' } }; },
  async validateCsrf(_auth, value, supplied) {
    assert.equal(value, token);
    if (supplied !== csrf) throw new PublicError('CSRF_INVALID');
  },
};

test('documentos legales vigentes son públicos, no mutan consentimiento y validan origen', async () => {
  let reads = 0;
  const legalDocuments = { async current() { reads++; return {
    terms: { version: '1.1.0', content: '# Términos vigentes' },
    privacy: { version: '1.0.0', content: '# Privacidad vigente' },
  }; } };
  await withApp({ legalDocuments }, async base => {
    const response = await fetch(`${base}/api/auth/legal-documents`, { headers: {
      Origin: 'http://localhost:5173',
    } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {
      terms: { version: '1.1.0', content: '# Términos vigentes' },
      privacy: { version: '1.0.0', content: '# Privacidad vigente' },
    });
    assert.equal(reads, 1);
    assert.equal((await fetch(`${base}/api/auth/legal-documents`, { headers: {
      Origin: 'https://origen-no-autorizado.example',
    } })).status, 403);
    assert.equal(reads, 1);
  });
});

test('contratos legales requieren sesión y GET no registra aceptación', async () => {
  let reads = 0;
  const legalService = { async status(userId) { reads++; assert.equal(userId, 'user'); return {
    terms: { currentVersion: '1.1.0', accepted: [], acceptedCurrent: false },
    privacy: { currentVersion: '1.0.0', accepted: [], acceptedCurrent: false }, requiresAcceptance: true,
  }; } };
  await withApp({ sessionService, legalService }, async base => {
    assert.equal((await fetch(`${base}/api/auth/legal-status`)).status, 401);
    const response = await fetch(`${base}/api/auth/legal-status`, { headers: {
      Cookie: `skillswap_session=${token}`, Origin: 'http://localhost:5173' } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).terms.currentVersion, '1.1.0');
    assert.equal(reads, 1);
  });
});

test('aceptación legal requiere JSON, origen permitido y CSRF de la sesión', async () => {
  let body;
  const legalService = { async accept(userId, value) { assert.equal(userId, 'user'); body = value; return {
    terms: { currentVersion: '1.1.0', acceptedCurrent: true },
    privacy: { currentVersion: '1.0.0', acceptedCurrent: true }, requiresAcceptance: false,
  }; } };
  const payload = { termsAccepted: true, termsVersion: '1.1.0',
    privacyAccepted: true, privacyVersion: '1.0.0' };
  await withApp({ sessionService, legalService }, async base => {
    const headers = { Cookie: `skillswap_session=${token}`, Origin: 'http://localhost:5173',
      'Content-Type': 'application/json' };
    assert.equal((await fetch(`${base}/api/auth/legal-acceptance`, { method: 'POST', headers,
      body: JSON.stringify(payload) })).status, 403);
    const response = await fetch(`${base}/api/auth/legal-acceptance`, { method: 'POST', headers: {
      ...headers, 'X-CSRF-Token': csrf }, body: JSON.stringify(payload) });
    assert.equal(response.status, 200);
    assert.deepEqual(body, payload);
  });
});

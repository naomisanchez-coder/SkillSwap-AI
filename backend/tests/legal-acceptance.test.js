import test from 'node:test';
import assert from 'node:assert/strict';
import { createLegalService } from '../src/modules/auth/legal.service.js';
import { createLegalRepository } from '../src/modules/auth/legal.repository.js';

const policy = { termsVersion: '1.1.0', privacyVersion: '1.0.0' };

test('estado legal distingue versiones vigentes sin activar 1.2.0', async () => {
  const repository = { async status() { return { user: { terms_version: '1.1.0', privacy_version: '1.0.0',
    terms_accepted_at: '2026-01-01 00:00:00.000000' }, acceptances: [
    { document_type: 'TERMS', document_version: '1.1.0', accepted_at: '2026-01-01 00:00:00.000000' },
    { document_type: 'PRIVACY', document_version: '1.0.0', accepted_at: '2026-01-01 00:00:00.000000' },
  ] }; } };
  const result = await createLegalService(repository, { policy }).status('user');
  assert.equal(result.terms.currentVersion, '1.1.0');
  assert.equal(result.terms.currentEffectiveAt, null);
  assert.equal(result.privacy.currentVersion, '1.0.0');
  assert.equal(result.requiresAcceptance, false);
  assert.equal(result.terms.accepted[0].acceptedAt, '2026-01-01T00:00:00.000000Z');
  assert.doesNotMatch(JSON.stringify(result), /1\.2\.0/);
});

test('usuario histórico queda pendiente al activar 1.2.0 sin inventar aceptación', async () => {
  const repository = { async status() { return { user: {}, acceptances: [
    { document_type: 'TERMS', document_version: '1.1.0', accepted_at: '2026-01-01 00:00:00.000000' },
    { document_type: 'PRIVACY', document_version: '1.0.0', accepted_at: '2026-01-01 00:00:00.000000' },
  ] }; } };
  const result = await createLegalService(repository, { policy: { termsVersion: '1.2.0',
    privacyVersion: '1.0.0', termsEffectiveAt: '2026-12-02T12:00:00.000Z' } }).status('user');
  assert.equal(result.requiresAcceptance, true);
  assert.equal(result.terms.acceptedCurrent, false);
  assert.equal(result.privacy.acceptedCurrent, true);
  assert.equal(result.terms.currentEffectiveAt, '2026-12-02T12:00:00.000Z');
});

test('aceptación exige consentimiento explícito y versiones controladas por servidor', async () => {
  let accepted;
  const repository = {
    async accept(userId, versions, at) { accepted = { userId, versions, at }; return true; },
    async status() { return { user: {}, acceptances: [
      { document_type: 'TERMS', document_version: '1.1.0', accepted_at: '2026-01-01 00:00:00.000000' },
      { document_type: 'PRIVACY', document_version: '1.0.0', accepted_at: '2026-01-01 00:00:00.000000' },
    ] }; },
  };
  const now = new Date('2026-12-01T12:00:00.000Z');
  const service = createLegalService(repository, { policy, now: () => now });
  const valid = { termsAccepted: true, termsVersion: '1.1.0', privacyAccepted: true, privacyVersion: '1.0.0' };
  assert.equal((await service.accept('user', valid)).requiresAcceptance, false);
  assert.deepEqual(accepted, { userId: 'user', versions: policy, at: now });
  for (const body of [{ ...valid, termsAccepted: false }, { ...valid, termsVersion: '1.2.0' },
    { ...valid, extra: true }]) await assert.rejects(service.accept('user', body),
    error => error.code === 'VALIDATION_ERROR');
});

test('repositorio legal conserva la versión previa antes de registrar la vigente', async () => {
  const calls = [];
  const database = { async transaction(work) { return work({ async execute(sql, values) {
    calls.push({ sql, values });
    if (sql.includes('FOR UPDATE')) return [[{ terms_version: '1.0.0', privacy_version: '1.0.0',
      terms_accepted_at: '2025-01-01 00:00:00.000000' }]];
    return [{ affectedRows: 1 }];
  } }); } };
  const acceptedAt = new Date('2026-12-01T12:00:00.000Z');
  assert.equal(await createLegalRepository(database).accept('user', policy, acceptedAt), true);
  assert.equal(calls.filter(call => call.sql.includes('INSERT INTO user_legal_acceptances')).length, 4);
  const update = calls.find(call => call.sql.includes('UPDATE users'));
  assert.deepEqual(update.values, ['1.1.0', '1.0.0', acceptedAt, 'user']);
});

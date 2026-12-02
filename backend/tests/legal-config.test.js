import test from 'node:test';
import assert from 'node:assert/strict';
import { readLegalPolicy } from '../src/config/legal.js';

test('política legal mantiene 1.1.0 por defecto sin fecha inventada', () => {
  assert.deepEqual(readLegalPolicy({}), {
    minLength: 8, maxLength: 128, termsVersion: '1.1.0', privacyVersion: '1.0.0',
    termsEffectiveAt: null,
  });
});

test('1.2.0 exige fecha UTC explícita ya vigente y privacidad histórica', () => {
  const now = () => new Date('2026-12-02T12:00:00.000Z');
  const policy = readLegalPolicy({ LEGAL_TERMS_VERSION: '1.2.0', LEGAL_PRIVACY_VERSION: '1.0.0',
    LEGAL_TERMS_EFFECTIVE_AT: '2026-12-02T11:59:59Z' }, { now });
  assert.equal(policy.termsVersion, '1.2.0');
  assert.equal(policy.termsEffectiveAt, '2026-12-02T11:59:59.000Z');
  for (const source of [
    { LEGAL_TERMS_VERSION: '1.2.0' },
    { LEGAL_TERMS_VERSION: '1.2.0', LEGAL_TERMS_EFFECTIVE_AT: '2026-12-02T12:00:01Z' },
    { LEGAL_TERMS_VERSION: '1.1.0', LEGAL_TERMS_EFFECTIVE_AT: '2026-12-02T12:00:00Z' },
    { LEGAL_TERMS_VERSION: '9.9.9' },
  ]) assert.throws(() => readLegalPolicy(source, { now }));
});

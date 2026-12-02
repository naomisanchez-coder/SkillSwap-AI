import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registrationPolicy } from '../src/modules/auth/registration.policy.js';

test('terms 1.2.0 remain an inactive draft and preserve immutable 1.1.0', async () => {
  const previous = await readFile(new URL('../docs/legal/terms-1.1.0.md', import.meta.url), 'utf8');
  const draft = await readFile(new URL('../docs/legal/terms-1.2.0.md', import.meta.url), 'utf8');
  assert.equal(registrationPolicy.termsVersion, '1.1.0');
  assert.match(previous, /Versión 1\.1\.0/);
  assert.match(draft, /Versión propuesta 1\.2\.0/);
  assert.match(draft, /Borrador no vigente/);
  assert.match(draft, /12 horas o más/);
  assert.match(draft, /menos de 12 horas/);
  assert.match(draft, /mentor cancela antes del inicio/);
  assert.match(draft, /devolver la retención al estudiante/);
  assert.match(draft, /liberar la retención al mentor/);
  assert.match(draft, /sin valor monetario/);
  assert.match(draft, /UPCOMING/);
  assert.match(draft, /AWAITING_VALIDATION/);
  assert.match(draft, /COMPLETED/);
  assert.match(draft, /estudiante participante la valida/);
  assert.match(draft, /movimiento complementario de 20 créditos/);
  assert.match(draft, /no fija el saldo actual en 40/);
  assert.match(draft, /no puede\s+concederse una segunda vez/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createLegalDocuments } from '../src/modules/auth/legal-documents.js';

test('documentos legales públicos sirven solo las versiones vigentes controladas por servidor', async () => {
  const result = await createLegalDocuments().current();
  assert.equal(result.terms.version, '1.1.0');
  assert.equal(result.privacy.version, '1.0.0');
  assert.match(result.terms.content, /Versión 1\.1\.0/);
  assert.match(result.privacy.content, /Versión 1\.0\.0/);
  assert.doesNotMatch(result.terms.content, /Versión propuesta 1\.2\.0/);
});

test('una versión no publicada falla cerrada en lugar de elegir otro documento', async () => {
  const documents = createLegalDocuments({ policy: { termsVersion: '9.9.9', privacyVersion: '1.0.0' } });
  await assert.rejects(documents.current(), error => error.code === 'SERVICE_UNAVAILABLE');
});

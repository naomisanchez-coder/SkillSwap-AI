import { readFile } from 'node:fs/promises';
import { PublicError } from '../../errors/PublicError.js';
import { registrationPolicy } from './registration.policy.js';

const documents = Object.freeze({
  terms: Object.freeze({
    '1.1.0': new URL('../../../docs/legal/terms-1.1.0.md', import.meta.url),
    '1.2.0': new URL('../../../docs/legal/terms-1.2.0.md', import.meta.url),
  }),
  privacy: Object.freeze({
    '1.0.0': new URL('../../../docs/legal/privacy-1.0.0.md', import.meta.url),
  }),
});

export function createLegalDocuments({ policy = registrationPolicy, read = readFile } = {}) {
  return Object.freeze({
    async current() {
      const terms = documents.terms[policy.termsVersion];
      const privacy = documents.privacy[policy.privacyVersion];
      if (!terms || !privacy) throw new PublicError('SERVICE_UNAVAILABLE');
      try {
        const [termsContent, privacyContent] = await Promise.all([
          read(terms, 'utf8'), read(privacy, 'utf8'),
        ]);
        return {
          terms: { version: policy.termsVersion, effectiveAt: policy.termsEffectiveAt ?? null,
            content: termsContent },
          privacy: { version: policy.privacyVersion, content: privacyContent },
        };
      } catch (error) {
        if (error instanceof PublicError) throw error;
        throw new PublicError('SERVICE_UNAVAILABLE');
      }
    },
  });
}

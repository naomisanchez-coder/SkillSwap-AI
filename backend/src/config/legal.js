import { registrationPolicy } from '../modules/auth/registration.policy.js';

const supportedTerms = new Set(['1.1.0', '1.2.0']);

export function readLegalPolicy(source, { now = () => new Date() } = {}) {
  const termsVersion = source.LEGAL_TERMS_VERSION?.trim() || registrationPolicy.termsVersion;
  const privacyVersion = source.LEGAL_PRIVACY_VERSION?.trim() || registrationPolicy.privacyVersion;
  const effectiveValue = source.LEGAL_TERMS_EFFECTIVE_AT?.trim() || '';
  if (!supportedTerms.has(termsVersion) || privacyVersion !== '1.0.0') {
    throw new Error('Invalid legal policy configuration');
  }
  let termsEffectiveAt = null;
  if (termsVersion === '1.2.0') {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(effectiveValue)) {
      throw new Error('Legal effective date required');
    }
    termsEffectiveAt = new Date(effectiveValue);
    const current = now();
    if (!Number.isFinite(termsEffectiveAt.getTime()) || !(current instanceof Date) ||
        !Number.isFinite(current.getTime()) || termsEffectiveAt > current) {
      throw new Error('Legal terms are not effective yet');
    }
  } else if (effectiveValue) {
    throw new Error('Unexpected legal effective date');
  }
  return Object.freeze({ ...registrationPolicy, termsVersion, privacyVersion,
    termsEffectiveAt: termsEffectiveAt?.toISOString() ?? null });
}

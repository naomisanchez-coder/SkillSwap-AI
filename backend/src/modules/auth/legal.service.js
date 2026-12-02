import { PublicError } from '../../errors/PublicError.js';
import { registrationPolicy } from './registration.policy.js';

function utcTimestamp(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(value)) {
    return `${value.replace(' ', 'T')}Z`;
  }
  throw new PublicError('SERVICE_UNAVAILABLE');
}

function documentStatus(rows, type, current, effectiveAt = null) {
  const accepted = rows.filter(row => row.document_type === type).map(row => ({
    version: row.document_version,
    acceptedAt: utcTimestamp(row.accepted_at),
  }));
  return { currentVersion: current, currentEffectiveAt: effectiveAt, accepted,
    acceptedCurrent: accepted.some(item => item.version === current) };
}

function validateAcceptance(body, policy) {
  const keys = ['privacyAccepted', 'privacyVersion', 'termsAccepted', 'termsVersion'];
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).sort().join('|') !== keys.join('|') ||
      body.termsAccepted !== true || body.privacyAccepted !== true ||
      body.termsVersion !== policy.termsVersion || body.privacyVersion !== policy.privacyVersion) {
    throw new PublicError('VALIDATION_ERROR', {
      general: 'Acepta explícitamente las versiones vigentes indicadas por el servidor.',
    });
  }
  return { termsVersion: policy.termsVersion, privacyVersion: policy.privacyVersion };
}

export function createLegalService(repository, { policy = registrationPolicy, now = () => new Date() } = {}) {
  if (!repository) throw new Error('Legal repository required');
  return Object.freeze({
    async status(userId) {
      const result = await repository.status(userId);
      if (!result.user) throw new PublicError('SESSION_REQUIRED');
      const rows = [...result.acceptances];
      if (result.user.terms_accepted_at) {
        if (result.user.terms_version && !rows.some(row => row.document_type === 'TERMS')) rows.push({ document_type: 'TERMS',
          document_version: result.user.terms_version, accepted_at: result.user.terms_accepted_at });
        if (result.user.privacy_version && !rows.some(row => row.document_type === 'PRIVACY')) rows.push({ document_type: 'PRIVACY',
          document_version: result.user.privacy_version, accepted_at: result.user.terms_accepted_at });
      }
      const terms = documentStatus(rows, 'TERMS', policy.termsVersion, policy.termsEffectiveAt ?? null);
      const privacy = documentStatus(rows, 'PRIVACY', policy.privacyVersion);
      return { terms, privacy, requiresAcceptance: !terms.acceptedCurrent || !privacy.acceptedCurrent };
    },
    async accept(userId, body) {
      const versions = validateAcceptance(body, policy);
      if (!await repository.accept(userId, versions, now())) throw new PublicError('SESSION_REQUIRED');
      return this.status(userId);
    },
  });
}

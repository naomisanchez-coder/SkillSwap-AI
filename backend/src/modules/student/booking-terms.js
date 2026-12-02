import { PublicError } from '../../errors/PublicError.js';

export const supportedBookingTerms = Object.freeze(['1.1.0', '1.2.0']);

export function cancellationOutcome({ termsVersion, mentorCancellation, early }) {
  if (!supportedBookingTerms.includes(termsVersion)) throw new PublicError('SERVICE_UNAVAILABLE');
  if (mentorCancellation) return Object.freeze({ refund: true, classification: 'MENTOR' });
  if (termsVersion === '1.1.0') return Object.freeze({ refund: true, classification: 'LEGACY' });
  return Object.freeze({ refund: Boolean(early), classification: early ? 'EARLY' : 'LATE' });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { cancellationOutcome } from '../src/modules/student/booking-terms.js';
import { createBookingRepository } from '../src/modules/student/booking.repository.js';

test('reservas 1.1.0 conservan reembolso anterior al inicio aunque falten menos de 12 horas', () => {
  assert.deepEqual(cancellationOutcome({ termsVersion: '1.1.0', mentorCancellation: false, early: false }),
    { refund: true, classification: 'LEGACY' });
});

test('reservas 1.2.0 respetan exactamente la frontera de 12 horas calculada por MySQL', () => {
  assert.deepEqual(cancellationOutcome({ termsVersion: '1.2.0', mentorCancellation: false, early: true }),
    { refund: true, classification: 'EARLY' });
  assert.deepEqual(cancellationOutcome({ termsVersion: '1.2.0', mentorCancellation: false, early: false }),
    { refund: false, classification: 'LATE' });
});

test('cancelación del mentor siempre reembolsa y una versión desconocida falla cerrada', () => {
  assert.deepEqual(cancellationOutcome({ termsVersion: '1.2.0', mentorCancellation: true, early: false }),
    { refund: true, classification: 'MENTOR' });
  assert.throws(() => cancellationOutcome({ termsVersion: '2.0.0', mentorCancellation: false, early: true }),
    error => error.code === 'SERVICE_UNAVAILABLE');
});

function bookingDatabase(acceptedUsers) {
  const calls = [];
  const row = { id: 'session', request_key: 'request', student_user_id: 'student', mentor_user_id: 'mentor',
    offer_id: 'offer', starts_at: new Date('2026-12-04T15:00:00Z'), ends_at: new Date('2026-12-04T15:30:00Z'),
    duration_minutes: 30, credit_cost: 5, status: 'UPCOMING', terms_version: '1.2.0' };
  const tx = { async execute(sql, values = []) {
    calls.push({ sql, values });
    if (sql.includes('FROM mentor_offers mo JOIN mentor_applications ma') && !sql.includes('FOR UPDATE')) {
      return [[{ id: 'offer', mentor_user_id: 'mentor', skill_id: 'skill', status: 'ACTIVE', approval: 'APPROVED' }]];
    }
    if (sql.includes('FROM users u JOIN student_profiles')) return [[{ id: 'mentor' }, { id: 'student' }]];
    if (sql.includes('ms.request_key')) return [[]];
    if (sql.includes("ma.status='APPROVED' FOR UPDATE")) return [[{ id: 'offer' }]];
    if (sql.includes('FROM user_legal_acceptances')) return [acceptedUsers.map(user_id => ({ user_id }))];
    if (sql.startsWith('SELECT UTC_TIMESTAMP')) return [[{ now: '2026-12-03 12:00:00.000000' }]];
    if (sql.includes('FROM mentor_availability')) return [[{ id: 'slot' }]];
    if (sql.includes("status IN ('UPCOMING','ACTIVE','AWAITING_VALIDATION')")) return [[]];
    if (sql.includes('SUM(amount)')) return [[{ balance: 40 }]];
    if (sql.includes('WHERE ms.id=?')) return [[row]];
    return [{ affectedRows: 1 }];
  } };
  return { calls, async transaction(work) { return work(tx); } };
}

const bookingValue = { offerId: 'offer', requestId: 'request', sessionId: 'session',
  startsAt: new Date('2026-12-04T15:00:00Z'), endsAt: new Date('2026-12-04T15:30:00Z'),
  durationMinutes: 30, creditCost: 5, slot: { weekday: 5, start: '10:00:00', end: '10:30:00' },
  holdTransactionId: 'hold', eventId: 'event' };

test('reserva nueva exige aceptación 1.2.0 de estudiante y mentor y persiste esa versión', async () => {
  const missing = bookingDatabase(['student']);
  const missingRepo = createBookingRepository(missing, { contractVersioningAvailable: true,
    legalPolicy: { termsVersion: '1.2.0' } });
  await assert.rejects(missingRepo.createBooking('student', bookingValue),
    error => error.code === 'LEGAL_ACCEPTANCE_REQUIRED' && error.status === 428);
  assert.equal(missing.calls.some(call => call.sql.includes('INSERT INTO mentoring_sessions')), false);

  const accepted = bookingDatabase(['mentor', 'student']);
  const repo = createBookingRepository(accepted, { contractVersioningAvailable: true,
    legalPolicy: { termsVersion: '1.2.0' } });
  const session = await repo.createBooking('student', bookingValue);
  assert.equal(session.termsVersion, '1.2.0');
  const insert = accepted.calls.find(call => call.sql.includes('INSERT INTO mentoring_sessions'));
  assert.match(insert.sql, /terms_version/);
  assert.equal(insert.values.at(-1), '1.2.0');
});

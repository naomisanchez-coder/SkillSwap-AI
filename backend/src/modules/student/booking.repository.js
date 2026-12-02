import { randomUUID } from 'node:crypto';
import { PublicError } from '../../errors/PublicError.js';
import { cancellationOutcome, supportedBookingTerms } from './booking-terms.js';
import { registrationPolicy } from '../auth/registration.policy.js';

function iso(value) {
  if (value instanceof Date) return value.toISOString();
  return `${String(value).replace(' ', 'T')}Z`;
}

function publicSession(row) {
  return { id: row.id, student: { id: row.student_user_id, firstName: row.student_first_name,
    lastName: row.student_last_name }, mentor: { id: row.mentor_user_id, firstName: row.mentor_first_name,
    lastName: row.mentor_last_name }, offerId: row.offer_id,
  skill: { id: row.skill_id, code: row.skill_code, name: row.skill_name }, status: row.status,
  startsAt: iso(row.starts_at), endsAt: iso(row.ends_at), durationMinutes: Number(row.duration_minutes),
  creditCost: Number(row.credit_cost), createdAt: row.created_at ? iso(row.created_at) : null,
  termsVersion: row.terms_version ?? '1.1.0',
  startedAt: row.started_at ? iso(row.started_at) : null, performedAt: row.performed_at ? iso(row.performed_at) : null,
  validatedAt: row.validated_at ? iso(row.validated_at) : null, cancelledAt: row.cancelled_at ? iso(row.cancelled_at) : null, meetingUrl: row.meeting_url ?? null,
  cancellation: row.cancellation_classification ? { actorId: row.cancellation_actor_id,
    actor: row.cancellation_actor_role.toLowerCase(), classification: row.cancellation_classification.toLowerCase(),
    heldAmount: Number(row.cancellation_held), refundedAmount: Number(row.cancellation_refunded),
    settledAmount: Number(row.cancellation_settled), reason: row.cancellation_reason ?? null,
    result: Number(row.cancellation_refunded) > 0 ? 'REFUNDED' : 'SETTLED',
    movements: {
      refund: row.cancellation_refund_transaction_id ? { id: row.cancellation_refund_transaction_id,
        reference: `session:${row.id}:refund` } : null,
      settlement: row.cancellation_settlement_transaction_id ? { id: row.cancellation_settlement_transaction_id,
        reference: `session:${row.id}:late-cancellation` } : null,
    },
    cancelledAt: iso(row.cancellation_created_at) } : null,
  operationalStatus: row.active_incident_id ? 'IN_REVIEW' : row.status,
  activeIncident: row.active_incident_id ? { id: row.active_incident_id, status: row.active_incident_status } : null,
  review: row.review_rating === null || row.review_rating === undefined ? null : {
    rating: Number(row.review_rating), comment: row.review_comment ?? null,
  } };
}

function sessionSelect(operationsAvailable) { return `SELECT ms.*,su.first_name student_first_name,su.last_name student_last_name,
  mu.first_name mentor_first_name,mu.last_name mentor_last_name,mo.skill_id,sk.code skill_code,sk.name skill_name,
  sr.rating review_rating,sr.comment review_comment${operationsAvailable ? `,
  sc.actor_user_id cancellation_actor_id,sc.actor_role cancellation_actor_role,
  sc.classification cancellation_classification,sc.held_amount cancellation_held,
  sc.refunded_amount cancellation_refunded,sc.settled_amount cancellation_settled,
  sc.refund_transaction_id cancellation_refund_transaction_id,
  sc.settlement_transaction_id cancellation_settlement_transaction_id,
  sc.reason cancellation_reason,sc.created_at cancellation_created_at,
  si.id active_incident_id,si.status active_incident_status` : ''}
  FROM mentoring_sessions ms JOIN users su ON su.id=ms.student_user_id
  JOIN users mu ON mu.id=ms.mentor_user_id JOIN mentor_offers mo ON mo.id=ms.offer_id
  JOIN skill_catalog sk ON sk.id=mo.skill_id LEFT JOIN session_reviews sr ON sr.session_id=ms.id
  ${operationsAvailable ? `LEFT JOIN session_cancellations sc ON sc.session_id=ms.id
  LEFT JOIN session_incidents si ON si.session_id=ms.id AND si.active_marker=TRUE` : ''}`; }

async function ownSession(executor, select, userId, sessionId, lock = false) {
  const [rows] = await executor.execute(`${select} WHERE ms.id=? AND
    (ms.student_user_id=? OR ms.mentor_user_id=?)${lock ? ' FOR UPDATE' : ''}`, [sessionId, userId, userId]);
  if (rows.length !== 1) throw new PublicError('FORBIDDEN');
  return rows[0];
}

async function lockParticipants(tx, firstId, secondId) {
  const ids = [firstId, secondId].sort();
  const [rows] = await tx.execute(`SELECT u.id FROM users u JOIN student_profiles p ON p.user_id=u.id
    WHERE u.id IN (?,?) AND u.role='STUDENT' AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL
    ORDER BY u.id FOR UPDATE`, ids);
  if (rows.length !== 2) throw new PublicError('FORBIDDEN');
}

async function transitionContext(tx, select, userId, sessionId) {
  const [identity] = await tx.execute('SELECT student_user_id,mentor_user_id FROM mentoring_sessions WHERE id=?', [sessionId]);
  if (identity.length !== 1 || ![identity[0].student_user_id, identity[0].mentor_user_id].includes(userId)) {
    throw new PublicError('FORBIDDEN');
  }
  await lockParticipants(tx, identity[0].student_user_id, identity[0].mentor_user_id);
  return ownSession(tx, select, userId, sessionId, true);
}

async function addEvent(tx, id, sessionId, actor, type, from, to) {
  await tx.execute(`INSERT INTO mentoring_session_events
    (id,session_id,actor_user_id,event_type,from_status,to_status) VALUES (?,?,?,?,?,?)`,
  [id, sessionId, actor, type, from, to]);
}

async function ensureNoActiveIncident(tx, sessionId, operationsAvailable) {
  if (!operationsAvailable) return;
  const [rows] = await tx.execute(`SELECT id FROM session_incidents WHERE session_id=?
    AND (active_marker=TRUE OR resolution IN ('REFUND','RELEASE')) FOR UPDATE`, [sessionId]);
  if (rows.length) throw new PublicError('CONFLICT');
}

async function readAvailability(database, userId) {
  const [rows] = await database.execute(`SELECT id,weekday,TIME_FORMAT(start_time,'%H:%i') start,
    TIME_FORMAT(end_time,'%H:%i') end,timezone FROM mentor_availability
    WHERE mentor_user_id=? AND is_active=TRUE ORDER BY weekday,start_time,end_time,id`, [userId]);
  return { timezone: 'America/Lima', slots: rows.map(row => ({ id: row.id, weekday: Number(row.weekday),
    start: row.start, end: row.end })) };
}

function mentorSkill(row) {
  return { id: row.skill_id, code: row.code, name: row.name, category: row.category ?? null,
    approvedAt: row.decided_at ? iso(row.decided_at) : null,
    level: row.level_code ? { code: row.level_code, name: row.level_name,
      rank: Number(row.level_rank) } : null };
}

export function createBookingRepository(database, { levelsAvailable = false, operationsAvailable = false,
  contractVersioningAvailable = false, legalPolicy = registrationPolicy } = {}) {
  if (!supportedBookingTerms.includes(legalPolicy.termsVersion) ||
      (legalPolicy.termsVersion !== '1.1.0' && !contractVersioningAvailable)) {
    throw new Error('Booking legal policy is not supported by the available schema');
  }
  const select = sessionSelect(operationsAvailable);
  return Object.freeze({
    async mentorDashboard(userId) {
      const [profiles] = await database.execute(`SELECT u.id,u.first_name,u.last_name,u.email,
        c.code career_code,c.name career,p.cycle,d.bio,
        EXISTS(SELECT 1 FROM student_profile_photos ph WHERE ph.user_id=u.id) has_photo
        FROM users u JOIN student_profiles p ON p.user_id=u.id JOIN careers c ON c.id=p.career_id
        LEFT JOIN student_profile_details d ON d.user_id=u.id
        WHERE u.id=? AND u.role='STUDENT' AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL`, [userId]);
      if (profiles.length !== 1) throw new PublicError('FORBIDDEN');
      const levelJoins = levelsAvailable
        ? `LEFT JOIN mentor_skill_levels msl ON msl.offer_id=mo.id
           LEFT JOIN skill_level_catalog lc ON lc.code=msl.level_code`
        : '';
      const levelColumns = levelsAvailable
        ? 'lc.code level_code,lc.name level_name,lc.rank_value level_rank'
        : 'NULL level_code,NULL level_name,NULL level_rank';
      const [skills] = await database.execute(`SELECT ma.skill_id,ma.decided_at,s.code,s.name,s.category,
        mo.id offer_id,mo.status offer_status,${levelColumns}${operationsAvailable ? ',od.topic,od.description,od.allows_30,od.allows_60,od.allows_90' : ''}
        FROM mentor_applications ma JOIN skill_catalog s ON s.id=ma.skill_id
        LEFT JOIN mentor_offers mo ON mo.mentor_user_id=ma.user_id AND mo.skill_id=ma.skill_id
        ${levelJoins}
        ${operationsAvailable ? 'LEFT JOIN mentor_offer_details od ON od.offer_id=mo.id' : ''}
        WHERE ma.user_id=? AND ma.status='APPROVED' ORDER BY s.name,s.id`, [userId]);
      const availability = await readAvailability(database, userId);
      const [sessionRows] = await database.execute(`${select} WHERE ms.mentor_user_id=?
        ORDER BY ms.starts_at DESC,ms.id DESC LIMIT 200`, [userId]);
      const sessions = sessionRows.map(publicSession);
      const [[wallet]] = await database.execute(`SELECT COALESCE(SUM(ct.amount),0) available,
        COALESCE(SUM(CASE WHEN h.status='HELD' THEN -ct.amount ELSE 0 END),0) held,
        COALESCE(SUM(CASE WHEN ct.reason='SESSION_EARNING' THEN ct.amount ELSE 0 END),0) earned
        FROM credit_transactions ct LEFT JOIN session_credit_holds h ON h.hold_transaction_id=ct.id
        WHERE ct.user_id=?`, [userId]);
      const [[pending]] = await database.execute(`SELECT COALESCE(SUM(ms.credit_cost),0) pending
        FROM mentoring_sessions ms JOIN session_credit_holds h ON h.session_id=ms.id
        WHERE ms.mentor_user_id=? AND ms.status='AWAITING_VALIDATION' AND h.status='HELD'`, [userId]);
      const [reviews] = await database.execute(`SELECT sr.session_id,sr.rating,sr.comment,sr.created_at,
        su.first_name,su.last_name FROM session_reviews sr
        JOIN mentoring_sessions ms ON ms.id=sr.session_id JOIN users su ON su.id=sr.reviewer_user_id
        WHERE sr.mentor_user_id=? ORDER BY sr.created_at DESC,sr.session_id DESC LIMIT 20`, [userId]);
      const [[ratingSummary]] = await database.execute(`SELECT COUNT(*) count,AVG(rating) average
        FROM session_reviews WHERE mentor_user_id=?`, [userId]);
      const profile = profiles[0];
      const approvedSkills = skills.map(mentorSkill);
      const offers = skills.filter(row => row.offer_id).map(row => ({ id: row.offer_id,
        skill: mentorSkill(row), active: row.offer_status === 'ACTIVE', details: row.topic ? { topic: row.topic,
          description: row.description, durations: [row.allows_30 && 30, row.allows_60 && 60,
            row.allows_90 && 90].filter(Boolean) } : null }));
      const ratingCount = Number(ratingSummary.count);
      const ratingAverage = ratingSummary.average === null ? null : Number(Number(ratingSummary.average).toFixed(2));
      const available = Number(wallet.available), held = Number(wallet.held);
      return {
        mentor: { enabled: approvedSkills.length > 0, id: profile.id, firstName: profile.first_name,
          lastName: profile.last_name, email: profile.email, institution: 'TECSUP',
          career: { code: profile.career_code, name: profile.career }, cycle: Number(profile.cycle),
          bio: profile.bio ?? null, hasPhoto: Boolean(profile.has_photo), approvedSkills },
        offers, availability,
        sessions: {
          upcoming: sessions.filter(item => ['UPCOMING', 'ACTIVE'].includes(item.status)),
          pendingValidation: sessions.filter(item => item.status === 'AWAITING_VALIDATION'),
          completed: sessions.filter(item => item.status === 'COMPLETED'),
          cancelled: sessions.filter(item => item.status === 'CANCELLED'),
        },
        credits: { total: available + held, held, available, earned: Number(wallet.earned),
          pendingSettlement: Number(pending.pending) },
        ratings: { average: ratingAverage, count: ratingCount, recent: reviews.map(row => ({
          sessionId: row.session_id, rating: Number(row.rating), comment: row.comment ?? null,
          student: { firstName: row.first_name, lastName: row.last_name },
          createdAt: iso(row.created_at),
        })) },
      };
    },
    async offers(userId) {
      const [rows] = await database.execute(`SELECT mo.id,mo.skill_id,s.code,s.name,s.category,mo.status${operationsAvailable ? ',od.topic,od.description,od.allows_30,od.allows_60,od.allows_90' : ''}
        FROM mentor_offers mo JOIN skill_catalog s ON s.id=mo.skill_id ${operationsAvailable ? 'LEFT JOIN mentor_offer_details od ON od.offer_id=mo.id' : ''} WHERE mo.mentor_user_id=?
        ORDER BY s.name,s.id`, [userId]);
      return rows.map(row => ({ id: row.id, skill: { id: row.skill_id, code: row.code, name: row.name,
        category: row.category ?? null }, active: row.status === 'ACTIVE', details: row.topic ? { topic: row.topic,
        description: row.description, durations: [row.allows_30 && 30, row.allows_60 && 60, row.allows_90 && 90].filter(Boolean) } : null }));
    },
    setOffer(userId, skillId, value, offerId) {
      return database.transaction(async tx => {
        const [applications] = await tx.execute(`SELECT id,status FROM mentor_applications
          WHERE user_id=? AND skill_id=? FOR UPDATE`, [userId, skillId]);
        if (applications.length !== 1 || applications[0].status !== 'APPROVED') throw new PublicError('FORBIDDEN');
        await tx.execute(`INSERT INTO mentor_offers (id,mentor_user_id,skill_id,status) VALUES (?,?,?,?)
          ON DUPLICATE KEY UPDATE status=VALUES(status)`, [offerId, userId, skillId, value.active ? 'ACTIVE' : 'PAUSED']);
        const [rows] = await tx.execute('SELECT id,status FROM mentor_offers WHERE mentor_user_id=? AND skill_id=?',
          [userId, skillId]);
        if (value.details) {
          if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
          const durations = new Set(value.details.durations);
          await tx.execute(`INSERT INTO mentor_offer_details
            (offer_id,topic,description,allows_30,allows_60,allows_90) VALUES (?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE topic=VALUES(topic),description=VALUES(description),allows_30=VALUES(allows_30),
              allows_60=VALUES(allows_60),allows_90=VALUES(allows_90)`, [rows[0].id, value.details.topic,
          value.details.description, durations.has(30), durations.has(60), durations.has(90)]);
        }
        return { id: rows[0].id, skillId, active: rows[0].status === 'ACTIVE', details: value.details };
      });
    },
    availability(userId) { return readAvailability(database, userId); },
    replaceAvailability(userId, slots) {
      return database.transaction(async tx => {
        const [users] = await tx.execute('SELECT id FROM users WHERE id=? AND status=? FOR UPDATE', [userId, 'ACTIVE']);
        const [approved] = await tx.execute(`SELECT id FROM mentor_applications
          WHERE user_id=? AND status='APPROVED' LIMIT 1 FOR SHARE`, [userId]);
        if (users.length !== 1 || approved.length !== 1) throw new PublicError('FORBIDDEN');
        await tx.execute('DELETE FROM mentor_availability WHERE mentor_user_id=?', [userId]);
        for (const slot of slots) await tx.execute(`INSERT INTO mentor_availability
          (id,mentor_user_id,weekday,start_time,end_time) VALUES (?,?,?,?,?)`,
        [randomUUID(), userId, slot.weekday, `${slot.start}:00`, `${slot.end}:00`]);
        return { timezone: 'America/Lima', slots };
      });
    },
    async publicAvailability(mentorId) {
      const [approved] = await database.execute(`SELECT 1 present FROM mentor_offers mo
        JOIN mentor_applications ma ON ma.user_id=mo.mentor_user_id AND ma.skill_id=mo.skill_id
        WHERE mo.mentor_user_id=? AND mo.status='ACTIVE' AND ma.status='APPROVED' LIMIT 1`, [mentorId]);
      if (approved.length !== 1) throw new PublicError('FORBIDDEN');
      const schedule = await readAvailability(database, mentorId);
      const [busy] = await database.execute(`SELECT starts_at,ends_at FROM mentoring_sessions
        WHERE mentor_user_id=? AND status IN ('UPCOMING','ACTIVE','AWAITING_VALIDATION')
        AND ends_at>UTC_TIMESTAMP(6) ORDER BY starts_at,id LIMIT 200`, [mentorId]);
      return { ...schedule, busy: busy.map(row => ({ startsAt: iso(row.starts_at), endsAt: iso(row.ends_at) })) };
    },
    createBooking(studentId, value) {
      return database.transaction(async tx => {
        const [offers] = await tx.execute(`SELECT mo.id,mo.mentor_user_id,mo.skill_id,mo.status,ma.status approval${operationsAvailable ? ',od.allows_30,od.allows_60,od.allows_90' : ''}
          FROM mentor_offers mo JOIN mentor_applications ma
          ON ma.user_id=mo.mentor_user_id AND ma.skill_id=mo.skill_id ${operationsAvailable ? 'LEFT JOIN mentor_offer_details od ON od.offer_id=mo.id' : ''} WHERE mo.id=?`, [value.offerId]);
        if (offers.length !== 1 || offers[0].status !== 'ACTIVE' || offers[0].approval !== 'APPROVED') {
          throw new PublicError('CONFLICT');
        }
        const mentorId = offers[0].mentor_user_id;
        if (operationsAvailable && offers[0].allows_30 !== null && !Boolean(offers[0][`allows_${value.durationMinutes}`])) {
          throw new PublicError('CONFLICT');
        }
        if (mentorId === studentId) throw new PublicError('CONFLICT');
        await lockParticipants(tx, studentId, mentorId);
        const [existing] = await tx.execute(`${select} WHERE ms.student_user_id=? AND ms.request_key=? FOR UPDATE`,
          [studentId, value.requestId]);
        if (existing.length) {
          const row = existing[0];
          if (row.offer_id !== value.offerId || new Date(row.starts_at).getTime() !== value.startsAt.getTime() ||
              Number(row.duration_minutes) !== value.durationMinutes) throw new PublicError('CONFLICT');
          return publicSession(row);
        }
        const [freshOffer] = await tx.execute(`SELECT mo.id FROM mentor_offers mo JOIN mentor_applications ma
          ON ma.user_id=mo.mentor_user_id AND ma.skill_id=mo.skill_id
          WHERE mo.id=? AND mo.mentor_user_id=? AND mo.status='ACTIVE' AND ma.status='APPROVED' FOR UPDATE`,
        [value.offerId, mentorId]);
        if (freshOffer.length !== 1) throw new PublicError('CONFLICT');
        if (contractVersioningAvailable) {
          const [acceptances] = await tx.execute(`SELECT user_id FROM user_legal_acceptances
            WHERE user_id IN (?,?) AND document_type='TERMS' AND document_version=?
            ORDER BY user_id FOR UPDATE`, [studentId, mentorId, legalPolicy.termsVersion]);
          if (new Set(acceptances.map(row => row.user_id)).size !== 2) {
            throw new PublicError('LEGAL_ACCEPTANCE_REQUIRED');
          }
        }
        const [[clock]] = await tx.execute('SELECT UTC_TIMESTAMP(6) now');
        if (value.startsAt <= new Date(clock.now)) throw new PublicError('CONFLICT');
        const [availability] = await tx.execute(`SELECT id FROM mentor_availability WHERE mentor_user_id=?
          AND weekday=? AND is_active=TRUE AND start_time<=? AND end_time>=? FOR UPDATE`,
        [mentorId, value.slot.weekday, value.slot.start, value.slot.end]);
        if (availability.length === 0) throw new PublicError('CONFLICT');
        const [overlaps] = await tx.execute(`SELECT id FROM mentoring_sessions
          WHERE status IN ('UPCOMING','ACTIVE','AWAITING_VALIDATION')
          AND (student_user_id IN (?,?) OR mentor_user_id IN (?,?))
          AND starts_at<? AND ends_at>? FOR UPDATE`,
        [studentId, mentorId, studentId, mentorId, value.endsAt, value.startsAt]);
        if (overlaps.length) throw new PublicError('CONFLICT');
        const [[wallet]] = await tx.execute('SELECT COALESCE(SUM(amount),0) balance FROM credit_transactions WHERE user_id=?',
          [studentId]);
        if (Number(wallet.balance) < value.creditCost) throw new PublicError('CONFLICT');
        if (contractVersioningAvailable) await tx.execute(`INSERT INTO mentoring_sessions
          (id,request_key,student_user_id,mentor_user_id,offer_id,starts_at,ends_at,duration_minutes,credit_cost,terms_version)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, [value.sessionId, value.requestId, studentId, mentorId, value.offerId,
          value.startsAt, value.endsAt, value.durationMinutes, value.creditCost, legalPolicy.termsVersion]);
        else await tx.execute(`INSERT INTO mentoring_sessions
          (id,request_key,student_user_id,mentor_user_id,offer_id,starts_at,ends_at,duration_minutes,credit_cost)
          VALUES (?,?,?,?,?,?,?,?,?)`, [value.sessionId, value.requestId, studentId, mentorId, value.offerId,
          value.startsAt, value.endsAt, value.durationMinutes, value.creditCost]);
        await tx.execute(`INSERT INTO credit_transactions
          (id,user_id,amount,reason,operation_reference) VALUES (?,?,-?,'SESSION_HOLD',?)`,
        [value.holdTransactionId, studentId, value.creditCost, `session:${value.sessionId}:hold`]);
        await tx.execute(`INSERT INTO session_credit_holds (session_id,hold_transaction_id)
          VALUES (?,?)`, [value.sessionId, value.holdTransactionId]);
        await addEvent(tx, value.eventId, value.sessionId, studentId, 'BOOKED', null, 'UPCOMING');
        return publicSession(await ownSession(tx, select, studentId, value.sessionId));
      });
    },
    async sessions(userId, page) {
      const values = [userId, userId];
      let filter = 'WHERE (ms.student_user_id=? OR ms.mentor_user_id=?)';
      if (page.status) { filter += ' AND ms.status=?'; values.push(page.status); }
      values.push(page.limit);
      const [rows] = await database.execute(`${select} ${filter} ORDER BY ms.starts_at DESC,ms.id DESC LIMIT ?`, values);
      return rows.map(publicSession);
    },
    async session(userId, sessionId) { return publicSession(await ownSession(database, select, userId, sessionId)); },
    setMeeting(userId, sessionId, meetingUrl) {
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        await ensureNoActiveIncident(tx, sessionId, operationsAvailable);
        if (row.mentor_user_id !== userId || row.status !== 'UPCOMING') throw new PublicError('CONFLICT');
        await tx.execute('UPDATE mentoring_sessions SET meeting_url=? WHERE id=?', [meetingUrl, sessionId]);
        return publicSession(await ownSession(tx, select, userId, sessionId));
      });
    },
    start(userId, sessionId, eventId) {
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        await ensureNoActiveIncident(tx, sessionId, operationsAvailable);
        if (row.mentor_user_id !== userId) throw new PublicError('FORBIDDEN');
        if (row.status === 'ACTIVE') return publicSession(row);
        if (row.status !== 'UPCOMING' || !row.meeting_url) throw new PublicError('CONFLICT');
        const [[clock]] = await tx.execute('SELECT UTC_TIMESTAMP(6) now');
        if (new Date(clock.now) < new Date(row.starts_at) || new Date(clock.now) >= new Date(row.ends_at)) {
          throw new PublicError('CONFLICT');
        }
        await tx.execute("UPDATE mentoring_sessions SET status='ACTIVE',started_at=UTC_TIMESTAMP(6) WHERE id=?", [sessionId]);
        await addEvent(tx, eventId, sessionId, userId, 'STARTED', 'UPCOMING', 'ACTIVE');
        return publicSession(await ownSession(tx, select, userId, sessionId));
      });
    },
    performed(userId, sessionId, eventId) {
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        await ensureNoActiveIncident(tx, sessionId, operationsAvailable);
        if (row.mentor_user_id !== userId) throw new PublicError('FORBIDDEN');
        if (row.status === 'AWAITING_VALIDATION') return publicSession(row);
        if (row.status !== 'ACTIVE') throw new PublicError('CONFLICT');
        const [[clock]] = await tx.execute('SELECT UTC_TIMESTAMP(6) now');
        if (new Date(clock.now) < new Date(row.ends_at)) throw new PublicError('CONFLICT');
        await tx.execute(`UPDATE mentoring_sessions SET status='AWAITING_VALIDATION',performed_at=UTC_TIMESTAMP(6)
          WHERE id=?`, [sessionId]);
        await addEvent(tx, eventId, sessionId, userId, 'PERFORMED', 'ACTIVE', 'AWAITING_VALIDATION');
        return publicSession(await ownSession(tx, select, userId, sessionId));
      });
    },
    validate(userId, sessionId, value) {
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        await ensureNoActiveIncident(tx, sessionId, operationsAvailable);
        if (row.student_user_id !== userId) throw new PublicError('FORBIDDEN');
        if (row.status === 'COMPLETED') return publicSession(row);
        if (row.status !== 'AWAITING_VALIDATION') throw new PublicError('CONFLICT');
        const [holds] = await tx.execute('SELECT status FROM session_credit_holds WHERE session_id=? FOR UPDATE', [sessionId]);
        if (holds.length !== 1 || holds[0].status !== 'HELD') throw new PublicError('CONFLICT');
        await tx.execute(`INSERT INTO credit_transactions
          (id,user_id,amount,reason,operation_reference) VALUES (?,?,?,'SESSION_EARNING',?)`,
        [value.earningTransactionId, row.mentor_user_id, row.credit_cost, `session:${sessionId}:earning`]);
        await tx.execute(`UPDATE session_credit_holds SET status='SETTLED',settlement_transaction_id=?,
          settled_at=UTC_TIMESTAMP(6) WHERE session_id=? AND status='HELD'`, [value.earningTransactionId, sessionId]);
        await tx.execute(`UPDATE mentoring_sessions SET status='COMPLETED',validated_at=UTC_TIMESTAMP(6)
          WHERE id=?`, [sessionId]);
        await addEvent(tx, value.eventId, sessionId, userId, 'VALIDATED', 'AWAITING_VALIDATION', 'COMPLETED');
        return publicSession(await ownSession(tx, select, userId, sessionId));
      });
    },
    cancel(userId, sessionId, value) {
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        if (row.status === 'CANCELLED') return publicSession(row);
        if (row.status !== 'UPCOMING') throw new PublicError('CONFLICT');
        const [[clock]] = await tx.execute(`SELECT UTC_TIMESTAMP(6) now,
          ? >= DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 12 HOUR) early`, [row.starts_at]);
        if (new Date(clock.now) >= new Date(row.starts_at)) throw new PublicError('CONFLICT');
        await ensureNoActiveIncident(tx, sessionId, operationsAvailable);
        const [holds] = await tx.execute(`SELECT status,refund_transaction_id,settlement_transaction_id FROM session_credit_holds
          WHERE session_id=? FOR UPDATE`, [sessionId]);
        if (holds.length !== 1 || holds[0].status !== 'HELD') throw new PublicError('CONFLICT');
        const mentorCancellation = row.mentor_user_id === userId;
        const outcome = cancellationOutcome({ termsVersion: row.terms_version ?? '1.1.0',
          mentorCancellation, early: Boolean(clock.early) });
        const refund = !operationsAvailable || outcome.refund;
        const classification = operationsAvailable ? outcome.classification : mentorCancellation ? 'MENTOR' : 'LEGACY';
        if (refund) {
          await tx.execute(`INSERT INTO credit_transactions
            (id,user_id,amount,reason,operation_reference) VALUES (?,?,?,'SESSION_REFUND',?)`,
          [value.refundTransactionId, row.student_user_id, row.credit_cost, `session:${sessionId}:refund`]);
          await tx.execute(`UPDATE session_credit_holds SET status='REFUNDED',refund_transaction_id=?,
            refunded_at=UTC_TIMESTAMP(6) WHERE session_id=? AND status='HELD'`,
          [value.refundTransactionId, sessionId]);
        } else {
          await tx.execute(`INSERT INTO credit_transactions
            (id,user_id,amount,reason,operation_reference) VALUES (?,?,?,'SESSION_EARNING',?)`,
          [value.settlementTransactionId, row.mentor_user_id, row.credit_cost, `session:${sessionId}:late-cancellation`]);
          await tx.execute(`UPDATE session_credit_holds SET status='SETTLED',settlement_transaction_id=?,
            settled_at=UTC_TIMESTAMP(6) WHERE session_id=? AND status='HELD'`,
          [value.settlementTransactionId, sessionId]);
        }
        await tx.execute(`UPDATE mentoring_sessions SET status='CANCELLED',cancelled_at=UTC_TIMESTAMP(6)
          WHERE id=? AND status='UPCOMING'`, [sessionId]);
        if (operationsAvailable) await tx.execute(`INSERT INTO session_cancellations
          (session_id,actor_user_id,actor_role,classification,held_amount,refunded_amount,settled_amount,
            refund_transaction_id,settlement_transaction_id,reason)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, [sessionId, userId, mentorCancellation ? 'MENTOR' : 'STUDENT',
          classification, row.credit_cost, refund ? row.credit_cost : 0, refund ? 0 : row.credit_cost,
          refund ? value.refundTransactionId : null, refund ? null : value.settlementTransactionId, value.reason]);
        await addEvent(tx, value.eventId, sessionId, userId, 'CANCELLED', 'UPCOMING', 'CANCELLED');
        return publicSession(await ownSession(tx, select, userId, sessionId));
      });
    },
    review(userId, sessionId, review, eventId) {
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        if (row.student_user_id !== userId || row.status !== 'COMPLETED') throw new PublicError('FORBIDDEN');
        const [existing] = await tx.execute('SELECT rating,comment FROM session_reviews WHERE session_id=? FOR UPDATE', [sessionId]);
        if (existing.length) {
          if (Number(existing[0].rating) !== review.rating || (existing[0].comment ?? null) !== review.comment) {
            throw new PublicError('CONFLICT');
          }
          return { sessionId, rating: review.rating, comment: review.comment };
        }
        await tx.execute(`INSERT INTO session_reviews
          (session_id,reviewer_user_id,mentor_user_id,rating,comment) VALUES (?,?,?,?,?)`,
        [sessionId, userId, row.mentor_user_id, review.rating, review.comment]);
        await addEvent(tx, eventId, sessionId, userId, 'REVIEWED', 'COMPLETED', 'COMPLETED');
        return { sessionId, rating: review.rating, comment: review.comment };
      });
    },
    async incidents(userId) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      const [rows] = await database.execute(`SELECT i.id,i.session_id,i.reporter_user_id,i.category,i.reason,
        i.status,i.previous_session_status,i.reviewed_at,i.resolution,i.resolution_reason,i.resolved_at,i.created_at
        FROM session_incidents i JOIN mentoring_sessions s ON s.id=i.session_id
        WHERE s.student_user_id=? OR s.mentor_user_id=? ORDER BY i.created_at DESC,i.id DESC LIMIT 100`,
      [userId, userId]);
      return rows.map(row => ({ id: row.id, sessionId: row.session_id, reporterId: row.reporter_user_id,
        category: row.category, reason: row.reason, status: row.status, previousSessionStatus: row.previous_session_status,
        reviewedAt: row.reviewed_at ? iso(row.reviewed_at) : null, resolution: row.resolution ?? null,
        resolutionReason: row.resolution_reason ?? null, resolvedAt: row.resolved_at ? iso(row.resolved_at) : null,
        createdAt: iso(row.created_at) }));
    },
    reportIncident(userId, sessionId, input, ids) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      return database.transaction(async tx => {
        const row = await transitionContext(tx, select, userId, sessionId);
        if (!['UPCOMING', 'ACTIVE', 'AWAITING_VALIDATION'].includes(row.status)) throw new PublicError('CONFLICT');
        const [hold] = await tx.execute('SELECT status FROM session_credit_holds WHERE session_id=? FOR UPDATE', [sessionId]);
        if (hold.length !== 1 || hold[0].status !== 'HELD') throw new PublicError('CONFLICT');
        const [active] = await tx.execute('SELECT id FROM session_incidents WHERE session_id=? AND active_marker=TRUE FOR UPDATE', [sessionId]);
        if (active.length) throw new PublicError('CONFLICT');
        await tx.execute(`INSERT INTO session_incidents
          (id,session_id,reporter_user_id,category,reason,previous_session_status) VALUES (?,?,?,?,?,?)`,
        [ids.incidentId, sessionId, userId, input.category, input.reason, row.status]);
        await tx.execute(`INSERT INTO session_incident_events
          (id,incident_id,actor_user_id,event_type,to_status,notes) VALUES (?,?,?,'REPORTED','OPEN',?)`,
        [ids.eventId, ids.incidentId, userId, input.reason]);
        return { id: ids.incidentId, sessionId, reporterId: userId, category: input.category,
          reason: input.reason, status: 'OPEN', previousSessionStatus: row.status };
      });
    },
    async credits(userId) {
      const [[summary]] = await database.execute(`SELECT COALESCE(SUM(ct.amount),0) available,
        COALESCE(SUM(CASE WHEN h.status='HELD' THEN -ct.amount ELSE 0 END),0) held
        FROM credit_transactions ct LEFT JOIN session_credit_holds h ON h.hold_transaction_id=ct.id
        WHERE ct.user_id=?`, [userId]);
      const available = Number(summary.available), held = Number(summary.held);
      return { total: available + held, held, available };
    },
  });
}

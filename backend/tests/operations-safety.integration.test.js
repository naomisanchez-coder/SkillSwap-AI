import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createDatabase } from '../src/config/db.js';
import { sessionPolicy } from '../src/config/session-security.js';
import { dummyPasswordHash } from '../src/modules/auth/password.service.js';
import { createSessionRepository } from '../src/modules/auth/session.repository.js';
import { createSessionProtection } from '../src/modules/auth/session-security.js';
import { createAdminRepository } from '../src/modules/admin/admin.repository.js';
import { createBookingRepository } from '../src/modules/student/booking.repository.js';
import { createMentorRepository } from '../src/modules/student/mentor.repository.js';

const requested = Object.keys(process.env).some(key => key.startsWith('DATABASE_TEST_'));

function operationIds() {
  return { refundTransactionId: randomUUID(), settlementTransactionId: randomUUID(),
    eventId: randomUUID(), reason: 'Operación sintética aislada.' };
}

test('real isolated 011 enforces cancellation boundaries, incidents, suspension and observations', {
  skip: requested ? false : '011 isolated operations integration pending', timeout: 90000,
}, async () => {
  assert.equal(process.env.DATABASE_TEST_DB, 'skillswap_ai_test_auth');
  assert.equal(process.env.DATABASE_TEST_USER, 'skillswap_test_app');
  const database = createDatabase({ host: '127.0.0.1', port: 3306, database: process.env.DATABASE_TEST_DB,
    user: process.env.DATABASE_TEST_USER, password: process.env.DATABASE_TEST_PASSWORD });
  const suffix = randomBytes(8).toString('hex');
  const ids = { student: randomUUID(), mentor: randomUUID(), admin: randomUUID(), career: randomUUID(),
    skill: randomUUID(), observedSkill: randomUUID(), application: randomUUID(), observedApplication: randomUUID(),
    offer: randomUUID(), availability: randomUUID(), grant: randomUUID(), privateFile: randomUUID() };
  const sessions = [];
  const booking = createBookingRepository(database, { levelsAvailable: true, operationsAvailable: true,
    contractVersioningAvailable: true, legalPolicy: { termsVersion: '1.2.0' } });
  const admin = createAdminRepository(database, { operationsAvailable: true });
  const mentor = createMentorRepository(database, { detailsAvailable: true, operationsAvailable: true });
  const protection = createSessionProtection(randomBytes(32).toString('hex'));
  const sessionRepository = createSessionRepository(database, sessionPolicy);
  let authSession;

  async function createHeldSession(secondsUntilStart, termsVersion = '1.2.0') {
    const sessionId = randomUUID(), holdId = randomUUID();
    const [[clock]] = await database.execute('SELECT UTC_TIMESTAMP(6) now');
    const startsAt = new Date(clock.now.getTime() + secondsUntilStart * 1000);
    const endsAt = new Date(startsAt.getTime() + 30 * 60 * 1000);
    await database.transaction(async tx => {
      await tx.execute(`INSERT INTO mentoring_sessions
        (id,request_key,student_user_id,mentor_user_id,offer_id,starts_at,ends_at,duration_minutes,credit_cost,terms_version)
        VALUES (?,?,?,?,?,?,?,?,5,?)`, [sessionId, randomUUID(), ids.student, ids.mentor, ids.offer,
        startsAt, endsAt, 30, termsVersion]);
      await tx.execute(`INSERT INTO credit_transactions
        (id,user_id,amount,reason,operation_reference) VALUES (?,?,-5,'SESSION_HOLD',?)`,
      [holdId, ids.student, `session:${sessionId}:hold`]);
      await tx.execute('INSERT INTO session_credit_holds (session_id,hold_transaction_id) VALUES (?,?)',
        [sessionId, holdId]);
    });
    sessions.push(sessionId);
    return sessionId;
  }

  async function incident(sessionId, resolution, review = false) {
    const report = await booking.reportIncident(ids.student, sessionId,
      { category: 'OTHER', reason: 'Incidencia sintética para comprobar la contabilidad.' },
      { incidentId: randomUUID(), eventId: randomUUID() });
    assert.equal((await booking.session(ids.student, sessionId)).operationalStatus, 'IN_REVIEW');
    if (review) await admin.reviewIncident(ids.admin, report.id, randomUUID());
    const result = await admin.resolveIncident(ids.admin, report.id, resolution,
      'Resolución administrativa sintética y auditada.', { transactionId: randomUUID(), eventId: randomUUID() });
    assert.equal(result.resolution, resolution);
    assert.match(result.resolvedAt, /^\d{4}-\d{2}-\d{2}T/);
    return { report, result };
  }

  try {
    const [[identity]] = await database.execute('SELECT CURRENT_USER() account,DATABASE() db');
    assert.deepEqual(identity, { account: 'skillswap_test_app@127.0.0.1', db: 'skillswap_ai_test_auth' });
    const [[migration]] = await database.execute(`SELECT checksum FROM schema_migrations
      WHERE version='011_operations_safety'`);
    assert.equal(String(migration.checksum).toLowerCase(),
      'eb5b78a5a53185168d4b2ecca5637b95490c1135f89542ef942f7a7f8a400c2b');
    const [[boundary]] = await database.execute(`SELECT
      TIMESTAMP('2030-01-01 12:00:01') >= DATE_ADD(TIMESTAMP('2030-01-01 00:00:00'), INTERVAL 12 HOUR) above,
      TIMESTAMP('2030-01-01 12:00:00') >= DATE_ADD(TIMESTAMP('2030-01-01 00:00:00'), INTERVAL 12 HOUR) exact,
      TIMESTAMP('2030-01-01 11:59:59') >= DATE_ADD(TIMESTAMP('2030-01-01 00:00:00'), INTERVAL 12 HOUR) below`);
    assert.deepEqual({ above: Number(boundary.above), exact: Number(boundary.exact), below: Number(boundary.below) },
      { above: 1, exact: 1, below: 0 });

    await database.transaction(async tx => {
      await tx.execute('INSERT INTO careers (id,code,name) VALUES (?,?,?)',
        [ids.career, `OPS_${suffix}`, `Operaciones ${suffix}`]);
      await tx.execute('INSERT INTO career_cycles (career_id,cycle) VALUES (?,4)', [ids.career]);
      for (const [skillId, code, name] of [[ids.skill, `ops-${suffix}`, 'Operaciones seguras'],
        [ids.observedSkill, `obs-${suffix}`, 'Observaciones seguras']]) {
        await tx.execute('INSERT INTO skill_catalog (id,code,name,category) VALUES (?,?,?,?)',
          [skillId, code, `${name} ${suffix}`, 'Prueba aislada']);
      }
      for (const [id, firstName, role] of [[ids.student, 'Estudiante', 'STUDENT'],
        [ids.mentor, 'Mentor', 'STUDENT'], [ids.admin, 'Administración', 'ADMIN']]) {
        await tx.execute(`INSERT INTO users (id,first_name,last_name,email,password_hash,role,status,email_verified_at,
          terms_accepted_at,terms_version,privacy_version) VALUES (?,?,?,?,?,?,'ACTIVE',UTC_TIMESTAMP(6),
          UTC_TIMESTAMP(6),'integration','integration')`,
        [id, firstName, `Aislado ${suffix}`,
          `${role === 'ADMIN' ? 'admin' : firstName.toLowerCase()}.${suffix}@${role === 'STUDENT' ? 'tecsup.edu.pe' : 'example.test'}`,
          dummyPasswordHash, role]);
        if (role === 'STUDENT') await tx.execute(`INSERT INTO student_profiles
          (user_id,career_id,cycle,onboarding_complete) VALUES (?,?,4,TRUE)`, [id, ids.career]);
      }
      await tx.execute(`INSERT INTO mentor_applications
        (id,user_id,skill_id,status,decided_at,decided_by,decision_notes)
        VALUES (?,?,?,'APPROVED',UTC_TIMESTAMP(6),?,'Aprobación sintética')`,
      [ids.application, ids.mentor, ids.skill, ids.admin]);
      await tx.execute('INSERT INTO mentor_applications (id,user_id,skill_id) VALUES (?,?,?)',
        [ids.observedApplication, ids.mentor, ids.observedSkill]);
      await tx.execute(`INSERT INTO private_files
        (id,owner_user_id,purpose,storage_key,media_type,size_bytes,sha256)
        VALUES (?,?,'MENTOR_CERTIFICATE',?,'application/pdf',4,UNHEX(?))`,
      [ids.privateFile, ids.mentor, 'a'.repeat(64), 'b'.repeat(64)]);
      await tx.execute(`INSERT INTO mentor_application_documents
        (application_id,document_type,file_id) VALUES (?,'CERTIFICATE',?)`,
      [ids.observedApplication, ids.privateFile]);
      await tx.execute(`INSERT INTO mentor_offers (id,mentor_user_id,skill_id,status)
        VALUES (?,?,?,'ACTIVE')`, [ids.offer, ids.mentor, ids.skill]);
      await tx.execute(`INSERT INTO mentor_offer_details
        (offer_id,topic,description,allows_30,allows_60,allows_90) VALUES (?,?,?,TRUE,FALSE,TRUE)`,
      [ids.offer, 'Tema persistente', 'Descripción persistente de la oferta.']);
      await tx.execute(`INSERT INTO mentor_availability
        (id,mentor_user_id,weekday,start_time,end_time) VALUES (?,?,1,'08:00:00','18:00:00')`,
      [ids.availability, ids.mentor]);
      await tx.execute(`INSERT INTO credit_transactions
        (id,user_id,amount,reason,operation_reference) VALUES (?,?,100,'INTEGRATION_FIXTURE',?)`,
      [ids.grant, ids.student, `operations:${suffix}:grant`]);
    });

    authSession = protection.issue();
    await sessionRepository.create({ ...authSession, userId: ids.mentor, remember: false });
    await booking.setOffer(ids.mentor, ids.skill, { active: true, details: {
      topic: 'Programación aplicada', description: 'Oferta persistida para una prueba aislada.',
      durations: [30, 90],
    } }, randomUUID());
    const persistedOffer = (await booking.offers(ids.mentor)).find(item => item.id === ids.offer);
    assert.deepEqual(persistedOffer.details, { topic: 'Programación aplicada',
      description: 'Oferta persistida para una prueba aislada.', durations: [30, 90] });
    assert.deepEqual((await booking.mentorDashboard(ids.mentor)).offers[0].details, persistedOffer.details);
    const early = await createHeldSession(12 * 3600 + 1);
    const late = await createHeldSession(12 * 3600 - 1);
    const legacy = await createHeldSession(12 * 3600 - 1, '1.1.0');
    const mentorCancelled = await createHeldSession(20 * 3600);
    const concurrent = await createHeldSession(24 * 3600);
    const incidentRefund = await createHeldSession(30 * 3600);
    const incidentRelease = await createHeldSession(31 * 3600);
    const incidentNoAdjustment = await createHeldSession(32 * 3600);

    assert.equal((await booking.cancel(ids.student, early, operationIds())).cancellation.classification, 'early');
    const lateResult = await booking.cancel(ids.student, late, operationIds());
    assert.deepEqual({ classification: lateResult.cancellation.classification,
      result: lateResult.cancellation.result, refunded: lateResult.cancellation.refundedAmount,
      settled: lateResult.cancellation.settledAmount },
    { classification: 'late', result: 'SETTLED', refunded: 0, settled: 5 });
    const legacyResult = await booking.cancel(ids.student, legacy, operationIds());
    assert.deepEqual({ termsVersion: legacyResult.termsVersion,
      classification: legacyResult.cancellation.classification, result: legacyResult.cancellation.result,
      refunded: legacyResult.cancellation.refundedAmount, settled: legacyResult.cancellation.settledAmount },
    { termsVersion: '1.1.0', classification: 'legacy', result: 'REFUNDED', refunded: 5, settled: 0 });
    assert.equal((await booking.cancel(ids.mentor, mentorCancelled, operationIds())).cancellation.classification, 'mentor');
    const concurrentResults = await Promise.all([
      booking.cancel(ids.student, concurrent, operationIds()),
      booking.cancel(ids.student, concurrent, operationIds()),
    ]);
    assert.ok(concurrentResults.every(item => item.status === 'CANCELLED' && item.cancellation.refundedAmount === 5));

    assert.equal((await incident(incidentRefund, 'REFUND', true)).result.refundedAmount, 5);
    assert.equal((await incident(incidentRelease, 'RELEASE')).result.settledAmount, 5);
    const noAdjustment = await incident(incidentNoAdjustment, 'NO_ADJUSTMENT');
    assert.deepEqual({ refunded: noAdjustment.result.refundedAmount, settled: noAdjustment.result.settledAmount },
      { refunded: 0, settled: 0 });
    const [[heldAfterNoAdjustment]] = await database.execute(
      'SELECT status FROM session_credit_holds WHERE session_id=?', [incidentNoAdjustment]);
    assert.equal(heldAfterNoAdjustment.status, 'HELD');
    assert.equal((await booking.cancel(ids.student, incidentNoAdjustment, operationIds())).cancellation.refundedAmount, 5);

    const observed = await admin.decide(ids.admin, ids.observedApplication, 'OBSERVATION',
      'Completa la evidencia antes de reenviar.', randomUUID());
    assert.equal(observed.status, 'OBSERVATION');
    assert.equal((await mentor.applications(ids.mentor)).find(item => item.id === ids.observedApplication).status,
      'OBSERVATION');
    const resubmissions = await Promise.allSettled([
      mentor.resubmit(ids.mentor, ids.observedApplication, randomUUID()),
      mentor.resubmit(ids.mentor, ids.observedApplication, randomUUID()),
    ]);
    assert.deepEqual(resubmissions.map(item => item.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(resubmissions.find(item => item.status === 'rejected').reason.code, 'CONFLICT');

    const suspended = await admin.changeUserStatus(ids.admin, ids.mentor, 'SUSPENDED',
      'Suspensión sintética para comprobar seguridad.', randomUUID());
    assert.equal(suspended.status, 'SUSPENDED');
    assert.equal(await sessionRepository.resolve(authSession.idHash), null);
    const [[disabledMentorData]] = await database.execute(`SELECT
      (SELECT status FROM mentor_offers WHERE id=?) offer_status,
      (SELECT is_active FROM mentor_availability WHERE id=?) availability_active`,
    [ids.offer, ids.availability]);
    assert.deepEqual({ offer: disabledMentorData.offer_status, availability: Number(disabledMentorData.availability_active) },
      { offer: 'PAUSED', availability: 0 });
    await admin.changeUserStatus(ids.admin, ids.mentor, 'ACTIVE',
      'Reactivación sintética sin reactivar oferta.', randomUUID());
    const [[afterReactivation]] = await database.execute(`SELECT
      (SELECT status FROM mentor_offers WHERE id=?) offer_status,
      (SELECT is_active FROM mentor_availability WHERE id=?) availability_active`,
    [ids.offer, ids.availability]);
    assert.deepEqual({ offer: afterReactivation.offer_status, availability: Number(afterReactivation.availability_active) },
      { offer: 'PAUSED', availability: 0 });

    const [[accounting]] = await database.execute(`SELECT
      (SELECT COUNT(*) FROM session_credit_holds WHERE session_id IN (${sessions.map(() => '?').join(',')}) AND status='REFUNDED') refunded,
      (SELECT COUNT(*) FROM session_credit_holds WHERE session_id IN (${sessions.map(() => '?').join(',')}) AND status='SETTLED') settled,
      (SELECT COALESCE(SUM(amount),0) FROM credit_transactions WHERE user_id=?) student_balance,
      (SELECT COALESCE(SUM(amount),0) FROM credit_transactions WHERE user_id=?) mentor_earned`,
    [...sessions, ...sessions, ids.student, ids.mentor]);
    assert.deepEqual({ refunded: Number(accounting.refunded), settled: Number(accounting.settled),
      studentBalance: Number(accounting.student_balance), mentorEarned: Number(accounting.mentor_earned) },
    { refunded: 6, settled: 2, studentBalance: 90, mentorEarned: 10 });
    assert.equal((await admin.audit({ scope: 'ACCOUNT', actorId: ids.admin, limit: 20, offset: 0 })).length, 2);
    assert.equal((await admin.audit({ scope: 'INCIDENT', actorId: null, limit: 20, offset: 0 })).length, 7);
  } finally {
    try {
      await database.transaction(async tx => {
        await tx.execute(`DELETE FROM session_incident_events WHERE incident_id IN
          (SELECT id FROM session_incidents WHERE session_id IN (${sessions.map(() => '?').join(',') || "''"}))`, sessions);
        await tx.execute(`DELETE FROM session_incidents WHERE session_id IN (${sessions.map(() => '?').join(',') || "''"})`, sessions);
        await tx.execute(`DELETE FROM session_cancellations WHERE session_id IN (${sessions.map(() => '?').join(',') || "''"})`, sessions);
        await tx.execute('DELETE FROM account_status_events WHERE user_id=?', [ids.mentor]);
        await tx.execute('DELETE FROM mentor_application_observations WHERE application_id=?', [ids.observedApplication]);
        await tx.execute('DELETE FROM auth_sessions WHERE user_id=?', [ids.mentor]);
        await tx.execute(`DELETE FROM mentoring_session_events WHERE session_id IN (${sessions.map(() => '?').join(',') || "''"})`, sessions);
        await tx.execute(`DELETE FROM session_credit_holds WHERE session_id IN (${sessions.map(() => '?').join(',') || "''"})`, sessions);
        await tx.execute(`DELETE FROM mentoring_sessions WHERE id IN (${sessions.map(() => '?').join(',') || "''"})`, sessions);
        await tx.execute('DELETE FROM credit_transactions WHERE user_id IN (?,?)', [ids.student, ids.mentor]);
        await tx.execute('DELETE FROM mentor_offer_details WHERE offer_id=?', [ids.offer]);
        await tx.execute('DELETE FROM mentor_availability WHERE mentor_user_id=?', [ids.mentor]);
        await tx.execute('DELETE FROM mentor_offers WHERE mentor_user_id=?', [ids.mentor]);
        await tx.execute('DELETE FROM mentor_application_documents WHERE application_id=?', [ids.observedApplication]);
        await tx.execute('DELETE FROM mentor_application_events WHERE application_id IN (?,?)',
          [ids.application, ids.observedApplication]);
        await tx.execute('DELETE FROM mentor_application_details WHERE application_id IN (?,?)',
          [ids.application, ids.observedApplication]);
        await tx.execute('DELETE FROM mentor_applications WHERE user_id=?', [ids.mentor]);
        await tx.execute('DELETE FROM private_files WHERE owner_user_id=?', [ids.mentor]);
        await tx.execute('DELETE FROM student_profiles WHERE user_id IN (?,?)', [ids.student, ids.mentor]);
        await tx.execute('DELETE FROM users WHERE id IN (?,?,?)', [ids.student, ids.mentor, ids.admin]);
        await tx.execute('DELETE FROM skill_catalog WHERE id IN (?,?)', [ids.skill, ids.observedSkill]);
        await tx.execute('DELETE FROM career_cycles WHERE career_id=?', [ids.career]);
        await tx.execute('DELETE FROM careers WHERE id=?', [ids.career]);
      });
    } finally { await database.close(); }
  }
});

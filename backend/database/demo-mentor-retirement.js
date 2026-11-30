const expectedTargets = [
  { id: '68638fa4-0906-4b3a-a01e-594ac37c6475', firstName: 'Diego', lastName: 'Ramírez Torres',
    career: 'software', cycle: 4, skill: 'demo-python-programming' },
  { id: '94843c4b-b28d-43c2-b0ec-4081374d672c', firstName: 'Valeria', lastName: 'Mendoza Flores',
    career: 'diseno-industrial', cycle: 4, skill: 'demo-interface-design' },
  { id: '9f447b3a-ba66-473a-b19f-0f0d15af47e2', firstName: 'Andrés', lastName: 'Castillo Vega',
    career: 'software', cycle: 5, skill: 'demo-web-development' },
].sort((a, b) => a.id.localeCompare(b.id));

export const demoMentorRetirementTargets = Object.freeze(expectedTargets.map(Object.freeze));

function ensure(condition, code) {
  if (!condition) throw Object.assign(new Error('Demo mentor retirement safety check failed'), { code });
}

function exactTargetRows(rows, project) {
  ensure(rows.length === demoMentorRetirementTargets.length, 'DEMO_RETIRE_TARGET_MISMATCH');
  return demoMentorRetirementTargets.every((target, index) => project(rows[index], target));
}

export function demoRetirementConfiguration(env) {
  ensure(env.DB_HOST === '127.0.0.1' && env.DB_PORT === '3306' && env.DB_NAME === 'skillswap_ai_demo' &&
    env.DB_USER === 'skillswap_demo_app' && typeof env.DB_PASSWORD === 'string' && env.DB_PASSWORD.length > 0,
  'DEMO_RETIRE_CONFIGURATION_INVALID');
  return Object.freeze({ host: env.DB_HOST, port: 3306, database: env.DB_NAME,
    user: env.DB_USER, password: env.DB_PASSWORD, timezone: 'Z', dateStrings: true });
}

export async function retireDemoMentors(connection) {
  const ids = demoMentorRetirementTargets.map(target => target.id);
  const placeholders = ids.map(() => '?').join(',');
  const [[identity]] = await connection.query('SELECT DATABASE() db,CURRENT_USER() account');
  ensure(identity.db === 'skillswap_ai_demo' && identity.account === 'skillswap_demo_app@127.0.0.1',
    'DEMO_RETIRE_IDENTITY_INVALID');

  await connection.beginTransaction();
  try {
    const [users] = await connection.execute(`SELECT u.id,u.first_name,u.last_name,u.role,u.status,
      u.email_verified_at,c.code career,p.cycle FROM users u JOIN student_profiles p ON p.user_id=u.id
      JOIN careers c ON c.id=p.career_id WHERE u.id IN (${placeholders}) ORDER BY u.id FOR UPDATE`, ids);
    ensure(exactTargetRows(users, (row, target) => row.id === target.id && row.first_name === target.firstName &&
      row.last_name === target.lastName && row.role === 'STUDENT' && row.status === 'ACTIVE' &&
      row.email_verified_at && row.career === target.career && Number(row.cycle) === target.cycle),
    'DEMO_RETIRE_TARGET_MISMATCH');

    const [applications] = await connection.execute(`SELECT ma.user_id,ma.status,s.code skill
      FROM mentor_applications ma JOIN skill_catalog s ON s.id=ma.skill_id
      WHERE ma.user_id IN (${placeholders}) ORDER BY ma.user_id FOR UPDATE`, ids);
    ensure(exactTargetRows(applications, (row, target) => row.user_id === target.id &&
      row.status === 'APPROVED' && row.skill === target.skill), 'DEMO_RETIRE_APPLICATION_MISMATCH');

    const [offers] = await connection.execute(`SELECT mo.id,mo.mentor_user_id,mo.status,s.code skill
      FROM mentor_offers mo JOIN skill_catalog s ON s.id=mo.skill_id
      WHERE mo.mentor_user_id IN (${placeholders}) ORDER BY mo.mentor_user_id FOR UPDATE`, ids);
    ensure(exactTargetRows(offers, (row, target) => row.mentor_user_id === target.id &&
      ['ACTIVE', 'PAUSED'].includes(row.status) && row.skill === target.skill), 'DEMO_RETIRE_OFFER_MISMATCH');

    const [availability] = await connection.execute(`SELECT id,mentor_user_id,is_active FROM mentor_availability
      WHERE mentor_user_id IN (${placeholders}) ORDER BY mentor_user_id,id FOR UPDATE`, ids);
    ensure(exactTargetRows(availability, (row, target) => row.mentor_user_id === target.id &&
      [0, 1].includes(Number(row.is_active))), 'DEMO_RETIRE_AVAILABILITY_MISMATCH');

    const [activeSessions] = await connection.execute(`SELECT id FROM mentoring_sessions
      WHERE mentor_user_id IN (${placeholders}) AND status IN ('UPCOMING','ACTIVE','AWAITING_VALIDATION')
      FOR UPDATE`, ids);
    ensure(activeSessions.length === 0, 'DEMO_RETIRE_ACTIVE_SESSIONS');

    const [sessionSummary] = await connection.execute(`SELECT status,COUNT(*) count FROM mentoring_sessions
      WHERE mentor_user_id IN (${placeholders}) GROUP BY status ORDER BY status`, ids);
    const [[creditSummary]] = await connection.execute(`SELECT COUNT(*) count,COALESCE(SUM(amount),0) net
      FROM credit_transactions WHERE user_id IN (${placeholders})`, ids);
    const [[fileSummary]] = await connection.execute(`SELECT COUNT(*) count FROM private_files
      WHERE owner_user_id IN (${placeholders})`, ids);

    const [offerUpdate] = await connection.execute(`UPDATE mentor_offers SET status='PAUSED'
      WHERE mentor_user_id IN (${placeholders}) AND status='ACTIVE'`, ids);
    const [availabilityUpdate] = await connection.execute(`UPDATE mentor_availability SET is_active=FALSE
      WHERE mentor_user_id IN (${placeholders}) AND is_active=TRUE`, ids);

    const [retiredOffers] = await connection.execute(`SELECT mentor_user_id,status FROM mentor_offers
      WHERE mentor_user_id IN (${placeholders}) ORDER BY mentor_user_id`, ids);
    const [retiredAvailability] = await connection.execute(`SELECT mentor_user_id,is_active FROM mentor_availability
      WHERE mentor_user_id IN (${placeholders}) ORDER BY mentor_user_id,id`, ids);
    ensure(retiredOffers.length === 3 && retiredOffers.every(row => row.status === 'PAUSED') &&
      retiredAvailability.length === 3 && retiredAvailability.every(row => Number(row.is_active) === 0),
    'DEMO_RETIRE_POSTCHECK_FAILED');
    const [[clock]] = await connection.query('SELECT UTC_TIMESTAMP(6) completedAt');
    await connection.commit();
    return Object.freeze({ targets: ids.length, offersChanged: Number(offerUpdate.affectedRows),
      availabilityChanged: Number(availabilityUpdate.affectedRows), historicalSessions: sessionSummary,
      protectedCreditRows: Number(creditSummary.count), protectedCreditNet: Number(creditSummary.net),
      protectedFiles: Number(fileSummary.count), completedAt: clock.completedAt });
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}

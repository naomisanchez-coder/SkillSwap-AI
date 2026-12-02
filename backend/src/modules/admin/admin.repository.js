import { PublicError } from '../../errors/PublicError.js';

function timestamp(value) {
  if (value instanceof Date) return value.toISOString();
  return `${String(value).replace(' ', 'T')}Z`;
}

function application(row) {
  return { id: row.id, applicant: { id: row.user_id, firstName: row.first_name, lastName: row.last_name,
    career: row.career, cycle: Number(row.cycle) }, skill: { id: row.skill_id, code: row.code, name: row.skill_name },
  status: row.observation_open ? 'OBSERVATION' : row.status, submittedAt: timestamp(row.submitted_at), documents: {
    certificate: Boolean(row.has_certificate), portfolio: Boolean(row.has_portfolio),
  }, portfolioUrlAvailable: Boolean(row.portfolio_url), declaredLevel: row.declared_level ?? null,
  experience: row.experience ?? null, topics: row.topics ?? null,
  decidedAt: row.decided_at ? timestamp(row.decided_at) : null,
  decision: row.observation_open ? { administratorId: row.observation_admin, reason: row.observation_reason } :
    row.decided_by ? { administratorId: row.decided_by, reason: row.decision_notes ?? null } : null };
}

export function createAdminRepository(database, { operationsAvailable = false } = {}) {
  return Object.freeze({
    async dashboard() {
      const [[users]] = await database.execute(`SELECT
        SUM(role='STUDENT') students,SUM(role='ADMIN') administrators,
        SUM(role='STUDENT' AND status='ACTIVE' AND email_verified_at IS NOT NULL) active_students
        FROM users`, []);
      const [applications] = await database.execute(`SELECT status,COUNT(*) count FROM mentor_applications
        GROUP BY status ORDER BY status`, []);
      const [[mentors]] = await database.execute(`SELECT COUNT(DISTINCT ma.user_id) enabled
        FROM mentor_applications ma JOIN users u ON u.id=ma.user_id
        WHERE ma.status='APPROVED' AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL`, []);
      const [[catalog]] = await database.execute(`SELECT
        (SELECT COUNT(*) FROM skill_catalog WHERE is_active=TRUE) active_skills,
        (SELECT COUNT(*) FROM mentor_offers WHERE status='ACTIVE') active_offers,
        (SELECT COUNT(*) FROM mentor_offers WHERE status='PAUSED') paused_offers`, []);
      const [sessions] = await database.execute(`SELECT status,COUNT(*) count FROM mentoring_sessions
        GROUP BY status ORDER BY status`, []);
      const [[credits]] = await database.execute(`SELECT COUNT(*) movements,
        COALESCE(SUM(CASE WHEN reason='INITIAL_EMAIL_VERIFICATION' THEN amount ELSE 0 END),0) initial_grants,
        COALESCE(SUM(CASE WHEN reason='HISTORICAL_INITIAL_CREDIT_COMPLEMENT' THEN amount ELSE 0 END),0) historical_complements,
        COALESCE(SUM(CASE WHEN reason='SESSION_EARNING' THEN amount ELSE 0 END),0) mentor_earnings,
        COALESCE(SUM(CASE WHEN reason='SESSION_REFUND' THEN amount ELSE 0 END),0) refunds
        FROM credit_transactions`, []);
      const byStatus = (rows, states) => ({ ...Object.fromEntries(states.map(state => [state.toLowerCase(), 0])),
        ...Object.fromEntries(rows.map(row => [row.status.toLowerCase(), Number(row.count)])) });
      const [[incidentCounts]] = operationsAvailable ? await database.execute(`SELECT
        SUM(status='OPEN') open_count,SUM(status='IN_REVIEW') review_count,
        SUM(status IN ('RESOLVED','CLOSED')) closed_count FROM session_incidents`, []) : [[{}]];
      return { users: { students: Number(users.students), activeStudents: Number(users.active_students),
        administrators: Number(users.administrators), enabledMentors: Number(mentors.enabled) },
      mentorApplications: byStatus(applications, ['PENDING', 'APPROVED', 'REJECTED']), catalog: { activeSkills: Number(catalog.active_skills),
        activeOffers: Number(catalog.active_offers), pausedOffers: Number(catalog.paused_offers) },
      sessions: byStatus(sessions, ['UPCOMING', 'ACTIVE', 'AWAITING_VALIDATION', 'COMPLETED', 'CANCELLED']), credits: { movements: Number(credits.movements),
        initialGrants: Number(credits.initial_grants), historicalComplements: Number(credits.historical_complements),
        mentorEarnings: Number(credits.mentor_earnings),
        refunds: Number(credits.refunds) }, incidents: operationsAvailable ? { available: true,
          open: Number(incidentCounts.open_count ?? 0), inReview: Number(incidentCounts.review_count ?? 0),
          closed: Number(incidentCounts.closed_count ?? 0) } : { available: false } };
    },
    async applications(filters) {
      if (filters.status === 'OBSERVATION' && !operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      const where = [], values = [];
      if (filters.status === 'OBSERVATION') where.push(`EXISTS(SELECT 1 FROM mentor_application_observations ox
        WHERE ox.application_id=ma.id AND ox.status='OPEN')`);
      else if (filters.status) {
        where.push('ma.status=?'); values.push(filters.status);
        if (filters.status === 'PENDING' && operationsAvailable) where.push(`NOT EXISTS(SELECT 1 FROM mentor_application_observations ox
          WHERE ox.application_id=ma.id AND ox.status='OPEN')`);
      }
      if (filters.skillId) { where.push('ma.skill_id=?'); values.push(filters.skillId); }
      if (filters.search) { where.push('(u.first_name LIKE ? OR u.last_name LIKE ? OR s.name LIKE ?)');
        const pattern = `%${filters.search.replace(/[\\%_]/g, '\\$&')}%`; values.push(pattern, pattern, pattern); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT ma.id,ma.user_id,ma.skill_id,ma.status,ma.submitted_at,
        ma.portfolio_url,ma.decided_at,ma.decided_by,ma.decision_notes,u.first_name,u.last_name,c.name career,p.cycle,
        s.code,s.name skill_name,md.declared_level,md.experience,md.topics,
        ${operationsAvailable ? `EXISTS(SELECT 1 FROM mentor_application_observations ox WHERE ox.application_id=ma.id AND ox.status='OPEN') observation_open,
        (SELECT ox.reason FROM mentor_application_observations ox WHERE ox.application_id=ma.id AND ox.status='OPEN' ORDER BY ox.created_at DESC LIMIT 1) observation_reason,
        (SELECT ox.administrator_user_id FROM mentor_application_observations ox WHERE ox.application_id=ma.id AND ox.status='OPEN' ORDER BY ox.created_at DESC LIMIT 1) observation_admin,` : 'FALSE observation_open,NULL observation_reason,NULL observation_admin,'}
        EXISTS (SELECT 1 FROM mentor_application_documents d WHERE d.application_id=ma.id
          AND d.document_type='CERTIFICATE') has_certificate,
        EXISTS (SELECT 1 FROM mentor_application_documents d WHERE d.application_id=ma.id
          AND d.document_type='PORTFOLIO') has_portfolio
        FROM mentor_applications ma JOIN users u ON u.id=ma.user_id
        JOIN student_profiles p ON p.user_id=ma.user_id JOIN careers c ON c.id=p.career_id
        JOIN skill_catalog s ON s.id=ma.skill_id LEFT JOIN mentor_application_details md ON md.application_id=ma.id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ma.submitted_at DESC,ma.id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(application);
    },
    async application(applicationId) {
      const [found] = await database.execute(`SELECT ma.id,ma.user_id,ma.skill_id,ma.status,ma.submitted_at,
          ma.portfolio_url,ma.decided_at,ma.decided_by,ma.decision_notes,u.first_name,u.last_name,c.name career,p.cycle,
          s.code,s.name skill_name,md.declared_level,md.experience,md.topics,
          ${operationsAvailable ? `EXISTS(SELECT 1 FROM mentor_application_observations ox WHERE ox.application_id=ma.id AND ox.status='OPEN') observation_open,
          (SELECT ox.reason FROM mentor_application_observations ox WHERE ox.application_id=ma.id AND ox.status='OPEN' ORDER BY ox.created_at DESC LIMIT 1) observation_reason,
          (SELECT ox.administrator_user_id FROM mentor_application_observations ox WHERE ox.application_id=ma.id AND ox.status='OPEN' ORDER BY ox.created_at DESC LIMIT 1) observation_admin,` : 'FALSE observation_open,NULL observation_reason,NULL observation_admin,'}
          EXISTS (SELECT 1 FROM mentor_application_documents d WHERE d.application_id=ma.id AND d.document_type='CERTIFICATE') has_certificate,
          EXISTS (SELECT 1 FROM mentor_application_documents d WHERE d.application_id=ma.id AND d.document_type='PORTFOLIO') has_portfolio
          FROM mentor_applications ma JOIN users u ON u.id=ma.user_id JOIN student_profiles p ON p.user_id=ma.user_id
          JOIN careers c ON c.id=p.career_id JOIN skill_catalog s ON s.id=ma.skill_id
          LEFT JOIN mentor_application_details md ON md.application_id=ma.id WHERE ma.id=?`, [applicationId]);
      if (found.length !== 1) throw new PublicError('FORBIDDEN');
      return application(found[0]);
    },
    async applicationEvents(applicationId, limit) {
      const [exists] = await database.execute('SELECT id FROM mentor_applications WHERE id=?', [applicationId]);
      if (exists.length !== 1) throw new PublicError('FORBIDDEN');
      const [rows] = await database.execute(`SELECT id,actor_user_id,event_type,from_status,to_status,notes,created_at
        FROM mentor_application_events WHERE application_id=? ORDER BY created_at DESC,id DESC LIMIT ?`, [applicationId, limit]);
      return rows.map(row => ({ id: row.id, actorId: row.actor_user_id, type: row.event_type,
        fromStatus: row.from_status ?? null, toStatus: row.to_status ?? null, reason: row.notes ?? null,
        occurredAt: timestamp(row.created_at) }));
    },
    async document(applicationId, type) {
      const [rows] = await database.execute(`SELECT pf.storage_key,pf.media_type,pf.size_bytes,pf.sha256
        FROM mentor_application_documents d JOIN private_files pf ON pf.id=d.file_id AND pf.status='READY'
        JOIN mentor_applications ma ON ma.id=d.application_id
        WHERE d.application_id=? AND d.document_type=? LIMIT 1`, [applicationId, type]);
      if (rows.length !== 1) throw new PublicError('FORBIDDEN');
      return rows[0];
    },
    decide(adminId, applicationId, decision, reason, eventId) {
      return database.transaction(async tx => {
        const [rows] = await tx.execute(`SELECT ma.id,ma.user_id,ma.skill_id,ma.status,
          EXISTS (SELECT 1 FROM mentor_application_documents d JOIN private_files pf
            ON pf.id=d.file_id AND pf.status='READY'
            WHERE d.application_id=ma.id AND d.document_type='CERTIFICATE') has_certificate
          FROM mentor_applications ma WHERE ma.id=? FOR UPDATE`, [applicationId]);
        if (rows.length !== 1) throw new PublicError('FORBIDDEN');
        const current = rows[0];
        if (current.user_id === adminId) throw new PublicError('FORBIDDEN');
        if (current.status !== 'PENDING' || (decision === 'APPROVED' && !current.has_certificate)) {
          throw new PublicError('CONFLICT');
        }
        if (operationsAvailable) {
          const [open] = await tx.execute(`SELECT id FROM mentor_application_observations
            WHERE application_id=? AND status='OPEN' FOR UPDATE`, [applicationId]);
          if (open.length) throw new PublicError('CONFLICT');
          if (decision === 'OBSERVATION') {
            await tx.execute(`INSERT INTO mentor_application_observations
              (id,application_id,administrator_user_id,reason) VALUES (?,?,?,?)`,
            [eventId, applicationId, adminId, reason]);
            return { id: applicationId, applicantId: current.user_id, skillId: current.skill_id,
              status: 'OBSERVATION', decidedBy: adminId, reason };
          }
        } else if (decision === 'OBSERVATION') throw new PublicError('SERVICE_UNAVAILABLE');
        await tx.execute(`UPDATE mentor_applications SET status=?,decided_at=UTC_TIMESTAMP(6),decided_by=?,
          decision_notes=? WHERE id=? AND status='PENDING'`, [decision, adminId, reason, applicationId]);
        await tx.execute(`INSERT INTO mentor_application_events
          (id,application_id,actor_user_id,event_type,from_status,to_status,notes)
          VALUES (?,?,?,?,'PENDING',?,?)`, [eventId, applicationId, adminId, decision, decision, reason]);
        return { id: applicationId, applicantId: current.user_id, skillId: current.skill_id,
          status: decision, decidedBy: adminId, reason };
      });
    },
    assignLevel(adminId, offerId, levelCode) {
      return database.transaction(async tx => {
        const [offers] = await tx.execute(`SELECT mo.id,mo.mentor_user_id,mo.skill_id,ma.status approval
          FROM mentor_offers mo JOIN mentor_applications ma
            ON ma.user_id=mo.mentor_user_id AND ma.skill_id=mo.skill_id
          WHERE mo.id=? FOR UPDATE`, [offerId]);
        if (offers.length !== 1 || offers[0].approval !== 'APPROVED' || offers[0].mentor_user_id === adminId) {
          throw new PublicError('FORBIDDEN');
        }
        const [levels] = await tx.execute('SELECT code,name,rank_value FROM skill_level_catalog WHERE code=? AND is_active=TRUE FOR SHARE',
          [levelCode]);
        if (levels.length !== 1) throw new PublicError('VALIDATION_ERROR', { levelCode: 'Selecciona un nivel activo.' });
        const [existing] = await tx.execute('SELECT level_code,assigned_by,assigned_at FROM mentor_skill_levels WHERE offer_id=? FOR UPDATE',
          [offerId]);
        if (existing.length) {
          if (existing[0].level_code !== levelCode) throw new PublicError('CONFLICT');
          return { offerId, level: { code: levelCode, name: levels[0].name, rank: Number(levels[0].rank_value) },
            assignedBy: existing[0].assigned_by, assignedAt: timestamp(existing[0].assigned_at) };
        }
        await tx.execute(`INSERT INTO mentor_skill_levels (offer_id,level_code,assigned_by)
          VALUES (?,?,?)`, [offerId, levelCode, adminId]);
        const [[stored]] = await tx.execute('SELECT assigned_at FROM mentor_skill_levels WHERE offer_id=?', [offerId]);
        return { offerId, level: { code: levelCode, name: levels[0].name, rank: Number(levels[0].rank_value) },
          assignedBy: adminId, assignedAt: timestamp(stored.assigned_at) };
      });
    },
    async users(filters) {
      const where = [], values = [];
      if (filters.role) { where.push('u.role=?'); values.push(filters.role); }
      if (filters.status) { where.push('u.status=?'); values.push(filters.status); }
      if (filters.mentor !== null) where.push(`${filters.mentor ? '' : 'NOT '}EXISTS(SELECT 1 FROM mentor_applications ma WHERE ma.user_id=u.id AND ma.status='APPROVED')`);
      if (filters.search) { const pattern = `%${filters.search.replace(/[\\%_]/g, '\\$&')}%`;
        where.push('(u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?)'); values.push(pattern, pattern, pattern); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT u.id,u.first_name,u.last_name,u.email,u.role,u.status,
        u.email_verified_at,u.created_at,c.code career_code,c.name career,p.cycle,
        EXISTS(SELECT 1 FROM mentor_applications ma WHERE ma.user_id=u.id AND ma.status='APPROVED') mentor_enabled,
        (SELECT COUNT(*) FROM mentor_offers mo WHERE mo.mentor_user_id=u.id AND mo.status='ACTIVE') active_offers
        FROM users u LEFT JOIN student_profiles p ON p.user_id=u.id LEFT JOIN careers c ON c.id=p.career_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY u.created_at DESC,u.id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, firstName: row.first_name, lastName: row.last_name, email: row.email,
        role: row.role.toLowerCase(), status: row.status, emailVerified: Boolean(row.email_verified_at),
        career: row.career ? { code: row.career_code, name: row.career } : null,
        cycle: row.cycle === null ? null : Number(row.cycle), mentorEnabled: Boolean(row.mentor_enabled),
        activeOffers: Number(row.active_offers), createdAt: timestamp(row.created_at) }));
    },
    async user(userId) {
      const [rows] = await database.execute(`SELECT u.id,u.first_name,u.last_name,u.email,u.role,u.status,u.email_verified_at,
        u.created_at,c.code career_code,c.name career,p.cycle,p.onboarding_complete,d.bio
        FROM users u LEFT JOIN student_profiles p ON p.user_id=u.id LEFT JOIN careers c ON c.id=p.career_id
        LEFT JOIN student_profile_details d ON d.user_id=u.id WHERE u.id=?`, [userId]);
      if (rows.length !== 1) throw new PublicError('FORBIDDEN');
      const [skills] = await database.execute(`SELECT s.id,s.code,s.name,ss.intent FROM student_skills ss
        JOIN skill_catalog s ON s.id=ss.skill_id WHERE ss.user_id=? ORDER BY s.name,ss.intent`, [userId]);
      const [applications] = await database.execute(`SELECT ma.id,ma.status,ma.skill_id,s.code,s.name,
        ma.submitted_at,ma.decided_at FROM mentor_applications ma JOIN skill_catalog s ON s.id=ma.skill_id
        WHERE ma.user_id=? ORDER BY ma.submitted_at DESC,ma.id DESC`, [userId]);
      const [[activity]] = await database.execute(`SELECT
        (SELECT COUNT(*) FROM mentoring_sessions WHERE student_user_id=?) student_sessions,
        (SELECT COUNT(*) FROM mentoring_sessions WHERE mentor_user_id=?) mentor_sessions,
        (SELECT COUNT(*) FROM mentor_offers WHERE mentor_user_id=? AND status='ACTIVE') active_offers`, [userId, userId, userId]);
      const row = rows[0];
      const [statusEvents] = operationsAvailable ? await database.execute(`SELECT id,administrator_user_id,
        from_status,to_status,reason,created_at FROM account_status_events WHERE user_id=?
        ORDER BY created_at DESC,id DESC LIMIT 100`, [userId]) : [[]];
      return { id: row.id, firstName: row.first_name, lastName: row.last_name, email: row.email,
        role: row.role.toLowerCase(), status: row.status, emailVerified: Boolean(row.email_verified_at),
        career: row.career ? { code: row.career_code, name: row.career } : null,
        cycle: row.cycle === null ? null : Number(row.cycle), onboardingComplete: row.onboarding_complete === null ? null : Boolean(row.onboarding_complete),
        bio: row.bio ?? null, createdAt: timestamp(row.created_at), skills: skills.map(item => ({ id: item.id,
          code: item.code, name: item.name, intent: item.intent })), applications: applications.map(item => ({
          id: item.id, status: item.status, skill: { id: item.skill_id, code: item.code, name: item.name },
          submittedAt: timestamp(item.submitted_at), decidedAt: item.decided_at ? timestamp(item.decided_at) : null })),
        activity: { studentSessions: Number(activity.student_sessions), mentorSessions: Number(activity.mentor_sessions),
          activeOffers: Number(activity.active_offers) }, statusHistory: statusEvents.map(event => ({
          id: event.id, administratorId: event.administrator_user_id, fromStatus: event.from_status,
          toStatus: event.to_status, reason: event.reason, occurredAt: timestamp(event.created_at),
        })) };
    },
    changeUserStatus(adminId, userId, status, reason, eventId) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      return database.transaction(async tx => {
        if (adminId === userId) throw new PublicError('FORBIDDEN');
        const [rows] = await tx.execute('SELECT id,role,status FROM users WHERE id=? FOR UPDATE', [userId]);
        if (rows.length !== 1 || rows[0].role === 'ADMIN') throw new PublicError('FORBIDDEN');
        const current = rows[0].status;
        if (current === status) return { id: userId, status, changed: false };
        if (!((current === 'ACTIVE' && status === 'SUSPENDED') || (current === 'SUSPENDED' && status === 'ACTIVE'))) {
          throw new PublicError('CONFLICT');
        }
        await tx.execute('UPDATE users SET status=? WHERE id=? AND status=?', [status, userId, current]);
        if (status === 'SUSPENDED') {
          await tx.execute(`UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,UTC_TIMESTAMP(6))
            WHERE user_id=? AND revoked_at IS NULL`, [userId]);
          await tx.execute("UPDATE mentor_offers SET status='PAUSED' WHERE mentor_user_id=? AND status='ACTIVE'", [userId]);
          await tx.execute('UPDATE mentor_availability SET is_active=FALSE WHERE mentor_user_id=? AND is_active=TRUE', [userId]);
        }
        await tx.execute(`INSERT INTO account_status_events
          (id,user_id,administrator_user_id,from_status,to_status,reason) VALUES (?,?,?,?,?,?)`,
        [eventId, userId, adminId, current, status, reason]);
        return { id: userId, status, changed: true, previousStatus: current, reason };
      });
    },
    async offers(filters) {
      const where = [], values = [];
      if (filters.status) { where.push('mo.status=?'); values.push(filters.status); }
      if (filters.mentorId) { where.push('mo.mentor_user_id=?'); values.push(filters.mentorId); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT mo.id,mo.status,mo.mentor_user_id,u.first_name,u.last_name,
        s.id skill_id,s.code,s.name,lc.code level_code,lc.name level_name,lc.rank_value
        FROM mentor_offers mo JOIN users u ON u.id=mo.mentor_user_id JOIN skill_catalog s ON s.id=mo.skill_id
        LEFT JOIN mentor_skill_levels msl ON msl.offer_id=mo.id LEFT JOIN skill_level_catalog lc ON lc.code=msl.level_code
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY mo.created_at DESC,mo.id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, status: row.status, mentor: { id: row.mentor_user_id,
        firstName: row.first_name, lastName: row.last_name }, skill: { id: row.skill_id, code: row.code, name: row.name },
        level: row.level_code ? { code: row.level_code, name: row.level_name, rank: Number(row.rank_value) } : null }));
    },
    async availability(filters) {
      const values = []; let where = '';
      if (filters.mentorId) { where = 'WHERE a.mentor_user_id=?'; values.push(filters.mentorId); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT a.id,a.mentor_user_id,u.first_name,u.last_name,a.weekday,
        TIME_FORMAT(a.start_time,'%H:%i') start,TIME_FORMAT(a.end_time,'%H:%i') end,a.timezone,a.is_active
        FROM mentor_availability a JOIN users u ON u.id=a.mentor_user_id ${where}
        ORDER BY a.mentor_user_id,a.weekday,a.start_time,a.id LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, mentor: { id: row.mentor_user_id, firstName: row.first_name,
        lastName: row.last_name }, weekday: Number(row.weekday), start: row.start, end: row.end,
        timezone: row.timezone, active: Boolean(row.is_active) }));
    },
    async sessions(filters) {
      const where = [], values = [];
      if (filters.status) { where.push('ms.status=?'); values.push(filters.status); }
      if (filters.userId) { where.push('(ms.student_user_id=? OR ms.mentor_user_id=?)'); values.push(filters.userId, filters.userId); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT ms.id,ms.status,ms.student_user_id,su.first_name student_first,
        su.last_name student_last,ms.mentor_user_id,mu.first_name mentor_first,mu.last_name mentor_last,
        sk.id skill_id,sk.code,sk.name,ms.starts_at,ms.ends_at,ms.duration_minutes,ms.credit_cost,
        h.status hold_status,sr.rating FROM mentoring_sessions ms JOIN users su ON su.id=ms.student_user_id
        JOIN users mu ON mu.id=ms.mentor_user_id JOIN mentor_offers mo ON mo.id=ms.offer_id
        JOIN skill_catalog sk ON sk.id=mo.skill_id LEFT JOIN session_credit_holds h ON h.session_id=ms.id
        LEFT JOIN session_reviews sr ON sr.session_id=ms.id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ms.starts_at DESC,ms.id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, status: row.status, student: { id: row.student_user_id,
        firstName: row.student_first, lastName: row.student_last }, mentor: { id: row.mentor_user_id,
        firstName: row.mentor_first, lastName: row.mentor_last }, skill: { id: row.skill_id, code: row.code, name: row.name },
        startsAt: timestamp(row.starts_at), endsAt: timestamp(row.ends_at), durationMinutes: Number(row.duration_minutes),
        creditCost: Number(row.credit_cost), holdStatus: row.hold_status, rating: row.rating === null ? null : Number(row.rating) }));
    },
    async session(sessionId) {
      const [found] = await database.execute(`SELECT id,status,student_user_id,mentor_user_id,starts_at,ends_at,
        duration_minutes,credit_cost,meeting_url,started_at,performed_at,validated_at,cancelled_at
        FROM mentoring_sessions WHERE id=?`, [sessionId]);
      if (found.length !== 1) throw new PublicError('FORBIDDEN');
      const [events] = await database.execute(`SELECT id,actor_user_id,event_type,from_status,to_status,created_at
        FROM mentoring_session_events WHERE session_id=? ORDER BY created_at,id`, [sessionId]);
      const row = found[0];
      return { id: row.id, status: row.status, studentId: row.student_user_id, mentorId: row.mentor_user_id,
        startsAt: timestamp(row.starts_at), endsAt: timestamp(row.ends_at), durationMinutes: Number(row.duration_minutes),
        creditCost: Number(row.credit_cost), meetingUrl: row.meeting_url ?? null,
        startedAt: row.started_at ? timestamp(row.started_at) : null,
        performedAt: row.performed_at ? timestamp(row.performed_at) : null,
        validatedAt: row.validated_at ? timestamp(row.validated_at) : null,
        cancelledAt: row.cancelled_at ? timestamp(row.cancelled_at) : null,
        events: events.map(row => ({ id: row.id, actorId: row.actor_user_id,
          type: row.event_type, fromStatus: row.from_status ?? null, toStatus: row.to_status ?? null,
          occurredAt: timestamp(row.created_at) })) };
    },
    async incidents(filters) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      const values = []; let where = '';
      if (filters.status) { where = 'WHERE i.status=?'; values.push(filters.status); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT i.id,i.session_id,i.reporter_user_id,i.category,i.reason,
        i.status,i.previous_session_status,i.reviewed_by,i.reviewed_at,i.resolution,i.resolution_reason,
        i.resolved_by,i.resolved_at,i.created_at FROM session_incidents i ${where}
        ORDER BY i.created_at DESC,i.id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, sessionId: row.session_id, reporterId: row.reporter_user_id,
        category: row.category, reason: row.reason, status: row.status, previousSessionStatus: row.previous_session_status,
        reviewedBy: row.reviewed_by ?? null, reviewedAt: row.reviewed_at ? timestamp(row.reviewed_at) : null,
        resolution: row.resolution ?? null, resolutionReason: row.resolution_reason ?? null,
        resolvedBy: row.resolved_by ?? null, resolvedAt: row.resolved_at ? timestamp(row.resolved_at) : null,
        createdAt: timestamp(row.created_at) }));
    },
    async incident(incidentId) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      const items = await this.incidents({ status: null, limit: 100, offset: 0 });
      const item = items.find(value => value.id === incidentId);
      if (!item) throw new PublicError('FORBIDDEN');
      const [events] = await database.execute(`SELECT id,actor_user_id,event_type,from_status,to_status,notes,created_at
        FROM session_incident_events WHERE incident_id=? ORDER BY created_at,id`, [incidentId]);
      return { ...item, events: events.map(row => ({ id: row.id, actorId: row.actor_user_id,
        type: row.event_type, fromStatus: row.from_status ?? null, toStatus: row.to_status,
        reason: row.notes ?? null, occurredAt: timestamp(row.created_at) })) };
    },
    reviewIncident(adminId, incidentId, eventId) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      return database.transaction(async tx => {
        const [rows] = await tx.execute('SELECT id,status,reviewed_by,reviewed_at FROM session_incidents WHERE id=? FOR UPDATE', [incidentId]);
        if (rows.length !== 1) throw new PublicError('FORBIDDEN');
        if (rows[0].status === 'IN_REVIEW') return { id: incidentId, status: 'IN_REVIEW', reviewedBy: rows[0].reviewed_by, reviewedAt: timestamp(rows[0].reviewed_at) };
        if (rows[0].status !== 'OPEN') throw new PublicError('CONFLICT');
        await tx.execute(`UPDATE session_incidents SET status='IN_REVIEW',reviewed_by=?,reviewed_at=UTC_TIMESTAMP(6)
          WHERE id=? AND status='OPEN'`, [adminId, incidentId]);
        await tx.execute(`INSERT INTO session_incident_events
          (id,incident_id,actor_user_id,event_type,from_status,to_status) VALUES (?,?,?,'REVIEWED','OPEN','IN_REVIEW')`,
        [eventId, incidentId, adminId]);
        const [[stored]] = await tx.execute('SELECT reviewed_at FROM session_incidents WHERE id=?', [incidentId]);
        return { id: incidentId, status: 'IN_REVIEW', reviewedBy: adminId, reviewedAt: timestamp(stored.reviewed_at) };
      });
    },
    resolveIncident(adminId, incidentId, resolution, reason, ids) {
      if (!operationsAvailable) throw new PublicError('SERVICE_UNAVAILABLE');
      return database.transaction(async tx => {
        const [rows] = await tx.execute(`SELECT i.*,s.student_user_id,s.mentor_user_id,s.credit_cost
          FROM session_incidents i JOIN mentoring_sessions s ON s.id=i.session_id WHERE i.id=? FOR UPDATE`, [incidentId]);
        if (rows.length !== 1) throw new PublicError('FORBIDDEN');
        const incident = rows[0];
        const [holds] = await tx.execute(`SELECT status,refund_transaction_id,settlement_transaction_id
          FROM session_credit_holds WHERE session_id=? FOR UPDATE`, [incident.session_id]);
        if (['RESOLVED', 'CLOSED'].includes(incident.status)) return { id: incidentId,
          sessionId: incident.session_id, status: incident.status, resolution: incident.resolution,
          reason: incident.resolution_reason, heldAmount: Number(incident.credit_cost),
          refundedAmount: incident.resolution === 'REFUND' ? Number(incident.credit_cost) : 0,
          settledAmount: incident.resolution === 'RELEASE' ? Number(incident.credit_cost) : 0,
          resolvedAt: timestamp(incident.resolved_at),
          movement: holds[0]?.refund_transaction_id ? { id: holds[0].refund_transaction_id,
            reference: `session:${incident.session_id}:incident-refund` } :
            holds[0]?.settlement_transaction_id ? { id: holds[0].settlement_transaction_id,
              reference: `session:${incident.session_id}:incident-release` } : null };
        if (holds.length !== 1 || holds[0].status !== 'HELD') throw new PublicError('CONFLICT');
        if (resolution === 'REFUND') {
          await tx.execute(`INSERT INTO credit_transactions
            (id,user_id,amount,reason,operation_reference) VALUES (?,?,?,'SESSION_REFUND',?)`,
          [ids.transactionId, incident.student_user_id, incident.credit_cost, `session:${incident.session_id}:incident-refund`]);
          await tx.execute(`UPDATE session_credit_holds SET status='REFUNDED',refund_transaction_id=?,refunded_at=UTC_TIMESTAMP(6)
            WHERE session_id=? AND status='HELD'`, [ids.transactionId, incident.session_id]);
        } else if (resolution === 'RELEASE') {
          await tx.execute(`INSERT INTO credit_transactions
            (id,user_id,amount,reason,operation_reference) VALUES (?,?,?,'SESSION_EARNING',?)`,
          [ids.transactionId, incident.mentor_user_id, incident.credit_cost, `session:${incident.session_id}:incident-release`]);
          await tx.execute(`UPDATE session_credit_holds SET status='SETTLED',settlement_transaction_id=?,settled_at=UTC_TIMESTAMP(6)
            WHERE session_id=? AND status='HELD'`, [ids.transactionId, incident.session_id]);
        }
        const status = resolution === 'NO_ADJUSTMENT' ? 'CLOSED' : 'RESOLVED';
        await tx.execute(`UPDATE session_incidents SET status=?,active_marker=NULL,resolution=?,resolution_reason=?,
          resolved_by=?,resolved_at=UTC_TIMESTAMP(6) WHERE id=? AND active_marker=TRUE`,
        [status, resolution, reason, adminId, incidentId]);
        await tx.execute(`INSERT INTO session_incident_events
          (id,incident_id,actor_user_id,event_type,from_status,to_status,notes) VALUES (?,?,?,'RESOLVED',?,?,?)`,
        [ids.eventId, incidentId, adminId, incident.status, status, reason]);
        const [[stored]] = await tx.execute('SELECT resolved_at FROM session_incidents WHERE id=?', [incidentId]);
        return { id: incidentId, sessionId: incident.session_id, status, resolution, reason,
          heldAmount: Number(incident.credit_cost), refundedAmount: resolution === 'REFUND' ? Number(incident.credit_cost) : 0,
          settledAmount: resolution === 'RELEASE' ? Number(incident.credit_cost) : 0,
          resolvedAt: timestamp(stored.resolved_at),
          movement: resolution === 'NO_ADJUSTMENT' ? null : { id: ids.transactionId,
            reference: `session:${incident.session_id}:incident-${resolution === 'REFUND' ? 'refund' : 'release'}` } };
      });
    },
    async credits(filters) {
      const where = [], values = [];
      if (filters.userId) { where.push('ct.user_id=?'); values.push(filters.userId); }
      if (filters.reason) { where.push('ct.reason=?'); values.push(filters.reason); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT ct.id,ct.user_id,u.first_name,u.last_name,ct.amount,ct.reason,
        ct.operation_reference,ct.created_at,h.session_id,h.status hold_status
        FROM credit_transactions ct JOIN users u ON u.id=ct.user_id
        LEFT JOIN session_credit_holds h ON h.hold_transaction_id=ct.id OR h.settlement_transaction_id=ct.id OR h.refund_transaction_id=ct.id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ct.created_at DESC,ct.id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, user: { id: row.user_id, firstName: row.first_name,
        lastName: row.last_name }, amount: Number(row.amount), reason: row.reason, reference: row.operation_reference,
        sessionId: row.session_id ?? null, holdStatus: row.hold_status ?? null, occurredAt: timestamp(row.created_at) }));
    },
    async audit(filters) {
      if (!operationsAvailable && ['INCIDENT', 'ACCOUNT'].includes(filters.scope)) {
        throw new PublicError('SERVICE_UNAVAILABLE');
      }
      const sources = [];
      const values = [];
      if (!filters.scope || filters.scope === 'MENTOR_APPLICATION') {
        sources.push(`SELECT 'MENTOR_APPLICATION' scope,id,application_id resource_id,actor_user_id,
          event_type,from_status,to_status,notes,created_at FROM mentor_application_events
          ${filters.actorId ? 'WHERE actor_user_id=?' : ''}`);
        if (filters.actorId) values.push(filters.actorId);
      }
      if (!filters.scope || filters.scope === 'SESSION') {
        sources.push(`SELECT 'SESSION' scope,id,session_id resource_id,actor_user_id,
          event_type,from_status,to_status,NULL notes,created_at FROM mentoring_session_events
          ${filters.actorId ? 'WHERE actor_user_id=?' : ''}`);
        if (filters.actorId) values.push(filters.actorId);
      }
      if (operationsAvailable && (!filters.scope || filters.scope === 'INCIDENT')) {
        sources.push(`SELECT 'INCIDENT' scope,id,incident_id resource_id,actor_user_id,
          event_type,from_status,to_status,notes,created_at FROM session_incident_events
          ${filters.actorId ? 'WHERE actor_user_id=?' : ''}`);
        if (filters.actorId) values.push(filters.actorId);
      }
      if (operationsAvailable && (!filters.scope || filters.scope === 'ACCOUNT')) {
        sources.push(`SELECT 'ACCOUNT' scope,id,user_id resource_id,administrator_user_id actor_user_id,
          'STATUS_CHANGED' event_type,from_status,to_status,reason notes,created_at FROM account_status_events
          ${filters.actorId ? 'WHERE administrator_user_id=?' : ''}`);
        if (filters.actorId) values.push(filters.actorId);
      }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT * FROM (${sources.join(' UNION ALL ')}) audit
        ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, scope: row.scope, resourceId: row.resource_id,
        actorId: row.actor_user_id, action: row.event_type, fromStatus: row.from_status ?? null,
        toStatus: row.to_status ?? null, reason: row.notes ?? null, occurredAt: timestamp(row.created_at) }));
    },
  });
}

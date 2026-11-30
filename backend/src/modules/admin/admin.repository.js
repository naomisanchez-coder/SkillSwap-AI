import { PublicError } from '../../errors/PublicError.js';

function timestamp(value) {
  if (value instanceof Date) return value.toISOString();
  return `${String(value).replace(' ', 'T')}Z`;
}

function application(row) {
  return { id: row.id, applicant: { id: row.user_id, firstName: row.first_name, lastName: row.last_name,
    career: row.career, cycle: Number(row.cycle) }, skill: { id: row.skill_id, code: row.code, name: row.skill_name },
  status: row.status, submittedAt: timestamp(row.submitted_at), documents: {
    certificate: Boolean(row.has_certificate), portfolio: Boolean(row.has_portfolio),
  }, portfolioUrlAvailable: Boolean(row.portfolio_url), declaredLevel: row.declared_level ?? null,
  experience: row.experience ?? null, topics: row.topics ?? null,
  decidedAt: row.decided_at ? timestamp(row.decided_at) : null,
  decision: row.decided_by ? { administratorId: row.decided_by, reason: row.decision_notes ?? null } : null };
}

export function createAdminRepository(database) {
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
        COALESCE(SUM(CASE WHEN reason='SESSION_EARNING' THEN amount ELSE 0 END),0) mentor_earnings,
        COALESCE(SUM(CASE WHEN reason='SESSION_REFUND' THEN amount ELSE 0 END),0) refunds
        FROM credit_transactions`, []);
      const byStatus = (rows, states) => ({ ...Object.fromEntries(states.map(state => [state.toLowerCase(), 0])),
        ...Object.fromEntries(rows.map(row => [row.status.toLowerCase(), Number(row.count)])) });
      return { users: { students: Number(users.students), activeStudents: Number(users.active_students),
        administrators: Number(users.administrators), enabledMentors: Number(mentors.enabled) },
      mentorApplications: byStatus(applications, ['PENDING', 'APPROVED', 'REJECTED']), catalog: { activeSkills: Number(catalog.active_skills),
        activeOffers: Number(catalog.active_offers), pausedOffers: Number(catalog.paused_offers) },
      sessions: byStatus(sessions, ['UPCOMING', 'ACTIVE', 'AWAITING_VALIDATION', 'COMPLETED', 'CANCELLED']), credits: { movements: Number(credits.movements),
        initialGrants: Number(credits.initial_grants), mentorEarnings: Number(credits.mentor_earnings),
        refunds: Number(credits.refunds) }, incidents: { available: false } };
    },
    async applications(filters) {
      const where = [], values = [];
      if (filters.status) { where.push('ma.status=?'); values.push(filters.status); }
      if (filters.skillId) { where.push('ma.skill_id=?'); values.push(filters.skillId); }
      if (filters.search) { where.push('(u.first_name LIKE ? OR u.last_name LIKE ? OR s.name LIKE ?)');
        const pattern = `%${filters.search.replace(/[\\%_]/g, '\\$&')}%`; values.push(pattern, pattern, pattern); }
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT ma.id,ma.user_id,ma.skill_id,ma.status,ma.submitted_at,
        ma.portfolio_url,ma.decided_at,ma.decided_by,ma.decision_notes,u.first_name,u.last_name,c.name career,p.cycle,
        s.code,s.name skill_name,md.declared_level,md.experience,md.topics,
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
      return { id: row.id, firstName: row.first_name, lastName: row.last_name, email: row.email,
        role: row.role.toLowerCase(), status: row.status, emailVerified: Boolean(row.email_verified_at),
        career: row.career ? { code: row.career_code, name: row.career } : null,
        cycle: row.cycle === null ? null : Number(row.cycle), onboardingComplete: row.onboarding_complete === null ? null : Boolean(row.onboarding_complete),
        bio: row.bio ?? null, createdAt: timestamp(row.created_at), skills: skills.map(item => ({ id: item.id,
          code: item.code, name: item.name, intent: item.intent })), applications: applications.map(item => ({
          id: item.id, status: item.status, skill: { id: item.skill_id, code: item.code, name: item.name },
          submittedAt: timestamp(item.submitted_at), decidedAt: item.decided_at ? timestamp(item.decided_at) : null })),
        activity: { studentSessions: Number(activity.student_sessions), mentorSessions: Number(activity.mentor_sessions),
          activeOffers: Number(activity.active_offers) } };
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
      values.push(filters.limit, filters.offset);
      const [rows] = await database.execute(`SELECT * FROM (${sources.join(' UNION ALL ')}) audit
        ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`, values);
      return rows.map(row => ({ id: row.id, scope: row.scope, resourceId: row.resource_id,
        actorId: row.actor_user_id, action: row.event_type, fromStatus: row.from_status ?? null,
        toStatus: row.to_status ?? null, reason: row.notes ?? null, occurredAt: timestamp(row.created_at) }));
    },
  });
}

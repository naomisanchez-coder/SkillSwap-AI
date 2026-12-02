import { randomUUID } from 'node:crypto';
import { PublicError } from '../../errors/PublicError.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const level = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function identifier(value, field) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new PublicError('VALIDATION_ERROR', { [field]: 'El identificador no es válido.' });
  return value.toLowerCase();
}
function exact(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join(',') !== [...fields].sort().join(',')) {
    throw new PublicError('VALIDATION_ERROR', { general: 'Envía únicamente los campos requeridos.' });
  }
}
function reason(value) {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\u0000-\u001f\u007f]/.test(value) ||
      [...value.trim()].length < 2 || [...value.trim()].length > 1000) {
    throw new PublicError('VALIDATION_ERROR', { reason: 'Indica un motivo de 2 a 1000 caracteres.' });
  }
  return value.trim();
}
function boundedInteger(value, field, fallback, maximum = 1000) {
  if (value === undefined) return fallback;
  if (Array.isArray(value) || !/^\d+$/.test(String(value))) throw new PublicError('VALIDATION_ERROR', { [field]: 'Usa un entero válido.' });
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < (field === 'limit' ? 1 : 0) || number > maximum) {
    throw new PublicError('VALIDATION_ERROR', { [field]: 'El valor está fuera del rango permitido.' });
  }
  return number;
}

function applicationQuery(query) {
  const allowed = ['limit', 'offset', 'status', 'skillId', 'search'];
  if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).some(key => !allowed.includes(key)) ||
      Object.values(query).some(Array.isArray)) throw new PublicError('VALIDATION_ERROR', { query: 'Usa únicamente filtros permitidos.' });
  const requestedStatus = query.status === undefined ? 'PENDING' : String(query.status).toUpperCase();
  if (!['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'OBSERVATION'].includes(requestedStatus)) throw new PublicError('VALIDATION_ERROR', { status: 'Selecciona un estado válido.' });
  const search = query.search === undefined ? null : String(query.search).trim();
  if (search !== null && (search.length < 2 || search.length > 80 || /[\u0000-\u001f\u007f]/.test(search))) throw new PublicError('VALIDATION_ERROR', { search: 'Busca entre 2 y 80 caracteres.' });
  return { limit: boundedInteger(query.limit, 'limit', 20, 50), offset: boundedInteger(query.offset, 'offset', 0, 10000),
    status: requestedStatus === 'ALL' ? null : requestedStatus,
    skillId: query.skillId === undefined ? null : identifier(query.skillId, 'skillId'), search };
}
function userQuery(query) {
  const allowed = ['limit', 'offset', 'role', 'status', 'mentor', 'search'];
  if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).some(key => !allowed.includes(key)) ||
      Object.values(query).some(Array.isArray)) throw new PublicError('VALIDATION_ERROR', { query: 'Usa únicamente filtros permitidos.' });
  const role = query.role === undefined ? null : String(query.role).toUpperCase();
  const status = query.status === undefined ? null : String(query.status).toUpperCase();
  if (role && !['STUDENT', 'ADMIN'].includes(role)) throw new PublicError('VALIDATION_ERROR', { role: 'Selecciona un rol válido.' });
  if (status && !['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DISABLED'].includes(status)) throw new PublicError('VALIDATION_ERROR', { status: 'Selecciona un estado válido.' });
  const mentor = query.mentor === undefined ? null : String(query.mentor).toLowerCase();
  if (mentor && !['true', 'false'].includes(mentor)) throw new PublicError('VALIDATION_ERROR', { mentor: 'Usa true o false.' });
  const search = query.search === undefined ? null : String(query.search).trim();
  if (search !== null && (search.length < 2 || search.length > 80 || /[\u0000-\u001f\u007f]/.test(search))) throw new PublicError('VALIDATION_ERROR', { search: 'Busca entre 2 y 80 caracteres.' });
  return { limit: boundedInteger(query.limit, 'limit', 20, 50), offset: boundedInteger(query.offset, 'offset', 0, 10000),
    role, status, mentor: mentor === null ? null : mentor === 'true', search };
}
function listQuery(query, allowedFilters = {}) {
  const allowed = ['limit', 'offset', ...Object.keys(allowedFilters)];
  if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).some(key => !allowed.includes(key)) ||
      Object.values(query).some(Array.isArray)) throw new PublicError('VALIDATION_ERROR', { query: 'Usa únicamente filtros permitidos.' });
  const result = { limit: boundedInteger(query.limit, 'limit', 20, 100), offset: boundedInteger(query.offset, 'offset', 0, 10000) };
  for (const [field, values] of Object.entries(allowedFilters)) {
    if (query[field] === undefined) result[field] = null;
    else if (values === 'uuid') result[field] = identifier(query[field], field);
    else {
      const normalized = String(query[field]).toUpperCase();
      if (!values.includes(normalized)) throw new PublicError('VALIDATION_ERROR', { [field]: 'Selecciona un valor permitido.' });
      result[field] = normalized;
    }
  }
  return result;
}

export function createAdminService(repository, readPrivateFile) {
  if (!repository || !readPrivateFile) throw new Error('Admin dependencies required');
  return Object.freeze({
    dashboard() { return repository.dashboard(); },
    pending(query) {
      return repository.applications(applicationQuery(query));
    },
    application(applicationId) { return repository.application(identifier(applicationId, 'applicationId')); },
    applicationEvents(applicationId, query) {
      if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).some(key => key !== 'limit')) {
        throw new PublicError('VALIDATION_ERROR', { query: 'Usa únicamente limit.' });
      }
      return repository.applicationEvents(identifier(applicationId, 'applicationId'),
        boundedInteger(query.limit, 'limit', 50, 100));
    },
    document(applicationId, type) {
      const normalized = type === 'certificate' ? 'CERTIFICATE' : type === 'portfolio' ? 'PORTFOLIO' : null;
      if (!normalized) throw new PublicError('VALIDATION_ERROR', { document: 'Selecciona un documento permitido.' });
      return repository.document(identifier(applicationId, 'applicationId'), normalized).then(readPrivateFile);
    },
    decide(adminId, applicationId, body) {
      exact(body, ['decision', 'reason']);
      const decision = typeof body.decision === 'string' ? body.decision.toUpperCase() : '';
      if (!['APPROVED', 'REJECTED', 'OBSERVATION'].includes(decision)) {
        throw new PublicError('VALIDATION_ERROR', { decision: 'Selecciona APPROVED, REJECTED u OBSERVATION.' });
      }
      return repository.decide(adminId, identifier(applicationId, 'applicationId'), decision,
        reason(body.reason), randomUUID());
    },
    assignLevel(adminId, offerId, body) {
      exact(body, ['levelCode']);
      if (typeof body.levelCode !== 'string' || !level.test(body.levelCode) || body.levelCode.length > 40) {
        throw new PublicError('VALIDATION_ERROR', { levelCode: 'Selecciona un nivel válido.' });
      }
      return repository.assignLevel(adminId, identifier(offerId, 'offerId'), body.levelCode);
    },
    users(query) { return repository.users(userQuery(query)); },
    user(userId) { return repository.user(identifier(userId, 'userId')); },
    changeUserStatus(adminId, userId, body) {
      exact(body, ['status', 'reason']);
      const status = typeof body.status === 'string' ? body.status.toUpperCase() : '';
      if (!['ACTIVE', 'SUSPENDED'].includes(status)) throw new PublicError('VALIDATION_ERROR', { status: 'Selecciona ACTIVE o SUSPENDED.' });
      return repository.changeUserStatus(adminId, identifier(userId, 'userId'), status, reason(body.reason), randomUUID());
    },
    offers(query) { return repository.offers(listQuery(query, { status: ['ACTIVE', 'PAUSED'], mentorId: 'uuid' })); },
    availability(query) { return repository.availability(listQuery(query, { mentorId: 'uuid' })); },
    sessions(query) { return repository.sessions(listQuery(query, { status: ['UPCOMING', 'ACTIVE', 'AWAITING_VALIDATION', 'COMPLETED', 'CANCELLED'], userId: 'uuid' })); },
    session(sessionId) { return repository.session(identifier(sessionId, 'sessionId')); },
    incidents(query) { return repository.incidents(listQuery(query, { status: ['OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED'] })); },
    incident(incidentId) { return repository.incident(identifier(incidentId, 'incidentId')); },
    reviewIncident(adminId, incidentId, body) {
      exact(body, []); return repository.reviewIncident(adminId, identifier(incidentId, 'incidentId'), randomUUID());
    },
    resolveIncident(adminId, incidentId, body) {
      exact(body, ['resolution', 'reason']);
      const resolution = typeof body.resolution === 'string' ? body.resolution.toUpperCase() : '';
      if (!['REFUND', 'RELEASE', 'NO_ADJUSTMENT'].includes(resolution)) throw new PublicError('VALIDATION_ERROR', { resolution: 'Selecciona una resolución válida.' });
      return repository.resolveIncident(adminId, identifier(incidentId, 'incidentId'), resolution,
        reason(body.reason), { transactionId: randomUUID(), eventId: randomUUID() });
    },
    credits(query) { return repository.credits(listQuery(query, { userId: 'uuid', reason: [
      'INITIAL_EMAIL_VERIFICATION', 'HISTORICAL_INITIAL_CREDIT_COMPLEMENT',
      'SESSION_HOLD', 'SESSION_EARNING', 'SESSION_REFUND',
    ] })); },
    audit(query) { return repository.audit(listQuery(query, {
      scope: ['MENTOR_APPLICATION', 'SESSION', 'INCIDENT', 'ACCOUNT'], actorId: 'uuid',
    })); },
  });
}

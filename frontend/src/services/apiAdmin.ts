import type { AdminDashboard, AdminUser } from '../data/admin';
import type { MentorSkillRequest } from '../data/account';
import type { CreditMovement } from '../data/booking';
import type { AdminService } from './admin';
import type { AuthSession } from './auth';
import { api, ApiError } from './http';
import { sessionView, type ApiSession } from './apiStudent';

type Person = { id: string; firstName: string; lastName: string };
type ApiUser = Person & { email: string; emailVerified: boolean; role: 'student' | 'admin'; status: string; career: { name: string } | null; cycle: number | null; mentorEnabled: boolean };
type ApiApplication = {
  id: string; applicant: Person; skill: { name: string }; status: 'PENDING' | 'APPROVED' | 'REJECTED';
  declaredLevel: MentorSkillRequest['level'] | null; submittedAt: string; documents: { certificate: boolean; portfolio: boolean };
  portfolioUrlAvailable: boolean; experience: string | null; topics: string | null; decision: { reason: string | null } | null;
};
type ApiAdminSession = ApiSession & { rating: number | null };
type ApiCredit = { id: string; user: Person; amount: number; reason: string; reference: string; sessionId: string | null; holdStatus: string | null; occurredAt: string };
type ApiEvent = { id: string; scope: 'MENTOR_APPLICATION' | 'SESSION'; resourceId: string; actorId: string; action: string; reason: string | null; occurredAt: string };
const fullName = (user: Person) => `${user.firstName} ${user.lastName}`.trim();

const applicationStatus = { PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected' } as const;
const eventLabels: Record<string, string> = {
  APPROVED: 'Habilidad aprobada', REJECTED: 'Habilidad rechazada', SUBMITTED: 'Solicitud enviada',
  RESUBMITTED: 'Solicitud reenviada', STARTED: 'Sesión iniciada', PERFORMED: 'Sesión realizada',
  VALIDATED: 'Sesión validada', CANCELLED: 'Sesión cancelada',
};

export function createApiAdminService(session: AuthSession): AdminService {
  const { id, name, email } = session.user;
  const request = <T>(path: string, method?: string, body?: unknown, binary = false) =>
    api<T>(`/admin${path}`, { method, body, csrf: session.csrfToken, binary });

  async function readDocument(applicationId: string, type: 'certificate' | 'portfolio') {
    try { return await request<Blob>(`/mentor-applications/${encodeURIComponent(applicationId)}/documents/${type}`, undefined, undefined, true); }
    catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
  }

  async function list<T>(path: string, key: string, filters: Record<string, string> = {}): Promise<T[]> {
    const all: T[] = [];
    const limit = 50;
    for (let offset = 0; ; offset += limit) {
      const query = new URLSearchParams({ ...filters, limit: String(limit), offset: String(offset) });
      const response = await request<Record<string, T[]>>(`${path}?${query}`);
      const page = response[key];
      all.push(...page);
      if (page.length < limit) return all;
    }
  }

  return {
    async getSnapshot() {
      const [{ dashboard }, users, applications, sessions, transactions, audit] = await Promise.all([
        request<{ dashboard: AdminDashboard }>('/dashboard'),
        list<ApiUser>('/users', 'users'),
        list<ApiApplication>('/mentor-applications', 'applications', { status: 'ALL' }),
        list<ApiAdminSession>('/sessions', 'sessions'),
        list<ApiCredit>('/credit-transactions', 'transactions'),
        list<ApiEvent>('/audit-events', 'events', { actorId: id }),
      ]);
      const accounts: AdminUser[] = users.map(user => ({ id: user.id, name: fullName(user), email: user.email,
        career: user.career?.name ?? '', cycle: user.cycle ?? 0, verified: user.emailVerified,
        status: user.status, role: user.role, mentorEnabled: user.mentorEnabled }));
      const requests: MentorSkillRequest[] = applications.map(item => ({
        id: item.id, ownerUserId: item.applicant.id, userName: fullName(item.applicant), skill: item.skill.name,
        status: applicationStatus[item.status], level: item.declaredLevel ?? '', experience: item.experience ?? '',
        topics: item.topics ?? '', portfolio: item.documents.portfolio ? 'PDF adjunto' : item.portfolioUrlAvailable ? 'Enlace registrado' : '',
        evidenceName: item.documents.certificate ? 'Certificado adjunto' : '', evidenceStorageId: item.documents.certificate ? item.id : undefined,
        portfolioStorageId: item.documents.portfolio ? item.id : undefined,
        requestedAt: item.submittedAt, adminComment: item.decision?.reason ?? undefined,
        history: [], submissionId: item.id, submissionSignature: '',
      }));
      const movements: CreditMovement[] = transactions.map(transaction => {
        const type = transaction.reason === 'INITIAL_EMAIL_VERIFICATION' ? 'initial_grant' :
          transaction.reason === 'SESSION_REFUND' ? 'refund' : transaction.reason === 'SESSION_EARNING' ? 'earning' :
          transaction.holdStatus === 'SETTLED' ? 'spent' : 'hold';
        return { id: transaction.id, reference: transaction.reference, sessionId: transaction.sessionId ?? '',
          amount: transaction.amount, type, status: transaction.holdStatus === 'HELD' ? 'pending' : 'completed',
          createdAt: transaction.occurredAt, userId: transaction.user.id };
      });
      return {
        identity: { id, name, email }, dashboard, users: accounts,
        account: { version: 1, userId: id, profile: { name }, requests, notifications: [] },
        ledger: { serverManaged: true, version: 1, studentId: id, wallet: { available: 0, held: 0, earned: 0, used: 0 },
          sessions: sessions.map(value => sessionView({ ...value, review: value.rating == null ? null : { rating: value.rating, comment: null } }, movements)),
          movements, notifications: [], incidents: [], reviews: [],
          mentorBalances: {}, suspendedUserIds: users.filter(user => user.status === 'SUSPENDED').map(user => user.id) },
        audit: audit.map(event => ({ id: event.id, adminId: event.actorId, adminName: name, action: 'server_event',
          label: eventLabels[event.action] ?? event.action.replaceAll('_', ' '),
          entityType: event.scope === 'SESSION' ? 'session' : 'request', entityId: event.resourceId,
          detail: event.reason ?? '', createdAt: event.occurredAt })),
      };
    },
    async decideSkill(command) {
      await request(`/mentor-applications/${encodeURIComponent(command.id)}/decision`, 'POST', {
        decision: command.status === 'approved' ? 'APPROVED' : 'REJECTED', reason: command.comment.trim(),
      });
    },
    async updateActivity() { throw new Error('Esta operación no está disponible.'); },
    getEvidence: id => readDocument(id, 'certificate'),
    getPortfolio: id => readDocument(id, 'portfolio'),
  };
}

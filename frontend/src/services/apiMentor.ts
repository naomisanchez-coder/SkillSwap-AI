import { api } from './http';
import type { AuthSession } from './auth';
import { type ApiSession, type createStudentServices, sessionView } from './apiStudent';
import { profileView } from './apiProfile';
import type { MentorService } from './mentor';
import { defaultOffer, mentorDays, type MentorAvailabilitySlot, type MentorWorkspace } from '../data/mentor';
import { parseTime } from '../data/scheduling';
import { ACADEMIC_CREDIT_CONFIG } from '../data/creditConfig';

type ApprovedSkill = { id: string; name: string; level: { name: string } | null };
type MentorDashboard = {
  mentor: { enabled: boolean; approvedSkills: ApprovedSkill[] };
  offers: { skill: { id: string }; active: boolean }[];
  availability: { slots: MentorAvailabilitySlot[] };
  sessions: { upcoming: ApiSession[]; pendingValidation: ApiSession[]; completed: ApiSession[]; cancelled: ApiSession[] };
  credits: { earned: number; pendingSettlement: number };
  ratings: { average: number | null; count: number; recent: { sessionId: string; rating: number; comment: string | null; createdAt: string }[] };
};

const durations = Object.keys(ACADEMIC_CREDIT_CONFIG.sessionCosts).map(Number) as (30 | 60 | 90)[];
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export function createApiMentorService(session: AuthSession, student: ReturnType<typeof createStudentServices>): MentorService {
  const request = <T>(path: string, method?: string, body?: unknown) => api<T>(`/student${path}`, { method, body, csrf: session.csrfToken });
  const readDashboard = async () => (await request<{ dashboard: MentorDashboard }>('/mentor/dashboard')).dashboard;
  async function getWorkspace(): Promise<MentorWorkspace> {
    const [dashboard, account, profile, ledger] = await Promise.all([readDashboard(), student.account.getAccount(), student.readProfile(), student.readLedger()]);
    if (!dashboard.mentor.enabled) throw new Error('Necesitas una habilidad aprobada para abrir el panel de mentor.');
    const skills = new Map(dashboard.mentor.approvedSkills.map(skill => [skill.name, skill]));
    const approved = account.requests.filter(item => item.status === 'approved' && skills.has(item.skill));
    const offers = Object.fromEntries(approved.map(item => {
      const skill = skills.get(item.skill)!;
      return [item.id, { ...defaultOffer(item), level: skill.level?.name ?? '', durations,
        active: dashboard.offers.some(offer => offer.skill.id === skill.id && offer.active) }];
    }));
    const sessions = Object.values(dashboard.sessions).flat().map(value => sessionView(value));
    const received = new Map(sessions.map(value => [value.id, value]));
    const reviews = dashboard.ratings.recent.flatMap(review => {
      const booking = received.get(review.sessionId);
      return booking ? [{ id: review.sessionId, studentId: booking.studentId, mentorId: session.user.id, sessionId: review.sessionId,
        skill: booking.skill, topic: booking.topic, rating: review.rating, comment: review.comment ?? '', createdAt: review.createdAt }] : [];
    });
    const settings = { availability: {}, offers };
    return {
      profile: profileView(profile), approved, settings, sessions, reviews, availabilitySlots: dashboard.availability.slots,
      serverStats: { earned: dashboard.credits.earned, pendingSettlement: dashboard.credits.pendingSettlement, rating: dashboard.ratings.average, ratingCount: dashboard.ratings.count },
      ledger: { ...ledger, sessions: [...ledger.sessions, ...sessions], reviews, mentorSettings: { [session.user.id]: settings } },
    };
  }
  const saveAvailabilitySlots = async (slots: MentorAvailabilitySlot[]) => {
    await request('/mentor/availability', 'PUT', { slots: slots.map(({ weekday, start, end }) => ({ weekday, start, end })) });
    return getWorkspace();
  };

  return {
    getWorkspace,
    saveAvailabilitySlots,
    saveAvailability: availability => saveAvailabilitySlots(mentorDays.flatMap((day, index) => (availability[day] ?? []).map(time => ({
      weekday: index + 1, start: clock(parseTime(time)), end: clock(parseTime(time) + 60),
    })))),
    async saveOffer(requestId, offer) {
      const [account, dashboard] = await Promise.all([student.account.getAccount(), readDashboard()]);
      const application = account.requests.find(item => item.id === requestId && item.status === 'approved');
      const skill = dashboard.mentor.approvedSkills.find(item => item.name === application?.skill);
      if (!skill) throw new Error('La habilidad todavía no está aprobada.');
      await request(`/mentor/offers/${encodeURIComponent(skill.id)}`, 'PUT', { active: offer.active });
      return getWorkspace();
    },
    async updateSession(action) {
      if (action.type === 'report') throw new Error('El reporte de incidencias no está disponible.');
      const sessionPath = `/sessions/${encodeURIComponent(action.sessionId)}`;
      if (action.type === 'meeting') await request(`${sessionPath}/meeting-link`, 'PUT', { url: action.url });
      else await request(`${sessionPath}/${action.type === 'perform' ? 'performed' : 'start'}`, 'POST', {});
      return (await getWorkspace()).ledger;
    },
  };
}

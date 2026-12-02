import type { ApplicationFields } from './account';
import { removeEvidencePdf, saveEvidencePdf } from './evidenceStorage';
import { normalizeSkillName } from './profileOptions';

type TeachingSkillDraft = ApplicationFields & { evidenceId?: string; evidenceName?: string };

const draftKey = (userId: string) => `skillswap:teaching-skill-suggestion:${userId}`;

export function readTeachingSkillDraft(userId: string): TeachingSkillDraft | null {
  try {
    const stored = localStorage.getItem(draftKey(userId));
    if (!stored) return null;
    if (!stored.startsWith('{')) {
      const skill = normalizeSkillName(stored);
      return skill ? { skill, level: '', experience: '', topics: '', portfolio: '' } : null;
    }
    const draft = JSON.parse(stored) as Partial<TeachingSkillDraft>;
    if (typeof draft.skill !== 'string' || !normalizeSkillName(draft.skill)) return null;
    return {
      skill: draft.skill,
      level: draft.level === 'Intermedio' || draft.level === 'Avanzado' ? draft.level : '',
      experience: typeof draft.experience === 'string' ? draft.experience : '',
      topics: typeof draft.topics === 'string' ? draft.topics : '',
      portfolio: typeof draft.portfolio === 'string' ? draft.portfolio : '',
      evidenceId: typeof draft.evidenceId === 'string' ? draft.evidenceId : undefined,
      evidenceName: typeof draft.evidenceName === 'string' ? draft.evidenceName : undefined,
    };
  } catch { return null; }
}

export async function saveTeachingSkillDraft(userId: string, fields: ApplicationFields, file?: File): Promise<void> {
  const evidenceId = file ? await saveEvidencePdf(file) : undefined;
  const previous = readTeachingSkillDraft(userId);
  try {
    localStorage.setItem(draftKey(userId), JSON.stringify({
      ...fields,
      evidenceId: evidenceId ?? previous?.evidenceId,
      evidenceName: file?.name ?? previous?.evidenceName,
    }));
  } catch {
    if (evidenceId) await removeEvidencePdf(evidenceId).catch(() => {});
    throw new Error('No se pudo guardar el borrador en este dispositivo.');
  }
  if (evidenceId && previous?.evidenceId) await removeEvidencePdf(previous.evidenceId).catch(() => {});
}

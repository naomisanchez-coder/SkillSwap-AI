import { ACTIVE_SKILLS } from './skillCatalog';

// Opciones referenciales de ProfileSetupPage.tsx / skillCatalog.ts de Figma Make.
export const profileSkills = ACTIVE_SKILLS.map(skill => skill.name);
export const profileLevels = [
  ['Principiante', 'Estoy empezando desde cero.'],
  ['Intermedio', 'Tengo conocimientos básicos y quiero mejorar.'],
  ['Avanzado', 'Ya tengo experiencia y quiero profundizar.'],
];
export const profileGoals = ['Aprender desde cero', 'Mejorar mis conocimientos', 'Desarrollar un proyecto', 'Prepararme para una evaluación', 'Prepararme para prácticas'];
export const profileDays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const profileTimes = ['5:00 PM – 6:00 PM', '7:00 PM – 8:00 PM', '8:00 PM – 9:00 PM'];
export const MAX_LEARNING_INTERESTS = 10;

export function normalizeSkillName(value: string): string | null {
  const name = value.trim();
  const length = [...name].length;
  return length >= 2 && length <= 100 && !/[\p{Cc}\p{Cs}]/u.test(name) ? name : null;
}

export type OnboardingPreferences = {
  interests: string[];
  level: string;
  availability: string;
  goals: string;
  modality: 'Virtual';
};

export function emptyPreferences(): OnboardingPreferences {
  return { interests: [], level: '', availability: '', goals: '', modality: 'Virtual' };
}

export function validateProfileStep(value: OnboardingPreferences, step: number): string | null {
<<<<<<< Updated upstream
  if (step === 1 && (!value.interests.length || value.interests.some(skill => !profileSkills.includes(skill)))) return 'Selecciona al menos una habilidad.';
=======
  if (step === 1) {
    if (!value.interests.length || value.interests.length > MAX_LEARNING_INTERESTS) return 'Selecciona entre una y diez habilidades.';
    const names = value.interests.map(normalizeSkillName);
    if (names.some(name => name === null)) return 'Cada habilidad debe tener entre 2 y 100 caracteres válidos.';
    if (new Set(names.map(name => name?.toLocaleLowerCase('es-PE'))).size !== names.length) return 'Selecciona cada habilidad una sola vez.';
  }
>>>>>>> Stashed changes
  if (step === 2 && !profileLevels.some(([level]) => level === value.level)) return 'Selecciona tu nivel.';
  if (step === 3 && !profileDays.some(day => profileTimes.some(time => `${day} · ${time}` === value.availability))) return 'Selecciona un horario disponible.';
  if (step === 4 && !profileGoals.includes(value.goals)) return 'Selecciona tu objetivo académico.';
  return null;
}

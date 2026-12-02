/** Lesson colours: the teacher's notes, and how your notes were judged. */
export const COLOURS = {
  teacher: '#0a84ff',
  correct: '#30d158',
  timing: '#ffd60a',
  wrong: '#ff453a',
  missed: '#ff453a',
} as const;
export type ResultColour = keyof typeof COLOURS;

export * from './types';
export * from './dsl';
export * from './guitar';
export * from './band';
export * from './scoring';
export { defineLesson } from './define';
import { GUITAR_LESSONS } from './guitar-lessons';
import { PIANO_LESSONS } from './piano';
import type { Lesson } from './types';

export { GUITAR_LESSONS, PIANO_LESSONS };
export const LESSONS: Lesson[] = [...PIANO_LESSONS, ...GUITAR_LESSONS];
export const findLesson = (id: string): Lesson | undefined => LESSONS.find((l) => l.id === id);
export * from './mine';

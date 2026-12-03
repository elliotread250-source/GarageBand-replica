/**
 * Learn to Play lessons (spec 19). A lesson is data: chapters of steps with original text, the arrangement
 * the teacher plays (notes carry fingering, hand, string and fret), chord symbols, song sections for the
 * cycle bars, and the band that plays along. The app turns a lesson into an ordinary project to play it.
 */

export const LESSON_PPQ = 960;

export type LessonInstrument = 'piano' | 'guitar';
export type LessonLevel = 'beginner' | 'intermediate' | 'advanced';

/** The notation views a lesson can show (spec 19). */
export type NotationView = 'chords' | 'grids' | 'tab' | 'standard' | 'tabStandard' | 'leftHand' | 'rightHand' | 'bothHands' | 'easy';
export const PIANO_VIEWS: readonly NotationView[] = ['bothHands', 'rightHand', 'leftHand', 'chords', 'easy'];
export const GUITAR_VIEWS: readonly NotationView[] = ['chords', 'grids', 'tab', 'standard', 'tabStandard', 'easy'];

export interface LessonNote {
  tick: number;
  length: number;
  pitch: number;
  velocity: number;
  /** Piano: 1 (thumb) to 5 (little finger). Guitar: 0 (open) to 4 (little finger), 5 thumb is not used. */
  finger?: number;
  /** Piano hand. */
  hand?: 'L' | 'R';
  /** Guitar string, 1 (high E) to 6 (low E), and fret. */
  string?: number;
  fret?: number;
}

export interface LessonChord {
  tick: number;
  length: number;
  symbol: string;
}

export interface LessonSection {
  name: string;
  /** First bar (0-based) and bar count. */
  start: number;
  bars: number;
}

export interface LessonStep {
  title: string;
  /** What the teacher says (shown and, if chosen, spoken). */
  text: string;
  /** Bars (0-based, end exclusive) the step loops when you press Play in Learn mode. */
  bars?: [number, number];
  /** A still picture for the step: keys or frets to show with fingers, or a chord grid. */
  show?: { notes?: Omit<LessonNote, 'tick' | 'length' | 'velocity'>[]; chord?: string };
  /** The notation view the step switches to. */
  view?: NotationView;
}

export interface LessonChapter {
  title: string;
  steps: LessonStep[];
}

export type BandStyle = 'none' | 'pop' | 'rock' | 'ballad' | 'shuffle' | 'waltz' | 'folk' | 'funk';

export interface Lesson {
  id: string;
  instrument: LessonInstrument;
  title: string;
  level: LessonLevel;
  summary: string;
  /** Where the music comes from, for public-domain pieces. */
  credit?: string;
  tempo: number;
  key: { root: number; mode: 'major' | 'minor' };
  timeSignature: { numerator: number; denominator: number };
  bars: number;
  sections: LessonSection[];
  chapters: LessonChapter[];
  teacher: LessonNote[];
  chords: LessonChord[];
  band: { style: BandStyle; bass: boolean; pad: boolean };
  patches: { teacher: string; bass: string; drums: string; pad: string };
  defaultView: NotationView;
  /** Lessons made from the user's own MIDI. */
  mine?: boolean;
  /** My Songs: the other parts of the song, played by the band. */
  extraParts?: { name: string; patchId: string; drums: boolean; notes: LessonNote[] }[];
}

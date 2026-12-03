import type { Lesson, LessonNote, NotationView, NoteResult } from '@gbr/content';
import { create } from 'zustand';

/** Lesson notes with the ids of their notes in the Teacher track. */
export type TeacherNote = LessonNote & { id: string };

export type MixerChannel = 'teacher' | 'me' | 'band' | 'voice';
export interface ChannelState {
  volume: number;
  mute: boolean;
  solo: boolean;
}

export interface ScoringState {
  /** Bars being judged (end exclusive). */
  from: number;
  to: number;
  percent: number;
  results: Record<string, NoteResult>;
  wrong: { tick: number; pitch: number }[];
  bars: (number | null)[];
  counts: Record<NoteResult, number>;
  done: boolean;
}

interface LessonState {
  lesson: Lesson | null;
  notes: TeacherNote[];
  tracks: { teacher: string; me: string; band: string[] } | null;
  mode: 'learn' | 'play';
  chapter: number;
  step: number;
  view: NotationView;
  speed: number;
  /** The section being cycled, if any. */
  section: number | null;
  mixer: Record<MixerChannel, ChannelState>;
  panel: 'mixer' | 'setup' | 'history' | null;
  showInstrument: boolean;
  scoring: ScoringState | null;
  /** Live colour for notes you just played (pitch -> result), for the keyboard and fretboard. */
  played: Record<number, 'correct' | 'timing' | 'wrong'>;
}

const channel = (volume = 0.8): ChannelState => ({ volume, mute: false, solo: false });

export const initialMixer = (): Record<MixerChannel, ChannelState> => ({ teacher: channel(), me: channel(), band: channel(0.7), voice: channel(0.9) });

export const useLesson = create<LessonState>(() => ({
  lesson: null,
  notes: [],
  tracks: null,
  mode: 'learn',
  chapter: 0,
  step: 0,
  view: 'bothHands',
  speed: 1,
  section: null,
  mixer: initialMixer(),
  panel: null,
  showInstrument: true,
  scoring: null,
  played: {},
}));

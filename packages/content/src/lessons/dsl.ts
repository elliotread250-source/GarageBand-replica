import { LESSON_PPQ, type LessonChord, type LessonNote } from './types';

/**
 * A compact way to write lesson music. Tokens are separated by spaces:
 *   C4:q:1        a quarter-note C4 played with finger 1
 *   C4+E4+G4:h:135  a half-note chord, fingers 1, 3 and 5
 *   r:e           an eighth rest
 *   | (bar line, ignored; helps reading)
 * Durations: w h q e s (whole to sixteenth), a trailing "." dots it, "t" makes a triplet.
 * Accidentals: C#4, Bb3. Velocity accents: a trailing "!" on the duration plays louder.
 */
const DUR: Record<string, number> = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25 };
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function pitchOf(name: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note name: ${name}`);
  return (Number(m[3]) + 1) * 12 + LETTER[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

export function durationTicks(d: string): number {
  const m = /^([whqes])(\.?)(t?)(!?)$/.exec(d);
  if (!m) throw new Error(`Bad duration: ${d}`);
  let beats = DUR[m[1]!]!;
  if (m[2]) beats *= 1.5;
  if (m[3]) beats *= 2 / 3;
  return Math.round(beats * LESSON_PPQ);
}

export interface Phrase {
  notes: LessonNote[];
  /** Ticks used, for chaining phrases. */
  length: number;
}

/** Parses a phrase starting at `at` (ticks). `hand` marks piano notes. Notes are held 95 % of their value. */
export function phrase(text: string, at = 0, hand?: 'L' | 'R', legato = 0.95): Phrase {
  const notes: LessonNote[] = [];
  let tick = at;
  for (const token of text.trim().split(/\s+/)) {
    if (!token || token === '|') continue;
    const [names, dur, fingers] = token.split(':');
    if (!names || !dur) throw new Error(`Bad token: ${token}`);
    const len = durationTicks(dur);
    if (names !== 'r') {
      const list = names.split('+');
      const f = fingers ?? '';
      list.forEach((n, i) => {
        const note: LessonNote = { tick, length: Math.max(60, Math.round(len * legato)), pitch: pitchOf(n), velocity: dur.endsWith('!') ? 112 : 92 };
        const finger = f[i];
        if (finger !== undefined && finger !== '-') note.finger = Number(finger);
        if (hand) note.hand = hand;
        notes.push(note);
      });
    }
    tick += len;
  }
  return { notes, length: tick - at };
}

/** Repeats a phrase `times` times, one after another. */
export function repeat(text: string, times: number, at = 0, hand?: 'L' | 'R'): Phrase {
  const notes: LessonNote[] = [];
  let tick = at;
  for (let i = 0; i < times; i++) {
    const p = phrase(text, tick, hand);
    notes.push(...p.notes);
    tick += p.length;
  }
  return { notes, length: tick - at };
}

/** Chord symbols, one per bar or "Sym:beats" (e.g. "C G:2 F:2 C"). */
export function chordsOf(text: string, beatsPerBar: number, at = 0): LessonChord[] {
  const out: LessonChord[] = [];
  let tick = at;
  for (const token of text.trim().split(/\s+/)) {
    if (!token || token === '|') continue;
    const [symbol, beats] = token.split(':');
    const len = Math.round((beats ? Number(beats) : beatsPerBar) * LESSON_PPQ);
    if (symbol !== '-') out.push({ tick, length: len, symbol: symbol! });
    tick += len;
  }
  return out;
}

/** Pitch-class root and quality of a chord symbol (C, Am, F#m7, Bb, G7, E5, Dsus4, C/E). */
export function parseChord(symbol: string): { root: number; tones: number[]; bass: number } {
  const m = /^([A-G])(#|b)?([^/]*)(?:\/([A-G])(#|b)?)?$/.exec(symbol);
  if (!m) throw new Error(`Bad chord: ${symbol}`);
  const root = (LETTER[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  const q = m[3] ?? '';
  let tones: number[];
  if (q === '5') tones = [0, 7];
  else if (q === 'm7') tones = [0, 3, 7, 10];
  else if (q === 'maj7') tones = [0, 4, 7, 11];
  else if (q === '7') tones = [0, 4, 7, 10];
  else if (q === 'm') tones = [0, 3, 7];
  else if (q === 'sus4') tones = [0, 5, 7];
  else if (q === 'sus2') tones = [0, 2, 7];
  else if (q === 'dim') tones = [0, 3, 6];
  else if (q === '') tones = [0, 4, 7];
  else throw new Error(`Unknown chord quality: ${symbol}`);
  const bass = m[4] ? (LETTER[m[4]]! + (m[5] === '#' ? 1 : m[5] === 'b' ? -1 : 0) + 12) % 12 : root;
  return { root, tones: tones.map((t) => (root + t) % 12), bass };
}

const NAMES_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const NAMES_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
/** A note's letter name for Easy view (flats in flat keys). */
export function noteName(pitch: number, flats = false): string {
  return (flats ? NAMES_FLAT : NAMES_SHARP)[((pitch % 12) + 12) % 12]!;
}

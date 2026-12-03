import { LESSON_PPQ, type LessonNote } from './types';

/** Standard tuning, string 6 (low E) to string 1 (high E). */
export const TUNING = [40, 45, 50, 55, 59, 64] as const;
/** Open-string pitch of string 1 to 6. */
export const openPitch = (string: number): number => TUNING[6 - string]!;

export interface ChordShape {
  /** Frets from string 6 to string 1; null is a muted string. */
  frets: readonly (number | null)[];
  /** Fingers from string 6 to string 1 (0 open, 1 index to 4 little); null muted. */
  fingers: readonly (number | null)[];
  /** A barre across strings at this fret, with the index finger. */
  barre?: number;
}

const x = null;
/** Every chord the guitar lessons use, in original voicings common to beginner method books. */
export const CHORD_SHAPES: Record<string, ChordShape> = {
  C: { frets: [x, 3, 2, 0, 1, 0], fingers: [x, 3, 2, 0, 1, 0] },
  G: { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3] },
  D: { frets: [x, x, 0, 2, 3, 2], fingers: [x, x, 0, 1, 3, 2] },
  A: { frets: [x, 0, 2, 2, 2, 0], fingers: [x, 0, 1, 2, 3, 0] },
  E: { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0] },
  Am: { frets: [x, 0, 2, 2, 1, 0], fingers: [x, 0, 2, 3, 1, 0] },
  Em: { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0] },
  Dm: { frets: [x, x, 0, 2, 3, 1], fingers: [x, x, 0, 2, 3, 1] },
  E7: { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0] },
  A7: { frets: [x, 0, 2, 0, 2, 0], fingers: [x, 0, 2, 0, 3, 0] },
  D7: { frets: [x, x, 0, 2, 1, 2], fingers: [x, x, 0, 2, 1, 3] },
  G7: { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1] },
  C7: { frets: [x, 3, 2, 3, 1, 0], fingers: [x, 3, 2, 4, 1, 0] },
  B7: { frets: [x, 2, 1, 2, 0, 2], fingers: [x, 2, 1, 3, 0, 4] },
  Am7: { frets: [x, 0, 2, 0, 1, 0], fingers: [x, 0, 2, 0, 1, 0] },
  Em7: { frets: [0, 2, 0, 0, 0, 0], fingers: [0, 2, 0, 0, 0, 0] },
  Dm7: { frets: [x, x, 0, 2, 1, 1], fingers: [x, x, 0, 2, 1, 1] },
  Cmaj7: { frets: [x, 3, 2, 0, 0, 0], fingers: [x, 3, 2, 0, 0, 0] },
  Fmaj7: { frets: [x, x, 3, 2, 1, 0], fingers: [x, x, 3, 2, 1, 0] },
  Dsus4: { frets: [x, x, 0, 2, 3, 3], fingers: [x, x, 0, 1, 3, 4] },
  Asus2: { frets: [x, 0, 2, 2, 0, 0], fingers: [x, 0, 1, 2, 0, 0] },
  'G/B': { frets: [x, 2, 0, 0, 0, 3], fingers: [x, 1, 0, 0, 0, 3] },
  F: { frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], barre: 1 },
  Bm: { frets: [x, 2, 4, 4, 3, 2], fingers: [x, 1, 3, 4, 2, 1], barre: 2 },
  'F#m': { frets: [2, 4, 4, 2, 2, 2], fingers: [1, 3, 4, 1, 1, 1], barre: 2 },
  Bb: { frets: [x, 1, 3, 3, 3, 1], fingers: [x, 1, 2, 3, 4, 1], barre: 1 },
  Cm: { frets: [x, 3, 5, 5, 4, 3], fingers: [x, 1, 3, 4, 2, 1], barre: 3 },
  Gm: { frets: [3, 5, 5, 3, 3, 3], fingers: [1, 3, 4, 1, 1, 1], barre: 3 },
  B: { frets: [x, 2, 4, 4, 4, 2], fingers: [x, 1, 2, 3, 4, 1], barre: 2 },
  E5: { frets: [0, 2, 2, x, x, x], fingers: [0, 1, 2, x, x, x] },
  A5: { frets: [x, 0, 2, 2, x, x], fingers: [x, 0, 1, 2, x, x] },
  D5: { frets: [x, x, 0, 2, 3, x], fingers: [x, x, 0, 1, 2, x] },
  G5: { frets: [3, 5, 5, x, x, x], fingers: [1, 3, 4, x, x, x] },
  C5: { frets: [x, 3, 5, 5, x, x], fingers: [x, 1, 3, 4, x, x] },
  F5: { frets: [1, 3, 3, x, x, x], fingers: [1, 3, 4, x, x, x] },
  B5: { frets: [x, 2, 4, 4, x, x], fingers: [x, 1, 3, 4, x, x] },
  'F#5': { frets: [2, 4, 4, x, x, x], fingers: [1, 3, 4, x, x, x] },
};

/** The sounding notes of a chord shape (string 6 first), with fingering. */
export function shapeNotes(symbol: string): { pitch: number; string: number; fret: number; finger: number }[] {
  const shape = CHORD_SHAPES[symbol];
  if (!shape) throw new Error(`No guitar shape for ${symbol}`);
  const out: { pitch: number; string: number; fret: number; finger: number }[] = [];
  shape.frets.forEach((fret, i) => {
    if (fret === null) return;
    const string = 6 - i;
    out.push({ pitch: openPitch(string) + fret, string, fret, finger: shape.fingers[i] ?? 0 });
  });
  return out;
}

/**
 * Strums chords. `pattern` covers one bar in eighths: D down, U up, - rest (e.g. "D-DU-UDU").
 * `chords` is "G C D G" (one per bar) or "G:2 C:2" (beats). Down strums go low to high, up strums
 * catch the top three strings, each string a few ticks after the last.
 */
export function strum(chords: string, pattern: string, beatsPerBar: number, at = 0, spread = 14): LessonNote[] {
  const notes: LessonNote[] = [];
  const eighth = LESSON_PPQ / 2;
  const slots = pattern.replace(/\s/g, '');
  let tick = at;
  for (const token of chords.trim().split(/\s+/)) {
    const [symbol, beats] = token.split(':');
    const len = Math.round((beats ? Number(beats) : beatsPerBar) * LESSON_PPQ);
    if (symbol !== '-') {
      const tones = shapeNotes(symbol!);
      const strokes: { t: number; dir: 'D' | 'U' }[] = [];
      for (let s = 0; s * eighth < len; s++) {
        const c = slots[(Math.round((tick - at) / eighth) + s) % slots.length];
        if (c === 'D' || c === 'U') strokes.push({ t: tick + s * eighth, dir: c });
      }
      strokes.forEach((stroke, i) => {
        const end = i + 1 < strokes.length ? strokes[i + 1]!.t : tick + len;
        const strings = stroke.dir === 'D' ? tones : tones.slice(-3).reverse();
        strings.forEach((n, k) => {
          notes.push({ tick: stroke.t + k * spread, length: Math.max(60, end - stroke.t - k * spread - 20), pitch: n.pitch, velocity: stroke.dir === 'D' ? 96 : 78, string: n.string, fret: n.fret, finger: n.finger });
        });
      });
    }
    tick += len;
  }
  return notes;
}

/**
 * Fingerpicks chords. `pattern` is one bar of steps, each "B" (the chord's bass string) or a string
 * number 1 to 6, optionally "+"-joined to pinch, e.g. "B 3 2 3 1 3 2 3". Steps are eighths unless
 * `step` says otherwise.
 */
export function pick(chords: string, pattern: string, beatsPerBar: number, at = 0, step = LESSON_PPQ / 2): LessonNote[] {
  const notes: LessonNote[] = [];
  const steps = pattern.trim().split(/\s+/);
  let tick = at;
  for (const token of chords.trim().split(/\s+/)) {
    const [symbol, beats] = token.split(':');
    const len = Math.round((beats ? Number(beats) : beatsPerBar) * LESSON_PPQ);
    const tones = shapeNotes(symbol!);
    const bass = tones[0]!;
    for (let i = 0; i * step < len; i++) {
      const s = steps[i % steps.length]!;
      for (const part of s.split('+')) {
        if (part === '-') continue;
        const tone = part === 'B' ? bass : tones.find((n) => n.string === Number(part));
        if (!tone) continue;
        notes.push({ tick: tick + i * step, length: Math.max(60, len - i * step - 20), pitch: tone.pitch, velocity: part === 'B' ? 90 : 80, string: tone.string, fret: tone.fret, finger: tone.finger });
      }
    }
    tick += len;
  }
  return notes;
}

/**
 * Gives single notes a string, fret and finger in a hand position (the fret of the index finger; 1 is the
 * first position, where open strings are used). Each note takes the lowest fret inside the position.
 */
export function fingerMelody(notes: LessonNote[], position = 1): LessonNote[] {
  return notes.map((n) => {
    const options: { string: number; fret: number }[] = [];
    for (let s = 1; s <= 6; s++) {
      const fret = n.pitch - openPitch(s);
      if (fret < 0 || fret > 20) continue;
      const inside = (fret >= position && fret <= position + 3) || (fret === 0 && position <= 1);
      if (inside) options.push({ string: s, fret });
    }
    if (options.length === 0) {
      // Outside the position: the nearest fret on any string.
      for (let s = 1; s <= 6; s++) {
        const fret = n.pitch - openPitch(s);
        if (fret >= 0 && fret <= 20) options.push({ string: s, fret });
      }
      options.sort((a, b) => Math.abs(a.fret - position) - Math.abs(b.fret - position));
    } else options.sort((a, b) => a.fret - b.fret);
    const best = options[0];
    if (!best) return n;
    const finger = best.fret === 0 ? 0 : Math.max(1, Math.min(4, best.fret - Math.max(1, position) + 1));
    return { ...n, string: best.string, fret: best.fret, finger: n.finger ?? finger };
  });
}

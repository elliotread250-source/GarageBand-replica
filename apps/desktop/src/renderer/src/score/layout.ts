/**
 * Score layout (spec 21): turns MIDI notes into notation. Notes are quantized to sixteenths, split between the
 * treble and bass staves of a grand staff at middle C (or kept on one clef), grouped into chords, given
 * durations that are split at bar lines and tied, with rests in the gaps, spelled in the project's key, and
 * placed on lines and spaces. Everything here is plain data so it can be tested and drawn as SVG or printed.
 */

export const PPQ = 960;
export type Clef = 'treble' | 'bass';
export type ClefMode = 'grand' | 'treble' | 'bass';

export interface ScoreNote {
  id: string;
  tick: number;
  length: number;
  pitch: number;
  velocity: number;
}

/** Note values in sixteenths, longest first (dotted values included). */
const VALUES: readonly { sixteenths: number; base: number; dotted: boolean }[] = [
  { sixteenths: 16, base: 16, dotted: false },
  { sixteenths: 12, base: 8, dotted: true },
  { sixteenths: 8, base: 8, dotted: false },
  { sixteenths: 6, base: 4, dotted: true },
  { sixteenths: 4, base: 4, dotted: false },
  { sixteenths: 3, base: 2, dotted: true },
  { sixteenths: 2, base: 2, dotted: false },
  { sixteenths: 1, base: 1, dotted: false },
];

export interface Duration {
  /** Undotted value in sixteenths: 16 whole, 8 half, 4 quarter, 2 eighth, 1 sixteenth. */
  base: number;
  dotted: boolean;
}

export interface ChordEvent {
  kind: 'chord';
  /** Sixteenth index from the start of the bar. */
  at: number;
  duration: Duration;
  notes: { id: string; pitch: number; step: number; accidental: '#' | 'b' | 'n' | null }[];
  /** Tied into the next event (the note continues). */
  tie: boolean;
}
export interface RestEvent {
  kind: 'rest';
  at: number;
  duration: Duration;
}
export type StaffEvent = ChordEvent | RestEvent;

export interface Bar {
  index: number;
  /** Events per staff (one staff unless grand). */
  staves: StaffEvent[][];
}

export interface ScoreLayout {
  clefs: Clef[];
  /** Key signature: positive sharps, negative flats. */
  fifths: number;
  numerator: number;
  denominator: number;
  sixteenthsPerBar: number;
  bars: Bar[];
}

/** Sharps (positive) or flats (negative) of a key. Minor keys use their relative major. */
export function keyFifths(root: number, mode: 'major' | 'minor'): number {
  const major = mode === 'minor' ? (root + 3) % 12 : root;
  const table = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
  return table[major]!;
}

const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B as letter indices (C=0 ... B=6)
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

/** The letters the key signature raises (+1) or lowers (-1). */
export function keyAlterations(fifths: number): number[] {
  const alter = [0, 0, 0, 0, 0, 0, 0];
  if (fifths > 0) for (const l of SHARP_ORDER.slice(0, fifths)) alter[l] = 1;
  if (fifths < 0) for (const l of FLAT_ORDER.slice(0, -fifths)) alter[l] = -1;
  return alter;
}

/**
 * Spells a pitch in a key: its diatonic step (C4 = 28, one per letter) and the accidental to print, given what
 * the key signature and earlier notes in the bar already say (`barAlter` tracks letters altered in this bar).
 */
export function spell(pitch: number, fifths: number, barAlter: Map<number, number>): { step: number; accidental: '#' | 'b' | 'n' | null } {
  const pc = ((pitch % 12) + 12) % 12;
  const octave = Math.floor(pitch / 12) - 1;
  const keyAlter = keyAlterations(fifths);
  // Prefer the letter the key already alters to this pitch, then the natural letter, then sharp or flat by the key.
  let letter = -1;
  let alter = 0;
  for (let l = 0; l < 7; l++) {
    if ((LETTER_PC[l]! + keyAlter[l]! + 12) % 12 === pc) {
      letter = l;
      alter = keyAlter[l]!;
      break;
    }
  }
  if (letter < 0) {
    const natural = LETTER_PC.indexOf(pc);
    if (natural >= 0) {
      letter = natural;
      alter = 0;
    } else if (fifths >= 0) {
      letter = LETTER_PC.indexOf(pc - 1);
      alter = 1;
    } else {
      letter = LETTER_PC.indexOf((pc + 1) % 12);
      alter = -1;
    }
  }
  // B sharp and C flat cross the octave boundary.
  let oct = octave;
  if (letter === 6 && alter === 1 && pc === 0) oct -= 1;
  if (letter === 0 && alter === -1 && pc === 11) oct += 1;
  const step = oct * 7 + letter;
  const current = barAlter.has(step) ? barAlter.get(step)! : keyAlter[letter]!;
  let accidental: '#' | 'b' | 'n' | null = null;
  if (alter !== current) accidental = alter === 1 ? '#' : alter === -1 ? 'b' : 'n';
  barAlter.set(step, alter);
  return { step, accidental };
}

/** Splits a span of sixteenths into note values, never crossing a beat group boundary needlessly. */
export function splitDuration(at: number, length: number, dots = true): Duration[] {
  const out: Duration[] = [];
  let pos = at;
  let left = length;
  while (left > 0) {
    // The largest value that fits and starts on a position it divides (so a half note sits on beat 1 or 3).
    // Rests take no dots: a quarter rest then a half rest reads better than a dotted half.
    const v = VALUES.find((x) => (dots || !x.dotted) && x.sixteenths <= left && pos % (x.dotted ? x.base : x.sixteenths) === 0) ?? VALUES[VALUES.length - 1]!;
    out.push({ base: v.base, dotted: v.dotted });
    pos += v.sixteenths;
    left -= v.sixteenths;
  }
  return out;
}

const sixteenthsOf = (d: Duration) => d.base + (d.dotted ? d.base / 2 : 0);

/** Lays out notes (ticks from the start of the region's first bar) into bars of notation. */
export function layoutScore(notes: readonly ScoreNote[], o: { numerator: number; denominator: number; fifths: number; clef: ClefMode; bars?: number }): ScoreLayout {
  const per = Math.round((16 * o.numerator) / o.denominator);
  const sixteenth = PPQ / 4;
  const q = notes.map((n) => {
    const start = Math.round(n.tick / sixteenth);
    return { ...n, s: start, e: Math.max(start + 1, Math.round((n.tick + n.length) / sixteenth)) };
  });
  const end = q.reduce((m, n) => Math.max(m, n.e), 0);
  const barCount = Math.max(o.bars ?? 1, Math.ceil(end / per), 1);
  const clefs: Clef[] = o.clef === 'grand' ? ['treble', 'bass'] : [o.clef];
  const staffOf = (pitch: number) => (o.clef === 'grand' ? (pitch >= 60 ? 0 : 1) : 0);
  const bars: Bar[] = Array.from({ length: barCount }, (_, index) => ({ index, staves: clefs.map(() => [] as StaffEvent[]) }));

  clefs.forEach((_, staff) => {
    const mine = q.filter((n) => staffOf(n.pitch) === staff);
    // Onsets on this staff; a chord lasts until the next onset or until its notes end.
    const onsets = [...new Set(mine.map((n) => n.s))].sort((a, b) => a - b);
    const chords = onsets.map((s, i) => {
      const group = mine.filter((n) => n.s === s);
      const next = onsets[i + 1] ?? Infinity;
      const e = Math.min(next, Math.max(...group.map((n) => n.e)));
      return { s, e, notes: group.sort((a, b) => a.pitch - b.pitch) };
    });
    let cursor = 0;
    const emitRest = (from: number, to: number) => {
      for (let b = Math.floor(from / per); b * per < to; b++) {
        const a = Math.max(from, b * per);
        const z = Math.min(to, (b + 1) * per);
        if (z <= a) continue;
        // A whole bar of rest is one whole rest, whatever the meter.
        if (a === b * per && z === (b + 1) * per) bars[b]!.staves[staff]!.push({ kind: 'rest', at: 0, duration: { base: 16, dotted: false } });
        else {
          let pos = a - b * per;
          for (const d of splitDuration(pos, z - a, false)) {
            bars[b]!.staves[staff]!.push({ kind: 'rest', at: pos, duration: d });
            pos += sixteenthsOf(d);
          }
        }
      }
    };
    for (const c of chords) {
      if (c.s > cursor) emitRest(cursor, c.s);
      // Split at bar lines, then into note values, tied together.
      const pieces: { bar: number; at: number; d: Duration }[] = [];
      for (let b = Math.floor(c.s / per); b * per < c.e; b++) {
        const a = Math.max(c.s, b * per);
        const z = Math.min(c.e, (b + 1) * per);
        let pos = a - b * per;
        for (const d of splitDuration(pos, z - a)) {
          pieces.push({ bar: b, at: pos, d });
          pos += sixteenthsOf(d);
        }
      }
      pieces.forEach((p, i) => {
        const bar = bars[p.bar];
        if (!bar) return;
        bar.staves[staff]!.push({ kind: 'chord', at: p.at, duration: p.d, notes: c.notes.map((n) => ({ id: n.id, pitch: n.pitch, step: 0, accidental: null })), tie: i < pieces.length - 1 });
      });
      cursor = Math.max(cursor, c.e);
    }
    if (cursor < barCount * per) emitRest(cursor, barCount * per);
  });

  // Spelling runs bar by bar, so accidentals reset at each bar line.
  for (const bar of bars) {
    bar.staves.forEach((events) => {
      const barAlter = new Map<number, number>();
      for (const ev of events.sort((a, b) => a.at - b.at)) {
        if (ev.kind !== 'chord') continue;
        for (const n of ev.notes) Object.assign(n, spell(n.pitch, o.fifths, barAlter));
      }
    });
  }
  return { clefs, fifths: o.fifths, numerator: o.numerator, denominator: o.denominator, sixteenthsPerBar: per, bars };
}

/** Diatonic step of the bottom line of each clef (E4 for treble, G2 for bass). */
export const BOTTOM_LINE: Record<Clef, number> = { treble: 4 * 7 + 2, bass: 2 * 7 + 4 };

/** The MIDI pitch of a staff position in a key (for note entry): step from the bottom line, in half-spaces. */
export function pitchAtStep(step: number, fifths: number): number {
  const letter = ((step % 7) + 7) % 7;
  const octave = Math.floor(step / 7);
  return (octave + 1) * 12 + LETTER_PC[letter]! + keyAlterations(fifths)[letter]!;
}

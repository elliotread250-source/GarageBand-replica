/**
 * How Did I Play? (spec 19). Notes you play are matched to the lesson's notes: the right pitch close to its
 * time is correct (green), the right pitch a little early or late is a timing error (yellow), anything else
 * is a wrong note (red), and a lesson note nobody played by the time it is well past is missed (red).
 * Audio input is judged by pitch (single notes) or by chroma (chords).
 */

export type NoteResult = 'correct' | 'timing' | 'wrong' | 'missed';

export interface ExpectedNote {
  id: string;
  tick: number;
  pitch: number;
}

export interface ScorerOptions {
  /** Ticks per bar, for the per-bar scores. */
  barTicks: number;
  /** How far off a note may be and still count as on time, and as played at all (ticks). */
  onTime: number;
  late: number;
  /** Guitar and audio input: any octave of the right note counts. */
  anyOctave?: boolean;
}

export interface PlayResult {
  result: 'correct' | 'timing' | 'wrong';
  id?: string;
}

export class LessonScorer {
  readonly results = new Map<string, NoteResult>();
  /** Wrong notes played, for drawing red marks. */
  readonly wrong: { tick: number; pitch: number }[] = [];
  private readonly expected: ExpectedNote[];
  private judgedUpTo = -Infinity;

  constructor(expected: readonly ExpectedNote[], private readonly o: ScorerOptions, private readonly from = 0, private readonly to = Infinity) {
    this.expected = expected.filter((n) => n.tick >= from && n.tick < to).slice().sort((a, b) => a.tick - b.tick);
  }

  private same(a: number, b: number): boolean {
    return this.o.anyOctave ? (a - b) % 12 === 0 : a === b;
  }

  /** A note played at `tick` (lesson time). */
  play(tick: number, pitch: number): PlayResult {
    let best: ExpectedNote | undefined;
    let bestDist = Infinity;
    for (const n of this.expected) {
      if (n.tick > tick + this.o.late) break;
      if (this.results.has(n.id) || !this.same(n.pitch, pitch)) continue;
      const d = Math.abs(n.tick - tick);
      if (d <= this.o.late && d < bestDist) {
        best = n;
        bestDist = d;
      }
    }
    if (!best) {
      this.wrong.push({ tick, pitch });
      return { result: 'wrong' };
    }
    const result = bestDist <= this.o.onTime ? 'correct' : 'timing';
    this.results.set(best.id, result);
    return { result, id: best.id };
  }

  /** Marks lesson notes the playhead has left behind as missed. Returns the ids newly missed. */
  advance(tick: number): string[] {
    const missed: string[] = [];
    for (const n of this.expected) {
      if (n.tick + this.o.late >= tick) break;
      if (n.tick + this.o.late <= this.judgedUpTo) continue;
      if (!this.results.has(n.id)) {
        this.results.set(n.id, 'missed');
        missed.push(n.id);
      }
    }
    this.judgedUpTo = Math.max(this.judgedUpTo, tick - this.o.late);
    return missed;
  }

  /** Points: a correct note 1, a timing error 0.5; each wrong note also counts against you once. */
  private tally(filter: (tick: number) => boolean): { points: number; total: number } {
    let points = 0;
    let total = 0;
    for (const n of this.expected) {
      if (!filter(n.tick)) continue;
      const r = this.results.get(n.id);
      if (!r) continue;
      total++;
      if (r === 'correct') points += 1;
      else if (r === 'timing') points += 0.5;
    }
    for (const w of this.wrong) if (filter(w.tick)) total++;
    return { points, total };
  }

  /** The live score, 0 to 100, over what has been judged so far. */
  percent(): number {
    const { points, total } = this.tally(() => true);
    return total === 0 ? 0 : Math.round((100 * points) / total);
  }

  /** Each bar's score (0 to 1), or null for bars not judged yet or without notes. */
  barScores(bars: number): (number | null)[] {
    return Array.from({ length: bars }, (_, b) => {
      const { points, total } = this.tally((t) => t >= b * this.o.barTicks && t < (b + 1) * this.o.barTicks);
      return total === 0 ? null : points / total;
    });
  }

  /** Counts for the summary. */
  counts(): Record<NoteResult, number> {
    const c: Record<NoteResult, number> = { correct: 0, timing: 0, wrong: this.wrong.length, missed: 0 };
    for (const r of this.results.values()) if (r !== 'wrong') c[r]++;
    return c;
  }

  /** Whether every lesson note in range has been judged. */
  finished(): boolean {
    return this.expected.every((n) => this.results.has(n.id));
  }
}

/** The bars to practise: the run of `length` bars with the lowest average score. */
export function hardestSection(scores: readonly (number | null)[], length = 2): [number, number] | null {
  let best: [number, number] | null = null;
  let bestScore = Infinity;
  for (let b = 0; b + length <= scores.length; b++) {
    const window = scores.slice(b, b + length).filter((s): s is number => s !== null);
    if (window.length === 0) continue;
    const avg = window.reduce((a, s) => a + s, 0) / window.length;
    if (avg < bestScore - 1e-9) {
      bestScore = avg;
      best = [b, b + length];
    }
  }
  return best;
}

export interface HistoryEntry {
  date: string;
  percent: number;
  speed: number;
}

/** The longest run of consecutive attempts at 80 % or better. */
export function bestStreak(history: readonly HistoryEntry[], pass = 80): number {
  let best = 0;
  let run = 0;
  for (const h of history) {
    run = h.percent >= pass ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** A 12-bin chroma vector from a magnitude spectrum (bins from 0 Hz in steps of sampleRate / fftSize). */
export function chroma(magnitudes: ArrayLike<number>, sampleRate: number, fftSize: number, minHz = 60, maxHz = 2000): number[] {
  const out = new Array<number>(12).fill(0);
  const hzPerBin = sampleRate / fftSize;
  for (let i = Math.max(1, Math.floor(minHz / hzPerBin)); i < magnitudes.length && i * hzPerBin <= maxHz; i++) {
    const m = magnitudes[i]!;
    if (m <= 0) continue;
    const midi = 69 + 12 * Math.log2((i * hzPerBin) / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    out[pc] = (out[pc] ?? 0) + m * m;
  }
  const max = Math.max(...out);
  return max > 0 ? out.map((v) => v / max) : out;
}

/** How well a chroma vector matches a set of pitch classes (cosine similarity with the chord's template). */
export function chordMatch(c: readonly number[], pitchClasses: readonly number[]): number {
  const t = new Array<number>(12).fill(0);
  for (const pc of pitchClasses) t[((pc % 12) + 12) % 12] = 1;
  let dot = 0;
  let a = 0;
  let b = 0;
  for (let i = 0; i < 12; i++) {
    dot += c[i]! * t[i]!;
    a += c[i]! * c[i]!;
    b += t[i]! * t[i]!;
  }
  return a === 0 || b === 0 ? 0 : dot / Math.sqrt(a * b);
}

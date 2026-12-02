import { EV } from '@gbr/shared';
import { ParamStore, type ParamSpec, type ProcessContext } from './types';
import { Random } from './util/math';

/**
 * E14: arpeggiator, a MIDI effect in front of any instrument. Held notes (or latched ones) are played one
 * step at a time in the chosen order across 1-4 octaves, at a note value locked to the transport (or to its
 * own clock while stopped, starting on the first key). Gate, swing, velocity as played, fixed or accented,
 * and an optional 16-step pattern with per-step velocity and ties.
 */
export const ARP_ORDERS = ['Up', 'Down', 'Up/Down', 'Random', 'As Played', 'Chord'] as const;
export const ARP_RATES = ['1/4', '1/4.', '1/4T', '1/8', '1/8.', '1/8T', '1/16', '1/16.', '1/16T', '1/32'] as const;
/** Step length in quarter-note beats for each rate. */
const RATE_BEATS = [1, 1.5, 2 / 3, 0.5, 0.75, 1 / 3, 0.25, 0.375, 1 / 6, 0.125];
export const ARP_STEPS = 16;

export const ARP_PARAMS: ParamSpec[] = [
  { id: 'on', name: 'Arpeggiator', min: 0, max: 1, default: 1, curve: 'bool' },
  { id: 'order', name: 'Note Order', min: 0, max: ARP_ORDERS.length - 1, default: 0, curve: 'enum', options: ARP_ORDERS },
  { id: 'rate', name: 'Rate', min: 0, max: ARP_RATES.length - 1, default: 6, curve: 'enum', options: ARP_RATES },
  { id: 'octaves', name: 'Octave Range', min: 1, max: 4, default: 1, curve: 'int' },
  { id: 'gate', name: 'Note Length', min: 0.05, max: 1, default: 0.6 },
  { id: 'swing', name: 'Swing', min: 0, max: 1, default: 0 },
  { id: 'latch', name: 'Latch', min: 0, max: 1, default: 0, curve: 'bool' },
  { id: 'velocityMode', name: 'Velocity', min: 0, max: 2, default: 0, curve: 'enum', options: ['As Played', 'Fixed', 'Accent'] },
  { id: 'fixedVelocity', name: 'Fixed Velocity', min: 1, max: 127, default: 100, curve: 'int' },
  { id: 'pattern', name: 'Step Pattern', min: 0, max: 1, default: 0, curve: 'bool' },
  { id: 'patternLength', name: 'Pattern Length', min: 1, max: ARP_STEPS, default: ARP_STEPS, curve: 'int' },
  ...Array.from({ length: ARP_STEPS }, (_, i): ParamSpec[] => [
    { id: `step${i + 1}On`, name: `Step ${i + 1}`, min: 0, max: 1, default: 1, curve: 'bool' },
    { id: `step${i + 1}Vel`, name: `Step ${i + 1} Velocity`, min: 0, max: 1, default: i % 4 === 0 ? 1 : 0.75 },
    { id: `step${i + 1}Tie`, name: `Step ${i + 1} Tie`, min: 0, max: 1, default: 0, curve: 'bool' },
  ]).flat(),
];

const idx = (id: string): number => ARP_PARAMS.findIndex((p) => p.id === id);
const P = {
  on: idx('on'), order: idx('order'), rate: idx('rate'), octaves: idx('octaves'), gate: idx('gate'), swing: idx('swing'),
  latch: idx('latch'), velocityMode: idx('velocityMode'), fixedVelocity: idx('fixedVelocity'), pattern: idx('pattern'),
  patternLength: idx('patternLength'), step1On: idx('step1On'),
};
const MAX_HELD = 32;
const MAX_SOUNDING = 64;

export class Arpeggiator extends ParamStore {
  readonly typeId = 'arpeggiator';
  private readonly random = new Random(0xa4b);
  /** Keys down (or latched), in the order they were pressed, with their velocities. */
  private readonly held = new Int16Array(MAX_HELD);
  private readonly heldVel = new Int16Array(MAX_HELD);
  private heldCount = 0;
  private keysDown = 0;
  /** The note list being stepped through. */
  private readonly seq = new Int16Array(MAX_HELD * 4 * 2);
  private readonly seqVel = new Int16Array(MAX_HELD * 4 * 2);
  private seqLength = 0;
  private seqDirty = true;
  private index = 0;
  private stepCount = 0;
  /** Notes the arpeggiator is sounding and the beat at which each ends. */
  private readonly soundNote = new Int16Array(MAX_SOUNDING);
  private readonly soundEnd = new Float64Array(MAX_SOUNDING);
  private soundCount = 0;
  /** Free-running clock (beats) while the transport is stopped. */
  private freeBeat = 0;
  private freeRunning = false;
  private nextStepBeat = Number.NaN;
  private lastStepNotes = 0;

  constructor() {
    super(ARP_PARAMS);
  }

  get enabled(): boolean {
    return this.values[P.on]! >= 0.5;
  }

  /** True while it has notes to play or notes sounding (keeps the track from idling). */
  get busy(): boolean {
    return this.heldCount > 0 || this.soundCount > 0;
  }

  reset(): void {
    this.heldCount = 0;
    this.keysDown = 0;
    this.soundCount = 0;
    this.seqDirty = true;
    this.index = 0;
    this.stepCount = 0;
    this.freeRunning = false;
    this.nextStepBeat = Number.NaN;
  }

  private press(note: number, velocity: number): void {
    const latch = this.values[P.latch]! >= 0.5;
    // Latch: a new chord after every key was released replaces the latched one.
    if (latch && this.keysDown === 0) this.heldCount = 0;
    this.keysDown++;
    for (let i = 0; i < this.heldCount; i++) if (this.held[i] === note) return;
    if (this.heldCount < MAX_HELD) {
      this.held[this.heldCount] = note;
      this.heldVel[this.heldCount] = velocity;
      this.heldCount++;
      this.seqDirty = true;
    }
  }

  private lift(note: number): void {
    this.keysDown = Math.max(0, this.keysDown - 1);
    if (this.values[P.latch]! >= 0.5) return;
    for (let i = 0; i < this.heldCount; i++) {
      if (this.held[i] !== note) continue;
      for (let j = i + 1; j < this.heldCount; j++) {
        this.held[j - 1] = this.held[j]!;
        this.heldVel[j - 1] = this.heldVel[j]!;
      }
      this.heldCount--;
      this.seqDirty = true;
      return;
    }
  }

  private build(): void {
    this.seqDirty = false;
    const order = Math.round(this.values[P.order]!);
    const octaves = Math.max(1, Math.round(this.values[P.octaves]!));
    const n = this.heldCount;
    // Sorted copy (insertion sort, n is small), unless notes go as played.
    const notes = this.seq;
    const vels = this.seqVel;
    let len = 0;
    const base: number[] = [];
    for (let i = 0; i < n; i++) base.push(i);
    if (order !== 4) base.sort((a, b) => this.held[a]! - this.held[b]!);
    for (let o = 0; o < octaves; o++) {
      for (const i of base) {
        const note = this.held[i]! + 12 * o;
        if (note > 127) continue;
        notes[len] = note;
        vels[len] = this.heldVel[i]!;
        len++;
      }
    }
    if (order === 1) {
      notes.subarray(0, len).reverse();
      vels.subarray(0, len).reverse();
    } else if (order === 2 && len > 2) {
      // Up then down without repeating the top and bottom notes.
      for (let i = len - 2; i >= 1; i--) {
        notes[len + (len - 2 - i)] = notes[i]!;
        vels[len + (len - 2 - i)] = vels[i]!;
      }
      len = len * 2 - 2;
    }
    this.seqLength = len;
    if (this.index >= len) this.index = 0;
  }

  private stepBeats(): number {
    return RATE_BEATS[Math.round(this.values[P.rate]!)] ?? 0.25;
  }

  // Per-block working state (instance fields so the audio thread allocates nothing).
  private out: Int32Array = new Int32Array(0);
  private outCount = 0;
  private input: Int32Array = new Int32Array(0);
  private inCount = 0;
  private inIndex = 0;
  private playing = false;
  private samplesPerBeat = 22050;
  private blockBeat = 0;
  private frames = 128;

  private emit(offset: number, kind: number, d1: number, d2: number): void {
    if (this.outCount * 4 + 3 >= this.out.length) return;
    const o = this.outCount * 4;
    this.out[o] = offset;
    this.out[o + 1] = kind;
    this.out[o + 2] = d1;
    this.out[o + 3] = d2;
    this.outCount++;
  }

  private offsetOf(beat: number): number {
    const o = Math.round((beat - this.blockBeat) * this.samplesPerBeat);
    return o < 0 ? 0 : o > this.frames - 1 ? this.frames - 1 : o;
  }

  /** Applies incoming events up to `offset`: notes change the held set, everything else passes through. */
  private consumeUntil(offset: number): void {
    const input = this.input;
    while (this.inIndex < this.inCount && input[this.inIndex * 4]! <= offset) {
      const o = this.inIndex * 4;
      const kind = input[o + 1]!;
      if (kind === EV.noteOn && input[o + 3]! > 0) {
        const wasEmpty = this.heldCount === 0;
        this.press(input[o + 2]!, input[o + 3]!);
        // Stopped: the arpeggio starts on the first key.
        if (!this.playing && wasEmpty && !this.freeRunning) {
          this.freeRunning = true;
          this.nextStepBeat = this.blockBeat + input[o]! / this.samplesPerBeat;
          this.index = 0;
          this.stepCount = 0;
        }
      } else if (kind === EV.noteOn || kind === EV.noteOff) this.lift(input[o + 2]!);
      else this.emit(input[o]!, kind, input[o + 2]!, input[o + 3]!);
      this.inIndex++;
    }
  }

  private release(index: number, at: number): void {
    this.emit(at, EV.noteOff, this.soundNote[index]!, 0);
    this.soundNote[index] = this.soundNote[this.soundCount - 1]!;
    this.soundEnd[index] = this.soundEnd[this.soundCount - 1]!;
    this.soundCount--;
  }

  /**
   * Turns the block's incoming events into the arpeggiated stream. Notes in, arpeggio out; controllers,
   * bend and pressure pass through. `out` receives [offset, kind, d1, d2] rows; returns the row count.
   */
  process(input: Int32Array, inCount: number, out: Int32Array, frames: number, ctx: ProcessContext): number {
    this.samplesPerBeat = (ctx.sampleRate * 60) / Math.max(1, ctx.tempo);
    this.playing = ctx.playing;
    if (this.playing) this.freeRunning = false;
    this.blockBeat = this.playing ? ctx.beat : this.freeBeat;
    this.frames = frames;
    this.out = out;
    this.outCount = 0;
    this.input = input;
    this.inCount = inCount;
    this.inIndex = 0;
    const step = this.stepBeats();
    const swing = this.values[P.swing]! * step * (1 / 3);
    const endBeat = this.blockBeat + frames / this.samplesPerBeat;
    // The grid: steps at multiples of the step length (odd steps late by the swing), or the free clock.
    if (this.playing && (Number.isNaN(this.nextStepBeat) || Math.abs(this.nextStepBeat - this.blockBeat) > step * 2)) {
      const k = Math.ceil((this.blockBeat - 1e-9) / step);
      this.nextStepBeat = k * step;
      this.stepCount = k;
    }
    for (;;) {
      if (!this.playing && !this.freeRunning) this.consumeUntil(frames);
      const stepBeat = this.nextStepBeat + (this.stepCount % 2 === 1 ? swing : 0);
      const pending = !Number.isNaN(stepBeat) && stepBeat < endBeat;
      // Note-offs due before this step (or before the block's end).
      const limit = pending ? stepBeat : endBeat;
      for (let i = 0; i < this.soundCount; ) {
        if (this.soundEnd[i]! <= limit) {
          const at = this.soundEnd[i]! < this.blockBeat ? 0 : this.offsetOf(this.soundEnd[i]!);
          this.consumeUntil(at);
          this.release(i, at);
        } else i++;
      }
      if (!pending) break;
      const at = stepBeat < this.blockBeat ? 0 : this.offsetOf(stepBeat);
      this.consumeUntil(at);
      this.fire(stepBeat, step, at);
      this.nextStepBeat += step;
      this.stepCount++;
    }
    this.consumeUntil(frames);
    // Keys released with nothing latched: stop what is still sounding at once.
    if (this.heldCount === 0) {
      while (this.soundCount > 0) this.release(0, frames - 1);
      if (!this.playing) {
        this.freeRunning = false;
        this.nextStepBeat = Number.NaN;
      }
    }
    if (!this.playing) this.freeBeat = endBeat;
    // Events in time order (insertion sort; a handful per block).
    const n = this.outCount;
    for (let i = 1; i < n; i++) {
      for (let j = i; j > 0 && out[(j - 1) * 4]! > out[j * 4]!; j--) {
        for (let f = 0; f < 4; f++) {
          const t = out[(j - 1) * 4 + f]!;
          out[(j - 1) * 4 + f] = out[j * 4 + f]!;
          out[j * 4 + f] = t;
        }
      }
    }
    return n;
  }

  private velocityOf(played: number, stepVel: number, patternOn: boolean): number {
    const mode = Math.round(this.values[P.velocityMode]!);
    if (mode === 1) return Math.round(this.values[P.fixedVelocity]!);
    if (mode === 2) return Math.max(1, Math.round(127 * stepVel));
    return Math.max(1, Math.round(played * (patternOn ? stepVel : 1)));
  }

  private sound(note: number, vel: number, end: number, at: number): void {
    // Retrigger cleanly if this note is still sounding.
    for (let i = 0; i < this.soundCount; i++) {
      if (this.soundNote[i] === note) {
        this.release(i, at);
        break;
      }
    }
    if (this.soundCount >= MAX_SOUNDING) return;
    this.emit(at, EV.noteOn, note, vel);
    this.soundNote[this.soundCount] = note;
    this.soundEnd[this.soundCount] = end;
    this.soundCount++;
    this.lastStepNotes++;
  }

  private fire(beat: number, step: number, at: number): void {
    if (this.heldCount === 0) return;
    if (this.seqDirty) this.build();
    if (this.seqLength === 0) return;
    const v = this.values;
    const patternOn = v[P.pattern]! >= 0.5;
    const length = Math.max(1, Math.round(v[P.patternLength]!));
    const s = this.stepCount % length;
    const base = P.step1On + s * 3;
    const stepOn = !patternOn || v[base]! >= 0.5;
    const tie = patternOn && v[base + 2]! >= 0.5;
    const end = beat + step * v[P.gate]!;
    if (tie && this.soundCount > 0) {
      // A tie holds the previous step's notes through this step.
      for (let i = Math.max(0, this.soundCount - this.lastStepNotes); i < this.soundCount; i++) this.soundEnd[i] = end;
      return;
    }
    if (!stepOn) return;
    const order = Math.round(v[P.order]!);
    const stepVel = patternOn ? v[base + 1]! : this.stepCount % 4 === 0 ? 1 : 0.72;
    this.lastStepNotes = 0;
    if (order === 5) {
      // Chord: every held note on each step, moving up an octave each time within the range.
      const octaves = Math.max(1, Math.round(v[P.octaves]!));
      const o = this.index % octaves;
      for (let i = 0; i < this.heldCount; i++) {
        const note = this.held[i]! + 12 * o;
        if (note <= 127) this.sound(note, this.velocityOf(this.heldVel[i]!, stepVel, patternOn), end, at);
      }
      this.index++;
      return;
    }
    const i = order === 3 ? Math.floor(this.random.next() * this.seqLength) : this.index % this.seqLength;
    this.sound(this.seq[i]!, this.velocityOf(this.seqVel[i]!, stepVel, patternOn), end, at);
    this.index = (this.index + 1) % this.seqLength;
  }
}

/**
 * Renders an arpeggio offline (Render Arpeggio to Region): held notes in, explicit notes out, at the given
 * tempo in ticks (ppq per quarter note).
 */
export function renderArpeggio(
  notes: readonly { tick: number; length: number; note: number; velocity: number }[],
  state: Record<string, number>,
  ppq: number,
): { tick: number; length: number; note: number; velocity: number }[] {
  const arp = new Arpeggiator();
  arp.params.forEach((spec, i) => arp.setParam(i, state[spec.id] ?? spec.default));
  arp.setParam(P.on, 1);
  // Work in a virtual "sample" clock of one sample per tick at 60 BPM × ppq: one beat = ppq samples.
  const sampleRate = ppq;
  const events: [number, number, number, number][] = [];
  for (const n of notes) {
    events.push([n.tick, EV.noteOn, n.note, n.velocity]);
    events.push([n.tick + n.length, EV.noteOff, n.note, 0]);
  }
  events.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const end = Math.max(0, ...notes.map((n) => n.tick + n.length)) + ppq * 4;
  const block = 128;
  const input = new Int32Array(1024 * 4);
  const out = new Int32Array(1024 * 4);
  const result: { tick: number; length: number; note: number; velocity: number }[] = [];
  const open = new Map<number, { tick: number; velocity: number }>();
  let e = 0;
  for (let t = 0; t < end; t += block) {
    let count = 0;
    while (e < events.length && events[e]![0] < t + block) {
      const [tick, kind, d1, d2] = events[e]!;
      input.set([tick - t, kind, d1, d2], count * 4);
      count++;
      e++;
    }
    const n = arp.process(input, count, out, block, { sampleRate, tempo: 60, playing: true, beat: t / ppq });
    for (let i = 0; i < n; i++) {
      const tick = t + out[i * 4]!;
      const kind = out[i * 4 + 1]!;
      const note = out[i * 4 + 2]!;
      if (kind === EV.noteOn) open.set(note, { tick, velocity: out[i * 4 + 3]! });
      else if (kind === EV.noteOff) {
        const start = open.get(note);
        if (start) {
          result.push({ tick: start.tick, length: Math.max(1, tick - start.tick), note, velocity: start.velocity });
          open.delete(note);
        }
      }
    }
  }
  return result.sort((a, b) => a.tick - b.tick || a.note - b.note);
}

const pattern = (steps: string): Record<string, number> => {
  // "x" step on at full, "o" on and soft, "-" rest, "_" tie.
  const out: Record<string, number> = { pattern: 1, patternLength: steps.length };
  [...steps].forEach((c, i) => {
    out[`step${i + 1}On`] = c === '-' ? 0 : 1;
    out[`step${i + 1}Vel`] = c === 'x' ? 1 : 0.6;
    out[`step${i + 1}Tie`] = c === '_' ? 1 : 0;
  });
  return out;
};

/** Arpeggiator presets (the Smart Controls preset menu). Rates index ARP_RATES; orders index ARP_ORDERS. */
export const ARP_PRESETS: readonly { name: string; values: Record<string, number> }[] = [
  { name: 'Up Sixteenths', values: { order: 0, rate: 6, octaves: 1, gate: 0.6 } },
  { name: 'Down Eighths', values: { order: 1, rate: 3, octaves: 1, gate: 0.7 } },
  { name: 'Up and Down, Two Octaves', values: { order: 2, rate: 6, octaves: 2, gate: 0.55 } },
  { name: 'Random Sixteenths', values: { order: 3, rate: 6, octaves: 2, gate: 0.5 } },
  { name: 'As Played Eighths', values: { order: 4, rate: 3, octaves: 1, gate: 0.8 } },
  { name: 'Chord Pulse', values: { order: 5, rate: 3, octaves: 1, gate: 0.45 } },
  { name: 'Triplet Cascade', values: { order: 1, rate: 5, octaves: 3, gate: 0.6 } },
  { name: 'Dotted Eighths', values: { order: 0, rate: 4, octaves: 2, gate: 0.7 } },
  { name: 'Octave Climber', values: { order: 0, rate: 6, octaves: 4, gate: 0.5 } },
  { name: 'Thirty-Second Rush', values: { order: 2, rate: 9, octaves: 2, gate: 0.5 } },
  { name: 'Swung Sixteenths', values: { order: 0, rate: 6, octaves: 1, gate: 0.6, swing: 0.6 } },
  { name: 'Accent Groove', values: { order: 0, rate: 6, octaves: 1, gate: 0.5, velocityMode: 2, ...pattern('xooxooxoxooxooxo') } },
  { name: 'Gated Steps', values: { order: 0, rate: 6, octaves: 1, gate: 0.4, ...pattern('x-x-xx-x-x-xx-xo') } },
  { name: 'Syncopated Ties', values: { order: 4, rate: 6, octaves: 1, gate: 0.9, ...pattern('x_-x_-x-x_-x_-x-') } },
  { name: 'Latched Pad Pulse', values: { order: 5, rate: 3, octaves: 1, gate: 0.85, latch: 1 } },
  { name: 'Quarter Notes', values: { order: 0, rate: 0, octaves: 1, gate: 0.9 } },
];

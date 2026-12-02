import { type Effect, type Instrument, ParamStore, type ParamSpec, type ProcessContext } from '../types';
import { dbToGain } from '../util/math';
import { VOICE_MODE, VoiceAllocator, type VoiceLike } from './voices';

/** A voice that mixes itself into the instrument's 64-bit mix buffers. */
export interface PolyVoice extends VoiceLike {
  /** Adds `n` samples at `offset`. Sets `active` false once silent. */
  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number, ctx: ProcessContext): void;
  /** Stops at once (reset, all-sound-off). */
  kill(): void;
}

/** Parameters every new engine shares (spec 12): output level, bend range, voice mode and glide. */
export function commonParams(polyphony = 16): ParamSpec[] {
  return [
    { id: 'level', name: 'Level', min: -60, max: 24, default: 0, unit: 'dB', curve: 'db' },
    { id: 'bendRange', name: 'Pitch Bend Range', min: 0, max: 24, default: 2, unit: 'st', curve: 'int' },
    { id: 'transpose', name: 'Transpose', min: -36, max: 36, default: 0, unit: 'st', curve: 'int' },
    { id: 'voiceMode', name: 'Voice Mode', min: 0, max: 2, default: 0, curve: 'enum', options: ['Poly', 'Mono', 'Legato'] },
    { id: 'glide', name: 'Glide', min: 0, max: 2, default: 0, unit: 's', curve: 'linear' },
    { id: 'polyphony', name: 'Polyphony', min: 1, max: polyphony, default: polyphony, curve: 'int', automatable: false },
  ];
}

/**
 * Shared plumbing for the polyphonic engines (E3..E13): voice allocation and stealing, sustain and
 * sostenuto, mod wheel, expression, pitch bend, aftertouch, glide bookkeeping, idle detection and output
 * level. Engines supply the voices, derive their parameters in `update()` and may add instrument-level
 * processing in `post()`.
 */
export abstract class PolyInstrument<V extends PolyVoice> extends ParamStore implements Instrument {
  abstract override readonly typeId: string;
  protected readonly voices: V[] = [];
  protected readonly allocator: VoiceAllocator<V>;
  protected dirty = true;
  protected readonly mixL = new Float64Array(128);
  protected readonly mixR = new Float64Array(128);
  /** Samples of instrument-level tail (effects inside the instrument) still to render after the last voice. */
  protected tailSamples = 4096;
  private tail = 0;
  private outGain = 1;
  readonly sampleRate: number;
  modWheel = 0;
  expression = 1;
  pressure = 0;
  /** Pitch bend in semitones (already scaled by the range). */
  bendSemis = 0;
  private bendNorm = 0;
  /** Glide: the note the next voice slides from (-1 = none) and the glide time in seconds. */
  lastNote = -1;
  glideTime = 0;
  tempo = 120;
  /** Transpose in semitones, and the shift each held key was started with (so its note-off finds it). */
  private transpose = 0;
  private readonly keyShift = new Int8Array(128);

  constructor(params: ParamSpec[], sampleRate: number, makeVoice: (owner: PolyInstrument<V>, index: number) => V, maxVoices: number) {
    super(params);
    this.sampleRate = sampleRate;
    for (let i = 0; i < maxVoices; i++) this.voices.push(makeVoice(this, i));
    this.allocator = new VoiceAllocator(this.voices, maxVoices);
  }

  protected value(id: string): number {
    const i = this.indexOf(id);
    return i >= 0 ? this.values[i]! : 0;
  }
  private ids: Map<string, number> | null = null;
  protected indexOf(id: string): number {
    this.ids ??= new Map(this.params.map((p, i) => [p.id, i]));
    return this.ids.get(id) ?? -1;
  }

  protected override paramChanged(): void {
    this.dirty = true;
  }

  /** Derives the engine's working values from its parameters (never on every sample). */
  protected abstract update(): void;

  /** Instrument-level processing on the mixed voices (tremolo, chorus, rotary...). */
  protected post(_l: Float64Array, _r: Float64Array, _n: number, _ctx: ProcessContext): void {}

  private refresh(): void {
    this.dirty = false;
    this.outGain = dbToGain(this.value('level'));
    const mode = Math.round(this.value('voiceMode'));
    this.allocator.mode = mode === 1 ? VOICE_MODE.mono : mode === 2 ? VOICE_MODE.legato : VOICE_MODE.poly;
    this.allocator.polyphony = Math.max(1, Math.min(this.voices.length, Math.round(this.value('polyphony')) || this.voices.length));
    this.glideTime = this.value('glide');
    this.transpose = Math.round(this.value('transpose'));
    this.bendSemis = this.bendNorm * this.value('bendRange');
    this.update();
  }

  noteOn(note: number, velocity: number): void {
    if (this.dirty) this.refresh();
    if (note < 0 || note > 127) return;
    const played = note + this.transpose;
    if (played < 0 || played > 127) return;
    this.keyShift[note] = this.transpose;
    this.allocator.noteOn(played, velocity);
    this.lastNote = played;
    this.tail = this.tailSamples;
  }
  noteOff(note: number): void {
    if (note < 0 || note > 127) return;
    this.allocator.noteOff(note + this.keyShift[note]!);
  }
  controlChange(controller: number, value: number): void {
    switch (controller) {
      case 1: this.modWheel = value / 127; break;
      case 11: this.expression = value / 127; break;
      case 64: this.allocator.setSustain(value >= 64); break;
      case 66: this.allocator.setSostenuto(value >= 64); break;
      case 120:
      case 123: this.allNotesOff(); break;
      default: this.onController(controller, value);
    }
  }
  /** Engine-specific controllers (rotary speed, hi-hat openness, articulations...). */
  protected onController(_controller: number, _value: number): void {}
  pitchBend(value: number): void {
    this.bendNorm = value < -1 ? -1 : value > 1 ? 1 : value;
    this.bendSemis = this.bendNorm * this.value('bendRange');
  }
  aftertouch(value: number): void {
    this.pressure = value < 0 ? 0 : value > 1 ? 1 : value;
  }
  allNotesOff(): void {
    this.allocator.allNotesOff();
  }
  reset(): void {
    this.allocator.allNotesOff();
    for (const v of this.voices) {
      v.kill();
      v.active = false;
      v.releasing = false;
    }
    this.modWheel = 0;
    this.expression = 1;
    this.pressure = 0;
    this.bendNorm = 0;
    this.bendSemis = 0;
    this.lastNote = -1;
    this.tail = 0;
    this.resetEngine();
  }
  /** Clears instrument-level state (delay lines, LFO phases). */
  protected resetEngine(): void {}

  isIdle(): boolean {
    return this.tail <= 0 && this.allocator.activeCount() === 0;
  }

  process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    if (this.dirty) this.refresh();
    this.tempo = ctx.tempo;
    const l = this.mixL;
    const r = this.mixR;
    l.fill(0, 0, frames);
    r.fill(0, 0, frames);
    let any = false;
    for (const v of this.voices) {
      if (!v.active) continue;
      any = true;
      v.render(l, r, 0, frames, ctx);
    }
    if (any) this.tail = this.tailSamples;
    else if (this.tail > 0) this.tail -= frames;
    if (any || this.tail > 0) this.post(l, r, frames, ctx);
    const g = this.outGain * this.expression;
    for (let i = 0; i < frames; i++) {
      outL[offset + i] = l[i]! * g;
      outR[offset + i] = r[i]! * g;
    }
  }
}

/** Sine table for oscillators and operators (4096 points, read with linear interpolation). */
export const SINE_SIZE = 4096;
export const SINE = (() => {
  const t = new Float64Array(SINE_SIZE + 1);
  for (let i = 0; i <= SINE_SIZE; i++) t[i] = Math.sin((2 * Math.PI * i) / SINE_SIZE);
  return t;
})();

/** sin(2π·phase) for any phase, by table. */
export function sine(phase: number): number {
  const p = (phase - Math.floor(phase)) * SINE_SIZE;
  const i = p | 0;
  const f = p - i;
  return SINE[i]! + (SINE[i + 1]! - SINE[i]!) * f;
}

/** Glide helper: a voice's pitch slides from `from` to `to` (semitones) over `time` seconds. */
export class Glide {
  current = 0;
  target = 0;
  private step = 0;
  start(from: number, to: number, time: number, sampleRate: number, controlStep = 1): void {
    this.target = to;
    if (from < 0 || time <= 0.0005) {
      this.current = to;
      this.step = 0;
      return;
    }
    this.current = from;
    this.step = ((to - from) * controlStep) / (time * sampleRate);
  }
  next(): number {
    if (this.step !== 0) {
      this.current += this.step;
      if ((this.step > 0 && this.current >= this.target) || (this.step < 0 && this.current <= this.target)) {
        this.current = this.target;
        this.step = 0;
      }
    }
    return this.current;
  }
}

/** Runs a built-in effect inside an instrument on its 64-bit mix buffers (EP phaser, organ rotary...). */
export class InsertFx {
  private readonly l = new Float32Array(128);
  private readonly r = new Float32Array(128);
  private readonly index: Map<string, number>;
  constructor(readonly effect: Effect) {
    this.index = new Map(effect.params.map((p, i) => [p.id, i]));
  }
  /** Sets several parameters (when the instrument's own parameters change, not per block). */
  set(values: Record<string, number>): void {
    for (const id in values) this.setOne(id, values[id]!);
  }
  /** Sets one parameter without allocating (safe per block). */
  setOne(id: string, value: number): void {
    const i = this.index.get(id);
    if (i !== undefined) this.effect.setParam(i, value);
  }
  run(mixL: Float64Array, mixR: Float64Array, n: number, ctx: ProcessContext, mix = 1): void {
    const l = this.l;
    const r = this.r;
    for (let i = 0; i < n; i++) {
      l[i] = mixL[i]!;
      r[i] = mixR[i]!;
    }
    this.effect.process(l, r, n, ctx);
    if (mix >= 1) {
      for (let i = 0; i < n; i++) {
        mixL[i] = l[i]!;
        mixR[i] = r[i]!;
      }
    } else {
      for (let i = 0; i < n; i++) {
        mixL[i] = mixL[i]! + (l[i]! - mixL[i]!) * mix;
        mixR[i] = mixR[i]! + (r[i]! - mixR[i]!) * mix;
      }
    }
  }
  reset(): void {
    this.effect.reset();
  }
}

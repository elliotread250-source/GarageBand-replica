/** Contracts every sound generator and processor in the engine implements. */

export type ParamCurve = 'linear' | 'exp' | 'db' | 'int' | 'bool' | 'enum';

export interface ParamSpec {
  /** Stable id used in patches, automation and Smart Controls maps. */
  id: string;
  name: string;
  min: number;
  max: number;
  default: number;
  unit?: string;
  curve?: ParamCurve;
  /** Labels for 'enum' params, index = value. */
  options?: readonly string[];
  /** False for parameters that must not be automated (rare). */
  automatable?: boolean;
}

export interface ProcessContext {
  sampleRate: number;
  /** Tempo at the start of the block, in BPM (for tempo-synced LFOs, delays, arpeggios). */
  tempo: number;
  /** True while the transport is running. */
  playing: boolean;
  /** Transport position at the start of the block, in quarter-note beats. */
  beat: number;
}

/** A parameterised DSP unit. Parameters are addressed by index for speed and by id for storage. */
export interface Processor {
  readonly typeId: string;
  readonly params: readonly ParamSpec[];
  setParam(index: number, value: number): void;
  getParam(index: number): number;
  /** Clears all internal state (voices, delay lines, envelopes). */
  reset(): void;
}

export interface Instrument extends Processor {
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  /** MIDI continuous controller (0-127 value). */
  controlChange(controller: number, value: number): void;
  /** -1..1 */
  pitchBend(value: number): void;
  /** Channel pressure 0..1 */
  aftertouch(value: number): void;
  allNotesOff(): void;
  /** Writes `frames` samples starting at `offset` (overwrites, does not add). */
  process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void;
  /** True when no voice is sounding and no internal tail remains. */
  isIdle(): boolean;
}

export interface Effect extends Processor {
  /** Processes in place. */
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void;
  /** Latency in samples, for plug-in delay compensation. */
  readonly latency: number;
  /** How long the effect keeps sounding after its input stops, in seconds. */
  tailSeconds(): number;
  /** MIDI controllers played to the track (Pedalboard macros). */
  controlChange?(controller: number, value: number): void;
}

export type ParamValues = Record<string, number>;

export function paramIndex(p: Processor, id: string): number {
  const params = p.params;
  for (let i = 0; i < params.length; i++) if (params[i]!.id === id) return i;
  return -1;
}

export function getState(p: Processor): ParamValues {
  const out: ParamValues = {};
  p.params.forEach((spec, i) => {
    out[spec.id] = p.getParam(i);
  });
  return out;
}

export function setState(p: Processor, state: ParamValues | undefined): void {
  p.params.forEach((spec, i) => {
    const v = state?.[spec.id];
    p.setParam(i, typeof v === 'number' && Number.isFinite(v) ? v : spec.default);
  });
}

/** Base class that stores parameter values and clamps writes to each parameter's range. */
export abstract class ParamStore implements Processor {
  abstract readonly typeId: string;
  readonly params: readonly ParamSpec[];
  protected readonly values: Float64Array;

  constructor(params: readonly ParamSpec[]) {
    this.params = params;
    this.values = new Float64Array(params.length);
    for (let i = 0; i < params.length; i++) this.values[i] = params[i]!.default;
  }

  setParam(index: number, value: number): void {
    const spec = this.params[index];
    if (!spec || !Number.isFinite(value)) return;
    let v = value < spec.min ? spec.min : value > spec.max ? spec.max : value;
    if (spec.curve === 'int' || spec.curve === 'enum' || spec.curve === 'bool') v = Math.round(v);
    if (this.values[index] === v) return;
    this.values[index] = v;
    this.paramChanged(index, v);
  }

  getParam(index: number): number {
    return this.values[index] ?? 0;
  }

  /** Called after a parameter value changes. */
  protected paramChanged(_index: number, _value: number): void {}

  abstract reset(): void;
}

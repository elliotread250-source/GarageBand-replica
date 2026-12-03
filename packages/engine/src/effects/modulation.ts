import { Biquad } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { EnvelopeFollower } from '../dsp/follower';
import { LFO_SHAPES, Lfo, lfoHz } from '../dsp/lfo';
import { type Effect, ParamStore, type ProcessContext } from '../types';
import { SYNC_LABELS } from '../util/sync';

const MAX_MS = 60;

/** Shared modulated-delay core for chorus, flanger and modulation delay. */
abstract class ModDelay extends ParamStore implements Effect {
  abstract override readonly typeId: string;
  abstract process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void;
  readonly latency = 0;
  protected readonly dl: DelayLine;
  protected readonly dr: DelayLine;
  protected readonly lfo = new Lfo();
  protected fbL = 0;
  protected fbR = 0;
  constructor(protected readonly sampleRate: number, params: ConstructorParameters<typeof ParamStore>[0]) {
    super(params);
    this.dl = new DelayLine(Math.ceil((MAX_MS / 1000) * sampleRate) + 8);
    this.dr = new DelayLine(Math.ceil((MAX_MS / 1000) * sampleRate) + 8);
  }
  /** One modulated stereo delay pass: base and depth in ms, LFO in Hz, feedback, mix, stereo phase 0..1. */
  protected run(l: Float32Array, r: Float32Array, frames: number, baseMs: number, depthMs: number, hz: number, feedback: number, mix: number, phase: number, dry = 1 - mix * 0.5): void {
    const sr = this.sampleRate;
    for (let i = 0; i < frames; i++) {
      const m = this.lfo.next(hz, sr);
      const p2 = Math.sin(2 * Math.PI * (this.lfo.phase + phase));
      const dL = Math.max(1, ((baseMs + depthMs * (0.5 + 0.5 * m)) / 1000) * sr);
      const dR = Math.max(1, ((baseMs + depthMs * (0.5 + 0.5 * p2)) / 1000) * sr);
      const x = l[i]!;
      const y = r[i]!;
      this.dl.write(x + this.fbL * feedback);
      this.dr.write(y + this.fbR * feedback);
      const wl = this.dl.read(dL);
      const wr = this.dr.read(dR);
      this.fbL = wl;
      this.fbR = wr;
      l[i] = x * dry + wl * mix;
      r[i] = y * dry + wr * mix;
    }
  }
  tailSeconds(): number {
    return 0.1;
  }
  reset(): void {
    this.dl.reset();
    this.dr.reset();
    this.fbL = this.fbR = 0;
    this.lfo.reset();
  }
}

export class Chorus extends ModDelay {
  readonly typeId = 'chorus';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'rate', name: 'Rate', min: 0.05, max: 10, default: 0.8, unit: 'Hz', curve: 'exp' },
      { id: 'intensity', name: 'Intensity', min: 0, max: 1, default: 0.5 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.run(l, r, frames, 8, 12 * v[1]!, v[0]!, 0, v[2]!, 0.25);
  }
}

export class Flanger extends ModDelay {
  readonly typeId = 'flanger';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'rate', name: 'Rate', min: 0.02, max: 10, default: 0.25, unit: 'Hz', curve: 'exp' },
      { id: 'intensity', name: 'Intensity', min: 0, max: 1, default: 0.6 },
      { id: 'feedback', name: 'Feedback', min: -0.95, max: 0.95, default: 0.5 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.run(l, r, frames, 0.5, 6 * v[1]!, v[0]!, v[2]!, v[3]!, 0.25);
  }
}

export class ModulationDelay extends ModDelay {
  readonly typeId = 'mod-delay';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'rate', name: 'Rate', min: 0.02, max: 10, default: 0.5, unit: 'Hz', curve: 'exp' },
      { id: 'depth', name: 'Depth', min: 0, max: 1, default: 0.3 },
      { id: 'delay', name: 'Delay', min: 1, max: 40, default: 12, unit: 'ms' },
      { id: 'feedback', name: 'Feedback', min: -0.95, max: 0.95, default: 0.2 },
      { id: 'antiPitch', name: 'Anti-Pitch', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    // Anti-Pitch slows the sweep so the pitch wobble stays below about 5 cents.
    const rate = v[4]! >= 0.5 ? Math.min(v[0]!, 0.15) : v[0]!;
    this.run(l, r, frames, v[2]!, 10 * v[1]!, rate, v[3]!, v[5]!, 0.5);
  }
}

/** Ensemble: eight detuned voices with their own LFO phases and two rates (lush string-machine chorus). */
export class Ensemble extends ParamStore implements Effect {
  readonly typeId = 'ensemble';
  readonly latency = 0;
  private readonly dl: DelayLine;
  private readonly lfos = Array.from({ length: 8 }, () => new Lfo());
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'voices', name: 'Voices', min: 2, max: 8, default: 6, curve: 'int' },
      { id: 'rate', name: 'Rate', min: 0.05, max: 6, default: 0.6, unit: 'Hz', curve: 'exp' },
      { id: 'depth', name: 'Intensity', min: 0, max: 1, default: 0.5 },
      { id: 'phase', name: 'Phase', min: 0, max: 1, default: 0.5 },
      { id: 'spread', name: 'Spread', min: 0, max: 1, default: 0.8 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5 },
    ]);
    this.dl = new DelayLine(Math.ceil(0.05 * sampleRate));
    this.lfos.forEach((lfo, i) => (lfo.phase = i / 8));
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const n = v[0]! | 0;
    const sr = this.sampleRate;
    for (let i = 0; i < frames; i++) {
      const x = (l[i]! + r[i]!) * 0.5;
      this.dl.write(x);
      let wl = 0;
      let wr = 0;
      for (let k = 0; k < n; k++) {
        const rate = v[1]! * (1 + (k % 3) * 0.37);
        const m = this.lfos[k]!.next(rate, sr, 0, v[3]! * (k / n));
        const d = ((7 + k * 1.3 + m * 6 * v[2]!) / 1000) * sr;
        const s = this.dl.read(Math.max(1, d));
        const pan = n > 1 ? (k / (n - 1) - 0.5) * v[4]! : 0;
        wl += s * (0.5 - pan);
        wr += s * (0.5 + pan);
      }
      const norm = 2 / n;
      l[i] = l[i]! * (1 - v[5]! * 0.5) + wl * norm * v[5]!;
      r[i] = r[i]! * (1 - v[5]! * 0.5) + wr * norm * v[5]!;
    }
  }
  tailSeconds(): number {
    return 0.1;
  }
  reset(): void {
    this.dl.reset();
  }
}

/** Phaser: 4-12 first-order allpass stages swept between a floor and a ceiling. */
export class Phaser extends ParamStore implements Effect {
  readonly typeId: string = 'phaser';
  readonly latency = 0;
  private readonly zL = new Float64Array(12);
  private readonly zR = new Float64Array(12);
  private readonly lfo = new Lfo();
  private fbL = 0;
  private fbR = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'rate', name: 'Rate', min: 0.02, max: 10, default: 0.4, unit: 'Hz', curve: 'exp' },
      { id: 'sync', name: 'Sync', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'division', name: 'Note Value', min: 0, max: SYNC_LABELS.length - 1, default: 5, curve: 'enum', options: SYNC_LABELS },
      { id: 'depth', name: 'Depth', min: 0, max: 1, default: 0.8 },
      { id: 'stages', name: 'Stages', min: 4, max: 12, default: 6, curve: 'int' },
      { id: 'feedback', name: 'Feedback', min: -0.9, max: 0.9, default: 0.4 },
      { id: 'floor', name: 'Sweep Floor', min: 40, max: 2000, default: 200, unit: 'Hz', curve: 'exp' },
      { id: 'ceiling', name: 'Sweep Ceiling', min: 500, max: 16000, default: 4000, unit: 'Hz', curve: 'exp' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    const hz = lfoHz(v[1]! >= 0.5, v[0]!, v[2]!, ctx.tempo);
    const stages = v[4]! | 0;
    const fb = v[5]!;
    const lo = Math.log(v[6]!);
    const hi = Math.log(Math.max(v[6]! * 1.1, v[7]!));
    for (let i = 0; i < frames; i++) {
      const m = 0.5 + 0.5 * this.lfo.next(hz, sr) * v[3]!;
      const mr = 0.5 + 0.5 * Math.sin(2 * Math.PI * (this.lfo.phase + 0.25)) * v[3]!;
      const coef = (f: number) => {
        const t = Math.tan((Math.PI * f) / sr);
        return (t - 1) / (t + 1);
      };
      const aL = coef(Math.exp(lo + (hi - lo) * m));
      const aR = coef(Math.exp(lo + (hi - lo) * mr));
      let yl = l[i]! + this.fbL * fb;
      let yr = r[i]! + this.fbR * fb;
      for (let s = 0; s < stages; s++) {
        const ol = aL * yl + this.zL[s]!;
        this.zL[s] = yl - aL * ol;
        yl = ol;
        const or = aR * yr + this.zR[s]!;
        this.zR[s] = yr - aR * or;
        yr = or;
      }
      this.fbL = yl;
      this.fbR = yr;
      // Equal parts dry and phase-shifted at full mix: that sum is what makes the notches.
      const mix = v[8]! * 0.5;
      l[i] = l[i]! * (1 - mix) + yl * mix;
      r[i] = r[i]! * (1 - mix) + yr * mix;
    }
    for (let s = 0; s < 12; s++) {
      if (Math.abs(this.zL[s]!) < 1e-20) this.zL[s] = 0;
      if (Math.abs(this.zR[s]!) < 1e-20) this.zR[s] = 0;
    }
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    this.zL.fill(0);
    this.zR.fill(0);
    this.fbL = this.fbR = 0;
  }
}

/** Microphaser: a small, quick 4-stage phaser with a single intensity control. */
export class Microphaser extends Phaser {
  override readonly typeId = 'microphaser';
  constructor(sr = 44100) {
    super(sr);
    this.setParam(4, 4);
    this.setParam(3, 0.7);
  }
}

/** Tremolo / auto-pan: amplitude LFO with shape, smoothing and stereo phase. */
export class Tremolo extends ParamStore implements Effect {
  readonly typeId = 'tremolo';
  readonly latency = 0;
  private readonly lfo = new Lfo();
  private readonly lfoR = new Lfo();
  private smL = 1;
  private smR = 1;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'rate', name: 'Rate', min: 0.1, max: 20, default: 5, unit: 'Hz', curve: 'exp' },
      { id: 'sync', name: 'Sync', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'division', name: 'Note Value', min: 0, max: SYNC_LABELS.length - 1, default: 8, curve: 'enum', options: SYNC_LABELS },
      { id: 'depth', name: 'Depth', min: 0, max: 1, default: 0.5 },
      { id: 'shape', name: 'Shape', min: 0, max: LFO_SHAPES.length - 1, default: 0, curve: 'enum', options: LFO_SHAPES },
      { id: 'smoothing', name: 'Smoothing', min: 0, max: 1, default: 0.3 },
      { id: 'phase', name: 'Stereo Phase', min: 0, max: 1, default: 0 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    const hz = lfoHz(v[1]! >= 0.5, v[0]!, v[2]!, ctx.tempo);
    const depth = v[3]!;
    const shape = v[4]! | 0;
    const smooth = 1 - Math.exp(-1 / ((0.0005 + v[5]! * 0.02) * sr));
    const lfoR = this.lfoR;
    for (let i = 0; i < frames; i++) {
      lfoR.phase = this.lfo.phase;
      const m = this.lfo.next(hz, sr, shape);
      const mr = lfoR.next(0, sr, shape, v[6]!);
      const gL = 1 - depth * (0.5 - 0.5 * m);
      const gR = 1 - depth * (0.5 - 0.5 * mr);
      this.smL += (gL - this.smL) * smooth;
      this.smR += (gR - this.smR) * smooth;
      l[i] = l[i]! * this.smL;
      r[i] = r[i]! * this.smR;
    }
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {
    this.lfo.reset();
    this.smL = this.smR = 1;
  }
}

/** Rotor cabinet: horn and drum rotating at chorale/tremolo speeds with acceleration, as on tonewheel organs. */
export class RotorCabinet extends ParamStore implements Effect {
  readonly typeId = 'rotor';
  readonly latency = 0;
  private readonly cross = new Biquad();
  private readonly crossH = new Biquad();
  private readonly dh: DelayLine;
  private readonly dd: DelayLine;
  private hornPhase = 0;
  private drumPhase = 0;
  private hornHz = 0.8;
  private drumHz = 0.7;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'speed', name: 'Speed', min: 0, max: 2, default: 0, curve: 'enum', options: ['Slow', 'Brake', 'Fast'] },
      { id: 'accel', name: 'Acceleration', min: 0.1, max: 5, default: 1.2, unit: 's', curve: 'exp' },
      { id: 'balance', name: 'Horn/Drum Balance', min: 0, max: 1, default: 0.5 },
      { id: 'distance', name: 'Mic Distance', min: 0, max: 1, default: 0.5 },
      { id: 'angle', name: 'Mic Angle', min: 0, max: 1, default: 0.6 },
      { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0.1 },
    ]);
    this.dh = new DelayLine(Math.ceil(0.004 * sampleRate) + 8);
    this.dd = new DelayLine(Math.ceil(0.004 * sampleRate) + 8);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.cross.set('lowpass', 800, 0.71, 0, sr);
    this.crossH.set('highpass', 800, 0.71, 0, sr);
    const speed = v[0]! | 0;
    const targetHorn = speed === 2 ? 6.6 : speed === 1 ? 0 : 0.8;
    const targetDrum = speed === 2 ? 5.9 : speed === 1 ? 0 : 0.66;
    const k = 1 - Math.exp(-frames / (v[1]! * sr));
    this.hornHz += (targetHorn - this.hornHz) * k;
    this.drumHz += (targetDrum - this.drumHz) * k * 0.5;
    const width = 0.3 + v[4]! * 0.7;
    const am = 0.15 + (1 - v[3]!) * 0.35;
    const drive = 1 + v[5]! * 4;
    for (let i = 0; i < frames; i++) {
      const x = Math.tanh(((l[i]! + r[i]!) * 0.5) * drive) / Math.tanh(drive);
      const low = this.cross.tickL(x);
      const high = this.crossH.tickL(x);
      this.hornPhase = (this.hornPhase + this.hornHz / sr) % 1;
      this.drumPhase = (this.drumPhase + this.drumHz / sr) % 1;
      const hs = Math.sin(2 * Math.PI * this.hornPhase);
      const ds = Math.sin(2 * Math.PI * this.drumPhase);
      this.dh.write(high);
      this.dd.write(low);
      // Doppler (delay modulation) plus amplitude modulation, panned by the rotor's angle.
      const h = this.dh.read(1 + (1 + hs) * 0.0012 * sr);
      const d = this.dd.read(1 + (1 + ds) * 0.0008 * sr);
      const hl = h * (1 - am * hs) * (0.5 + 0.5 * hs * width);
      const hr = h * (1 - am * hs) * (0.5 - 0.5 * hs * width);
      const dl = d * (1 - am * 0.6 * ds) * (0.5 + 0.3 * ds * width);
      const dr = d * (1 - am * 0.6 * ds) * (0.5 - 0.3 * ds * width);
      const b = v[2]!;
      l[i] = (hl * b + dl * (1 - b)) * 2;
      r[i] = (hr * b + dr * (1 - b)) * 2;
    }
    this.cross.flush();
    this.crossH.flush();
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    this.cross.reset();
    this.crossH.reset();
    this.dh.reset();
    this.dd.reset();
  }
}

/** Scanner vibrato: V1-V3 vibrato and C1-C3 chorus (vibrato mixed with the dry signal). */
export class ScannerVibrato extends ModDelay {
  readonly typeId = 'scanner-vibrato';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'type', name: 'Type', min: 0, max: 5, default: 3, curve: 'enum', options: ['V1', 'V2', 'V3', 'C1', 'C2', 'C3'] },
      { id: 'rate', name: 'Rate', min: 4, max: 9, default: 6.9, unit: 'Hz' },
      { id: 'depth', name: 'Depth', min: 0, max: 1, default: 1 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const type = v[0]! | 0;
    const level = [0.35, 0.65, 1][type % 3]! * v[2]!;
    const chorus = type >= 3;
    // V: the delayed signal only (pure vibrato); C: mixed with the dry signal (chorus).
    if (!chorus) this.run(l, r, frames, 0.6, 1.6 * level, v[1]!, 0, 1, 0, 0);
    else this.run(l, r, frames, 0.6, 1.6 * level, v[1]!, 0, 0.5, 0, 0.5);
  }
}

/** Ringshifter: ring modulation or frequency shifting, with LFO, envelope, delay and feedback. */
export class Ringshifter extends ParamStore implements Effect {
  readonly typeId = 'ringshifter';
  readonly latency = 0;
  private phase = 0;
  private readonly lfo = new Lfo();
  private readonly env = new EnvelopeFollower();
  private readonly hilbert: { a: number; x1: number; x2: number; y1: number; y2: number }[][];
  private hDelay = 0;
  private readonly dl: DelayLine;
  private fb = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'mode', name: 'Mode', min: 0, max: 1, default: 0, curve: 'enum', options: ['Ring Modulator', 'Frequency Shifter'] },
      { id: 'freq', name: 'Frequency', min: -5000, max: 5000, default: 300, unit: 'Hz' },
      { id: 'lfoRate', name: 'LFO Rate', min: 0.05, max: 10, default: 0.5, unit: 'Hz', curve: 'exp' },
      { id: 'lfoAmount', name: 'LFO Amount', min: 0, max: 1, default: 0 },
      { id: 'envAmount', name: 'Envelope Amount', min: -1, max: 1, default: 0 },
      { id: 'delay', name: 'Delay', min: 0, max: 500, default: 0, unit: 'ms' },
      { id: 'feedback', name: 'Feedback', min: 0, max: 0.9, default: 0 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.5 },
    ]);
    // Two chains of allpasses form an approximate Hilbert transformer (90 degree pair).
    const coefs = [[0.6923878, 0.9360654322959, 0.9882295226860, 0.9987488452737], [0.4021921162426, 0.8561710882420, 0.9722909545651, 0.9952884791278]];
    this.hilbert = coefs.map((row) => row.map((a) => ({ a: a * a, x1: 0, x2: 0, y1: 0, y2: 0 })));
    this.dl = new DelayLine(Math.ceil(0.5 * sampleRate) + 8);
  }
  /** One chain of second-order allpasses: y[n] = a(x[n] + y[n-2]) - x[n-2]. */
  private chain(k: number, x: number): number {
    let v = x;
    for (const s of this.hilbert[k]!) {
      const y = s.a * (v + s.y2) - s.x2;
      s.x2 = s.x1;
      s.x1 = v;
      s.y2 = s.y1;
      s.y1 = y;
      v = y;
    }
    return v;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.env.set(0.005, 0.2, sr);
    const delay = (v[5]! / 1000) * sr;
    for (let i = 0; i < frames; i++) {
      const x = (l[i]! + r[i]!) * 0.5;
      const e = this.env.next(Math.abs(x));
      const f = v[1]! * (1 + v[3]! * this.lfo.next(v[2]!, sr) + v[4]! * Math.min(2, e * 4));
      this.phase = (this.phase + f / sr) % 1;
      if (this.phase < 0) this.phase += 1;
      const inp = x + this.fb * v[6]!;
      let wet: number;
      if ((v[0]! | 0) === 0) wet = inp * Math.sin(2 * Math.PI * this.phase);
      else {
        // The second path is one sample late; that delay completes the 90 degree pair.
        const re = this.chain(0, inp);
        const im = this.hDelay;
        this.hDelay = this.chain(1, inp);
        wet = re * Math.cos(2 * Math.PI * this.phase) - im * Math.sin(2 * Math.PI * this.phase);
      }
      this.dl.write(wet);
      const out = delay >= 1 ? this.dl.read(delay) : wet;
      this.fb = out;
      l[i] = l[i]! * (1 - v[7]!) + out * v[7]!;
      r[i] = r[i]! * (1 - v[7]!) + out * v[7]!;
    }
  }
  tailSeconds(): number {
    return (this.values[5]! / 1000) * 4;
  }
  reset(): void {
    this.dl.reset();
    this.fb = 0;
    for (const row of this.hilbert) for (const s of row) s.x1 = s.x2 = s.y1 = s.y2 = 0;
    this.hDelay = 0;
  }
}

/** Spreader: widens a sound with LFO-modulated micro delays on each side. */
export class Spreader extends ModDelay {
  readonly typeId = 'spreader';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'intensity', name: 'Intensity', min: 0, max: 1, default: 0.5 },
      { id: 'rate', name: 'Speed', min: 0.05, max: 4, default: 0.4, unit: 'Hz', curve: 'exp' },
      { id: 'delay', name: 'Delay', min: 1, max: 30, default: 12, unit: 'ms' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.run(l, r, frames, v[2]!, 4 * v[0]!, v[1]!, 0, v[0]!, 0.5);
  }
}

import { Biquad } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { Oversampler4 } from '../dsp/oversample';
import { type Effect, ParamStore } from '../types';

const g = (db: number) => Math.pow(10, db / 20);

/** Shared shape: pre-filter, oversampled waveshaper, tone low-pass, level, mix. */
abstract class Shaper extends ParamStore implements Effect {
  abstract override readonly typeId: string;
  readonly latency = 0;
  protected readonly os: Oversampler4;
  protected readonly tone = new Biquad();
  protected readonly dc = new Biquad();
  constructor(protected readonly sampleRate: number, params: ConstructorParameters<typeof ParamStore>[0]) {
    super(params);
    this.os = new Oversampler4(sampleRate);
    this.dc.set('highpass', 15, 0.71, 0, sampleRate);
  }
  protected abstract shape(x: number): number;
  protected run(l: Float32Array, r: Float32Array, frames: number, drive: number, toneHz: number, out: number, mix = 1): void {
    this.tone.set('lowpass', toneHz, 0.71, 0, this.sampleRate);
    const f = (x: number) => this.shape(x);
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      const wl = this.dc.tickL(this.tone.tickL(this.os.processL(x * drive, f))) * out;
      const wr = this.dc.tickR(this.tone.tickR(this.os.processR(y * drive, f))) * out;
      l[i] = x * (1 - mix) + wl * mix;
      r[i] = y * (1 - mix) + wr * mix;
    }
    this.tone.flush();
    this.dc.flush();
  }
  abstract process(l: Float32Array, r: Float32Array, frames: number): void;
  tailSeconds(): number {
    return 0.02;
  }
  reset(): void {
    this.os.reset();
    this.tone.reset();
    this.dc.reset();
  }
}

export class Overdrive extends Shaper {
  readonly typeId = 'overdrive';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'drive', name: 'Drive', min: 0, max: 40, default: 12, unit: 'dB' },
      { id: 'tone', name: 'Tone', min: 500, max: 12000, default: 4000, unit: 'Hz', curve: 'exp' },
      { id: 'level', name: 'Level', min: -30, max: 6, default: -6, unit: 'dB' },
    ]);
  }
  protected shape(x: number): number {
    return Math.tanh(x);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.run(l, r, frames, g(v[0]!), v[1]!, g(v[2]!));
  }
}

export class Distortion extends Shaper {
  readonly typeId = 'distortion';
  constructor(sr = 44100) {
    super(sr, [
      { id: 'drive', name: 'Drive', min: 0, max: 50, default: 24, unit: 'dB' },
      { id: 'tone', name: 'Tone', min: 500, max: 12000, default: 3000, unit: 'Hz', curve: 'exp' },
      { id: 'level', name: 'Level', min: -40, max: 6, default: -12, unit: 'dB' },
    ]);
  }
  protected shape(x: number): number {
    return x > 1 ? 1 : x < -1 ? -1 : x;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.run(l, r, frames, g(v[0]!), v[1]!, g(v[2]!));
  }
}

export class Distortion2 extends Shaper {
  readonly typeId = 'distortion-2';
  private type = 0;
  constructor(sr = 44100) {
    super(sr, [
      { id: 'preGain', name: 'Pre-Gain', min: -12, max: 24, default: 0, unit: 'dB' },
      { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0.5 },
      { id: 'tone', name: 'Tone', min: 500, max: 12000, default: 3500, unit: 'Hz', curve: 'exp' },
      { id: 'type', name: 'Type', min: 0, max: 2, default: 0, curve: 'enum', options: ['Growl', 'Bity', 'Nasty'] },
      { id: 'postGain', name: 'Post-Gain', min: -30, max: 6, default: -8, unit: 'dB' },
    ]);
  }
  protected shape(x: number): number {
    if (this.type === 0) return Math.tanh(x + 0.3) - Math.tanh(0.3); // asymmetric: even harmonics
    if (this.type === 1) return Math.sin(x * 1.5); // fold-back
    return Math.max(-1, Math.min(1, x * 1.5)) * 0.9 + Math.sign(x) * 0.1;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.type = v[3]! | 0;
    this.run(l, r, frames, g(v[0]!) * (1 + v[1]! * 30), v[2]!, g(v[4]!));
  }
}

export class ClipDistortion extends Shaper {
  readonly typeId = 'clip-distortion';
  private symmetry = 0;
  private readonly pre = new Biquad();
  private readonly shelf = new Biquad();
  constructor(sr = 44100) {
    super(sr, [
      { id: 'drive', name: 'Drive', min: 0, max: 40, default: 18, unit: 'dB' },
      { id: 'symmetry', name: 'Symmetry', min: 0, max: 1, default: 0 },
      { id: 'clipFilter', name: 'Clip Filter', min: 500, max: 20000, default: 8000, unit: 'Hz', curve: 'exp' },
      { id: 'tone', name: 'Tone (High Shelf)', min: -18, max: 18, default: 0, unit: 'dB' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1 },
      { id: 'output', name: 'Output', min: -30, max: 6, default: -10, unit: 'dB' },
    ]);
  }
  protected shape(x: number): number {
    const s = x + this.symmetry;
    return (s > 1 ? 1 : s < -1 ? -1 : s) - this.symmetry;
  }
  override reset(): void {
    super.reset();
    this.pre.reset();
    this.shelf.reset();
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.symmetry = v[1]! * 0.6;
    this.pre.set('lowpass', v[2]!, 0.71, 0, this.sampleRate);
    this.shelf.set('highshelf', 3000, 0.71, v[3]!, this.sampleRate);
    for (let i = 0; i < frames; i++) {
      l[i] = this.pre.tickL(l[i]!);
      r[i] = this.pre.tickR(r[i]!);
    }
    this.run(l, r, frames, g(v[0]!), 20000, g(v[5]!), v[4]!);
    this.shelf.process(l, r, frames);
  }
}

/** Phase Distortion: the signal's own low end modulates a short delay, bending its phase. */
export class PhaseDistortion extends ParamStore implements Effect {
  readonly typeId = 'phase-distortion';
  readonly latency = 0;
  private readonly modFilter = new Biquad();
  private readonly dl = new DelayLine(2048);
  private readonly dr = new DelayLine(2048);
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'maxMod', name: 'Max Modulation', min: 0, max: 10, default: 3, unit: 'ms' },
      { id: 'cutoff', name: 'Cutoff', min: 20, max: 2000, default: 200, unit: 'Hz', curve: 'exp' },
      { id: 'resonance', name: 'Resonance', min: 0.5, max: 10, default: 1, curve: 'exp' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.6 },
      { id: 'monitor', name: 'Monitor Modulator', min: 0, max: 1, default: 0, curve: 'bool' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.modFilter.set('lowpass', v[1]!, v[2]!, 0, sr);
    const depth = (v[0]! / 1000) * sr;
    for (let i = 0; i < frames; i++) {
      const m = this.modFilter.tickL((l[i]! + r[i]!) * 0.5);
      this.dl.write(l[i]!);
      this.dr.write(r[i]!);
      if (v[4]! >= 0.5) {
        l[i] = m;
        r[i] = m;
        continue;
      }
      const d = 1 + depth * (0.5 + 0.5 * Math.max(-1, Math.min(1, m * 4)));
      l[i] = l[i]! * (1 - v[3]!) + this.dl.read(d) * v[3]!;
      r[i] = r[i]! * (1 - v[3]!) + this.dr.read(d) * v[3]!;
    }
    this.modFilter.flush();
  }
  tailSeconds(): number {
    return 0.02;
  }
  reset(): void {
    this.modFilter.reset();
    this.dl.reset();
    this.dr.reset();
  }
}

/** Bitcrusher: fewer bits, a lower sample rate, drive and three clip modes. */
export class Bitcrusher extends ParamStore implements Effect {
  readonly typeId = 'bitcrusher';
  readonly latency = 0;
  private holdL = 0;
  private holdR = 0;
  private count = 0;
  constructor() {
    super([
      { id: 'bits', name: 'Resolution', min: 1, max: 24, default: 8, unit: 'bit', curve: 'int' },
      { id: 'downsample', name: 'Downsampling', min: 1, max: 40, default: 4, unit: 'x', curve: 'int' },
      { id: 'drive', name: 'Drive', min: 0, max: 24, default: 0, unit: 'dB' },
      { id: 'clip', name: 'Clip Mode', min: 0, max: 2, default: 0, curve: 'enum', options: ['Clip', 'Fold', 'Wrap'] },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const steps = Math.pow(2, (v[0]! | 0) - 1);
    const ds = v[1]! | 0;
    const drive = g(v[2]!);
    const mode = v[3]! | 0;
    const mix = v[4]!;
    const clip = (x: number) => {
      if (mode === 1) return x > 1 ? 2 - x : x < -1 ? -2 - x : x;
      if (mode === 2) return ((((x + 1) % 2) + 2) % 2) - 1;
      return x > 1 ? 1 : x < -1 ? -1 : x;
    };
    for (let i = 0; i < frames; i++) {
      if (this.count === 0) {
        this.holdL = Math.round(clip(l[i]! * drive) * steps) / steps;
        this.holdR = Math.round(clip(r[i]! * drive) * steps) / steps;
      }
      this.count = (this.count + 1) % ds;
      l[i] = l[i]! * (1 - mix) + this.holdL * mix;
      r[i] = r[i]! * (1 - mix) + this.holdR * mix;
    }
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {
    this.holdL = this.holdR = 0;
    this.count = 0;
  }
}

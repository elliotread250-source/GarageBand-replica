import { type Effect, ParamStore } from '../types';

/** Gain: level, phase invert per side, balance, swap and mono. */
export class Gain extends ParamStore implements Effect {
  readonly typeId = 'gain';
  readonly latency = 0;
  constructor() {
    super([
      { id: 'gain', name: 'Gain', min: -24, max: 24, default: 0, unit: 'dB' },
      { id: 'invertL', name: 'Phase Invert Left', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'invertR', name: 'Phase Invert Right', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'balance', name: 'Balance', min: -1, max: 1, default: 0 },
      { id: 'swap', name: 'Swap Left/Right', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'mono', name: 'Mono', min: 0, max: 1, default: 0, curve: 'bool' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const g = Math.pow(10, v[0]! / 20);
    const gl = g * (v[1]! >= 0.5 ? -1 : 1) * (v[3]! > 0 ? 1 - v[3]! : 1);
    const gr = g * (v[2]! >= 0.5 ? -1 : 1) * (v[3]! < 0 ? 1 + v[3]! : 1);
    const swap = v[4]! >= 0.5;
    const mono = v[5]! >= 0.5;
    for (let i = 0; i < frames; i++) {
      let a = l[i]! * gl;
      let b = r[i]! * gr;
      if (swap) [a, b] = [b, a];
      if (mono) a = b = (a + b) * 0.5;
      l[i] = a;
      r[i] = b;
    }
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {}
}

/** Test Oscillator: sine, square, saw, noise or a sweep, replacing or adding to the input. */
export class TestOscillator extends ParamStore implements Effect {
  readonly typeId = 'test-oscillator';
  readonly latency = 0;
  private phase = 0;
  private seed = 22222;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'wave', name: 'Waveform', min: 0, max: 4, default: 0, curve: 'enum', options: ['Sine', 'Square', 'Sawtooth', 'Noise', 'Sweep'] },
      { id: 'freq', name: 'Frequency', min: 20, max: 20000, default: 1000, unit: 'Hz', curve: 'exp' },
      { id: 'level', name: 'Level', min: -60, max: 0, default: -18, unit: 'dB' },
      { id: 'mode', name: 'Mode', min: 0, max: 1, default: 0, curve: 'enum', options: ['Replace', 'Add'] },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const wave = v[0]! | 0;
    const amp = Math.pow(10, v[2]! / 20);
    const add = (v[3]! | 0) === 1;
    for (let i = 0; i < frames; i++) {
      const f = wave === 4 ? 20 * Math.pow(1000, this.phase % 1) : v[1]!;
      this.phase += f / this.sampleRate;
      const p = this.phase % 1;
      let s: number;
      if (wave === 1) s = p < 0.5 ? 1 : -1;
      else if (wave === 2) s = 2 * p - 1;
      else if (wave === 3) {
        this.seed ^= this.seed << 13;
        this.seed ^= this.seed >>> 17;
        this.seed ^= this.seed << 5;
        s = ((this.seed >>> 0) / 4294967296) * 2 - 1;
      } else s = Math.sin(2 * Math.PI * p);
      s *= amp;
      l[i] = (add ? l[i]! : 0) + s;
      r[i] = (add ? r[i]! : 0) + s;
    }
    if (this.phase > 1e6) this.phase %= 1;
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {
    this.phase = 0;
  }
}

/** Level Meter and Correlation Meter: pass audio through and keep readings for their editors. */
export class LevelMeter extends ParamStore implements Effect {
  readonly typeId = 'level-meter';
  readonly latency = 0;
  peakL = 0;
  peakR = 0;
  rmsL = 0;
  rmsR = 0;
  constructor() {
    super([{ id: 'hold', name: 'Peak Hold', min: 0, max: 1, default: 1, curve: 'bool' }]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    let pl = 0, pr = 0, sl = 0, sr = 0;
    for (let i = 0; i < frames; i++) {
      const a = Math.abs(l[i]!), b = Math.abs(r[i]!);
      if (a > pl) pl = a;
      if (b > pr) pr = b;
      sl += l[i]! * l[i]!;
      sr += r[i]! * r[i]!;
    }
    this.peakL = pl;
    this.peakR = pr;
    this.rmsL = Math.sqrt(sl / frames);
    this.rmsR = Math.sqrt(sr / frames);
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {}
}

export class CorrelationMeter extends ParamStore implements Effect {
  readonly typeId = 'correlation-meter';
  readonly latency = 0;
  /** -1 (out of phase) .. +1 (mono). */
  correlation = 1;
  private lr = 0;
  private ll = 0;
  private rr = 0;
  constructor() {
    super([{ id: 'speed', name: 'Speed', min: 0.01, max: 1, default: 0.1 }]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const k = this.values[0]!;
    let lr = 0, ll = 0, rr = 0;
    for (let i = 0; i < frames; i++) {
      lr += l[i]! * r[i]!;
      ll += l[i]! * l[i]!;
      rr += r[i]! * r[i]!;
    }
    this.lr += (lr - this.lr) * k;
    this.ll += (ll - this.ll) * k;
    this.rr += (rr - this.rr) * k;
    const d = Math.sqrt(this.ll * this.rr);
    this.correlation = d > 1e-12 ? this.lr / d : 1;
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {
    this.lr = this.ll = this.rr = 0;
  }
}

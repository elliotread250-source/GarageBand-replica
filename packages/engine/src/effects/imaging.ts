import { Biquad } from '../dsp/biquad';
import { type Effect, ParamStore } from '../types';

/** Stereo Spread: alternately pans frequency bands left and right between a lower and upper limit. */
export class StereoSpread extends ParamStore implements Effect {
  readonly typeId = 'stereo-spread';
  readonly latency = 0;
  private readonly bands = Array.from({ length: 12 }, () => new Biquad());
  private readonly lowCut = new Biquad();
  private readonly highCut = new Biquad();
  private dirty = true;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'order', name: 'Order', min: 2, max: 12, default: 8, curve: 'int' },
      { id: 'intensity', name: 'Intensity', min: 0, max: 1, default: 0.5 },
      { id: 'lower', name: 'Lower Frequency', min: 50, max: 2000, default: 300, unit: 'Hz', curve: 'exp' },
      { id: 'upper', name: 'Upper Frequency', min: 1000, max: 20000, default: 12000, unit: 'Hz', curve: 'exp' },
    ]);
  }
  protected override paramChanged(): void {
    this.dirty = true;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const n = v[0]! | 0;
    if (this.dirty) {
      const lo = Math.log(v[2]!);
      const hi = Math.log(Math.max(v[2]! * 1.5, v[3]!));
      for (let k = 0; k < n; k++) this.bands[k]!.set('bandpass', Math.exp(lo + ((k + 0.5) / n) * (hi - lo)), 1.5, 0, this.sampleRate);
      this.dirty = false;
    }
    const amt = v[1]! * 0.7;
    for (let i = 0; i < frames; i++) {
      const m = (l[i]! + r[i]!) * 0.5;
      let side = 0;
      for (let k = 0; k < n; k++) side += this.bands[k]!.tickL(m) * (k % 2 === 0 ? 1 : -1);
      l[i] = l[i]! + side * amt;
      r[i] = r[i]! - side * amt;
    }
    for (const b of this.bands) b.flush();
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    for (const b of this.bands) b.reset();
    this.lowCut.reset();
    this.highCut.reset();
  }
}

/** Direction Mixer: L/R or M/S input, rotates the stereo image (direction) and narrows or widens it (spread). */
export class DirectionMixer extends ParamStore implements Effect {
  readonly typeId = 'direction-mixer';
  readonly latency = 0;
  constructor() {
    super([
      { id: 'input', name: 'Input', min: 0, max: 1, default: 0, curve: 'enum', options: ['Left/Right', 'Mid/Side'] },
      { id: 'direction', name: 'Direction', min: -180, max: 180, default: 0, unit: '°' },
      { id: 'spread', name: 'Spread', min: 0, max: 2, default: 1 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const ms = (v[0]! | 0) === 1;
    const angle = (v[1]! * Math.PI) / 180;
    const spread = v[2]!;
    const c = Math.cos(angle / 2);
    const s = Math.sin(angle / 2);
    for (let i = 0; i < frames; i++) {
      let mid: number;
      let side: number;
      if (ms) {
        mid = l[i]!;
        side = r[i]!;
      } else {
        mid = (l[i]! + r[i]!) * 0.5;
        side = (l[i]! - r[i]!) * 0.5;
      }
      side *= spread;
      // Rotation in the M/S plane moves the image between the speakers.
      const m2 = mid * c - side * s;
      const s2 = mid * s + side * c;
      l[i] = m2 + s2;
      r[i] = m2 - s2;
    }
  }
  tailSeconds(): number {
    return 0;
  }
  reset(): void {}
}

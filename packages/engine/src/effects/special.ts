import { Biquad } from '../dsp/biquad';
import { type Effect, ParamStore } from '../types';

/** Exciter: adds harmonics generated from the top of the spectrum (above the frequency control). */
export class Exciter extends ParamStore implements Effect {
  readonly typeId = 'exciter';
  readonly latency = 0;
  private readonly hp = new Biquad();
  private readonly hp2 = new Biquad();
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'freq', name: 'Frequency', min: 1000, max: 12000, default: 4000, unit: 'Hz', curve: 'exp' },
      { id: 'harmonics', name: 'Harmonics', min: 0, max: 1, default: 0.3 },
      { id: 'colour', name: 'Colour', min: 0, max: 1, default: 0.5, curve: 'enum', options: ['Colour 1 (odd)', 'Colour 2 (even)'] },
      { id: 'input', name: 'Include Input', min: 0, max: 1, default: 1, curve: 'bool' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    this.hp.set('highpass', v[0]!, 0.71, 0, this.sampleRate);
    this.hp2.set('highpass', v[0]!, 0.71, 0, this.sampleRate);
    const amt = v[1]!;
    const even = v[2]! >= 0.5;
    const dry = v[3]! >= 0.5 ? 1 : 0;
    for (let i = 0; i < frames; i++) {
      const hl = this.hp.tickL(l[i]!);
      const hr = this.hp.tickR(r[i]!);
      const sl = even ? Math.abs(hl) * 2 - 0 : Math.tanh(hl * 4) - hl;
      const sr2 = even ? Math.abs(hr) * 2 - 0 : Math.tanh(hr * 4) - hr;
      // The generated part is high-passed again so no low-frequency rectification products remain.
      l[i] = l[i]! * dry + this.hp2.tickL(sl) * amt;
      r[i] = r[i]! * dry + this.hp2.tickR(sr2) * amt;
    }
    this.hp.flush();
    this.hp2.flush();
  }
  tailSeconds(): number {
    return 0.02;
  }
  reset(): void {
    this.hp.reset();
    this.hp2.reset();
  }
}

/** SubBass: an octave (or two) below the bass, made from the band around the centre frequency. */
export class SubBass extends ParamStore implements Effect {
  readonly typeId = 'sub-bass';
  readonly latency = 0;
  private readonly band = new Biquad();
  private readonly smooth = new Biquad();
  private readonly smooth2 = new Biquad();
  private flip1 = 1;
  private flip2 = 1;
  private last = 0;
  private envelope = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'ratio', name: 'Octaves Down', min: 1, max: 2, default: 1, curve: 'int' },
      { id: 'centre', name: 'Centre', min: 30, max: 300, default: 100, unit: 'Hz', curve: 'exp' },
      { id: 'bandwidth', name: 'Bandwidth', min: 0.3, max: 3, default: 1, unit: 'oct' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.4 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.band.set('bandpass', v[1]!, 1 / v[2]!, 0, sr);
    this.smooth.set('lowpass', v[1]! * 0.6, 0.71, 0, sr);
    this.smooth2.set('lowpass', v[1]! * 0.6, 0.71, 0, sr);
    const two = (v[0]! | 0) === 2;
    for (let i = 0; i < frames; i++) {
      const b = this.band.tickL((l[i]! + r[i]!) * 0.5);
      this.envelope += (Math.abs(b) - this.envelope) * 0.002;
      // Each upward zero crossing flips a square wave: half the frequency; flip again for two octaves.
      if (this.last <= 0 && b > 0) {
        this.flip1 = -this.flip1;
        if (this.flip1 > 0) this.flip2 = -this.flip2;
      }
      this.last = b;
      const sq = (two ? this.flip2 : this.flip1) * this.envelope * 1.6;
      const sub = this.smooth2.tickL(this.smooth.tickL(sq));
      l[i] = l[i]! + sub * v[3]!;
      r[i] = r[i]! + sub * v[3]!;
    }
    this.band.flush();
    this.smooth.flush();
    this.smooth2.flush();
  }
  tailSeconds(): number {
    return 0.1;
  }
  reset(): void {
    this.band.reset();
    this.smooth.reset();
    this.smooth2.reset();
    this.envelope = 0;
  }
}

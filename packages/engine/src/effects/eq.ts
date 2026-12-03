import { Biquad, type BiquadType, biquadCoefs, biquadResponseDb } from '../dsp/biquad';
import { type Effect, ParamStore, type ParamSpec, type ProcessContext } from '../types';

/**
 * Channel EQ: high-pass, low shelf, four peaking bands, high shelf, low-pass.
 * Bands are colour-coded in the UI; each has an on switch, frequency, gain and Q.
 */
export const CHANNEL_EQ_BANDS: readonly { key: string; name: string; type: BiquadType; freq: number; q: number; gain: boolean }[] = [
  { key: 'hp', name: 'High Pass', type: 'highpass', freq: 30, q: 0.71, gain: false },
  { key: 'ls', name: 'Low Shelf', type: 'lowshelf', freq: 100, q: 0.71, gain: true },
  { key: 'p1', name: 'Low Mid', type: 'peak', freq: 250, q: 1, gain: true },
  { key: 'p2', name: 'Mid 1', type: 'peak', freq: 800, q: 1, gain: true },
  { key: 'p3', name: 'Mid 2', type: 'peak', freq: 2500, q: 1, gain: true },
  { key: 'p4', name: 'High Mid', type: 'peak', freq: 5000, q: 1, gain: true },
  { key: 'hs', name: 'High Shelf', type: 'highshelf', freq: 10000, q: 0.71, gain: true },
  { key: 'lp', name: 'Low Pass', type: 'lowpass', freq: 18000, q: 0.71, gain: false },
];

const CH_PARAMS: ParamSpec[] = [];
for (const b of CHANNEL_EQ_BANDS) {
  CH_PARAMS.push({ id: `${b.key}On`, name: `${b.name} On`, min: 0, max: 1, default: b.gain ? 1 : 0, curve: 'bool' });
  CH_PARAMS.push({ id: `${b.key}Freq`, name: `${b.name} Frequency`, min: 20, max: 20000, default: b.freq, unit: 'Hz', curve: 'exp' });
  CH_PARAMS.push({ id: `${b.key}Gain`, name: `${b.name} Gain`, min: b.gain ? -24 : 0, max: b.gain ? 24 : 0, default: 0, unit: 'dB' });
  CH_PARAMS.push({ id: `${b.key}Q`, name: `${b.name} Q`, min: 0.1, max: 12, default: b.q, curve: 'exp' });
}
CH_PARAMS.push({ id: 'output', name: 'Output Gain', min: -24, max: 24, default: 0, unit: 'dB' });

export class ChannelEq extends ParamStore implements Effect {
  readonly typeId = 'channel-eq';
  readonly latency = 0;
  private readonly filters = CHANNEL_EQ_BANDS.map(() => new Biquad());
  private dirty = true;

  constructor(private readonly sampleRate = 44100) {
    super(CH_PARAMS);
  }

  protected override paramChanged(): void {
    this.dirty = true;
  }

  private update(): void {
    CHANNEL_EQ_BANDS.forEach((b, i) => {
      const v = this.values;
      this.filters[i]!.set(b.type, v[i * 4 + 1]!, v[i * 4 + 3]!, v[i * 4 + 2]!, this.sampleRate);
    });
    this.dirty = false;
  }

  /** Total response in dB at `freq`, for the EQ graph. */
  responseDb(freq: number): number {
    if (this.dirty) this.update();
    let db = this.values[CH_PARAMS.length - 1]!;
    CHANNEL_EQ_BANDS.forEach((_, i) => {
      if (this.values[i * 4]! >= 0.5) db += biquadResponseDb(this.filters[i]!.c, freq, this.sampleRate);
    });
    return db;
  }

  process(l: Float32Array, r: Float32Array, frames: number, _ctx: ProcessContext): void {
    if (this.dirty) this.update();
    for (let b = 0; b < this.filters.length; b++) if (this.values[b * 4]! >= 0.5) this.filters[b]!.process(l, r, frames);
    const g = Math.pow(10, this.values[CH_PARAMS.length - 1]! / 20);
    if (g !== 1) for (let i = 0; i < frames; i++) {
      l[i] = l[i]! * g;
      r[i] = r[i]! * g;
    }
  }

  tailSeconds(): number {
    return 0.05;
  }

  reset(): void {
    for (const f of this.filters) f.reset();
  }
}

/** Response of a Channel EQ state (for the UI, without a live instance). */
export function channelEqResponseDb(state: Record<string, number>, freq: number, sampleRate = 44100): number {
  let db = state.output ?? 0;
  for (const b of CHANNEL_EQ_BANDS) {
    if ((state[`${b.key}On`] ?? (b.gain ? 1 : 0)) < 0.5) continue;
    const c = biquadCoefs(b.type, state[`${b.key}Freq`] ?? b.freq, state[`${b.key}Q`] ?? b.q, state[`${b.key}Gain`] ?? 0, sampleRate);
    db += biquadResponseDb(c, freq, sampleRate);
  }
  return db;
}

const SINGLE_TYPES: BiquadType[] = ['lowpass', 'highpass', 'lowshelf', 'highshelf', 'peak', 'bandpass', 'notch'];
export class SingleBandEq extends ParamStore implements Effect {
  readonly typeId = 'single-eq';
  readonly latency = 0;
  private readonly f = new Biquad();
  private dirty = true;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'type', name: 'Type', min: 0, max: 6, default: 4, curve: 'enum', options: ['Low Pass', 'High Pass', 'Low Shelf', 'High Shelf', 'Peak', 'Band Pass', 'Notch'] },
      { id: 'freq', name: 'Frequency', min: 20, max: 20000, default: 1000, unit: 'Hz', curve: 'exp' },
      { id: 'gain', name: 'Gain', min: -24, max: 24, default: 0, unit: 'dB' },
      { id: 'q', name: 'Q', min: 0.1, max: 12, default: 0.71, curve: 'exp' },
    ]);
  }
  protected override paramChanged(): void {
    this.dirty = true;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.dirty) {
      const v = this.values;
      this.f.set(SINGLE_TYPES[v[0]! | 0]!, v[1]!, v[3]!, v[2]!, this.sampleRate);
      this.dirty = false;
    }
    this.f.process(l, r, frames);
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    this.f.reset();
  }
}

const GRAPHIC_10 = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export class GraphicEq extends ParamStore implements Effect {
  readonly typeId = 'graphic-eq';
  readonly latency = 0;
  private readonly bands = GRAPHIC_10.map(() => new Biquad());
  private dirty = true;
  constructor(private readonly sampleRate = 44100) {
    super([...GRAPHIC_10.map((f) => ({ id: `b${f}`, name: f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`, min: -12, max: 12, default: 0, unit: 'dB' })), { id: 'output', name: 'Output', min: -12, max: 12, default: 0, unit: 'dB' }]);
  }
  protected override paramChanged(): void {
    this.dirty = true;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.dirty) {
      GRAPHIC_10.forEach((f, i) => this.bands[i]!.set('peak', f, 1.4, this.values[i]!, this.sampleRate));
      this.dirty = false;
    }
    for (let i = 0; i < GRAPHIC_10.length; i++) if (this.values[i] !== 0) this.bands[i]!.process(l, r, frames);
    const g = Math.pow(10, this.values[GRAPHIC_10.length]! / 20);
    if (g !== 1) for (let i = 0; i < frames; i++) {
      l[i] = l[i]! * g;
      r[i] = r[i]! * g;
    }
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    for (const b of this.bands) b.reset();
  }
}

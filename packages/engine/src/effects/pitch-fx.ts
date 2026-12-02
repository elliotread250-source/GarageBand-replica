import { PitchDetector } from '../pitch';
import { type Effect, ParamStore } from '../types';

const SIZE = 1 << 15;
const MASK = SIZE - 1;

/**
 * Streaming TD-PSOLA. Input is analysed every 512 samples (YIN on a 2x-decimated
 * window); grains two periods long are laid down at the shifted spacing, reading
 * from source marks one period apart so every grain starts at the same phase.
 * Grains can be resampled (formant shift). Latency: 2048 samples.
 */
export class StreamingPsola {
  static readonly LATENCY = 2048;
  private readonly input = new Float32Array(SIZE);
  private readonly out = new Float32Array(SIZE);
  private readonly weight = new Float32Array(SIZE);
  private readonly detector: PitchDetector;
  private readonly analysis = new Float32Array(1024);
  private w = 0;
  private sinceAnalysis = 0;
  /** Current period in samples (0 = unvoiced). */
  period = 0;
  private nextGrain = 0;
  private source = 0;
  private norm = 1;

  constructor(private readonly sampleRate: number) {
    this.detector = new PitchDetector(sampleRate / 2, 1024, 0.15, 60);
  }

  /** f0 in Hz (0 when unvoiced). */
  get f0(): number {
    return this.period > 0 ? this.sampleRate / this.period : 0;
  }

  /** One sample in, one sample out (delayed by LATENCY). ratio(f0) -> pitch ratio; formant: grain read speed. */
  tick(x: number, ratioFor: (f0: number) => number, formant = 1, fixedHz = 0): number {
    const w = this.w;
    this.input[w & MASK] = x;
    this.w = w + 1;
    if (++this.sinceAnalysis >= 512) {
      this.sinceAnalysis = 0;
      for (let i = 0; i < 1024; i++) {
        const k = w - 2047 + i * 2;
        this.analysis[i] = (this.input[k & MASK]! + this.input[(k + 1) & MASK]!) * 0.5;
      }
      const r = this.detector.detect(this.analysis, 0.004);
      this.period = r && r.clarity > 0.75 ? this.sampleRate / r.hz : 0;
    }
    const L = StreamingPsola.LATENCY;
    const t = w - L;
    // Schedule grains up to half the latency ahead of the output.
    while (this.nextGrain <= t + L / 2) {
      const T = this.period;
      const half = T > 0 ? Math.round(T) : 256;
      let step: number;
      if (T > 0) {
        // Follow the output in source time by whole periods, so grains stay phase-locked.
        this.source += T;
        while (this.source < this.nextGrain - T / 2) this.source += T;
        while (this.source > this.nextGrain + T / 2) this.source -= T;
        const ratio = fixedHz > 0 ? fixedHz / (this.sampleRate / T) : ratioFor(this.sampleRate / T);
        step = T / Math.max(0.25, Math.min(4, ratio));
      } else {
        this.source = this.nextGrain;
        step = 256;
      }
      const c = Math.round(this.nextGrain);
      const src = this.source;
      for (let k = -half; k < half; k++) {
        const pos = src + k * formant;
        const i0 = Math.floor(pos);
        const f = pos - i0;
        const s = this.input[i0 & MASK]! * (1 - f) + this.input[(i0 + 1) & MASK]! * f;
        const wgt = 0.5 + 0.5 * Math.cos((Math.PI * k) / half);
        this.out[(c + k) & MASK] = this.out[(c + k) & MASK]! + s * wgt;
        this.weight[(c + k) & MASK] = this.weight[(c + k) & MASK]! + wgt;
      }
      this.nextGrain += step;
    }
    const o = t & MASK;
    // Overlap level, smoothed so the grain spacing (the new pitch) is not normalised away.
    this.norm += (Math.max(0.3, this.weight[o]!) - this.norm) * 0.002;
    const y = this.out[o]! / this.norm;
    this.out[o] = 0;
    this.weight[o] = 0;
    return y;
  }

  reset(): void {
    this.input.fill(0);
    this.out.fill(0);
    this.weight.fill(0);
    this.period = 0;
    this.norm = 1;
  }
}

/** Doppler pitch shifter: two read taps sliding through a short window, crossfaded. Works on anything. */
class DopplerShifter {
  private readonly buf: Float32Array;
  private readonly mask: number;
  private w = 0;
  private phase = 0;
  constructor(maxSamples: number) {
    let n = 1;
    while (n < maxSamples * 2) n <<= 1;
    this.buf = new Float32Array(n);
    this.mask = n - 1;
  }
  tick(x: number, ratio: number, window: number): number {
    this.buf[this.w & this.mask] = x;
    this.w++;
    this.phase = (this.phase + (1 - ratio) / window + 1) % 1;
    const read = (p: number) => {
      const d = 1 + p * window;
      const pos = this.w - d;
      const i0 = Math.floor(pos);
      const f = pos - i0;
      return this.buf[i0 & this.mask]! * (1 - f) + this.buf[(i0 + 1) & this.mask]! * f;
    };
    const a = this.phase;
    const b = (a + 0.5) % 1;
    const wa = Math.sin(Math.PI * a);
    const wb = Math.sin(Math.PI * b);
    return read(a) * wa * wa + read(b) * wb * wb;
  }
  reset(): void {
    this.buf.fill(0);
  }
}

/** Pitch Shifter: ±12 semitones and cents; Drums and Speech modes use a Doppler shifter, Vocals uses PSOLA. */
export class PitchShifter extends ParamStore implements Effect {
  readonly typeId = 'pitch-shifter';
  readonly latency = StreamingPsola.LATENCY;
  private readonly psolaL: StreamingPsola;
  private readonly psolaR: StreamingPsola;
  private readonly dopL: DopplerShifter;
  private readonly dopR: DopplerShifter;
  private readonly delayL = new Float32Array(StreamingPsola.LATENCY);
  private readonly delayR = new Float32Array(StreamingPsola.LATENCY);
  private dp = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'semitones', name: 'Semitones', min: -12, max: 12, default: 0, curve: 'int' },
      { id: 'cents', name: 'Cents', min: -100, max: 100, default: 0 },
      { id: 'mode', name: 'Timing', min: 0, max: 2, default: 2, curve: 'enum', options: ['Drums', 'Speech', 'Vocals'] },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1 },
    ]);
    this.psolaL = new StreamingPsola(sampleRate);
    this.psolaR = new StreamingPsola(sampleRate);
    this.dopL = new DopplerShifter(Math.ceil(0.05 * sampleRate));
    this.dopR = new DopplerShifter(Math.ceil(0.05 * sampleRate));
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const ratio = Math.pow(2, (v[0]! + v[1]! / 100) / 12);
    const mode = v[2]! | 0;
    const mix = v[3]!;
    const win = (mode === 0 ? 0.015 : 0.04) * this.sampleRate;
    const constant = () => ratio;
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      // Dry is delayed too, so dry and wet stay aligned with the reported latency.
      const dx = this.delayL[this.dp]!;
      const dy = this.delayR[this.dp]!;
      this.delayL[this.dp] = x;
      this.delayR[this.dp] = y;
      this.dp = (this.dp + 1) % StreamingPsola.LATENCY;
      let wl: number;
      let wr: number;
      if (mode === 2) {
        wl = this.psolaL.tick(x, constant);
        wr = this.psolaR.tick(y, constant);
      } else {
        // Doppler modes have no inherent latency; feed them the delayed signal to stay aligned.
        wl = this.dopL.tick(dx, ratio, win);
        wr = this.dopR.tick(dy, ratio, win);
      }
      l[i] = dx * (1 - mix) + wl * mix;
      r[i] = dy * (1 - mix) + wr * mix;
    }
  }
  tailSeconds(): number {
    return StreamingPsola.LATENCY / this.sampleRate + 0.05;
  }
  reset(): void {
    this.psolaL.reset();
    this.psolaR.reset();
    this.dopL.reset();
    this.dopR.reset();
    this.delayL.fill(0);
    this.delayR.fill(0);
  }
}

/** Vocal Transformer: pitch and formant shifts (±24), robotize (monotone), glide. Mono in, mono out to both sides. */
export class VocalTransformer extends ParamStore implements Effect {
  readonly typeId = 'vocal-transformer';
  readonly latency = StreamingPsola.LATENCY;
  private readonly psola: StreamingPsola;
  private readonly delay = new Float32Array(StreamingPsola.LATENCY);
  private dp = 0;
  private ratio = 1;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'pitch', name: 'Pitch', min: -24, max: 24, default: 0, unit: 'st', curve: 'int' },
      { id: 'formant', name: 'Formant', min: -24, max: 24, default: 0, unit: 'st' },
      { id: 'robotize', name: 'Robotize', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'robotNote', name: 'Robot Pitch', min: 36, max: 84, default: 48, curve: 'int' },
      { id: 'glide', name: 'Glide', min: 0, max: 500, default: 0, unit: 'ms' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1 },
    ]);
    this.psola = new StreamingPsola(sampleRate);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const target = Math.pow(2, v[0]! / 12);
    const formant = Math.pow(2, v[1]! / 12);
    const robotHz = v[2]! >= 0.5 ? 440 * Math.pow(2, (v[3]! - 69) / 12) * target : 0;
    const k = v[4]! > 0 ? 1 - Math.exp(-1 / ((v[4]! / 1000) * this.sampleRate)) : 1;
    const mix = v[5]!;
    const ratioFn = () => this.ratio;
    for (let i = 0; i < frames; i++) {
      this.ratio += (target - this.ratio) * k;
      const x = (l[i]! + r[i]!) * 0.5;
      const dry = this.delay[this.dp]!;
      this.delay[this.dp] = x;
      this.dp = (this.dp + 1) % StreamingPsola.LATENCY;
      const wet = this.psola.tick(x, ratioFn, formant, robotHz);
      const y = dry * (1 - mix) + wet * mix;
      l[i] = y;
      r[i] = y;
    }
  }
  tailSeconds(): number {
    return StreamingPsola.LATENCY / this.sampleRate + 0.05;
  }
  reset(): void {
    this.psola.reset();
    this.delay.fill(0);
    this.ratio = 1;
  }
}

const SCALES: Record<number, number[]> = {
  0: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  1: [0, 2, 4, 5, 7, 9, 11],
  2: [0, 2, 3, 5, 7, 8, 10],
  3: [0, 2, 4, 7, 9],
  4: [0, 3, 5, 7, 10],
  5: [0, 3, 5, 6, 7, 10],
};

/** Pitch Correction (real-time): pulls notes to a scale with an adjustable response; reports the correction. */
export class PitchCorrectionFx extends ParamStore implements Effect {
  readonly typeId = 'pitch-correction';
  readonly latency = StreamingPsola.LATENCY;
  /** Current correction in cents (for the meter). */
  correction = 0;
  private readonly psola: StreamingPsola;
  private readonly delay = new Float32Array(StreamingPsola.LATENCY);
  private dp = 0;
  private ratio = 1;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'response', name: 'Response', min: 0, max: 400, default: 40, unit: 'ms' },
      { id: 'root', name: 'Root', min: 0, max: 11, default: 0, curve: 'enum', options: ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] },
      { id: 'scale', name: 'Scale', min: 0, max: 5, default: 0, curve: 'enum', options: ['Chromatic', 'Major', 'Minor', 'Major Pentatonic', 'Minor Pentatonic', 'Blues'] },
      { id: 'detune', name: 'Detune', min: -100, max: 100, default: 0, unit: 'cents' },
      { id: 'bypass', name: 'Bypass', min: 0, max: 1, default: 0, curve: 'bool' },
    ]);
    this.psola = new StreamingPsola(sampleRate);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const scale = (SCALES[v[2]! | 0] ?? SCALES[0]!).map((s) => (s + (v[1]! | 0)) % 12);
    const k = v[0]! > 0 ? 1 - Math.exp(-1 / ((v[0]! / 1000) * (this.sampleRate / 512))) : 1;
    const detune = Math.pow(2, v[3]! / 1200);
    const bypass = v[4]! >= 0.5;
    const ratioFn = (f0: number) => {
      const midi = 69 + 12 * Math.log2(f0 / 440);
      let best = Math.round(midi);
      let dist = Infinity;
      for (let n = Math.floor(midi) - 2; n <= Math.ceil(midi) + 2; n++) {
        if (!scale.includes(((n % 12) + 12) % 12)) continue;
        if (Math.abs(n - midi) < dist) {
          dist = Math.abs(n - midi);
          best = n;
        }
      }
      const want = Math.pow(2, (best - midi) / 12) * detune;
      this.ratio += (want - this.ratio) * k;
      this.correction = 1200 * Math.log2(this.ratio);
      return this.ratio;
    };
    for (let i = 0; i < frames; i++) {
      const x = (l[i]! + r[i]!) * 0.5;
      const dry = this.delay[this.dp]!;
      this.delay[this.dp] = x;
      this.dp = (this.dp + 1) % StreamingPsola.LATENCY;
      const wet = this.psola.tick(x, ratioFn);
      const y = bypass ? dry : wet;
      l[i] = y;
      r[i] = y;
    }
  }
  tailSeconds(): number {
    return StreamingPsola.LATENCY / this.sampleRate + 0.05;
  }
  reset(): void {
    this.psola.reset();
    this.delay.fill(0);
    this.ratio = 1;
  }
}

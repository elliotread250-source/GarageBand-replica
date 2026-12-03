import { fft } from '../analysis';
import { Biquad } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { type Effect, ParamStore } from '../types';

/** Uniformly partitioned FFT convolution (overlap-save). Block B in, block B out, latency B. */
export class PartitionedConvolver {
  private readonly n: number;
  private readonly parts: number;
  private readonly irRe: Float64Array;
  private readonly irIm: Float64Array;
  private readonly histRe: Float64Array;
  private readonly histIm: Float64Array;
  private readonly accRe: Float64Array;
  private readonly accIm: Float64Array;
  private readonly frame: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private head = 0;

  constructor(ir: Float32Array, readonly block: number) {
    const B = block;
    this.n = 2 * B;
    this.parts = Math.max(1, Math.ceil(ir.length / B));
    const N = this.n;
    this.irRe = new Float64Array(this.parts * N);
    this.irIm = new Float64Array(this.parts * N);
    this.histRe = new Float64Array(this.parts * N);
    this.histIm = new Float64Array(this.parts * N);
    this.accRe = new Float64Array(N);
    this.accIm = new Float64Array(N);
    this.frame = new Float64Array(N);
    this.re = new Float64Array(N);
    this.im = new Float64Array(N);
    for (let p = 0; p < this.parts; p++) {
      this.re.fill(0);
      this.im.fill(0);
      for (let i = 0; i < B; i++) this.re[i] = ir[p * B + i] ?? 0;
      fft(this.re, this.im);
      this.irRe.set(this.re, p * N);
      this.irIm.set(this.im, p * N);
    }
  }

  /** Convolves one block (length B) in place. */
  process(block: Float32Array): void {
    const B = this.block;
    const N = this.n;
    // Overlap-save: the frame is [previous block, this block].
    this.frame.copyWithin(0, B);
    for (let i = 0; i < B; i++) this.frame[B + i] = block[i]!;
    this.re.set(this.frame);
    this.im.fill(0);
    fft(this.re, this.im);
    this.head = (this.head - 1 + this.parts) % this.parts;
    this.histRe.set(this.re, this.head * N);
    this.histIm.set(this.im, this.head * N);
    this.accRe.fill(0);
    this.accIm.fill(0);
    for (let p = 0; p < this.parts; p++) {
      const h = ((this.head + p) % this.parts) * N;
      const k = p * N;
      for (let i = 0; i < N; i++) {
        const ar = this.histRe[h + i]!, ai = this.histIm[h + i]!;
        const br = this.irRe[k + i]!, bi = this.irIm[k + i]!;
        this.accRe[i] = this.accRe[i]! + ar * br - ai * bi;
        this.accIm[i] = this.accIm[i]! + ar * bi + ai * br;
      }
    }
    // Inverse FFT by conjugation.
    for (let i = 0; i < N; i++) this.accIm[i] = -this.accIm[i]!;
    fft(this.accRe, this.accIm);
    for (let i = 0; i < B; i++) block[i] = this.accRe[B + i]! / N;
  }

  reset(): void {
    this.histRe.fill(0);
    this.histIm.fill(0);
    this.frame.fill(0);
  }
}

type IrKind = 'room' | 'hall' | 'plate' | 'spring' | 'chamber' | 'cathedral' | 'ambience' | 'reverse' | 'gated' | 'modulated' | 'metallic' | 'filtered';
interface IrSpec {
  name: string;
  category: string;
  kind: IrKind;
  rt60: number;
  size: number;
  bright: number;
}

const ir = (name: string, category: string, kind: IrKind, rt60: number, size: number, bright: number): IrSpec => ({ name, category, kind, rt60, size, bright });

/** Every impulse response is synthesised here (filtered noise, reflections, dispersion): nothing is sampled. */
export const IR_LIBRARY: readonly IrSpec[] = [
  ir('Small Room', 'Rooms', 'room', 0.4, 0.3, 0.6), ir('Medium Room', 'Rooms', 'room', 0.7, 0.5, 0.6), ir('Large Room', 'Rooms', 'room', 1.1, 0.8, 0.55),
  ir('Bright Room', 'Rooms', 'room', 0.6, 0.45, 0.9), ir('Dark Room', 'Rooms', 'room', 0.7, 0.5, 0.25), ir('Drum Room', 'Rooms', 'room', 0.5, 0.55, 0.7),
  ir('Wood Room', 'Rooms', 'room', 0.6, 0.4, 0.45), ir('Studio A', 'Rooms', 'room', 0.45, 0.6, 0.55), ir('Studio B', 'Rooms', 'room', 0.35, 0.4, 0.5),
  ir('Vocal Booth', 'Rooms', 'room', 0.18, 0.15, 0.5), ir('Living Room', 'Rooms', 'room', 0.5, 0.35, 0.4), ir('Tiled Bathroom', 'Rooms', 'room', 1.0, 0.2, 0.95),
  ir('Small Hall', 'Halls', 'hall', 1.4, 0.7, 0.55), ir('Concert Hall', 'Halls', 'hall', 2.2, 1, 0.55), ir('Large Hall', 'Halls', 'hall', 3, 1.2, 0.5),
  ir('Bright Hall', 'Halls', 'hall', 2, 1, 0.85), ir('Dark Hall', 'Halls', 'hall', 2.4, 1, 0.25), ir('Opera House', 'Halls', 'hall', 1.8, 1.1, 0.45),
  ir('Theatre', 'Halls', 'hall', 1.3, 0.9, 0.5), ir('Recital Hall', 'Halls', 'hall', 1.6, 0.8, 0.6),
  ir('Bright Plate', 'Plates', 'plate', 2, 0.5, 0.9), ir('Vocal Plate', 'Plates', 'plate', 1.6, 0.5, 0.7), ir('Dark Plate', 'Plates', 'plate', 2.2, 0.5, 0.35),
  ir('Short Plate', 'Plates', 'plate', 0.8, 0.4, 0.7), ir('Long Plate', 'Plates', 'plate', 4, 0.6, 0.65), ir('Snare Plate', 'Plates', 'plate', 1.2, 0.4, 0.85),
  ir('Gold Plate', 'Plates', 'plate', 2.5, 0.5, 0.75), ir('Steel Plate', 'Plates', 'plate', 3, 0.5, 0.95),
  ir('Short Spring', 'Springs', 'spring', 1.2, 0.3, 0.6), ir('Long Spring', 'Springs', 'spring', 2.5, 0.6, 0.6), ir('Bright Spring', 'Springs', 'spring', 1.8, 0.4, 0.9),
  ir('Twangy Spring', 'Springs', 'spring', 2, 0.45, 0.8), ir('Dual Spring', 'Springs', 'spring', 2.2, 0.5, 0.6), ir('Dark Spring', 'Springs', 'spring', 1.8, 0.45, 0.3),
  ir('Echo Chamber', 'Chambers', 'chamber', 1.6, 0.6, 0.6), ir('Stone Chamber', 'Chambers', 'chamber', 2, 0.7, 0.7), ir('Live Chamber', 'Chambers', 'chamber', 1.2, 0.5, 0.65),
  ir('Concrete Stairwell', 'Chambers', 'chamber', 2.8, 0.6, 0.8), ir('Warehouse', 'Chambers', 'chamber', 3, 1.3, 0.5), ir('Parking Garage', 'Chambers', 'chamber', 2.5, 1.1, 0.6),
  ir('Cathedral', 'Cathedrals', 'cathedral', 5.5, 1.5, 0.5), ir('Basilica', 'Cathedrals', 'cathedral', 6, 1.6, 0.45), ir('Abbey', 'Cathedrals', 'cathedral', 4.5, 1.3, 0.5),
  ir('Crypt', 'Cathedrals', 'cathedral', 3.5, 0.8, 0.3), ir('Large Church', 'Cathedrals', 'cathedral', 4, 1.3, 0.55), ir('Chapel', 'Cathedrals', 'cathedral', 2.6, 0.9, 0.55),
  ir('Tight Ambience', 'Ambiences', 'ambience', 0.25, 0.3, 0.6), ir('Wide Ambience', 'Ambiences', 'ambience', 0.35, 0.6, 0.6), ir('Airy Ambience', 'Ambiences', 'ambience', 0.4, 0.5, 0.9),
  ir('Close Mic Air', 'Ambiences', 'ambience', 0.15, 0.2, 0.7), ir('Room Tone', 'Ambiences', 'ambience', 0.3, 0.4, 0.4), ir('Slap Ambience', 'Ambiences', 'ambience', 0.3, 0.8, 0.6),
  ir('Doubler Ambience', 'Ambiences', 'ambience', 0.12, 0.25, 0.6), ir('Outdoor Courtyard', 'Ambiences', 'ambience', 0.8, 1, 0.6),
  ir('Reverse Swell', 'Warped', 'reverse', 1.5, 0.8, 0.6), ir('Gated 80s', 'Warped', 'gated', 0.5, 0.7, 0.75), ir('Shimmer Wash', 'Warped', 'modulated', 4, 1, 0.95),
  ir('Frozen Cloud', 'Warped', 'modulated', 6, 1.4, 0.5), ir('Metallic Tube', 'Warped', 'metallic', 1.5, 0.3, 0.8), ir('Telephone Box', 'Warped', 'filtered', 0.6, 0.2, 0.5),
  ir('Underwater', 'Warped', 'filtered', 2, 0.8, 0.1), ir('Grain Haze', 'Warped', 'modulated', 2.5, 0.9, 0.6), ir('Infinite Space', 'Warped', 'hall', 8, 2, 0.5),
  ir('Pinged Hall', 'Warped', 'metallic', 2.5, 1, 0.6),
];

/** Synthesises an impulse response (two decorrelated channels). Deterministic per name. */
export function synthesizeIr(spec: IrSpec, sampleRate: number): [Float32Array, Float32Array] {
  const len = Math.max(64, Math.round(Math.min(8, spec.rt60 * 1.3 + 0.15) * sampleRate));
  const out: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
  let seed = 0;
  for (const ch of spec.name) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  const sr = sampleRate;
  const onset = spec.kind === 'plate' ? 0.002 : spec.kind === 'ambience' ? 0.004 : 0.01 + spec.size * 0.03;
  for (let c = 0; c < 2; c++) {
    const ch = out[c]!;
    // Frequency-dependent decay: low, mid and high bands decay at their own rates.
    let lo = 0, hiState = 0;
    const loA = 1 - Math.exp((-2 * Math.PI * 300) / sr);
    const hiA = 1 - Math.exp((-2 * Math.PI * 4000) / sr);
    const rtLo = spec.rt60 * (1.2 - spec.bright * 0.3);
    const rtHi = spec.rt60 * (0.3 + spec.bright * 0.6);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const n = rand();
      lo += (n - lo) * loA;
      hiState += (n - hiState) * hiA;
      const low = lo;
      const high = n - hiState;
      const mid = hiState - lo;
      const env = (rt: number) => Math.exp((-6.91 * t) / rt);
      let s = low * env(rtLo) + mid * env(spec.rt60) + high * env(rtHi) * (0.4 + spec.bright);
      // Diffusion builds up over the first tens of milliseconds.
      s *= t < onset ? t / onset : 1;
      if (spec.kind === 'gated') s *= t < 0.25 ? 1 : t < 0.3 ? (0.3 - t) / 0.05 : 0;
      if (spec.kind === 'modulated') s *= 0.7 + 0.3 * Math.sin(2 * Math.PI * (0.5 + c * 0.2) * t);
      ch[i] = s;
    }
    // Early reflections: a few distinct taps scaled by the room size.
    if (spec.kind === 'room' || spec.kind === 'hall' || spec.kind === 'chamber' || spec.kind === 'cathedral' || spec.kind === 'ambience') {
      for (let k = 0; k < 8; k++) {
        const t = (0.004 + spec.size * 0.012 * (k + 1) * (1 + 0.3 * rand())) * (1 + c * 0.07);
        const idx = Math.round(t * sr);
        if (idx < len) ch[idx] = ch[idx]! + (k % 2 === 0 ? 1 : -1) * 0.8 * Math.exp(-k * 0.35);
      }
    }
    if (spec.kind === 'spring' || spec.kind === 'metallic') {
      // Dispersive "boing": repeated chirps a spring's round trip apart.
      const period = (spec.kind === 'spring' ? 0.03 + spec.size * 0.04 : 0.008) * (1 + c * 0.05);
      for (let k = 0; k * period < spec.rt60; k++) {
        const start = Math.round(k * period * sr);
        const amp = Math.exp((-6.91 * k * period) / spec.rt60) * 0.6;
        for (let i = 0; i < 0.02 * sr && start + i < len; i++) {
          const tt = i / sr;
          const f = 4000 - 3000 * (tt / 0.02);
          ch[start + i] = ch[start + i]! + amp * Math.sin(2 * Math.PI * f * tt) * Math.exp(-tt / 0.006);
        }
      }
    }
    if (spec.kind === 'filtered') {
      const bp = new Biquad();
      bp.set(spec.bright < 0.3 ? 'lowpass' : 'bandpass', spec.bright < 0.3 ? 500 : 1500, spec.bright < 0.3 ? 0.71 : 1.2, 0, sr);
      for (let i = 0; i < len; i++) ch[i] = bp.tickL(ch[i]!);
    }
    if (spec.kind === 'reverse') ch.reverse();
  }
  // Normalise energy so every IR has a similar wet level.
  let e = 0;
  for (const ch of out) for (let i = 0; i < len; i++) e += ch[i]! * ch[i]!;
  const k = 1 / Math.sqrt(e / 2 + 1e-12) * 0.5;
  for (const ch of out) for (let i = 0; i < len; i++) ch[i] = ch[i]! * k;
  return out;
}

const BLOCK = 1024;
const irCache = new Map<string, [Float32Array, Float32Array]>();

/** Space Designer: convolution reverb with the synthesised IR library, length, pre-delay, envelope, filters and dry/wet. */
export class SpaceDesigner extends ParamStore implements Effect {
  readonly typeId = 'space-designer';
  readonly latency = BLOCK;
  private convL: PartitionedConvolver | null = null;
  private convR: PartitionedConvolver | null = null;
  private readonly inL = new Float32Array(BLOCK);
  private readonly inR = new Float32Array(BLOCK);
  private readonly outL = new Float32Array(BLOCK);
  private readonly outR = new Float32Array(BLOCK);
  private readonly dryL = new DelayLine(BLOCK + 8);
  private readonly dryR = new DelayLine(BLOCK + 8);
  private readonly pre: DelayLine;
  private readonly preR: DelayLine;
  private readonly lo = new Biquad();
  private readonly hi = new Biquad();
  private fill = 0;
  private built = '';
  private irSeconds = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'ir', name: 'Impulse Response', min: 0, max: IR_LIBRARY.length - 1, default: 13, curve: 'enum', options: IR_LIBRARY.map((x) => x.name) },
      { id: 'length', name: 'Length', min: 0.1, max: 1, default: 1 },
      { id: 'preDelay', name: 'Pre-Delay', min: 0, max: 250, default: 10, unit: 'ms' },
      { id: 'attack', name: 'Attack', min: 0, max: 1, default: 0 },
      { id: 'decay', name: 'Decay Shape', min: 0, max: 1, default: 0 },
      { id: 'lowCut', name: 'Low Cut', min: 20, max: 1000, default: 80, unit: 'Hz', curve: 'exp' },
      { id: 'highCut', name: 'High Cut', min: 1000, max: 20000, default: 14000, unit: 'Hz', curve: 'exp' },
      { id: 'dry', name: 'Dry', min: -60, max: 0, default: 0, unit: 'dB' },
      { id: 'wet', name: 'Wet', min: -60, max: 6, default: -12, unit: 'dB' },
    ]);
    this.pre = new DelayLine(Math.ceil(0.26 * sampleRate));
    this.preR = new DelayLine(Math.ceil(0.26 * sampleRate));
  }
  /** Builds the convolvers for the chosen IR, length and envelope (between blocks, when parameters change). */
  private build(): void {
    const v = this.values;
    const key = `${v[0]}|${v[1]}|${v[3]}|${v[4]}`;
    if (key === this.built) return;
    this.built = key;
    const spec = IR_LIBRARY[v[0]! | 0]!;
    const cacheKey = `${spec.name}@${this.sampleRate}`;
    let base = irCache.get(cacheKey);
    if (!base) {
      base = synthesizeIr(spec, this.sampleRate);
      irCache.set(cacheKey, base);
    }
    const len = Math.max(BLOCK, Math.round(base[0].length * v[1]!));
    const shaped = base.map((ch) => {
      const out = ch.slice(0, len);
      const attack = v[3]! * 0.5 * len;
      for (let i = 0; i < len; i++) {
        let g = attack > 0 && i < attack ? i / attack : 1;
        // Decay shape steepens the tail; a short fade avoids a cut at the truncated end.
        g *= Math.exp(-v[4]! * 6 * (i / len));
        if (i > len - 256) g *= (len - i) / 256;
        out[i] = out[i]! * g;
      }
      return out;
    });
    this.irSeconds = len / this.sampleRate;
    this.convL = new PartitionedConvolver(shaped[0]!, BLOCK);
    this.convR = new PartitionedConvolver(shaped[1]!, BLOCK);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    this.build();
    const v = this.values;
    const sr = this.sampleRate;
    this.lo.set('highpass', v[5]!, 0.71, 0, sr);
    this.hi.set('lowpass', v[6]!, 0.71, 0, sr);
    const pre = Math.max(1, (v[2]! / 1000) * sr);
    const dry = v[7]! <= -60 ? 0 : Math.pow(10, v[7]! / 20);
    const wet = v[8]! <= -60 ? 0 : Math.pow(10, v[8]! / 20);
    for (let i = 0; i < frames; i++) {
      this.pre.write(l[i]!);
      this.preR.write(r[i]!);
      this.inL[this.fill] = this.pre.read(pre);
      this.inR[this.fill] = this.preR.read(pre);
      // Output lags the input by one block; the dry path is delayed to match.
      this.dryL.write(l[i]!);
      this.dryR.write(r[i]!);
      const wl = this.hi.tickL(this.lo.tickL(this.outL[this.fill]!));
      const wr = this.hi.tickR(this.lo.tickR(this.outR[this.fill]!));
      l[i] = this.dryL.tap(BLOCK + 1) * dry + wl * wet;
      r[i] = this.dryR.tap(BLOCK + 1) * dry + wr * wet;
      if (++this.fill === BLOCK) {
        this.fill = 0;
        this.outL.set(this.inL);
        this.outR.set(this.inR);
        this.convL!.process(this.outL);
        this.convR!.process(this.outR);
      }
    }
    this.lo.flush();
    this.hi.flush();
  }
  tailSeconds(): number {
    return this.irSeconds + BLOCK / this.sampleRate + this.values[2]! / 1000;
  }
  reset(): void {
    this.convL?.reset();
    this.convR?.reset();
    this.outL.fill(0);
    this.outR.fill(0);
    this.inL.fill(0);
    this.inR.fill(0);
    this.lo.reset();
    this.hi.reset();
    this.dryL.reset();
    this.dryR.reset();
    this.pre.reset();
    this.preR.reset();
    this.fill = 0;
  }
}

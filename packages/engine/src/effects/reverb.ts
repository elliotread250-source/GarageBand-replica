import { type Effect, ParamStore, type ParamSpec, type ProcessContext } from '../types';
import { TWO_PI } from '../util/math';

const PARAMS: readonly ParamSpec[] = [
  { id: 'preDelay', name: 'Pre-Delay', min: 0, max: 200, default: 12, unit: 'ms' },
  { id: 'size', name: 'Room Size', min: 0, max: 1, default: 0.55 },
  { id: 'decay', name: 'Decay', min: 0.1, max: 20, default: 1.8, unit: 's', curve: 'exp' },
  { id: 'damping', name: 'Damping', min: 0, max: 1, default: 0.45 },
  { id: 'lowCut', name: 'Low Cut', min: 20, max: 1000, default: 120, unit: 'Hz', curve: 'exp' },
  { id: 'highCut', name: 'High Cut', min: 1000, max: 20000, default: 9000, unit: 'Hz', curve: 'exp' },
  { id: 'mod', name: 'Modulation', min: 0, max: 1, default: 0.25 },
  { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.25 },
];
const PRE = 0, SIZE = 1, DECAY = 2, DAMP = 3, LOWCUT = 4, HIGHCUT = 5, MOD = 6, MIX = 7;

const LINES = 8;
/** Mutually prime base lengths in samples at 44.1 kHz for the largest room. */
const BASE_LENGTHS = [1423, 1697, 1949, 2281, 2591, 2903, 3271, 3613];
const ALLPASS_LENGTHS = [113, 337, 229, 461];

/**
 * Algorithmic room reverb: input diffusion through four all-pass filters per
 * channel, then an eight-line feedback delay network with a Householder
 * mixing matrix, per-line damping and slow modulation.
 */
export class Reverb extends ParamStore implements Effect {
  readonly typeId = 'reverb';
  readonly latency = 0;
  private readonly lines: Float32Array[] = [];
  private readonly lineMask: number;
  private readonly lengths = new Float64Array(LINES);
  private readonly gains = new Float64Array(LINES);
  private readonly damp = new Float64Array(LINES);
  private readonly outs = new Float64Array(LINES);
  private readonly ap: Float32Array[] = [];
  private readonly apPos = new Int32Array(ALLPASS_LENGTHS.length * 2);
  private readonly pre: Float32Array[];
  private readonly preMask: number;
  private write = 0;
  private preWrite = 0;
  private lfo = 0;
  private dirty = true;
  private dampCoef = 0.5;
  private lowA = 0;
  private highA = 1;
  private lowL = 0;
  private lowR = 0;
  private highL = 0;
  private highR = 0;

  constructor(private readonly sampleRate = 44100) {
    super(PARAMS);
    const scale = sampleRate / 44100;
    let size = 1;
    while (size < BASE_LENGTHS[LINES - 1]! * scale * 1.6 + 64) size <<= 1;
    this.lineMask = size - 1;
    for (let i = 0; i < LINES; i++) this.lines.push(new Float32Array(size));
    for (let c = 0; c < 2; c++) {
      for (const len of ALLPASS_LENGTHS) this.ap.push(new Float32Array(Math.round((len + c * 23) * scale)));
    }
    let preSize = 1;
    while (preSize < sampleRate * 0.25) preSize <<= 1;
    this.pre = [new Float32Array(preSize), new Float32Array(preSize)];
    this.preMask = preSize - 1;
  }

  protected override paramChanged(): void {
    this.dirty = true;
  }

  reset(): void {
    for (const line of this.lines) line.fill(0);
    for (const a of this.ap) a.fill(0);
    this.pre[0]!.fill(0);
    this.pre[1]!.fill(0);
    this.damp.fill(0);
    this.lowL = this.lowR = this.highL = this.highR = 0;
  }

  tailSeconds(): number {
    return this.values[DECAY]! + this.values[PRE]! * 0.001 + 0.1;
  }

  private update(): void {
    const v = this.values;
    const sr = this.sampleRate;
    const scale = (sr / 44100) * (0.35 + v[SIZE]! * 1.15);
    for (let i = 0; i < LINES; i++) {
      const len = BASE_LENGTHS[i]! * scale;
      this.lengths[i] = len;
      // Each line loses 60 dB over `decay` seconds.
      this.gains[i] = Math.pow(10, (-3 * len) / (sr * v[DECAY]!));
    }
    this.dampCoef = 0.05 + v[DAMP]! * 0.75;
    this.lowA = 1 - Math.exp((-TWO_PI * v[LOWCUT]!) / sr);
    this.highA = 1 - Math.exp((-TWO_PI * v[HIGHCUT]!) / sr);
    this.dirty = false;
  }

  process(l: Float32Array, r: Float32Array, frames: number, _ctx: ProcessContext): void {
    if (this.dirty) this.update();
    const v = this.values;
    const mix = v[MIX]!;
    const lines = this.lines;
    const mask = this.lineMask;
    const lengths = this.lengths;
    const gains = this.gains;
    const damp = this.damp;
    const outs = this.outs;
    const dampCoef = this.dampCoef;
    const preL = this.pre[0]!;
    const preR = this.pre[1]!;
    const preMask = this.preMask;
    const preSamples = Math.min(preMask - 1, Math.round(v[PRE]! * 0.001 * this.sampleRate));
    const modDepth = v[MOD]! * 6;
    const lfoInc = 0.7 / this.sampleRate;
    const ap = this.ap;
    const apPos = this.apPos;
    const apCount = ALLPASS_LENGTHS.length;
    let w = this.write;
    let pw = this.preWrite;
    let lfo = this.lfo;
    let lowL = this.lowL, lowR = this.lowR, highL = this.highL, highR = this.highR;

    for (let n = 0; n < frames; n++) {
      const dryL = l[n]!;
      const dryR = r[n]!;
      preL[pw] = dryL;
      preR[pw] = dryR;
      let inL = preL[(pw - preSamples) & preMask]!;
      let inR = preR[(pw - preSamples) & preMask]!;
      pw = (pw + 1) & preMask;

      // Input diffusion.
      for (let a = 0; a < apCount; a++) {
        const bL = ap[a]!;
        const pL = apPos[a]!;
        const dL = bL[pL]!;
        const xL = inL + dL * 0.6;
        bL[pL] = xL;
        inL = dL - xL * 0.6;
        apPos[a] = pL + 1 >= bL.length ? 0 : pL + 1;
        const bR = ap[apCount + a]!;
        const pR = apPos[apCount + a]!;
        const dR = bR[pR]!;
        const xR = inR + dR * 0.6;
        bR[pR] = xR;
        inR = dR - xR * 0.6;
        apPos[apCount + a] = pR + 1 >= bR.length ? 0 : pR + 1;
      }

      lfo += lfoInc;
      if (lfo >= 1) lfo -= 1;
      const m0 = Math.sin(TWO_PI * lfo) * modDepth;
      const m1 = Math.sin(TWO_PI * lfo + 2.1) * modDepth;

      // Read the delay lines (two of them modulated), apply damping.
      let sum = 0;
      for (let i = 0; i < LINES; i++) {
        const pos = w - lengths[i]! + (i === 0 ? m0 : i === 5 ? m1 : 0);
        const i0 = Math.floor(pos);
        const frac = pos - i0;
        const line = lines[i]!;
        const x = line[i0 & mask]! * (1 - frac) + line[(i0 + 1) & mask]! * frac;
        const d = damp[i]! + (x - damp[i]!) * (1 - dampCoef);
        damp[i] = d > -1e-20 && d < 1e-20 ? 0 : d;
        outs[i] = d * gains[i]!;
        sum += outs[i]!;
      }
      // Householder reflection: y = x - (2/N) * sum(x).
      const reflect = sum * (2 / LINES);
      for (let i = 0; i < LINES; i++) {
        lines[i]![w] = outs[i]! - reflect + ((i & 1) === 0 ? inL : inR) * 0.5;
      }
      w = (w + 1) & mask;

      let wetL = (outs[0]! - outs[2]! + outs[4]! - outs[6]!) * 0.6;
      let wetR = (outs[1]! - outs[3]! + outs[5]! - outs[7]!) * 0.6;
      lowL += (wetL - lowL) * this.lowA;
      lowR += (wetR - lowR) * this.lowA;
      wetL -= lowL;
      wetR -= lowR;
      highL += (wetL - highL) * this.highA;
      highR += (wetR - highR) * this.highA;
      l[n] = dryL * (1 - mix) + highL * mix;
      r[n] = dryR * (1 - mix) + highR * mix;
    }
    this.write = w;
    this.preWrite = pw;
    this.lfo = lfo;
    this.lowL = Math.abs(lowL) < 1e-20 ? 0 : lowL;
    this.lowR = Math.abs(lowR) < 1e-20 ? 0 : lowR;
    this.highL = Math.abs(highL) < 1e-20 ? 0 : highL;
    this.highR = Math.abs(highR) < 1e-20 ? 0 : highR;
  }
}

import { Biquad } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { EnvelopeFollower } from '../dsp/follower';
import { type Effect, ParamStore, type ProcessContext } from '../types';
import { Reverb } from './reverb';

const BASE = 29761; // the reference rate the classic plate topology is specified at

/** Plate / Hall reverb: a figure-eight tank of modulated all-passes and delays (plate topology) with early reflections. */
export class PlateReverb extends ParamStore implements Effect {
  readonly typeId = 'plate-reverb';
  readonly latency = 0;
  private readonly pre: DelayLine;
  private readonly inAp: { d: DelayLine; n: number; g: number }[];
  private readonly tank: { ap: DelayLine; apN: number; d1: DelayLine; d1N: number; ap2: DelayLine; ap2N: number; d2: DelayLine; d2N: number; lp: number }[];
  private readonly er: DelayLine;
  private readonly bw = new Biquad();
  private readonly loCut = new Biquad();
  private feedL = 0;
  private feedR = 0;
  private modPhase = 0;
  private scale = 1;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'preDelay', name: 'Pre-Delay', min: 0, max: 250, default: 20, unit: 'ms' },
      { id: 'balance', name: 'Early/Late Balance', min: 0, max: 1, default: 0.75 },
      { id: 'shape', name: 'Room Shape', min: 0, max: 1, default: 0.5, curve: 'enum', options: ['Plate', 'Hall'] },
      { id: 'size', name: 'Size', min: 0.3, max: 1.5, default: 1 },
      { id: 'stereoBase', name: 'Stereo Base', min: 0, max: 1, default: 0.8 },
      { id: 'decay', name: 'Decay', min: 0.1, max: 0.99, default: 0.7 },
      { id: 'damping', name: 'Damping', min: 0, max: 1, default: 0.4 },
      { id: 'diffusion', name: 'Diffusion', min: 0, max: 1, default: 0.7 },
      { id: 'crossover', name: 'Low Cut', min: 20, max: 1000, default: 100, unit: 'Hz', curve: 'exp' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.3 },
    ]);
    const s = (n: number) => Math.max(2, Math.round((n * sampleRate) / BASE));
    const maxScale = 1.6;
    const mk = (n: number) => new DelayLine(Math.ceil(s(n) * maxScale) + 40);
    this.pre = new DelayLine(Math.ceil(0.26 * sampleRate));
    this.inAp = [[142, 0.75], [107, 0.75], [379, 0.625], [277, 0.625]].map(([n, g]) => ({ d: mk(n!), n: s(n!), g: g! }));
    this.tank = [
      { ap: mk(672), apN: s(672), d1: mk(4453), d1N: s(4453), ap2: mk(1800), ap2N: s(1800), d2: mk(3720), d2N: s(3720), lp: 0 },
      { ap: mk(908), apN: s(908), d1: mk(4217), d1N: s(4217), ap2: mk(2656), ap2N: s(2656), d2: mk(3163), d2N: s(3163), lp: 0 },
    ];
    this.er = new DelayLine(Math.ceil(0.1 * sampleRate));
  }
  private allpass(d: DelayLine, n: number, g: number, x: number): number {
    const delayed = d.tap(n);
    const v = x - g * delayed;
    d.write(v);
    return delayed + g * v;
  }
  process(l: Float32Array, r: Float32Array, frames: number, _ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    const pre = Math.max(1, (v[0]! / 1000) * sr);
    const hall = v[2]! >= 0.5;
    this.scale = v[3]!;
    const decay = Math.min(0.995, v[5]! + (hall ? 0.05 : 0));
    const damp = v[6]! * 0.7;
    const diff = 0.4 + v[7]! * 0.35;
    this.bw.set('lowpass', 9000 - v[6]! * 4000, 0.71, 0, sr);
    this.loCut.set('highpass', v[8]!, 0.71, 0, sr);
    const width = v[4]!;
    const late = v[1]!;
    const mix = v[9]!;
    const k = this.scale;
    const t0 = this.tank[0]!;
    const t1 = this.tank[1]!;
    const tap = (d: DelayLine, n: number) => d.tap(Math.max(1, Math.round((n * sr * k) / BASE)));
    for (let i = 0; i < frames; i++) {
      const x = (l[i]! + r[i]!) * 0.5;
      this.pre.write(x);
      let inp = this.bw.tickL(this.pre.read(pre));
      this.er.write(inp);
      for (const a of this.inAp) inp = this.allpass(a.d, Math.round(a.n * k), a.g * (0.5 + v[7]! * 0.5), inp);
      this.modPhase += 1 / sr;
      const mod = Math.sin(2 * Math.PI * this.modPhase) * 8;
      // Left branch.
      let a = inp + this.feedR * decay;
      a = this.allpass(t0.ap, Math.max(2, Math.round(t0.apN * k + mod)), -diff, a);
      t0.d1.write(a);
      let b = t0.d1.tap(Math.round(t0.d1N * k));
      t0.lp += (b - t0.lp) * (1 - damp);
      b = this.allpass(t0.ap2, Math.round(t0.ap2N * k), 0.5, t0.lp * decay);
      t0.d2.write(b);
      this.feedL = t0.d2.tap(Math.round(t0.d2N * k));
      // Right branch.
      let c = inp + this.feedL * decay;
      c = this.allpass(t1.ap, Math.max(2, Math.round(t1.apN * k - mod)), -diff, c);
      t1.d1.write(c);
      let d = t1.d1.tap(Math.round(t1.d1N * k));
      t1.lp += (d - t1.lp) * (1 - damp);
      d = this.allpass(t1.ap2, Math.round(t1.ap2N * k), 0.5, t1.lp * decay);
      t1.d2.write(d);
      this.feedR = t1.d2.tap(Math.round(t1.d2N * k));
      // Output taps spread across both branches.
      const outL = tap(t1.d1, 266) + tap(t1.d1, 2974) - tap(t1.ap2, 1913) + tap(t1.d2, 1996) - tap(t0.d1, 1990) - tap(t0.ap2, 187) - tap(t0.d2, 1066);
      const outR = tap(t0.d1, 353) + tap(t0.d1, 3627) - tap(t0.ap2, 1228) + tap(t0.d2, 2673) - tap(t1.d1, 2111) - tap(t1.ap2, 335) - tap(t1.d2, 121);
      const early = (this.er.tap(Math.round(0.011 * sr * k)) * 0.5 - this.er.tap(Math.round(0.019 * sr * k)) * 0.4 + this.er.tap(Math.round(0.027 * sr * k)) * 0.3) * (1 - late);
      const mid = (outL + outR) * 0.5;
      const side = (outL - outR) * 0.5 * width;
      const wl = this.loCut.tickL((mid + side) * 0.3 * late + early);
      const wr = this.loCut.tickR((mid - side) * 0.3 * late + early);
      l[i] = l[i]! * (1 - mix) + wl * mix;
      r[i] = r[i]! * (1 - mix) + wr * mix;
    }
    if (Math.abs(this.feedL) < 1e-20) this.feedL = 0;
    if (Math.abs(this.feedR) < 1e-20) this.feedR = 0;
    if (Math.abs(t0.lp) < 1e-20) t0.lp = 0;
    if (Math.abs(t1.lp) < 1e-20) t1.lp = 0;
    this.bw.flush();
    this.loCut.flush();
  }
  tailSeconds(): number {
    const loop = (4453 + 3720 + 4217 + 3163) / BASE / 2 * this.scale;
    const d = Math.min(0.995, this.values[5]! + 0.05);
    return Math.min(30, (loop * Math.log(0.001)) / Math.log(d) + 0.3);
  }
  reset(): void {
    this.pre.reset();
    for (const a of this.inAp) a.d.reset();
    for (const t of this.tank) {
      t.ap.reset();
      t.d1.reset();
      t.ap2.reset();
      t.d2.reset();
      t.lp = 0;
    }
    this.er.reset();
    this.bw.reset();
    this.loCut.reset();
    this.feedL = this.feedR = 0;
  }
}

/** Envelope Reverb: a dense reverb whose tail level follows an attack/hold/decay/sustain/release envelope (gated and reverse effects). */
export class EnvelopeReverb extends ParamStore implements Effect {
  readonly typeId = 'envelope-reverb';
  readonly latency = 0;
  private readonly verb: Reverb;
  private readonly wetL = new Float32Array(128);
  private readonly wetR = new Float32Array(128);
  private readonly follower = new EnvelopeFollower();
  private stage = 0; // 0 idle, 1 attack, 2 hold, 3 decay, 4 sustain, 5 release
  private level = 0;
  private timer = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'attack', name: 'Attack', min: 0, max: 2000, default: 5, unit: 'ms' },
      { id: 'hold', name: 'Hold', min: 0, max: 2000, default: 150, unit: 'ms' },
      { id: 'decay', name: 'Decay', min: 1, max: 5000, default: 400, unit: 'ms', curve: 'exp' },
      { id: 'sustain', name: 'Sustain', min: 0, max: 1, default: 0.3 },
      { id: 'release', name: 'Release', min: 5, max: 5000, default: 300, unit: 'ms', curve: 'exp' },
      { id: 'threshold', name: 'Trigger Threshold', min: -60, max: 0, default: -30, unit: 'dB' },
      { id: 'density', name: 'Density', min: 0, max: 1, default: 0.8 },
      { id: 'spread', name: 'Spread', min: 0, max: 1, default: 0.8 },
      { id: 'lowCut', name: 'Low Cut', min: 20, max: 1000, default: 150, unit: 'Hz', curve: 'exp' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.35 },
    ]);
    this.verb = new Reverb(sampleRate);
    this.verb.setParam(7, 1);
    this.verb.setParam(2, 6);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.verb.setParam(1, 0.3 + v[6]! * 0.7);
    this.verb.setParam(4, v[8]!);
    this.follower.set(0.002, 0.05, sr);
    const thr = Math.pow(10, v[5]! / 20);
    const ms = (x: number) => Math.max(1, (x / 1000) * sr);
    for (let i = 0; i < frames; i++) {
      this.wetL[i] = l[i]!;
      this.wetR[i] = r[i]!;
    }
    this.verb.process(this.wetL, this.wetR, frames, ctx);
    for (let i = 0; i < frames; i++) {
      const e = this.follower.next(Math.max(Math.abs(l[i]!), Math.abs(r[i]!)));
      if (e > thr && (this.stage === 0 || this.stage === 5)) {
        this.stage = 1;
        this.timer = 0;
      } else if (e < thr * 0.5 && this.stage > 0 && this.stage < 5) {
        this.stage = 5;
      }
      this.timer++;
      switch (this.stage) {
        case 1:
          this.level += 1 / ms(v[0]!);
          if (this.level >= 1) {
            this.level = 1;
            this.stage = 2;
            this.timer = 0;
          }
          break;
        case 2:
          if (this.timer > ms(v[1]!)) this.stage = 3;
          break;
        case 3:
          this.level += (v[3]! - this.level) * (1 / ms(v[2]!)) * 4;
          if (Math.abs(this.level - v[3]!) < 1e-3) this.stage = 4;
          break;
        case 5:
          this.level *= Math.exp(-4 / ms(v[4]!));
          if (this.level < 1e-4) {
            this.level = 0;
            this.stage = 0;
          }
          break;
        default:
      }
      const side = (this.wetL[i]! - this.wetR[i]!) * 0.5 * v[7]!;
      const mid = (this.wetL[i]! + this.wetR[i]!) * 0.5;
      const mix = v[9]!;
      l[i] = l[i]! * (1 - mix) + (mid + side) * this.level * mix;
      r[i] = r[i]! * (1 - mix) + (mid - side) * this.level * mix;
    }
  }
  tailSeconds(): number {
    return (this.values[4]! / 1000) * 2 + 0.5;
  }
  reset(): void {
    this.verb.reset();
    this.level = 0;
    this.stage = 0;
  }
}

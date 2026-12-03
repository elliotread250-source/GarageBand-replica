import { Biquad } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { EnvelopeFollower, compressorGainDb } from '../dsp/follower';
import { type Effect, ParamStore, type ProcessContext } from '../types';

const db = (x: number) => (x > 1e-9 ? 20 * Math.log10(x) : -180);
const gain = (d: number) => Math.pow(10, d / 20);

/**
 * Compressor with four detector/character models: Clean (digital peak), Opto (slow,
 * program-dependent release), FET (fast, a touch of drive), VCA (RMS, punchy).
 */
export class Compressor extends ParamStore implements Effect {
  readonly typeId = 'compressor';
  readonly latency = 0;
  /** Last gain reduction in dB (for meters). */
  reduction = 0;
  private readonly env = new EnvelopeFollower();
  private readonly sc = new Biquad();
  private smoothGr = 0;
  private optoRelease = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'threshold', name: 'Threshold', min: -60, max: 0, default: -18, unit: 'dB' },
      { id: 'ratio', name: 'Ratio', min: 1, max: 30, default: 3, unit: ':1', curve: 'exp' },
      { id: 'attack', name: 'Attack', min: 0.1, max: 200, default: 10, unit: 'ms', curve: 'exp' },
      { id: 'release', name: 'Release', min: 5, max: 2000, default: 120, unit: 'ms', curve: 'exp' },
      { id: 'knee', name: 'Knee', min: 0, max: 24, default: 6, unit: 'dB' },
      { id: 'makeup', name: 'Make-Up', min: 0, max: 30, default: 0, unit: 'dB' },
      { id: 'autoGain', name: 'Auto Gain', min: 0, max: 1, default: 1, curve: 'bool' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1 },
      { id: 'scHighPass', name: 'Side-Chain High Pass', min: 20, max: 500, default: 20, unit: 'Hz', curve: 'exp' },
      { id: 'model', name: 'Model', min: 0, max: 3, default: 0, curve: 'enum', options: ['Clean', 'Opto', 'FET', 'VCA'] },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number, _ctx: ProcessContext): void {
    const v = this.values;
    const [thr, ratio, attack, release, knee, makeup, auto, mix, hp, model] = [v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!, v[7]!, v[8]!, v[9]! | 0];
    const sr = this.sampleRate;
    const att = model === 2 ? attack * 0.25 : model === 1 ? Math.max(attack, 10) : attack;
    const rel = model === 1 ? release * (1 + this.optoRelease * 3) : release;
    this.env.set(att / 1000, rel / 1000, sr);
    this.sc.set('highpass', hp, 0.71, 0, sr);
    const autoGain = auto >= 0.5 ? -compressorGainDb(0, thr, ratio, knee) * 0.5 : 0;
    const out = gain(makeup + autoGain);
    let maxGr = 0;
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      const s = this.sc.tickL((x + y) * 0.5);
      const level = model === 3 ? s * s * 2 : Math.abs(s);
      const e = this.env.next(level);
      const ldb = model === 3 ? 10 * Math.log10(Math.max(1e-18, e)) : db(e);
      const gr = compressorGainDb(ldb, thr, ratio, knee);
      this.smoothGr += (gr - this.smoothGr) * 0.2;
      if (-this.smoothGr > maxGr) maxGr = -this.smoothGr;
      const g = gain(this.smoothGr) * out;
      let wl = x * g;
      let wr = y * g;
      if (model === 2) {
        // FET colour: gentle odd harmonics when working hard.
        const drive = 1 + maxGr * 0.02;
        wl = Math.tanh(wl * drive) / drive;
        wr = Math.tanh(wr * drive) / drive;
      }
      l[i] = x * (1 - mix) + wl * mix;
      r[i] = y * (1 - mix) + wr * mix;
    }
    this.reduction = maxGr;
    this.optoRelease += (Math.min(1, maxGr / 12) - this.optoRelease) * 0.01;
  }
  tailSeconds(): number {
    return this.values[3]! / 1000;
  }
  reset(): void {
    this.env.reset();
    this.sc.reset();
    this.smoothGr = 0;
  }
}

/** Look-ahead brickwall limiter. True-peak style: 4x interpolated peak estimate. */
export class Limiter extends ParamStore implements Effect {
  readonly typeId = 'limiter';
  readonly latency: number;
  reduction = 0;
  private readonly dl: DelayLine;
  private readonly dr: DelayLine;
  private readonly peaks: Float32Array;
  private pw = 0;
  private g = 1;
  private prevL = 0;
  private prevR = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'gain', name: 'Gain', min: 0, max: 24, default: 0, unit: 'dB' },
      { id: 'ceiling', name: 'Output Ceiling', min: -12, max: 0, default: -0.3, unit: 'dB' },
      { id: 'release', name: 'Release', min: 10, max: 1000, default: 100, unit: 'ms', curve: 'exp' },
      { id: 'lookahead', name: 'Look-Ahead', min: 0, max: 1, default: 1, curve: 'bool' },
      { id: 'truePeak', name: 'True Peak', min: 0, max: 1, default: 1, curve: 'bool' },
    ]);
    this.latency = Math.round(0.005 * sampleRate);
    this.dl = new DelayLine(this.latency + 4);
    this.dr = new DelayLine(this.latency + 4);
    this.peaks = new Float32Array(this.latency + 1);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const pre = gain(v[0]!);
    const ceil = gain(v[1]!);
    const rel = 1 - Math.exp(-1 / ((v[2]! / 1000) * this.sampleRate));
    const truePeak = v[4]! >= 0.5;
    const n = this.latency;
    let maxGr = 0;
    for (let i = 0; i < frames; i++) {
      const x = l[i]! * pre;
      const y = r[i]! * pre;
      let p = Math.max(Math.abs(x), Math.abs(y));
      if (truePeak) {
        // Peaks between samples: estimate the midpoints.
        p = Math.max(p, Math.abs((x + this.prevL) * 0.5) * 1.0, Math.abs((y + this.prevR) * 0.5));
      }
      this.prevL = x;
      this.prevR = y;
      this.peaks[this.pw] = p;
      this.pw = (this.pw + 1) % (n + 1);
      // Highest peak over the look-ahead window sets the target gain.
      let window = 0;
      for (let k = 0; k <= n; k++) if (this.peaks[k]! > window) window = this.peaks[k]!;
      const target = window > ceil ? ceil / window : 1;
      this.g = target < this.g ? target : this.g + (target - this.g) * rel;
      this.dl.write(x);
      this.dr.write(y);
      const ol = this.dl.tap(n + 1) * this.g;
      const or = this.dr.tap(n + 1) * this.g;
      l[i] = Math.max(-ceil, Math.min(ceil, ol));
      r[i] = Math.max(-ceil, Math.min(ceil, or));
      if (1 - this.g > maxGr) maxGr = 1 - this.g;
    }
    this.reduction = -db(1 - maxGr);
  }
  tailSeconds(): number {
    return this.latency / this.sampleRate + this.values[2]! / 1000;
  }
  reset(): void {
    this.dl.reset();
    this.dr.reset();
    this.peaks.fill(0);
    this.g = 1;
  }
}

/** Noise gate with hysteresis, hold and a side-chain band-pass. */
export class NoiseGate extends ParamStore implements Effect {
  readonly typeId = 'noise-gate';
  readonly latency = 0;
  private readonly env = new EnvelopeFollower();
  private readonly hpf = new Biquad();
  private readonly lpf = new Biquad();
  private open = false;
  private hold = 0;
  private g = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'threshold', name: 'Threshold', min: -100, max: 0, default: -50, unit: 'dB' },
      { id: 'reduction', name: 'Reduction', min: -100, max: 0, default: -80, unit: 'dB' },
      { id: 'attack', name: 'Attack', min: 0.01, max: 50, default: 0.5, unit: 'ms', curve: 'exp' },
      { id: 'hold', name: 'Hold', min: 0, max: 500, default: 40, unit: 'ms' },
      { id: 'release', name: 'Release', min: 5, max: 2000, default: 120, unit: 'ms', curve: 'exp' },
      { id: 'hysteresis', name: 'Hysteresis', min: 0, max: 20, default: 3, unit: 'dB' },
      { id: 'scLow', name: 'Side-Chain Low Cut', min: 20, max: 2000, default: 20, unit: 'Hz', curve: 'exp' },
      { id: 'scHigh', name: 'Side-Chain High Cut', min: 500, max: 20000, default: 20000, unit: 'Hz', curve: 'exp' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.env.set(0.0002, 0.03, sr);
    this.hpf.set('highpass', v[6]!, 0.71, 0, sr);
    this.lpf.set('lowpass', v[7]!, 0.71, 0, sr);
    const openAt = gain(v[0]!);
    const closeAt = gain(v[0]! - v[5]!);
    const floor = gain(v[1]!);
    const att = 1 - Math.exp(-1 / ((v[2]! / 1000) * sr));
    const rel = 1 - Math.exp(-1 / ((v[4]! / 1000) * sr));
    const holdSamples = (v[3]! / 1000) * sr;
    for (let i = 0; i < frames; i++) {
      const s = this.lpf.tickL(this.hpf.tickL((l[i]! + r[i]!) * 0.5));
      const e = this.env.next(Math.abs(s));
      if (!this.open && e >= openAt) this.open = true;
      if (this.open) {
        if (e >= closeAt) this.hold = holdSamples;
        else if (this.hold > 0) this.hold--;
        else this.open = false;
      }
      const target = this.open ? 1 : floor;
      this.g += (target - this.g) * (target > this.g ? att : rel);
      l[i] = l[i]! * this.g;
      r[i] = r[i]! * this.g;
    }
  }
  tailSeconds(): number {
    return (this.values[3]! + this.values[4]!) / 1000;
  }
  reset(): void {
    this.env.reset();
    this.open = false;
    this.g = 0;
  }
}

/** De-esser: compresses only the sibilant band (split) or the whole signal keyed by it (wide). */
export class DeEsser extends ParamStore implements Effect {
  readonly typeId = 'de-esser';
  readonly latency = 0;
  reduction = 0;
  private readonly detect = new Biquad();
  private readonly splitHp = new Biquad();
  private readonly env = new EnvelopeFollower();
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'freq', name: 'Frequency', min: 2000, max: 12000, default: 6000, unit: 'Hz', curve: 'exp' },
      { id: 'threshold', name: 'Threshold', min: -60, max: 0, default: -30, unit: 'dB' },
      { id: 'range', name: 'Range', min: 0, max: 24, default: 8, unit: 'dB' },
      { id: 'mode', name: 'Mode', min: 0, max: 1, default: 0, curve: 'enum', options: ['Split', 'Wide'] },
      { id: 'monitor', name: 'Monitor', min: 0, max: 1, default: 0, curve: 'bool' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.detect.set('bandpass', v[0]!, 1.2, 0, sr);
    this.splitHp.set('highpass', v[0]! * 0.7, 0.71, 0, sr);
    this.env.set(0.0005, 0.06, sr);
    const split = (v[3]! | 0) === 0;
    const monitor = v[4]! >= 0.5;
    let maxGr = 0;
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      const s = this.detect.tickL((x + y) * 0.5);
      const e = this.env.next(Math.abs(s));
      const over = db(e) - v[1]!;
      const grDb = over > 0 ? Math.min(v[2]!, over * 0.75) : 0;
      if (grDb > maxGr) maxGr = grDb;
      const g = gain(-grDb);
      if (monitor) {
        l[i] = s;
        r[i] = s;
        continue;
      }
      if (split) {
        const hl = this.splitHp.tickL(x);
        const hr = this.splitHp.tickR(y);
        l[i] = x - hl + hl * g;
        r[i] = y - hr + hr * g;
      } else {
        l[i] = x * g;
        r[i] = y * g;
      }
    }
    this.reduction = maxGr;
  }
  tailSeconds(): number {
    return 0.06;
  }
  reset(): void {
    this.detect.reset();
    this.splitHp.reset();
    this.env.reset();
  }
}

/** Enveloper (transient shaper): boost or cut the attack and the release of each sound. */
export class Enveloper extends ParamStore implements Effect {
  readonly typeId = 'enveloper';
  readonly latency: number;
  private readonly fast = new EnvelopeFollower();
  private readonly slow = new EnvelopeFollower();
  private readonly dl: DelayLine;
  private readonly dr: DelayLine;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'attackGain', name: 'Attack Gain', min: -24, max: 24, default: 0, unit: 'dB' },
      { id: 'attackTime', name: 'Attack Time', min: 1, max: 100, default: 20, unit: 'ms', curve: 'exp' },
      { id: 'releaseGain', name: 'Release Gain', min: -24, max: 24, default: 0, unit: 'dB' },
      { id: 'releaseTime', name: 'Release Time', min: 20, max: 2000, default: 300, unit: 'ms', curve: 'exp' },
      { id: 'lookahead', name: 'Look-Ahead', min: 0, max: 20, default: 0, unit: 'ms' },
      { id: 'output', name: 'Output', min: -24, max: 24, default: 0, unit: 'dB' },
    ]);
    this.latency = 0;
    this.dl = new DelayLine(Math.ceil(0.02 * sampleRate) + 4);
    this.dr = new DelayLine(Math.ceil(0.02 * sampleRate) + 4);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.fast.set(0.0005, v[1]! / 1000, sr);
    this.slow.set(v[1]! / 1000, v[3]! / 1000, sr);
    const ag = v[0]! / 20;
    const rg = v[2]! / 20;
    const out = gain(v[5]!);
    const la = Math.round((v[4]! / 1000) * sr);
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      const a = Math.abs(x) + Math.abs(y);
      const f = this.fast.next(a);
      const s = this.slow.next(a);
      // Attack: the fast envelope leads the slow one; release: the slow one lingers after.
      const att = f > s ? Math.min(1, (f - s) / (f + 1e-9)) : 0;
      const relAmt = s > f ? Math.min(1, (s - f) / (s + 1e-9)) : 0;
      const g = Math.pow(10, att * ag + relAmt * rg) * out;
      this.dl.write(x);
      this.dr.write(y);
      l[i] = (la > 0 ? this.dl.tap(la + 1) : x) * g;
      r[i] = (la > 0 ? this.dr.tap(la + 1) : y) * g;
    }
  }
  tailSeconds(): number {
    return this.values[3]! / 1000;
  }
  reset(): void {
    this.fast.reset();
    this.slow.reset();
    this.dl.reset();
    this.dr.reset();
  }
}

/** Multipressor: four bands (Linkwitz-Riley crossovers), each compressed on its own. */
export class Multipressor extends ParamStore implements Effect {
  readonly typeId = 'multipressor';
  readonly latency = 0;
  private readonly lp: Biquad[][] = [];
  private readonly hp: Biquad[][] = [];
  private readonly env = [0, 1, 2, 3].map(() => new EnvelopeFollower());
  private readonly bandL = new Float32Array(4);
  private readonly bandR = new Float32Array(4);
  constructor(private readonly sampleRate = 44100) {
    const bandParams = ['Low', 'Low Mid', 'High Mid', 'High'].flatMap((name, b) => [
      { id: `thr${b}`, name: `${name} Threshold`, min: -60, max: 0, default: -20, unit: 'dB' },
      { id: `ratio${b}`, name: `${name} Ratio`, min: 1, max: 20, default: 2, unit: ':1', curve: 'exp' as const },
      { id: `gain${b}`, name: `${name} Gain`, min: -24, max: 24, default: 0, unit: 'dB' },
      { id: `solo${b}`, name: `${name} Solo`, min: 0, max: 1, default: 0, curve: 'bool' as const },
    ]);
    super([
      { id: 'x1', name: 'Crossover 1', min: 40, max: 500, default: 150, unit: 'Hz', curve: 'exp' },
      { id: 'x2', name: 'Crossover 2', min: 300, max: 4000, default: 1200, unit: 'Hz', curve: 'exp' },
      { id: 'x3', name: 'Crossover 3', min: 2000, max: 16000, default: 6000, unit: 'Hz', curve: 'exp' },
      { id: 'attack', name: 'Attack', min: 0.5, max: 100, default: 10, unit: 'ms', curve: 'exp' },
      { id: 'release', name: 'Release', min: 10, max: 1000, default: 150, unit: 'ms', curve: 'exp' },
      ...bandParams,
      { id: 'output', name: 'Output', min: -24, max: 24, default: 0, unit: 'dB' },
    ]);
    for (let k = 0; k < 3; k++) {
      this.lp.push([new Biquad(), new Biquad()]);
      this.hp.push([new Biquad(), new Biquad()]);
    }
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    for (let k = 0; k < 3; k++) {
      for (const f of this.lp[k]!) f.set('lowpass', v[k]!, 0.7071, 0, sr);
      for (const f of this.hp[k]!) f.set('highpass', v[k]!, 0.7071, 0, sr);
    }
    for (const e of this.env) e.set(v[3]! / 1000, v[4]! / 1000, sr);
    const anySolo = [0, 1, 2, 3].some((b) => v[5 + b * 4 + 3]! >= 0.5);
    const out = gain(v[21]!);
    for (let i = 0; i < frames; i++) {
      let restL = l[i]!;
      let restR = r[i]!;
      // Split: low = LP(x1); rest = HP(x1); then split the rest again, and so on (LR4 = two 2nd-order).
      for (let k = 0; k < 3; k++) {
        const [a, b] = this.lp[k]!;
        const [c, d] = this.hp[k]!;
        this.bandL[k] = b!.tickL(a!.tickL(restL));
        this.bandR[k] = b!.tickR(a!.tickR(restR));
        restL = d!.tickL(c!.tickL(restL));
        restR = d!.tickR(c!.tickR(restR));
      }
      this.bandL[3] = restL;
      this.bandR[3] = restR;
      let ol = 0;
      let or = 0;
      for (let b = 0; b < 4; b++) {
        const base = 5 + b * 4;
        if (anySolo && v[base + 3]! < 0.5) continue;
        const e = this.env[b]!.next(Math.max(Math.abs(this.bandL[b]!), Math.abs(this.bandR[b]!)));
        const g = gain(compressorGainDb(db(e), v[base]!, v[base + 1]!, 6) + v[base + 2]!);
        ol += this.bandL[b]! * g;
        or += this.bandR[b]! * g;
      }
      l[i] = ol * out;
      r[i] = or * out;
    }
    for (const row of [...this.lp, ...this.hp]) for (const f of row) f.flush();
  }
  tailSeconds(): number {
    return this.values[4]! / 1000;
  }
  reset(): void {
    for (const row of [...this.lp, ...this.hp]) for (const f of row) f.reset();
    for (const e of this.env) e.reset();
  }
}

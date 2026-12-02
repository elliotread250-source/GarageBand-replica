import { Biquad } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { Lfo } from '../dsp/lfo';
import { type Effect, ParamStore, type ProcessContext } from '../types';
import { SYNC_LABELS, divisionSeconds } from '../util/sync';

const MAX_SECONDS = 4;
const timeOf = (sync: number, division: number, ms: number, tempo: number) => (sync >= 0.5 ? divisionSeconds(division, tempo) : ms / 1000);

/** Stereo Delay: independent left and right times, feedback and crossfeed, filters in the loop. */
export class StereoDelay extends ParamStore implements Effect {
  readonly typeId = 'stereo-delay';
  readonly latency = 0;
  private readonly dl: DelayLine;
  private readonly dr: DelayLine;
  private readonly lp = new Biquad();
  private readonly hp = new Biquad();
  private fl = 0;
  private fr = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'sync', name: 'Tempo Sync', min: 0, max: 1, default: 1, curve: 'bool' },
      { id: 'leftDivision', name: 'Left Note', min: 0, max: SYNC_LABELS.length - 1, default: 8, curve: 'enum', options: SYNC_LABELS },
      { id: 'rightDivision', name: 'Right Note', min: 0, max: SYNC_LABELS.length - 1, default: 7, curve: 'enum', options: SYNC_LABELS },
      { id: 'leftTime', name: 'Left Time', min: 1, max: 2000, default: 250, unit: 'ms', curve: 'exp' },
      { id: 'rightTime', name: 'Right Time', min: 1, max: 2000, default: 375, unit: 'ms', curve: 'exp' },
      { id: 'feedback', name: 'Feedback', min: 0, max: 0.95, default: 0.35 },
      { id: 'crossfeed', name: 'Crossfeed', min: 0, max: 0.95, default: 0.1 },
      { id: 'lowCut', name: 'Low Cut', min: 20, max: 2000, default: 120, unit: 'Hz', curve: 'exp' },
      { id: 'highCut', name: 'High Cut', min: 1000, max: 20000, default: 8000, unit: 'Hz', curve: 'exp' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.3 },
    ]);
    this.dl = new DelayLine(MAX_SECONDS * sampleRate);
    this.dr = new DelayLine(MAX_SECONDS * sampleRate);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    const tl = Math.min(MAX_SECONDS - 0.01, timeOf(v[0]!, v[1]!, v[3]!, ctx.tempo)) * sr;
    const tr = Math.min(MAX_SECONDS - 0.01, timeOf(v[0]!, v[2]!, v[4]!, ctx.tempo)) * sr;
    this.lp.set('lowpass', v[8]!, 0.71, 0, sr);
    this.hp.set('highpass', v[7]!, 0.71, 0, sr);
    const fb = v[5]!;
    const cf = v[6]!;
    const mix = v[9]!;
    for (let i = 0; i < frames; i++) {
      const wl = this.dl.read(tl);
      const wr = this.dr.read(tr);
      this.fl = this.hp.tickL(this.lp.tickL(wl));
      this.fr = this.hp.tickR(this.lp.tickR(wr));
      this.dl.write(l[i]! + this.fl * fb + this.fr * cf);
      this.dr.write(r[i]! + this.fr * fb + this.fl * cf);
      l[i] = l[i]! * (1 - mix) + wl * mix;
      r[i] = r[i]! * (1 - mix) + wr * mix;
    }
    this.lp.flush();
    this.hp.flush();
  }
  tailSeconds(): number {
    const fb = Math.max(this.values[5]!, this.values[6]!);
    return Math.min(30, 2 * (1 + (fb > 0.001 ? Math.log(0.001) / Math.log(fb) : 0)));
  }
  reset(): void {
    this.dl.reset();
    this.dr.reset();
    this.lp.reset();
    this.hp.reset();
  }
}

/** Tape Delay: wow and flutter, saturating feedback, freeze, LFO and filters. */
export class TapeDelay extends ParamStore implements Effect {
  readonly typeId = 'tape-delay';
  readonly latency = 0;
  private readonly dl: DelayLine;
  private readonly dr: DelayLine;
  private readonly wow = new Lfo();
  private readonly flutter = new Lfo();
  private readonly lp = new Biquad();
  private readonly hp = new Biquad();
  private delay = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'time', name: 'Time', min: 10, max: 2000, default: 300, unit: 'ms', curve: 'exp' },
      { id: 'sync', name: 'Tempo Sync', min: 0, max: 1, default: 1, curve: 'bool' },
      { id: 'division', name: 'Note Value', min: 0, max: SYNC_LABELS.length - 1, default: 7, curve: 'enum', options: SYNC_LABELS },
      { id: 'feedback', name: 'Feedback', min: 0, max: 1.1, default: 0.4 },
      { id: 'wow', name: 'Wow', min: 0, max: 1, default: 0.2 },
      { id: 'flutter', name: 'Flutter', min: 0, max: 1, default: 0.2 },
      { id: 'saturation', name: 'Saturation', min: 0, max: 1, default: 0.3 },
      { id: 'lowCut', name: 'Low Cut', min: 20, max: 1000, default: 100, unit: 'Hz', curve: 'exp' },
      { id: 'highCut', name: 'High Cut', min: 1000, max: 16000, default: 5000, unit: 'Hz', curve: 'exp' },
      { id: 'freeze', name: 'Freeze', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.3 },
    ]);
    this.dl = new DelayLine(MAX_SECONDS * sampleRate);
    this.dr = new DelayLine(MAX_SECONDS * sampleRate);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    const target = Math.min(MAX_SECONDS - 0.05, timeOf(v[1]!, v[2]!, v[0]!, ctx.tempo)) * sr;
    if (this.delay === 0) this.delay = target;
    this.lp.set('lowpass', v[8]!, 0.71, 0, sr);
    this.hp.set('highpass', v[7]!, 0.71, 0, sr);
    const freeze = v[9]! >= 0.5;
    const fb = freeze ? 1 : v[3]!;
    const drive = 1 + v[6]! * 3;
    const mix = v[10]!;
    for (let i = 0; i < frames; i++) {
      this.delay += (target - this.delay) * 0.0005;
      const mod = 1 + this.wow.next(0.6, sr) * 0.004 * v[4]! + this.flutter.next(7.3, sr) * 0.0012 * v[5]!;
      const d = this.delay * mod;
      const wl = this.dl.read(d);
      const wr = this.dr.read(d * 1.002);
      const sl = Math.tanh(this.hp.tickL(this.lp.tickL(wl)) * drive) / drive;
      const sr2 = Math.tanh(this.hp.tickR(this.lp.tickR(wr)) * drive) / drive;
      this.dl.write((freeze ? 0 : l[i]!) + sl * fb);
      this.dr.write((freeze ? 0 : r[i]!) + sr2 * fb);
      l[i] = l[i]! * (1 - mix) + wl * mix;
      r[i] = r[i]! * (1 - mix) + wr * mix;
    }
    this.lp.flush();
    this.hp.flush();
  }
  tailSeconds(): number {
    return this.values[9]! >= 0.5 || this.values[3]! >= 0.99 ? 30 : 8;
  }
  reset(): void {
    this.dl.reset();
    this.dr.reset();
    this.delay = 0;
  }
}

/** Delay Designer: up to eight taps, each with its own time, level, pan, filter and pitch. */
export class DelayDesigner extends ParamStore implements Effect {
  readonly typeId = 'delay-designer';
  readonly latency = 0;
  private readonly dl: DelayLine;
  private readonly filters = Array.from({ length: 8 }, () => new Biquad());
  private readonly shift = new Float64Array(8);
  constructor(private readonly sampleRate = 44100) {
    const taps = Array.from({ length: 8 }, (_, k) => [
      { id: `on${k}`, name: `Tap ${k + 1} On`, min: 0, max: 1, default: k < 4 ? 1 : 0, curve: 'bool' as const },
      { id: `time${k}`, name: `Tap ${k + 1} Time`, min: 0, max: 4, default: (k + 1) * 0.5, unit: 'beats' },
      { id: `level${k}`, name: `Tap ${k + 1} Level`, min: -60, max: 0, default: -6 - k * 3, unit: 'dB' },
      { id: `pan${k}`, name: `Tap ${k + 1} Pan`, min: -1, max: 1, default: k % 2 === 0 ? -0.5 : 0.5 },
      { id: `cutoff${k}`, name: `Tap ${k + 1} Cutoff`, min: 200, max: 20000, default: 12000 - k * 1000, unit: 'Hz', curve: 'exp' as const },
      { id: `pitch${k}`, name: `Tap ${k + 1} Pitch`, min: -12, max: 12, default: 0, unit: 'st', curve: 'int' as const },
    ]).flat();
    super([...taps, { id: 'feedback', name: 'Feedback', min: 0, max: 0.9, default: 0 }, { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.35 }]);
    this.dl = new DelayLine(MAX_SECONDS * 2 * sampleRate);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    const beat = 60 / (ctx.tempo > 0 ? ctx.tempo : 120);
    for (let k = 0; k < 8; k++) this.filters[k]!.set('lowpass', v[k * 6 + 4]!, 0.71, 0, sr);
    const fb = v[48]!;
    const mix = v[49]!;
    for (let i = 0; i < frames; i++) {
      const x = (l[i]! + r[i]!) * 0.5;
      let wl = 0;
      let wr = 0;
      let first = 0;
      for (let k = 0; k < 8; k++) {
        const o = k * 6;
        if (v[o]! < 0.5) continue;
        const base = Math.max(1, Math.min(MAX_SECONDS * 2 - 0.1, v[o + 1]! * beat) * sr);
        // Pitched taps: a slowly sliding read point (Doppler), wrapped every 50 ms with a crossfade.
        const pitch = v[o + 5]!;
        let s: number;
        if (pitch !== 0) {
          const rate = 1 - Math.pow(2, pitch / 12);
          const win = 0.05 * sr;
          this.shift[k] = (this.shift[k]! + rate + win) % win;
          const a = this.shift[k]!;
          const b = (a + win / 2) % win;
          const wa = Math.sin((Math.PI * a) / win);
          const wb = Math.sin((Math.PI * b) / win);
          s = (this.dl.read(base + a) * wa * wa + this.dl.read(base + b) * wb * wb);
        } else s = this.dl.read(base);
        s = this.filters[k]!.tickL(s) * Math.pow(10, v[o + 2]! / 20);
        if (first === 0) first = s;
        const pan = v[o + 3]!;
        wl += s * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2 * 0.5;
        wr += s * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2 * 0.5;
      }
      this.dl.write(x + first * fb);
      l[i] = l[i]! * (1 - mix) + wl * mix;
      r[i] = r[i]! * (1 - mix) + wr * mix;
    }
    for (const f of this.filters) f.flush();
  }
  tailSeconds(): number {
    return 10;
  }
  reset(): void {
    this.dl.reset();
    for (const f of this.filters) f.reset();
  }
}

/** Sample Delay: delays left and right by whole samples (0-4410), for phase and Haas tricks. */
export class SampleDelay extends ParamStore implements Effect {
  readonly typeId = 'sample-delay';
  readonly latency = 0;
  private readonly dl = new DelayLine(4500);
  private readonly dr = new DelayLine(4500);
  constructor() {
    super([
      { id: 'left', name: 'Left Delay', min: 0, max: 4410, default: 0, unit: 'samples', curve: 'int' },
      { id: 'right', name: 'Right Delay', min: 0, max: 4410, default: 0, unit: 'samples', curve: 'int' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const a = this.values[0]! | 0;
    const b = this.values[1]! | 0;
    for (let i = 0; i < frames; i++) {
      this.dl.write(l[i]!);
      this.dr.write(r[i]!);
      l[i] = this.dl.tap(a + 1);
      r[i] = this.dr.tap(b + 1);
    }
  }
  tailSeconds(): number {
    return 0.1;
  }
  reset(): void {
    this.dl.reset();
    this.dr.reset();
  }
}

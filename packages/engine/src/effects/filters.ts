import { Biquad } from '../dsp/biquad';
import { EnvelopeFollower } from '../dsp/follower';
import { Lfo, lfoHz } from '../dsp/lfo';
import { type Effect, ParamStore, type ProcessContext } from '../types';
import { SYNC_LABELS } from '../util/sync';

/** Zero-delay-feedback state-variable filter (Simper), stereo. Modes: 0 LP, 1 HP, 2 BP. */
class Svf {
  private ic1L = 0;
  private ic2L = 0;
  private ic1R = 0;
  private ic2R = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;
  set(cutoff: number, q: number, sampleRate: number): void {
    const gg = Math.tan((Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate);
    this.k = 1 / Math.max(0.3, q);
    this.a1 = 1 / (1 + gg * (gg + this.k));
    this.a2 = gg * this.a1;
    this.a3 = gg * this.a2;
  }
  tick(x: number, mode: number, right: boolean): number {
    const ic1 = right ? this.ic1R : this.ic1L;
    const ic2 = right ? this.ic2R : this.ic2L;
    const v3 = x - ic2;
    const v1 = this.a1 * ic1 + this.a2 * v3;
    const v2 = ic2 + this.a2 * ic1 + this.a3 * v3;
    const n1 = 2 * v1 - ic1;
    const n2 = 2 * v2 - ic2;
    if (right) {
      this.ic1R = Math.abs(n1) < 1e-20 ? 0 : n1;
      this.ic2R = Math.abs(n2) < 1e-20 ? 0 : n2;
    } else {
      this.ic1L = Math.abs(n1) < 1e-20 ? 0 : n1;
      this.ic2L = Math.abs(n2) < 1e-20 ? 0 : n2;
    }
    if (mode === 1) return x - this.k * v1 - v2;
    if (mode === 2) return v1 * this.k;
    return v2;
  }
  reset(): void {
    this.ic1L = this.ic2L = this.ic1R = this.ic2R = 0;
  }
}

/** AutoFilter: LP/HP/BP 12 or 24 dB, envelope follower and LFO on the cutoff, drive and mix. */
export class AutoFilter extends ParamStore implements Effect {
  readonly typeId = 'auto-filter';
  readonly latency = 0;
  private readonly a = new Svf();
  private readonly b = new Svf();
  private readonly env = new EnvelopeFollower();
  private readonly lfo = new Lfo();
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'type', name: 'Type', min: 0, max: 2, default: 0, curve: 'enum', options: ['Low Pass', 'High Pass', 'Band Pass'] },
      { id: 'slope', name: 'Slope', min: 0, max: 1, default: 1, curve: 'enum', options: ['12 dB', '24 dB'] },
      { id: 'cutoff', name: 'Cutoff', min: 20, max: 20000, default: 800, unit: 'Hz', curve: 'exp' },
      { id: 'resonance', name: 'Resonance', min: 0.5, max: 12, default: 2, curve: 'exp' },
      { id: 'envAmount', name: 'Envelope', min: -1, max: 1, default: 0.5 },
      { id: 'envAttack', name: 'Envelope Attack', min: 1, max: 200, default: 10, unit: 'ms', curve: 'exp' },
      { id: 'envRelease', name: 'Envelope Release', min: 10, max: 2000, default: 200, unit: 'ms', curve: 'exp' },
      { id: 'lfoAmount', name: 'LFO', min: 0, max: 1, default: 0 },
      { id: 'lfoRate', name: 'LFO Rate', min: 0.05, max: 20, default: 1, unit: 'Hz', curve: 'exp' },
      { id: 'lfoSync', name: 'LFO Sync', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'lfoDivision', name: 'LFO Note Value', min: 0, max: SYNC_LABELS.length - 1, default: 5, curve: 'enum', options: SYNC_LABELS },
      { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0 },
      { id: 'mix', name: 'Mix', min: 0, max: 1, default: 1 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.env.set(v[5]! / 1000, v[6]! / 1000, sr);
    const hz = lfoHz(v[9]! >= 0.5, v[8]!, v[10]!, ctx.tempo);
    const mode = v[0]! | 0;
    const four = v[1]! >= 0.5;
    const drive = 1 + v[11]! * 6;
    const mix = v[12]!;
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      const e = this.env.next(Math.abs(x) + Math.abs(y));
      const lf = this.lfo.next(hz, sr);
      if ((i & 15) === 0) {
        const mod = v[4]! * Math.min(1, e * 2) * 5 + v[7]! * lf * 3;
        this.a.set(v[2]! * Math.pow(2, mod), v[3]!, sr);
        this.b.set(v[2]! * Math.pow(2, mod), 0.71, sr);
      }
      let wl = Math.tanh(x * drive) / Math.tanh(drive);
      let wr = Math.tanh(y * drive) / Math.tanh(drive);
      wl = this.a.tick(wl, mode, false);
      wr = this.a.tick(wr, mode, true);
      if (four) {
        wl = this.b.tick(wl, mode, false);
        wr = this.b.tick(wr, mode, true);
      }
      l[i] = x * (1 - mix) + wl * mix;
      r[i] = y * (1 - mix) + wr * mix;
    }
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    this.a.reset();
    this.b.reset();
    this.env.reset();
  }
}

/** Fuzz-Wah: wah (pedal, auto or envelope) with several voicings, into a fuzz with its own tone. */
export class FuzzWah extends ParamStore implements Effect {
  readonly typeId = 'fuzz-wah';
  readonly latency = 0;
  private readonly wah = new Svf();
  private readonly tone = new Biquad();
  private readonly env = new EnvelopeFollower();
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'mode', name: 'Wah Mode', min: 0, max: 4, default: 0, curve: 'enum', options: ['Retro Wah', 'Modern Wah', 'Opto Wah', 'Resonant Peak', 'Off'] },
      { id: 'pedal', name: 'Pedal Position', min: 0, max: 1, default: 0.5 },
      { id: 'autoDepth', name: 'Auto Wah Depth', min: 0, max: 1, default: 0 },
      { id: 'autoAttack', name: 'Auto Attack', min: 1, max: 200, default: 15, unit: 'ms', curve: 'exp' },
      { id: 'autoRelease', name: 'Auto Release', min: 10, max: 2000, default: 250, unit: 'ms', curve: 'exp' },
      { id: 'fuzz', name: 'Fuzz Gain', min: 0, max: 1, default: 0 },
      { id: 'fuzzTone', name: 'Fuzz Tone', min: 500, max: 10000, default: 3000, unit: 'Hz', curve: 'exp' },
      { id: 'level', name: 'Level', min: -24, max: 12, default: 0, unit: 'dB' },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    const mode = v[0]! | 0;
    const [lo, hi, q] = mode === 1 ? [350, 2600, 5] : mode === 2 ? [400, 1800, 3] : mode === 3 ? [300, 3500, 9] : [450, 2200, 4];
    this.env.set(v[3]! / 1000, v[4]! / 1000, sr);
    this.tone.set('lowpass', v[6]!, 0.71, 0, sr);
    const fuzz = v[5]!;
    const level = Math.pow(10, v[7]! / 20);
    for (let i = 0; i < frames; i++) {
      let x = l[i]!;
      let y = r[i]!;
      const e = this.env.next(Math.abs(x) + Math.abs(y));
      if (mode !== 4) {
        const pos = Math.min(1, v[1]! + v[2]! * Math.min(1, e * 3));
        if ((i & 15) === 0) this.wah.set(lo * Math.pow(hi / lo, pos), q, sr);
        x = this.wah.tick(x, 2, false) * 1.5;
        y = this.wah.tick(y, 2, true) * 1.5;
      }
      if (fuzz > 0) {
        const d = 1 + fuzz * 60;
        x = this.tone.tickL(Math.tanh(x * d)) * 0.5;
        y = this.tone.tickR(Math.tanh(y * d)) * 0.5;
      }
      l[i] = x * level;
      r[i] = y * level;
    }
    this.tone.flush();
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    this.wah.reset();
    this.tone.reset();
    this.env.reset();
  }
}

/** Spectral Gate: a band around the centre frequency is gated by its level; energy above and below it is scaled separately. */
export class SpectralGate extends ParamStore implements Effect {
  readonly typeId = 'spectral-gate';
  readonly latency = 0;
  private readonly band = new Svf();
  private readonly below = new Svf();
  private readonly above = new Svf();
  private readonly env = new EnvelopeFollower();
  private gate = 0;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'threshold', name: 'Threshold', min: -80, max: 0, default: -30, unit: 'dB' },
      { id: 'centre', name: 'Centre Frequency', min: 50, max: 15000, default: 1000, unit: 'Hz', curve: 'exp' },
      { id: 'bandwidth', name: 'Bandwidth', min: 0.1, max: 4, default: 1, unit: 'oct' },
      { id: 'superLevel', name: 'Super Energy', min: 0, max: 2, default: 1 },
      { id: 'subLevel', name: 'Sub Energy', min: 0, max: 2, default: 1 },
    ]);
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    const c = v[1]!;
    const bw = v[2]!;
    this.band.set(c, 1 / bw, sr);
    this.below.set(c / Math.pow(2, bw / 2), 0.71, sr);
    this.above.set(c * Math.pow(2, bw / 2), 0.71, sr);
    this.env.set(0.002, 0.08, sr);
    const thr = Math.pow(10, v[0]! / 20);
    for (let i = 0; i < frames; i++) {
      const x = l[i]!;
      const y = r[i]!;
      const bl = this.band.tick(x, 2, false);
      const br = this.band.tick(y, 2, true);
      const lowL = this.below.tick(x, 0, false);
      const lowR = this.below.tick(y, 0, true);
      const highL = this.above.tick(x, 1, false);
      const highR = this.above.tick(y, 1, true);
      const e = this.env.next(Math.abs(bl) + Math.abs(br));
      this.gate += ((e > thr ? 1 : 0) - this.gate) * 0.01;
      l[i] = bl * this.gate + lowL * v[4]! + highL * v[3]!;
      r[i] = br * this.gate + lowR * v[4]! + highR * v[3]!;
    }
  }
  tailSeconds(): number {
    return 0.1;
  }
  reset(): void {
    this.band.reset();
    this.below.reset();
    this.above.reset();
    this.env.reset();
    this.gate = 0;
  }
}

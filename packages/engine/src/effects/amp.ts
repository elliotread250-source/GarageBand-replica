import { Biquad, type BiquadType, biquadCoefs } from '../dsp/biquad';
import { DelayLine } from '../dsp/delay-line';
import { EnvelopeFollower } from '../dsp/follower';
import { Lfo, lfoHz } from '../dsp/lfo';
import { LowLatencyConvolver } from '../dsp/low-latency-convolver';
import { Oversampler4 } from '../dsp/oversample';
import { type Effect, ParamStore, type ProcessContext } from '../types';
import { SYNC_LABELS } from '../util/sync';
import { Reverb } from './reverb';

/** Amp voicings: pre-amp gain stages, bias, inter-stage tone, power stage and the matching cabinet. */
export interface AmpModel {
  name: string;
  family: string;
  /** Gain range multiplier and number of cascaded stages. */
  gain: number;
  stages: number;
  /** Asymmetry (even harmonics). */
  bias: number;
  /** Low-pass between stages (Hz) and coupling high-pass (Hz). */
  stageLp: number;
  stageHp: number;
  eq: number;
  power: number;
  sag: number;
  /** Fixed voicing: mid peak (Hz, dB). */
  voiceHz: number;
  voiceDb: number;
  cab: number;
  /** Panel colour for the editor. */
  panel: string;
}

const m = (name: string, family: string, gain: number, stages: number, bias: number, stageLp: number, stageHp: number, eq: number, power: number, sag: number, voiceHz: number, voiceDb: number, cab: number, panel: string): AmpModel =>
  ({ name, family, gain, stages, bias, stageLp, stageHp, eq, power, sag, voiceHz, voiceDb, cab, panel });

/** 25 original amp models in 8 families (spec 17.1). */
export const AMP_MODELS: readonly AmpModel[] = [
  m('Small Tweed Combo', 'Tweed Combos', 12, 2, 0.25, 6500, 60, 1, 0.7, 0.5, 800, 2, 0, '#c8a96b'),
  m('Large Tweed Combo', 'Tweed Combos', 14, 2, 0.2, 7000, 50, 1, 0.8, 0.4, 700, 2.5, 1, '#c8a96b'),
  m('Mini Tweed Combo', 'Tweed Combos', 16, 2, 0.3, 5500, 80, 1, 0.75, 0.6, 1000, 3, 2, '#c8a96b'),
  m('Large Black-Panel Combo', 'Classic American Combos', 4, 1, 0.05, 9000, 40, 2, 0.4, 0.15, 500, -3, 3, '#1f1f22'),
  m('Silver-Panel Combo', 'Classic American Combos', 4.5, 1, 0.05, 10000, 50, 2, 0.45, 0.1, 600, -2, 4, '#9aa0a6'),
  m('Mini Black-Panel Combo', 'Classic American Combos', 5, 1, 0.08, 8500, 60, 2, 0.4, 0.2, 700, -1, 5, '#1f1f22'),
  m('Small Brown-Panel Combo', 'Classic American Combos', 6, 2, 0.12, 7500, 60, 2, 0.5, 0.25, 900, 1.5, 6, '#6b4a33'),
  m('Blues Blaster Combo', 'Classic American Combos', 9, 2, 0.15, 7000, 45, 2, 0.6, 0.3, 750, 2, 7, '#2b2b2b'),
  m('Vintage British Stack', 'British Stacks', 18, 2, 0.15, 6500, 90, 0, 0.7, 0.35, 1100, 3, 8, '#b9975b'),
  m('Modern British Stack', 'British Stacks', 30, 3, 0.12, 6000, 110, 3, 0.75, 0.25, 900, 2, 9, '#191919'),
  m('Brown Stack', 'British Stacks', 26, 3, 0.18, 5800, 90, 0, 0.8, 0.35, 950, 3, 10, '#5a3b26'),
  m('British Combo', 'British Combos', 10, 2, 0.1, 8000, 80, 4, 0.65, 0.3, 1500, 3, 11, '#2f4f7f'),
  m('Small British Combo', 'British Combos', 9, 2, 0.12, 8500, 90, 4, 0.6, 0.35, 1800, 3, 12, '#2f4f7f'),
  m('British Blues Combo', 'British Combos', 13, 2, 0.18, 7000, 70, 0, 0.7, 0.35, 900, 2.5, 13, '#6a2e2e'),
  m('Boutique British Combo', 'British Combos', 11, 2, 0.1, 9000, 75, 4, 0.6, 0.2, 1300, 2, 14, '#3e3e46'),
  m('Sunshine Stack', 'British Alternatives', 24, 3, 0.25, 5000, 70, 0, 0.85, 0.45, 700, 4, 15, '#e07b2d'),
  m('Stadium Stack', 'British Alternatives', 8, 2, 0.08, 9500, 80, 3, 0.55, 0.15, 1600, 2, 16, '#d8d8d8'),
  m('Modern American Stack', 'Metal Stacks', 40, 3, 0.1, 6500, 120, 3, 0.8, 0.2, 500, -5, 17, '#121212'),
  m('High Octane Stack', 'Metal Stacks', 50, 3, 0.12, 6000, 130, 3, 0.85, 0.25, 800, -2, 18, '#202833'),
  m('Turbo Stack', 'Metal Stacks', 45, 3, 0.15, 6200, 120, 3, 0.85, 0.25, 1600, 3, 19, '#3a1414'),
  m('Studio Combo', 'Additional Combos', 15, 3, 0.1, 7500, 80, 3, 0.6, 0.2, 1000, 1, 20, '#2a2a2a'),
  m('Boutique Retro Combo', 'Additional Combos', 22, 3, 0.15, 6000, 70, 4, 0.7, 0.3, 1200, 2.5, 21, '#4a3a2a'),
  m('Pawnshop Combo', 'Additional Combos', 14, 2, 0.35, 4500, 150, 1, 0.8, 0.6, 1400, 5, 22, '#7a6a52'),
  m('Transparent Preamp', 'Utility', 1, 1, 0, 16000, 20, 2, 0.1, 0, 1000, 0, 23, '#3a3a3a'),
  m('Acoustic-Instrument Preamp', 'Utility', 1.5, 1, 0, 18000, 40, 2, 0.15, 0, 2500, 1, 24, '#6d5636'),
];

/** Cabinets: speaker size, count, open/closed back, resonance and breakup (all modelled). */
export interface CabModel {
  name: string;
  speaker: number;
  count: number;
  open: boolean;
  resonance: number;
  breakup: number;
  rolloff: number;
}
const c = (name: string, speaker: number, count: number, open: boolean, resonance: number, breakup: number, rolloff: number): CabModel => ({ name, speaker, count, open, resonance, breakup, rolloff });
export const CABINETS: readonly CabModel[] = [
  c('Tweed 1×12', 12, 1, true, 95, 2600, 5200), c('Tweed 4×10', 10, 4, true, 105, 3000, 5800), c('Tweed 1×10', 10, 1, true, 115, 3200, 5600),
  c('Black-Panel 2×12', 12, 2, true, 90, 2800, 6000), c('Silver-Panel 2×12', 12, 2, true, 92, 3100, 6500), c('Black-Panel 1×10', 10, 1, true, 110, 3000, 5800),
  c('Brown-Panel 1×12', 12, 1, true, 95, 2500, 5000), c('Blues 1×15', 15, 1, true, 75, 2200, 4600), c('Vintage British 4×12', 12, 4, false, 85, 2400, 5000),
  c('Modern British 4×12', 12, 4, false, 80, 2700, 5500), c('Brown 4×12', 12, 4, false, 82, 2500, 5200), c('British Blue 2×12', 12, 2, true, 90, 3300, 6200),
  c('British Green 1×12', 12, 1, true, 95, 2600, 5000), c('British Open-Back 2×12', 12, 2, true, 88, 2700, 5400), c('Boutique 1×12', 12, 1, false, 92, 2900, 6000),
  c('Sunshine 4×12', 12, 4, false, 78, 2300, 4800), c('Stadium 4×12', 12, 4, false, 84, 3000, 6000), c('Modern American 4×12', 12, 4, false, 75, 2600, 5600),
  c('High Octane 4×12', 12, 4, false, 78, 2800, 5800), c('Turbo 4×12', 12, 4, false, 80, 2900, 5800), c('Studio 1×12', 12, 1, false, 90, 2800, 5600),
  c('Boutique Retro 2×12', 12, 2, false, 88, 2700, 5400), c('Pawnshop 1×8', 8, 1, true, 140, 3400, 4500), c('Transparent (Direct)', 0, 0, false, 0, 0, 20000),
  c('Acoustic Full-Range', 6, 1, false, 70, 0, 16000),
];

export const MICS = ['Studio Condenser', 'Bright Condenser', 'Broadcast Dynamic', 'Classic Dynamic', 'Punch Dynamic', 'Flat Dynamic', 'Ribbon'] as const;
export const AMP_EQ_TYPES = ['Bright British', 'Vintage', 'American Classic', 'Modern', 'Boutique'] as const;
export const AMP_REVERBS = ['Vintage Spring', 'Simple Spring', 'Mellow Spring', 'Bright Spring', 'Dark Spring', 'Resonant Spring', 'Boutique Spring', 'Sweet Reverb', 'Rock Reverb', 'Warm Reverb'] as const;

const IR_LENGTH = 512;

/**
 * Cabinet + microphone impulse response from a small physical-style model: cone
 * resonance, breakup peak and roll-off, open-back cancellation, mic voicing,
 * on-axis brightness (x: centre 0 .. edge 1) and proximity bass (y: close 0 .. far 1).
 */
export function synthCabIr(cabIndex: number, micIndex: number, x: number, y: number, sampleRate: number): Float32Array {
  const cab = CABINETS[cabIndex] ?? CABINETS[0]!;
  const ir = new Float32Array(IR_LENGTH);
  if (cab.speaker === 0) {
    ir[0] = 1;
    return ir;
  }
  ir[0] = 1;
  const stages: { type: BiquadType; f: number; q: number; g: number }[] = [];
  stages.push({ type: 'highpass', f: cab.resonance * 0.7, q: 0.9, g: 0 });
  stages.push({ type: 'peak', f: cab.resonance, q: 1.6, g: cab.open ? 3 : 6 });
  if (cab.breakup > 0) stages.push({ type: 'peak', f: cab.breakup, q: 2.2, g: 5 });
  // Off-axis (towards the edge) the top end falls away.
  const offAxis = cab.rolloff * (1 - 0.55 * x);
  stages.push({ type: 'lowpass', f: offAxis, q: 0.8, g: 0 }, { type: 'lowpass', f: offAxis * 1.15, q: 0.6, g: 0 });
  if (cab.count >= 4) stages.push({ type: 'peak', f: 500, q: 0.8, g: -1.5 });
  // Microphones.
  const mic = micIndex | 0;
  if (mic === 0) stages.push({ type: 'highshelf', f: 8000, q: 0.7, g: 1.5 });
  else if (mic === 1) stages.push({ type: 'highshelf', f: 6000, q: 0.7, g: 4 });
  else if (mic === 2) stages.push({ type: 'highshelf', f: 4000, q: 0.7, g: -3 }, { type: 'lowshelf', f: 150, q: 0.7, g: 1.5 });
  else if (mic === 3) stages.push({ type: 'peak', f: 5000, q: 1.2, g: 4.5 }, { type: 'highpass', f: 90, q: 0.7, g: 0 });
  else if (mic === 4) stages.push({ type: 'peak', f: 3500, q: 1, g: 3 }, { type: 'lowshelf', f: 120, q: 0.7, g: 2 });
  else if (mic === 5) stages.push({ type: 'peak', f: 1500, q: 0.9, g: 3 });
  else stages.push({ type: 'lowpass', f: 7000, q: 0.6, g: 0 }, { type: 'lowshelf', f: 200, q: 0.7, g: 2 });
  // Proximity effect: closer mics get more bass.
  stages.push({ type: 'lowshelf', f: 200, q: 0.7, g: 6 * (1 - y) });
  for (const s of stages) {
    const co = biquadCoefs(s.type, s.f, s.q, s.g, sampleRate);
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < IR_LENGTH; i++) {
      const v = ir[i]!;
      const o = co.b0 * v + z1;
      z1 = co.b1 * v - co.a1 * o + z2;
      z2 = co.b2 * v - co.a2 * o;
      ir[i] = o;
    }
  }
  // Open backs: the rear wave arrives inverted a little later; distant mics hear the room.
  if (cab.open) {
    const d = Math.round(0.0009 * sampleRate);
    for (let i = IR_LENGTH - 1; i >= d; i--) ir[i] = ir[i]! - 0.35 * ir[i - d]!;
  }
  const room = Math.round((0.002 + y * 0.006) * sampleRate);
  for (let i = IR_LENGTH - 1; i >= room; i--) ir[i] = ir[i]! + 0.25 * y * ir[i - room]!;
  for (let i = IR_LENGTH - 64; i < IR_LENGTH; i++) ir[i] = ir[i]! * ((IR_LENGTH - i) / 64);
  // Unity gain at 1 kHz.
  let re = 0;
  let im = 0;
  for (let i = 0; i < IR_LENGTH; i++) {
    re += ir[i]! * Math.cos((2 * Math.PI * 1000 * i) / sampleRate);
    im -= ir[i]! * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
  }
  const g = 1 / Math.max(0.05, Math.hypot(re, im));
  for (let i = 0; i < IR_LENGTH; i++) ir[i] = ir[i]! * g;
  return ir;
}

/** Tone stack settings per EQ type: centre frequencies, mid scoop at noon, bright boost. */
const EQ_SHAPES = [
  { bass: 100, mid: 650, treble: 3000, scoop: -2, bright: 2 },
  { bass: 120, mid: 500, treble: 2500, scoop: -1, bright: 0 },
  { bass: 80, mid: 400, treble: 3200, scoop: -6, bright: 1 },
  { bass: 90, mid: 750, treble: 4000, scoop: -3, bright: 1.5 },
  { bass: 110, mid: 800, treble: 2800, scoop: 1, bright: 0.5 },
];

const REVERB_SHAPES = [
  { size: 0.3, decay: 2.2, damp: 0.3, disp: 0.6 }, { size: 0.25, decay: 1.6, damp: 0.4, disp: 0.5 }, { size: 0.3, decay: 2, damp: 0.65, disp: 0.5 },
  { size: 0.25, decay: 2, damp: 0.15, disp: 0.6 }, { size: 0.3, decay: 2.2, damp: 0.75, disp: 0.5 }, { size: 0.25, decay: 2.6, damp: 0.2, disp: 0.8 },
  { size: 0.3, decay: 1.8, damp: 0.35, disp: 0.55 }, { size: 0.5, decay: 1.6, damp: 0.4, disp: 0 }, { size: 0.6, decay: 2.2, damp: 0.35, disp: 0 },
  { size: 0.55, decay: 2, damp: 0.6, disp: 0 },
];

/** One amp channel: pre-amp stages, tone stack, power stage, cabinet FIR. Mono. */
export class AmpCore {
  private readonly os: Oversampler4[];
  private readonly stageLp = [new Biquad(), new Biquad(), new Biquad()];
  private readonly stageHp = [new Biquad(), new Biquad(), new Biquad()];
  private readonly inHp = new Biquad();
  private readonly bright = new Biquad();
  private readonly bass = new Biquad();
  private readonly mid = new Biquad();
  private readonly treble = new Biquad();
  private readonly voice = new Biquad();
  private readonly presence = new Biquad();
  private readonly sag = new EnvelopeFollower();
  private readonly cab = new LowLatencyConvolver(IR_LENGTH, 64);
  private gain = 1;
  private bias = 0;
  private tanhBias = 0;
  /** The pre-amp transfer curve (made once: no allocation per sample). */
  private readonly shape = (u: number) => Math.tanh(u + this.bias) - this.tanhBias;
  private stages = 1;
  private power = 0.5;
  private sagAmount = 0;
  private master = 1;

  constructor(private readonly sampleRate: number) {
    this.os = [0, 1, 2].map(() => new Oversampler4(sampleRate));
    this.sag.set(0.005, 0.12, sampleRate);
  }

  configure(model: AmpModel, eqType: number, knobs: { gain: number; bass: number; mids: number; treble: number; presence: number; master: number }, ir: Float32Array): void {
    const sr = this.sampleRate;
    this.gain = 1 + (knobs.gain / 10) ** 2 * model.gain * 6;
    this.bias = model.bias;
    this.tanhBias = Math.tanh(model.bias);
    this.stages = model.stages;
    this.power = model.power;
    this.sagAmount = model.sag;
    this.master = 0.2 + (knobs.master / 10) * 1.3;
    for (let s = 0; s < 3; s++) {
      this.stageLp[s]!.set('lowpass', model.stageLp, 0.71, 0, sr);
      this.stageHp[s]!.set('highpass', model.stageHp, 0.71, 0, sr);
    }
    const shape = EQ_SHAPES[eqType] ?? EQ_SHAPES[0]!;
    this.inHp.set('highpass', 70, 0.71, 0, sr);
    // Bright cap: more top at low gain settings.
    this.bright.set('highshelf', 2500, 0.7, shape.bright * (1 - knobs.gain / 10), sr);
    const k = (v: number) => (v - 5) * 2.4;
    this.bass.set('lowshelf', shape.bass, 0.7, k(knobs.bass), sr);
    this.mid.set('peak', shape.mid, 0.8, k(knobs.mids) + shape.scoop, sr);
    this.treble.set('highshelf', shape.treble, 0.7, k(knobs.treble), sr);
    this.voice.set('peak', model.voiceHz, 0.9, model.voiceDb, sr);
    this.presence.set('highshelf', 3800, 0.7, k(knobs.presence) * 0.6, sr);
    this.cab.setIr(ir);
  }

  tick(x: number): number {
    let v = this.bright.tickL(this.inHp.tickL(x)) * this.gain;
    const shape = this.shape;
    for (let s = 0; s < this.stages; s++) {
      v = this.os[s]!.processL(v, shape);
      v = this.stageHp[s]!.tickL(this.stageLp[s]!.tickL(v));
      if (s < this.stages - 1) v *= 2.5;
    }
    v = this.treble.tickL(this.mid.tickL(this.bass.tickL(v)));
    v = this.voice.tickL(v);
    // Power amp: sag pulls the drive down on loud passages; presence is a feedback-style top boost.
    const e = this.sag.next(Math.abs(v));
    const drive = this.master * (1 - this.sagAmount * Math.min(0.6, e));
    v = Math.tanh(v * drive * (1 + this.power * 2)) / (1 + this.power);
    v = this.presence.tickL(v);
    // Cabinet: zero-latency convolution.
    return this.cab.tick(v);
  }

  reset(): void {
    for (const o of this.os) o.reset();
    for (const f of [...this.stageLp, ...this.stageHp, this.inHp, this.bright, this.bass, this.mid, this.treble, this.voice, this.presence]) f.reset();
    this.sag.reset();
    this.cab.reset();
  }
}

const irCache = new Map<string, Float32Array>();
export function cabIr(cab: number, mic: number, x: number, y: number, sr: number): Float32Array {
  const key = `${cab}|${mic}|${Math.round(x * 20)}|${Math.round(y * 20)}|${sr}`;
  let ir = irCache.get(key);
  if (!ir) {
    ir = synthCabIr(cab, mic, Math.round(x * 20) / 20, Math.round(y * 20) / 20, sr);
    if (irCache.size > 200) irCache.clear();
    irCache.set(key, ir);
  }
  return ir;
}

/** Amp Designer: amp, cabinet, mic and placement, tone stack, spring reverb, tremolo/vibrato, presence, master, output. */
export class AmpDesigner extends ParamStore implements Effect {
  readonly typeId = 'amp-designer';
  readonly latency = 0;
  private readonly core: AmpCore;
  private readonly verb: Reverb;
  private readonly disp = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
  private readonly wetL = new Float32Array(128);
  private readonly wetR = new Float32Array(128);
  private readonly lfo = new Lfo();
  private readonly vib = new DelayLine(1024);
  private dirty = true;
  private reverbType = -1;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'amp', name: 'Amp', min: 0, max: AMP_MODELS.length - 1, default: 3, curve: 'enum', options: AMP_MODELS.map((x) => x.name) },
      { id: 'cabinet', name: 'Cabinet', min: 0, max: CABINETS.length - 1, default: 3, curve: 'enum', options: CABINETS.map((x) => x.name) },
      { id: 'mic', name: 'Mic', min: 0, max: MICS.length - 1, default: 3, curve: 'enum', options: MICS },
      { id: 'eqType', name: 'EQ Type', min: 0, max: AMP_EQ_TYPES.length - 1, default: 2, curve: 'enum', options: AMP_EQ_TYPES },
      { id: 'reverbType', name: 'Reverb Type', min: 0, max: AMP_REVERBS.length - 1, default: 0, curve: 'enum', options: AMP_REVERBS },
      { id: 'gain', name: 'Gain', min: 0, max: 10, default: 4 },
      { id: 'bass', name: 'Bass', min: 0, max: 10, default: 5 },
      { id: 'mids', name: 'Mids', min: 0, max: 10, default: 5 },
      { id: 'treble', name: 'Treble', min: 0, max: 10, default: 5 },
      { id: 'reverbOn', name: 'Reverb On', min: 0, max: 1, default: 1, curve: 'bool' },
      { id: 'reverb', name: 'Reverb', min: 0, max: 10, default: 2.5 },
      { id: 'fxOn', name: 'Effects On', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'fxType', name: 'Trem/Vib', min: 0, max: 1, default: 0, curve: 'enum', options: ['Tremolo', 'Vibrato'] },
      { id: 'depth', name: 'Depth', min: 0, max: 10, default: 5 },
      { id: 'speed', name: 'Speed', min: 0.5, max: 12, default: 5, unit: 'Hz', curve: 'exp' },
      { id: 'sync', name: 'Sync', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'division', name: 'Sync Value', min: 0, max: SYNC_LABELS.length - 1, default: 8, curve: 'enum', options: SYNC_LABELS },
      { id: 'presence', name: 'Presence', min: 0, max: 10, default: 5 },
      { id: 'master', name: 'Master', min: 0, max: 10, default: 6 },
      { id: 'micX', name: 'Mic Position', min: 0, max: 1, default: 0.3 },
      { id: 'micY', name: 'Mic Distance', min: 0, max: 1, default: 0.25 },
      { id: 'output', name: 'Output', min: -60, max: 6, default: -6, unit: 'dB' },
    ]);
    this.core = new AmpCore(sampleRate);
    this.verb = new Reverb(sampleRate);
    this.verb.setParam(7, 1);
  }
  protected override paramChanged(): void {
    this.dirty = true;
  }
  private update(): void {
    const v = this.values;
    const model = AMP_MODELS[v[0]! | 0]!;
    this.core.configure(model, v[3]! | 0, { gain: v[5]!, bass: v[6]!, mids: v[7]!, treble: v[8]!, presence: v[17]!, master: v[18]! }, cabIr(v[1]! | 0, v[2]! | 0, v[19]!, v[20]!, this.sampleRate));
    const rt = v[4]! | 0;
    if (rt !== this.reverbType) {
      this.reverbType = rt;
      const r = REVERB_SHAPES[rt]!;
      this.verb.setParam(1, r.size);
      this.verb.setParam(2, r.decay);
      this.verb.setParam(3, r.damp);
      this.disp.forEach((f, i) => f.set('allpass', 800 + i * 900, 0.5 + r.disp, 0, this.sampleRate));
    }
    this.dirty = false;
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    if (this.dirty) this.update();
    const v = this.values;
    const sr = this.sampleRate;
    const out = v[21]! <= -60 ? 0 : Math.pow(10, v[21]! / 20);
    const fx = v[11]! >= 0.5;
    const vib = (v[12]! | 0) === 1;
    const depth = v[13]! / 10;
    const hz = lfoHz(v[15]! >= 0.5, v[14]!, v[16]!, ctx.tempo);
    const spring = (v[4]! | 0) < 7;
    const reverb = v[9]! >= 0.5 && v[10]! > 0;
    for (let i = 0; i < frames; i++) {
      let y = this.core.tick((l[i]! + r[i]!) * 0.5);
      if (fx) {
        const m = this.lfo.next(hz, sr);
        if (vib) {
          this.vib.write(y);
          y = this.vib.read(2 + (1 + m) * depth * 0.003 * sr);
        } else y *= 1 - depth * 0.5 * (1 + m) * 0.9;
      }
      if (reverb) {
        let w = y;
        if (spring) for (const f of this.disp) w = f.tickL(w);
        this.wetL[i] = w;
        this.wetR[i] = w;
      }
      l[i] = y;
      r[i] = y;
    }
    if (reverb) {
      this.verb.process(this.wetL, this.wetR, frames, ctx);
      const k = (v[10]! / 10) * 0.6;
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! + this.wetL[i]! * k;
        r[i] = r[i]! + this.wetR[i]! * k;
      }
    }
    for (let i = 0; i < frames; i++) {
      l[i] = l[i]! * out;
      r[i] = r[i]! * out;
    }
  }
  tailSeconds(): number {
    return this.values[9]! >= 0.5 ? 3 : 0.05;
  }
  reset(): void {
    this.core.reset();
    this.verb.reset();
    for (const f of this.disp) f.reset();
    this.vib.reset();
  }
}

export const BASS_MODELS = ['Classic Amp', 'Flip Top Amp', 'Modern Amp', 'Direct Box'] as const;
export const BASS_CABS = ['Modern 15″', 'Modern 10″ ×4', 'Modern 3-Way', 'Classic 8×10', 'Flip Top 1×15', 'Modern 6×10', 'Vintage 2×15', 'Direct (PA)'] as const;
const BASS_VOICE = [
  { gain: 6, stages: 2, bias: 0.15, lp: 5000, hp: 35, voiceHz: 600, voiceDb: 2, power: 0.7, sag: 0.4 },
  { gain: 4, stages: 1, bias: 0.12, lp: 4500, hp: 40, voiceHz: 300, voiceDb: 3, power: 0.6, sag: 0.5 },
  { gain: 8, stages: 2, bias: 0.06, lp: 8000, hp: 30, voiceHz: 800, voiceDb: 0, power: 0.4, sag: 0.15 },
  { gain: 1, stages: 1, bias: 0, lp: 16000, hp: 25, voiceHz: 1000, voiceDb: 0, power: 0.05, sag: 0 },
];
const BASS_CAB_SHAPE = [
  { res: 55, top: 3500 }, { res: 75, top: 5000 }, { res: 50, top: 12000 }, { res: 60, top: 4200 },
  { res: 50, top: 3000 }, { res: 65, top: 4800 }, { res: 45, top: 3200 }, { res: 30, top: 16000 },
];

function bassCabIr(cab: number, mic: number, x: number, y: number, sr: number): Float32Array {
  const shape = BASS_CAB_SHAPE[cab] ?? BASS_CAB_SHAPE[0]!;
  const ir = new Float32Array(IR_LENGTH);
  ir[0] = 1;
  if (cab === 7) return ir;
  const stages: { type: BiquadType; f: number; q: number; g: number }[] = [
    { type: 'highpass', f: shape.res * 0.6, q: 0.8, g: 0 },
    { type: 'peak', f: shape.res, q: 1.4, g: 5 },
    { type: 'lowpass', f: shape.top * (1 - 0.4 * x), q: 0.7, g: 0 },
    { type: 'lowpass', f: shape.top * (1.1 - 0.4 * x), q: 0.6, g: 0 },
    { type: 'lowshelf', f: 150, q: 0.7, g: 5 * (1 - y) },
    mic === 1 ? { type: 'highshelf', f: 3000, q: 0.7, g: -3 } : mic === 2 ? { type: 'peak', f: 2500, q: 1, g: 3 } : { type: 'highshelf', f: 6000, q: 0.7, g: 1 },
  ];
  for (const s of stages) {
    const co = biquadCoefs(s.type, s.f, s.q, s.g, sr);
    let z1 = 0, z2 = 0;
    for (let i = 0; i < IR_LENGTH; i++) {
      const v = ir[i]!;
      const o = co.b0 * v + z1;
      z1 = co.b1 * v - co.a1 * o + z2;
      z2 = co.b2 * v - co.a2 * o;
      ir[i] = o;
    }
  }
  for (let i = IR_LENGTH - 64; i < IR_LENGTH; i++) ir[i] = ir[i]! * ((IR_LENGTH - i) / 64);
  let re = 0, im = 0;
  for (let i = 0; i < IR_LENGTH; i++) {
    re += ir[i]! * Math.cos((2 * Math.PI * 500 * i) / sr);
    im -= ir[i]! * Math.sin((2 * Math.PI * 500 * i) / sr);
  }
  const g = 1 / Math.max(0.05, Math.hypot(re, im));
  for (let i = 0; i < IR_LENGTH; i++) ir[i] = ir[i]! * g;
  return ir;
}

const GRAPHIC = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/** Bass Amp Designer: four models, eight cabinets, three mics, compressor, extra EQ (pre/post) and a DI blend. */
export class BassAmpDesigner extends ParamStore implements Effect {
  readonly typeId = 'bass-amp-designer';
  readonly latency = 0;
  private readonly core: AmpCore;
  private readonly comp = new EnvelopeFollower();
  private readonly geq = GRAPHIC.map(() => new Biquad());
  private readonly peq = [new Biquad(), new Biquad(), new Biquad()];
  private readonly diTone = new Biquad();
  private dirty = true;
  constructor(private readonly sampleRate = 44100) {
    super([
      { id: 'model', name: 'Model', min: 0, max: 3, default: 0, curve: 'enum', options: BASS_MODELS },
      { id: 'cabinet', name: 'Cabinet', min: 0, max: BASS_CABS.length - 1, default: 3, curve: 'enum', options: BASS_CABS },
      { id: 'mic', name: 'Mic', min: 0, max: 2, default: 1, curve: 'enum', options: ['Studio Condenser', 'Broadcast Dynamic', 'Punch Dynamic'] },
      { id: 'gain', name: 'Gain', min: 0, max: 10, default: 4 },
      { id: 'bright', name: 'Bright', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'lowInput', name: 'Lo Input', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'bass', name: 'Bass', min: 0, max: 10, default: 5 },
      { id: 'mid', name: 'Mid', min: 0, max: 10, default: 5 },
      { id: 'midFreq', name: 'Mid Frequency', min: 200, max: 3000, default: 800, unit: 'Hz', curve: 'exp' },
      { id: 'treble', name: 'Treble', min: 0, max: 10, default: 5 },
      { id: 'master', name: 'Master', min: 0, max: 10, default: 6 },
      { id: 'compOn', name: 'Compressor', min: 0, max: 1, default: 1, curve: 'bool' },
      { id: 'compAmount', name: 'Compressor Amount', min: 0, max: 10, default: 4 },
      { id: 'eqMode', name: 'EQ', min: 0, max: 2, default: 0, curve: 'enum', options: ['Off', 'Graphic', 'Parametric'] },
      { id: 'eqPost', name: 'EQ Post', min: 0, max: 1, default: 1, curve: 'bool' },
      ...GRAPHIC.map((f) => ({ id: `g${f}`, name: f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`, min: -12, max: 12, default: 0, unit: 'dB' })),
      { id: 'p1Freq', name: 'Low Frequency', min: 30, max: 300, default: 80, unit: 'Hz', curve: 'exp' },
      { id: 'p1Gain', name: 'Low Gain', min: -12, max: 12, default: 0, unit: 'dB' },
      { id: 'p2Freq', name: 'Mid Frequency (EQ)', min: 200, max: 3000, default: 700, unit: 'Hz', curve: 'exp' },
      { id: 'p2Gain', name: 'Mid Gain', min: -12, max: 12, default: 0, unit: 'dB' },
      { id: 'p3Freq', name: 'High Frequency', min: 1500, max: 10000, default: 4000, unit: 'Hz', curve: 'exp' },
      { id: 'p3Gain', name: 'High Gain', min: -12, max: 12, default: 0, unit: 'dB' },
      { id: 'flow', name: 'Signal Flow', min: 0, max: 2, default: 0, curve: 'enum', options: ['Amp', 'Direct Box', 'Amp + Direct Box'] },
      { id: 'blend', name: 'Blend (DI ↔ Amp)', min: 0, max: 1, default: 0.5 },
      { id: 'diTone', name: 'DI Tone Boost', min: 0, max: 1, default: 0, curve: 'bool' },
      { id: 'micX', name: 'Mic Position', min: 0, max: 1, default: 0.3 },
      { id: 'micY', name: 'Mic Distance', min: 0, max: 1, default: 0.3 },
      { id: 'output', name: 'Output', min: -60, max: 6, default: -6, unit: 'dB' },
    ]);
    this.core = new AmpCore(sampleRate);
  }
  private compGain = 1;
  private compStep = 0;
  private index: Map<string, number> | null = null;
  private idx(id: string): number {
    // Built once: no search or closure on the audio thread.
    this.index ??= new Map(this.params.map((p, i) => [p.id, i]));
    return this.index.get(id) ?? -1;
  }
  private val(id: string): number {
    return this.values[this.idx(id)]!;
  }
  protected override paramChanged(): void {
    this.dirty = true;
  }
  private update(): void {
    const sr = this.sampleRate;
    const model = this.val('model') | 0;
    const vce = BASS_VOICE[model]!;
    const am: AmpModel = { name: BASS_MODELS[model]!, family: 'Bass', gain: vce.gain * (this.val('lowInput') >= 0.5 ? 0.5 : 1), stages: vce.stages, bias: vce.bias, stageLp: vce.lp, stageHp: vce.hp, eq: 2, power: vce.power, sag: vce.sag, voiceHz: model === 2 ? this.val('midFreq') : vce.voiceHz, voiceDb: vce.voiceDb, cab: 0, panel: '#222' };
    this.core.configure(am, model === 2 ? 3 : 1, { gain: this.val('gain'), bass: this.val('bass'), mids: this.val('mid'), treble: this.val('treble') + (this.val('bright') >= 0.5 ? 2 : 0), presence: 5, master: this.val('master') }, bassCabIr(this.val('cabinet') | 0, this.val('mic') | 0, this.val('micX'), this.val('micY'), sr));
    GRAPHIC.forEach((f, i) => this.geq[i]!.set('peak', f, 1.4, this.val(`g${f}`), sr));
    this.peq[0]!.set('peak', this.val('p1Freq'), 0.9, this.val('p1Gain'), sr);
    this.peq[1]!.set('peak', this.val('p2Freq'), 0.9, this.val('p2Gain'), sr);
    this.peq[2]!.set('peak', this.val('p3Freq'), 0.9, this.val('p3Gain'), sr);
    this.diTone.set('peak', 1200, 0.7, this.val('diTone') >= 0.5 ? 4 : 0, sr);
    this.comp.set(0.005, 0.15, sr);
    this.dirty = false;
  }
  private eq(x: number, mode: number): number {
    let y = x;
    if (mode === 1) for (const f of this.geq) y = f.tickL(y);
    else if (mode === 2) for (const f of this.peq) y = f.tickL(y);
    return y;
  }
  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.dirty) this.update();
    const flow = this.val('flow') | 0;
    const blend = this.val('blend');
    const post = this.val('eqPost') >= 0.5;
    const compOn = this.val('compOn') >= 0.5;
    const amount = this.val('compAmount') / 10;
    const outDb = this.val('output');
    const out = outDb <= -60 ? 0 : Math.pow(10, outDb / 20);
    const mode = this.val('eqMode') | 0;
    const makeup = 1 + amount * 0.8;
    const slope = 1 - 1 / (1 + amount * 5);
    for (let i = 0; i < frames; i++) {
      let x = (l[i]! + r[i]!) * 0.5;
      if (compOn) {
        const e = this.comp.next(Math.abs(x));
        // Gain computer at control rate (every 8 samples), ramped in between.
        if ((i & 7) === 0) {
          const over = Math.max(0, 20 * Math.log10(e + 1e-9) + 30 - amount * 20);
          const target = Math.pow(10, (-over * slope) / 20) * makeup;
          this.compStep = (target - this.compGain) / 8;
        }
        this.compGain += this.compStep;
        x *= this.compGain;
      }
      if (!post) x = this.eq(x, mode);
      const amp = flow === 1 ? 0 : this.core.tick(x);
      const di = flow === 0 ? 0 : this.diTone.tickL(x);
      let y = flow === 0 ? amp : flow === 1 ? di : amp * blend + di * (1 - blend);
      if (post) y = this.eq(y, mode);
      l[i] = y * out;
      r[i] = y * out;
    }
  }
  tailSeconds(): number {
    return 0.05;
  }
  reset(): void {
    this.core.reset();
    this.comp.reset();
    this.compGain = 1;
    this.compStep = 0;
    for (const f of [...this.geq, ...this.peq, this.diTone]) f.reset();
  }
}

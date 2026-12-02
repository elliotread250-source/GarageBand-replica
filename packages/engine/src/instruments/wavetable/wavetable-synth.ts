import { lfoHz } from '../../dsp/lfo';
import { MonoSvf } from '../../dsp/svf';
import type { ParamSpec, ProcessContext } from '../../types';
import { Random, fastTanh, midiToHz } from '../../util/math';
import { SYNC_LABELS } from '../../util/sync';
import { ENV_IDLE, Envelope, EnvelopeShape } from '../envelope';
import { Glide, PolyInstrument, type PolyVoice, commonParams } from '../poly';
import { FRAMES, MIP_HARMONICS, TABLE_SIZE, TABLE_STRIDE, WAVETABLES, mipFor, wavetable } from './tables';

/**
 * E4: wavetable synth. Two oscillators reading 64 original wavetables, each morphable across 256
 * positions (32 stored frames, interpolated), alias-free by per-octave mip levels; unison up to 8 voices
 * with detune and stereo spread; position modulation by envelope, LFO and mod wheel; noise; a resonant
 * zero-delay-feedback filter with drive, key tracking and its own envelope.
 */
const TABLE_NAMES = WAVETABLES.map((t) => t.name);
const CONTROL = 16;
const MAX_UNISON = 8;

function oscParams(n: number, table: number, level: number): ParamSpec[] {
  return [
    { id: `osc${n}Table`, name: `Osc ${n} Wavetable`, min: 0, max: TABLE_NAMES.length - 1, default: table, curve: 'enum', options: TABLE_NAMES, automatable: false },
    { id: `osc${n}Position`, name: `Osc ${n} Position`, min: 0, max: 1, default: 0 },
    { id: `osc${n}Octave`, name: `Osc ${n} Octave`, min: -3, max: 3, default: 0, curve: 'int' },
    { id: `osc${n}Semi`, name: `Osc ${n} Semitone`, min: -12, max: 12, default: 0, curve: 'int' },
    { id: `osc${n}Fine`, name: `Osc ${n} Fine`, min: -100, max: 100, default: 0, unit: 'ct' },
    { id: `osc${n}Level`, name: `Osc ${n} Level`, min: 0, max: 1, default: level },
    { id: `osc${n}Unison`, name: `Osc ${n} Unison`, min: 1, max: MAX_UNISON, default: 1, curve: 'int' },
    { id: `osc${n}Detune`, name: `Osc ${n} Detune`, min: 0, max: 1, default: 0.2 },
    { id: `osc${n}Spread`, name: `Osc ${n} Stereo Spread`, min: 0, max: 1, default: 0.6 },
  ];
}

export const WAVETABLE_PARAMS: ParamSpec[] = [
  ...oscParams(1, 0, 1),
  ...oscParams(2, 3, 0),
  { id: 'noise', name: 'Noise', min: 0, max: 1, default: 0 },
  { id: 'filterType', name: 'Filter Type', min: 0, max: 5, default: 0, curve: 'enum', options: ['LP 12', 'LP 24', 'HP 12', 'BP 12', 'Notch', 'Off'] },
  { id: 'cutoff', name: 'Cutoff', min: 20, max: 20000, default: 8000, unit: 'Hz', curve: 'exp' },
  { id: 'resonance', name: 'Resonance', min: 0, max: 1, default: 0.15 },
  { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0 },
  { id: 'keytrack', name: 'Key Tracking', min: 0, max: 1, default: 0.5 },
  { id: 'filterEnv', name: 'Filter Envelope', min: -1, max: 1, default: 0 },
  { id: 'filterVel', name: 'Velocity to Filter', min: 0, max: 1, default: 0.3 },
  { id: 'ampAttack', name: 'Attack', min: 0.0005, max: 10, default: 0.005, unit: 's', curve: 'exp' },
  { id: 'ampDecay', name: 'Decay', min: 0.005, max: 20, default: 0.5, unit: 's', curve: 'exp' },
  { id: 'ampSustain', name: 'Sustain', min: 0, max: 1, default: 0.8 },
  { id: 'ampRelease', name: 'Release', min: 0.005, max: 20, default: 0.3, unit: 's', curve: 'exp' },
  { id: 'modAttack', name: 'Mod Attack', min: 0.0005, max: 10, default: 0.01, unit: 's', curve: 'exp' },
  { id: 'modDecay', name: 'Mod Decay', min: 0.005, max: 20, default: 0.8, unit: 's', curve: 'exp' },
  { id: 'modSustain', name: 'Mod Sustain', min: 0, max: 1, default: 0 },
  { id: 'modRelease', name: 'Mod Release', min: 0.005, max: 20, default: 0.5, unit: 's', curve: 'exp' },
  { id: 'envPosition', name: 'Envelope to Position', min: -1, max: 1, default: 0 },
  { id: 'lfoRate', name: 'LFO Rate', min: 0.02, max: 30, default: 0.5, unit: 'Hz', curve: 'exp' },
  { id: 'lfoSync', name: 'LFO Sync', min: 0, max: 1, default: 0, curve: 'bool' },
  { id: 'lfoDivision', name: 'LFO Note Value', min: 0, max: SYNC_LABELS.length - 1, default: 5, curve: 'enum', options: SYNC_LABELS },
  { id: 'lfoShape', name: 'LFO Shape', min: 0, max: 4, default: 0, curve: 'enum', options: ['Sine', 'Triangle', 'Saw', 'Square', 'Sample & Hold'] },
  { id: 'lfoPosition', name: 'LFO to Position', min: 0, max: 1, default: 0 },
  { id: 'lfoCutoff', name: 'LFO to Cutoff', min: 0, max: 1, default: 0 },
  { id: 'lfoPitch', name: 'LFO to Pitch', min: 0, max: 1, default: 0 },
  { id: 'lfoAmp', name: 'LFO to Volume', min: 0, max: 1, default: 0 },
  { id: 'wheelPosition', name: 'Mod Wheel to Position', min: 0, max: 1, default: 0.5 },
  { id: 'wheelVibrato', name: 'Mod Wheel Vibrato', min: 0, max: 1, default: 0 },
  { id: 'velAmp', name: 'Velocity to Volume', min: 0, max: 1, default: 0.6 },
  ...commonParams(16),
];

interface Osc {
  table: Float32Array;
  position: number;
  pitch: number;
  level: number;
  unison: number;
  detune: number;
  spread: number;
}

class WtVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  private readonly phase = new Float64Array(2 * MAX_UNISON);
  private readonly amp = new Envelope();
  private readonly mod = new Envelope();
  private readonly fL = [new MonoSvf(), new MonoSvf()];
  private readonly fR = [new MonoSvf(), new MonoSvf()];
  private readonly glide = new Glide();
  private velocity = 1;
  private ampNow = 0;
  private ampStep = 0;
  // Per control step: frame index, frame fraction, mip offset and phase increment per oscillator/unison.
  private readonly frameA = new Int32Array(2);
  private readonly frameFrac = new Float64Array(2);
  private readonly inc = new Float64Array(2 * MAX_UNISON);
  private readonly panL = new Float64Array(2 * MAX_UNISON);
  private readonly panR = new Float64Array(2 * MAX_UNISON);

  constructor(private readonly s: WavetableSynth) {
    const r = new Random(0x77a1);
    for (let i = 0; i < this.phase.length; i++) this.phase[i] = r.next();
  }

  start(note: number, velocity: number, legato: boolean): void {
    const s = this.s;
    this.glide.start(legato || s.glideTime > 0 ? s.lastNote : -1, note, s.glideTime, s.sampleRate, CONTROL);
    this.note = note;
    this.velocity = velocity;
    this.releasing = false;
    if (!legato) {
      this.amp.gateOn();
      this.mod.gateOn();
      if (!this.active) {
        for (const f of [...this.fL, ...this.fR]) f.reset();
        this.ampNow = 0;
      }
    }
    this.active = true;
    this.ctl = 0;
  }

  release(): void {
    this.releasing = true;
    this.amp.gateOff();
    this.mod.gateOff();
  }

  level(): number {
    return this.amp.level;
  }

  kill(): void {
    this.amp.kill();
    this.mod.kill();
    this.active = false;
  }

  private control(): void {
    const s = this.s;
    const sr = s.sampleRate;
    const ampLevel = this.amp.advance(s.ampShape);
    const modLevel = this.mod.advance(s.modShape);
    const velGain = 1 - s.velAmp + s.velAmp * this.velocity;
    const trem = 1 - s.lfoAmp * 0.5 * (1 + s.lfo);
    this.ampStep = (ampLevel * velGain * trem - this.ampNow) / CONTROL;
    const note = this.glide.next() + s.bendSemis + s.lfo * s.lfoPitch + s.vibrato;
    for (let o = 0; o < 2; o++) {
      const osc = s.osc[o]!;
      if (osc.level <= 0) continue;
      // Position: the knob plus envelope, LFO and mod wheel.
      let pos = osc.position + s.envPosition * modLevel + s.lfoPosition * 0.5 * (1 + s.lfo) + s.wheelPosition * s.modWheel;
      pos = pos < 0 ? 0 : pos > 1 ? 1 : pos;
      const f = pos * (FRAMES - 1);
      const fa = Math.min(FRAMES - 2, Math.floor(f));
      this.frameA[o] = fa;
      this.frameFrac[o] = f - fa;
      const hz = midiToHz(note + osc.pitch);
      const mip = mipFor(hz * (1 + osc.detune * 0.03), sr * 0.45);
      this.mip[o] = mip;
      for (let u = 0; u < osc.unison; u++) {
        // Unison voices spread evenly in pitch and across the stereo field.
        const spreadPos = osc.unison === 1 ? 0 : (u / (osc.unison - 1)) * 2 - 1;
        const cents = spreadPos * osc.detune * 50;
        this.inc[o * MAX_UNISON + u] = (hz * Math.pow(2, cents / 1200)) / sr;
        const pan = spreadPos * osc.spread;
        this.panL[o * MAX_UNISON + u] = Math.sqrt(0.5 * (1 - pan));
        this.panR[o * MAX_UNISON + u] = Math.sqrt(0.5 * (1 + pan));
      }
    }
    // Filter: cutoff with key tracking, envelope, velocity and LFO.
    if (s.filterMode >= 0) {
      const octaves = s.keytrack * ((note - 60) / 12) + s.filterEnv * 6 * modLevel + s.filterVel * 2 * (this.velocity - 0.7) + s.lfoCutoff * 2 * s.lfo;
      const cutoff = s.cutoff * Math.pow(2, octaves);
      for (const f of this.fL) f.set(cutoff, s.resonance, sr);
      for (const f of this.fR) f.set(cutoff, s.resonance, sr);
    }
  }
  private readonly mip = new Int32Array(2);
  /** Samples left until the next control step. */
  private ctl = 0;

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const s = this.s;
    const osc = s.osc;
    const levels = s.unisonGain;
    const mode = s.filterMode;
    const two = s.filterTwoPole;
    const driveOn = s.drive > 0.001;
    const pre = 1 + s.drive * 6;
    const post = 1 / (1 + s.drive * 2);
    const noise = s.noise;
    const rnd = s.random;
    for (let i = 0; i < n; i++) {
      if (this.ctl <= 0) {
        this.control();
        this.ctl = CONTROL;
      }
      this.ctl--;
      let l = 0;
      let r = 0;
      for (let o = 0; o < 2; o++) {
        const ob = osc[o]!;
        if (ob.level <= 0) continue;
        const table = ob.table;
        const fa = this.frameA[o]!;
        const ff = this.frameFrac[o]!;
        const baseA = (fa * MIP_HARMONICS.length + this.mip[o]!) * TABLE_STRIDE;
        const baseB = baseA + MIP_HARMONICS.length * TABLE_STRIDE;
        const g = ob.level * levels[o]!;
        for (let u = 0; u < ob.unison; u++) {
          const k = o * MAX_UNISON + u;
          let ph = this.phase[k]! + this.inc[k]!;
          if (ph >= 1) ph -= 1;
          this.phase[k] = ph;
          const p = ph * TABLE_SIZE;
          const ip = p | 0;
          const fr = p - ip;
          const a = table[baseA + ip]! + (table[baseA + ip + 1]! - table[baseA + ip]!) * fr;
          const b = table[baseB + ip]! + (table[baseB + ip + 1]! - table[baseB + ip]!) * fr;
          const y = (a + (b - a) * ff) * g;
          l += y * this.panL[k]!;
          r += y * this.panR[k]!;
        }
      }
      if (noise > 0) {
        const z = (rnd.next() * 2 - 1) * noise * 0.5;
        l += z;
        r += z;
      }
      if (driveOn) {
        l = fastTanh(l * pre) * post;
        r = fastTanh(r * pre) * post;
      }
      if (mode >= 0) {
        l = this.fL[0]!.tick(l, mode);
        r = this.fR[0]!.tick(r, mode);
        if (two) {
          l = this.fL[1]!.tick(l, mode);
          r = this.fR[1]!.tick(r, mode);
        }
      }
      this.ampNow += this.ampStep;
      mixL[offset + i] = mixL[offset + i]! + l * this.ampNow * 0.5;
      mixR[offset + i] = mixR[offset + i]! + r * this.ampNow * 0.5;
    }
    if (this.amp.stage === ENV_IDLE && this.ampNow < 1e-4) {
      this.active = false;
      this.note = -1;
    }
  }
}

export class WavetableSynth extends PolyInstrument<WtVoice> {
  readonly typeId = 'wavetable';
  readonly random = new Random(0x3a77);
  readonly osc: Osc[] = [0, 1].map(() => ({ table: new Float32Array(0), position: 0, pitch: 0, level: 0, unison: 1, detune: 0, spread: 0 }));
  readonly unisonGain = new Float64Array(2);
  readonly ampShape = new EnvelopeShape();
  readonly modShape = new EnvelopeShape();
  filterMode = 0;
  filterTwoPole = false;
  cutoff = 8000;
  resonance = 0.15;
  drive = 0;
  keytrack = 0.5;
  filterEnv = 0;
  filterVel = 0.3;
  envPosition = 0;
  lfoPosition = 0;
  lfoCutoff = 0;
  lfoPitch = 0;
  lfoAmp = 0;
  wheelPosition = 0.5;
  velAmp = 0.6;
  noise = 0;
  /** Current LFO value (-1..1) and the vibrato in semitones, shared by all voices. */
  lfo = 0;
  vibrato = 0;
  private lfoPhase = 0;
  private lfoShape = 0;
  private lfoRate = 0.5;
  private lfoSync = false;
  private lfoDivision = 5;
  private sh = 0;
  private wheelVibrato = 0;
  private vibPhase = 0;
  private readonly tableIndex = new Int32Array([-1, -1]);

  constructor(sampleRate = 44100) {
    super(WAVETABLE_PARAMS, sampleRate, (owner) => new WtVoice(owner as WavetableSynth), 16);
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    for (let o = 0; o < 2; o++) {
      const n = o + 1;
      const osc = this.osc[o]!;
      const index = Math.round(v(`osc${n}Table`));
      if (index !== this.tableIndex[o]) {
        this.tableIndex[o] = index;
        osc.table = wavetable(index);
      }
      osc.position = v(`osc${n}Position`);
      osc.pitch = v(`osc${n}Octave`) * 12 + v(`osc${n}Semi`) + v(`osc${n}Fine`) / 100;
      osc.level = v(`osc${n}Level`);
      osc.unison = Math.max(1, Math.min(MAX_UNISON, Math.round(v(`osc${n}Unison`))));
      osc.detune = v(`osc${n}Detune`);
      osc.spread = v(`osc${n}Spread`);
      this.unisonGain[o] = 1 / Math.sqrt(osc.unison);
    }
    const type = Math.round(v('filterType'));
    this.filterMode = type === 5 ? -1 : type <= 1 ? 0 : type === 2 ? 1 : type === 3 ? 2 : 3;
    this.filterTwoPole = type === 1;
    this.cutoff = v('cutoff');
    this.resonance = v('resonance');
    this.drive = v('drive');
    this.keytrack = v('keytrack');
    this.filterEnv = v('filterEnv');
    this.filterVel = v('filterVel');
    const sr = this.sampleRate;
    this.ampShape.set(sr, CONTROL, v('ampAttack'), v('ampDecay'), v('ampSustain'), v('ampRelease'));
    this.modShape.set(sr, CONTROL, v('modAttack'), v('modDecay'), v('modSustain'), v('modRelease'));
    this.envPosition = v('envPosition');
    this.lfoRate = v('lfoRate');
    this.lfoSync = v('lfoSync') >= 0.5;
    this.lfoDivision = Math.round(v('lfoDivision'));
    this.lfoShape = Math.round(v('lfoShape'));
    this.lfoPosition = v('lfoPosition');
    this.lfoCutoff = v('lfoCutoff');
    this.lfoPitch = v('lfoPitch');
    this.lfoAmp = v('lfoAmp');
    this.wheelPosition = v('wheelPosition');
    this.wheelVibrato = v('wheelVibrato');
    this.velAmp = v('velAmp');
    this.noise = v('noise');
  }

  override process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    // The LFO moves once per block: smooth enough for position, cutoff and vibrato.
    const hz = lfoHz(this.lfoSync, this.lfoRate, this.lfoDivision, ctx.tempo);
    this.lfoPhase += (hz * frames) / this.sampleRate;
    if (this.lfoPhase >= 1) {
      this.lfoPhase -= Math.floor(this.lfoPhase);
      this.sh = this.random.next() * 2 - 1;
    }
    const p = this.lfoPhase;
    switch (this.lfoShape) {
      case 1: this.lfo = 1 - 4 * Math.abs(p - 0.5); break;
      case 2: this.lfo = 2 * p - 1; break;
      case 3: this.lfo = p < 0.5 ? 1 : -1; break;
      case 4: this.lfo = this.sh; break;
      default: this.lfo = Math.sin(2 * Math.PI * p);
    }
    this.vibPhase += (5.5 * frames) / this.sampleRate;
    if (this.vibPhase >= 1) this.vibPhase -= 1;
    this.vibrato = Math.sin(2 * Math.PI * this.vibPhase) * this.modWheel * this.wheelVibrato * 0.5;
    super.process(outL, outR, offset, frames, ctx);
  }

  protected override resetEngine(): void {
    this.lfoPhase = 0;
  }
}

import { Biquad } from '../../dsp/biquad';
import type { ParamSpec, ProcessContext } from '../../types';
import { midiToHz } from '../../util/math';
import { ENV_IDLE, Envelope, EnvelopeShape } from '../envelope';
import { Glide, PolyInstrument, type PolyVoice, commonParams, sine } from '../poly';

/**
 * E3: four-operator FM (phase modulation) with the eight classic 4-op algorithms, ratio or fixed
 * frequencies, per-operator envelopes, velocity and key scaling, feedback on operator 4, an LFO for
 * vibrato and tremolo, and a low-pass filter at the output.
 */

const OPS = 4;
/**
 * For each algorithm: which operators modulate each operator (indices 0..3 = operators 1..4), and which
 * are carriers. Modulation always flows from a higher-numbered operator to a lower one, so computing
 * 4, 3, 2, 1 in order is enough.
 */
export const FM_ALGORITHMS: readonly { mods: readonly (readonly number[])[]; carriers: readonly number[]; label: string }[] = [
  { label: '4→3→2→1', mods: [[1], [2], [3], []], carriers: [0] },
  { label: '(3+4)→2→1', mods: [[1], [2, 3], [], []], carriers: [0] },
  { label: '(3→2)+4→1', mods: [[1, 3], [2], [], []], carriers: [0] },
  { label: '(4→3)+2→1', mods: [[1, 2], [], [3], []], carriers: [0] },
  { label: '2→1, 4→3', mods: [[1], [], [3], []], carriers: [0, 2] },
  { label: '4→(1,2,3)', mods: [[3], [3], [3], []], carriers: [0, 1, 2] },
  { label: '4→3, 1, 2', mods: [[], [], [3], []], carriers: [0, 1, 2] },
  { label: '1+2+3+4', mods: [[], [], [], []], carriers: [0, 1, 2, 3] },
];

function opParams(k: number): ParamSpec[] {
  const n = k + 1;
  const carrierDefault = k === 0 ? 1 : 0.5;
  return [
    { id: `op${n}Ratio`, name: `Op ${n} Ratio`, min: 0.25, max: 32, default: k === 0 ? 1 : k === 1 ? 1 : k === 2 ? 2 : 3, curve: 'exp' },
    { id: `op${n}Fixed`, name: `Op ${n} Fixed Frequency`, min: 0, max: 1, default: 0, curve: 'bool' },
    { id: `op${n}Freq`, name: `Op ${n} Frequency`, min: 1, max: 9000, default: 440, unit: 'Hz', curve: 'exp' },
    { id: `op${n}Detune`, name: `Op ${n} Detune`, min: -50, max: 50, default: 0, unit: 'ct' },
    { id: `op${n}Level`, name: `Op ${n} Level`, min: 0, max: 1, default: carrierDefault },
    { id: `op${n}Attack`, name: `Op ${n} Attack`, min: 0.0005, max: 10, default: 0.002, unit: 's', curve: 'exp' },
    { id: `op${n}Decay`, name: `Op ${n} Decay`, min: 0.005, max: 20, default: 1.5, unit: 's', curve: 'exp' },
    { id: `op${n}Sustain`, name: `Op ${n} Sustain`, min: 0, max: 1, default: k === 0 ? 0.7 : 0.3 },
    { id: `op${n}Release`, name: `Op ${n} Release`, min: 0.005, max: 20, default: 0.3, unit: 's', curve: 'exp' },
    { id: `op${n}Velocity`, name: `Op ${n} Velocity`, min: 0, max: 1, default: 0.5 },
    { id: `op${n}KeyScale`, name: `Op ${n} Key Scaling`, min: 0, max: 1, default: 0 },
  ];
}

export const FM_PARAMS: ParamSpec[] = [
  { id: 'algorithm', name: 'Algorithm', min: 0, max: 7, default: 0, curve: 'enum', options: FM_ALGORITHMS.map((a, i) => `${i + 1}: ${a.label}`) },
  { id: 'feedback', name: 'Feedback', min: 0, max: 1, default: 0 },
  { id: 'brightness', name: 'Brightness', min: 0, max: 2, default: 1 },
  ...Array.from({ length: OPS }, (_, k) => opParams(k)).flat(),
  { id: 'lfoRate', name: 'LFO Rate', min: 0.05, max: 20, default: 5, unit: 'Hz', curve: 'exp' },
  { id: 'lfoDelay', name: 'LFO Delay', min: 0, max: 4, default: 0.3, unit: 's' },
  { id: 'vibrato', name: 'Vibrato', min: 0, max: 1, default: 0 },
  { id: 'tremolo', name: 'Tremolo', min: 0, max: 1, default: 0 },
  { id: 'modVibrato', name: 'Mod Wheel Vibrato', min: 0, max: 1, default: 0.3 },
  { id: 'cutoff', name: 'Cutoff', min: 200, max: 20000, default: 20000, unit: 'Hz', curve: 'exp' },
  { id: 'resonance', name: 'Resonance', min: 0.5, max: 6, default: 0.71 },
  { id: 'spread', name: 'Stereo Spread', min: 0, max: 1, default: 0.3 },
  { id: 'tune', name: 'Tune', min: -100, max: 100, default: 0, unit: 'ct' },
  ...commonParams(16),
];

const MAX_INDEX = 7; // radians of phase deviation at full modulator level

class FmVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  private velocity = 1;
  private readonly phase = new Float64Array(OPS);
  private readonly out = new Float64Array(OPS);
  private readonly envs = [new Envelope(), new Envelope(), new Envelope(), new Envelope()];
  /** Per-note operator gain (level × velocity × key scaling). */
  private readonly gain = new Float64Array(OPS);
  private fb1 = 0;
  private fb2 = 0;
  private pan = 0;
  private lfoAge = 0;
  private fade = 0;
  private readonly glide = new Glide();

  constructor(private readonly synth: FmSynth) {}

  start(note: number, velocity: number, legato: boolean): void {
    const s = this.synth;
    const from = s.lastNote >= 0 && (s.glideTime > 0 || legato) ? s.lastNote : -1;
    this.glide.start(legato || s.glideTime > 0 ? from : -1, note, s.glideTime, s.sampleRate, 16);
    this.note = note;
    this.velocity = velocity;
    this.releasing = false;
    if (!legato) {
      for (const e of this.envs) e.gateOn();
      if (!this.active) {
        this.phase.fill(0);
        this.fb1 = this.fb2 = 0;
      }
      this.lfoAge = 0;
    }
    this.active = true;
    // Spread notes across the stereo field by pitch.
    this.pan = ((note - 60) / 36) * s.spread;
    if (this.pan > 1) this.pan = 1;
    if (this.pan < -1) this.pan = -1;
    this.updateGains();
  }

  updateGains(): void {
    const s = this.synth;
    for (let k = 0; k < OPS; k++) {
      const velAmount = s.opVel[k]!;
      const velGain = 1 - velAmount + velAmount * this.velocity * this.velocity;
      const ks = 1 - s.opKeyScale[k]! * Math.max(0, Math.min(1, (this.note - 48) / 48));
      this.gain[k] = s.opLevel[k]! * velGain * ks;
    }
  }

  release(): void {
    this.releasing = true;
    for (const e of this.envs) e.gateOff();
  }

  level(): number {
    return this.envs[0]!.level * (this.releasing ? 0.5 : 1);
  }

  kill(): void {
    for (const e of this.envs) e.kill();
    this.active = false;
  }

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const s = this.synth;
    const alg = FM_ALGORITHMS[s.algorithm]!;
    const sr = s.sampleRate;
    const shapes = s.shapes;
    const isCarrier = s.isCarrier;
    const fbAmount = s.feedback * 3.2;
    const index = MAX_INDEX * s.brightness;
    const lfoDelaySamples = s.lfoDelay * sr;
    const gl = (1 - this.pan) * 0.5;
    const gr = (1 + this.pan) * 0.5;
    const carrierNorm = 1 / Math.max(1, alg.carriers.length * 0.7);
    const mods = alg.mods;
    let baseHz = 0;
    for (let i = 0; i < n; i++) {
      // Pitch (glide, bend, vibrato) at control rate: every 16 samples.
      if ((i & 15) === 0) {
        const pitch = this.glide.next() + s.bendSemis + s.tuneSemis;
        const lfoFade = this.lfoAge < lfoDelaySamples ? this.lfoAge / Math.max(1, lfoDelaySamples) : 1;
        this.fade = lfoFade;
        const vib = s.lfoValue * (s.vibrato * 0.5 + s.modWheel * s.modVibrato * 0.7) * lfoFade;
        baseHz = midiToHz(pitch + vib);
      }
      this.lfoAge++;
      const lfoFade = this.fade;
      let sum = 0;
      let alive = false;
      for (let k = OPS - 1; k >= 0; k--) {
        const env = this.envs[k]!.advance(shapes[k]!);
        if (this.envs[k]!.stage !== ENV_IDLE) alive = alive || isCarrier[k] === 1;
        const hz = s.opFixed[k] ? s.opFreq[k]! : baseHz * s.opRatio[k]!;
        let ph = this.phase[k]! + hz / sr;
        if (ph >= 1) ph -= Math.floor(ph);
        this.phase[k] = ph;
        let pm = 0;
        const list = mods[k]!;
        for (let m = 0; m < list.length; m++) pm += this.out[list[m]!]!;
        if (k === 3 && fbAmount > 0) pm += (this.fb1 + this.fb2) * 0.5 * fbAmount;
        const y = sine(ph + pm / (2 * Math.PI)) * env * this.gain[k]!;
        if (k === 3) {
          this.fb2 = this.fb1;
          this.fb1 = y;
        }
        // Modulators feed phase in radians; carriers sum to the output.
        this.out[k] = isCarrier[k] === 1 ? 0 : y * index;
        if (isCarrier[k] === 1) sum += y;
      }
      if (!alive) {
        this.active = false;
        this.note = -1;
        return;
      }
      const trem = 1 - s.tremolo * 0.5 * (1 + s.lfoValue) * lfoFade;
      const v = sum * carrierNorm * trem;
      mixL[offset + i] = mixL[offset + i]! + v * gl * 0.7;
      mixR[offset + i] = mixR[offset + i]! + v * gr * 0.7;
    }
  }
}

export class FmSynth extends PolyInstrument<FmVoice> {
  readonly typeId = 'fm';
  algorithm = 0;
  feedback = 0;
  brightness = 1;
  readonly opRatio = new Float64Array(OPS);
  readonly opFixed = new Uint8Array(OPS);
  readonly opFreq = new Float64Array(OPS);
  readonly opLevel = new Float64Array(OPS);
  readonly opVel = new Float64Array(OPS);
  readonly opKeyScale = new Float64Array(OPS);
  readonly isCarrier = new Uint8Array(OPS);
  readonly shapes = [new EnvelopeShape(), new EnvelopeShape(), new EnvelopeShape(), new EnvelopeShape()];
  vibrato = 0;
  tremolo = 0;
  modVibrato = 0;
  lfoDelay = 0;
  spread = 0;
  tuneSemis = 0;
  /** Current LFO output (-1..1), shared by all voices. */
  lfoValue = 0;
  private lfoPhase = 0;
  private lfoRate = 5;
  private readonly filters = [new Biquad(), new Biquad()];
  private filterOn = false;

  constructor(sampleRate = 44100) {
    super(FM_PARAMS, sampleRate, (owner) => new FmVoice(owner as FmSynth), 16);
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    this.algorithm = Math.max(0, Math.min(7, Math.round(v('algorithm'))));
    const alg = FM_ALGORITHMS[this.algorithm]!;
    this.isCarrier.fill(0);
    for (const c of alg.carriers) this.isCarrier[c] = 1;
    this.feedback = v('feedback');
    this.brightness = v('brightness');
    for (let k = 0; k < OPS; k++) {
      const n = k + 1;
      const detune = Math.pow(2, v(`op${n}Detune`) / 1200);
      this.opRatio[k] = v(`op${n}Ratio`) * detune;
      this.opFixed[k] = v(`op${n}Fixed`) >= 0.5 ? 1 : 0;
      this.opFreq[k] = v(`op${n}Freq`) * detune;
      this.opLevel[k] = v(`op${n}Level`);
      this.opVel[k] = v(`op${n}Velocity`);
      this.opKeyScale[k] = v(`op${n}KeyScale`);
      this.shapes[k]!.set(this.sampleRate, 1, v(`op${n}Attack`), v(`op${n}Decay`), v(`op${n}Sustain`), v(`op${n}Release`));
    }
    this.vibrato = v('vibrato');
    this.tremolo = v('tremolo');
    this.modVibrato = v('modVibrato');
    this.lfoDelay = v('lfoDelay');
    this.lfoRate = v('lfoRate');
    this.spread = v('spread');
    this.tuneSemis = v('tune') / 100;
    const cutoff = v('cutoff');
    this.filterOn = cutoff < 19500;
    for (const f of this.filters) f.set('lowpass', cutoff, v('resonance'), 0, this.sampleRate);
    for (const voice of this.voices) if (voice.active) voice.updateGains();
  }

  protected override post(l: Float64Array, r: Float64Array, n: number): void {
    // The LFO advances once per block (fine for vibrato rates).
    this.lfoPhase += (this.lfoRate * n) / this.sampleRate;
    if (this.lfoPhase >= 1) this.lfoPhase -= Math.floor(this.lfoPhase);
    this.lfoValue = sine(this.lfoPhase);
    if (!this.filterOn) return;
    const f = this.filters[0]!;
    for (let i = 0; i < n; i++) {
      l[i] = f.tickL(l[i]!);
      r[i] = f.tickR(r[i]!);
    }
  }

  protected override resetEngine(): void {
    this.lfoPhase = 0;
    this.lfoValue = 0;
    for (const f of this.filters) f.reset();
  }
}

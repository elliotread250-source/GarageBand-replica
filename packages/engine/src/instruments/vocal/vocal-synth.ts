import { Biquad } from '../../dsp/biquad';
import type { ParamSpec } from '../../types';
import { Random, midiToHz } from '../../util/math';
import { ENV_IDLE, Envelope, EnvelopeShape } from '../envelope';
import { Glide, PolyInstrument, type PolyVoice, commonParams } from '../poly';

/**
 * E13: vocal and formant synth. Each note is an ensemble of 1-16 singers: band-limited glottal pulses with
 * their own small detune, vibrato and jitter, plus breath noise, sung through five parallel formant filters.
 * The vowel morphs A-E-I-O-U (and can drift with an LFO); Size moves the formants from a bass voice to a
 * child's. For choirs, "ooh" and "aah" pads and vocal leads.
 */
const VOWEL_NAMES = ['A', 'E', 'I', 'O', 'U'];
/** Tenor formants: [frequency Hz, bandwidth Hz, gain dB] × 5 per vowel. */
const FORMANTS: readonly (readonly [number, number, number][])[] = [
  [[650, 80, 0], [1080, 90, -6], [2650, 120, -7], [2900, 130, -8], [3250, 140, -22]],
  [[400, 70, 0], [1700, 80, -14], [2600, 100, -12], [3200, 120, -14], [3580, 120, -20]],
  [[290, 40, 0], [1870, 90, -15], [2800, 100, -18], [3250, 120, -20], [3540, 120, -30]],
  [[400, 40, 0], [800, 80, -10], [2600, 100, -12], [2800, 120, -12], [3000, 120, -26]],
  [[350, 40, 0], [600, 60, -20], [2700, 100, -17], [2900, 120, -14], [3300, 120, -26]],
];
const MAX_ENSEMBLE = 16;

export const VOCAL_PARAMS: ParamSpec[] = [
  { id: 'vowel', name: 'Vowel', min: 0, max: 4, default: 0, curve: 'linear' },
  { id: 'vowelMotion', name: 'Vowel Motion', min: 0, max: 1, default: 0 },
  { id: 'motionRate', name: 'Motion Rate', min: 0.02, max: 4, default: 0.2, unit: 'Hz', curve: 'exp' },
  { id: 'size', name: 'Size', min: 0, max: 1, default: 0.4 },
  { id: 'ensemble', name: 'Ensemble', min: 1, max: MAX_ENSEMBLE, default: 6, curve: 'int' },
  { id: 'detune', name: 'Ensemble Detune', min: 0, max: 1, default: 0.35 },
  { id: 'spread', name: 'Stereo Spread', min: 0, max: 1, default: 0.7 },
  { id: 'vibrato', name: 'Vibrato', min: 0, max: 1, default: 0.25 },
  { id: 'vibratoRate', name: 'Vibrato Rate', min: 3, max: 8, default: 5.2, unit: 'Hz' },
  { id: 'breath', name: 'Breath', min: 0, max: 1, default: 0.15 },
  { id: 'brightness', name: 'Brightness', min: 0, max: 1, default: 0.5 },
  { id: 'attack', name: 'Attack', min: 0.005, max: 5, default: 0.25, unit: 's', curve: 'exp' },
  { id: 'decay', name: 'Decay', min: 0.01, max: 10, default: 1, unit: 's', curve: 'exp' },
  { id: 'sustain', name: 'Sustain', min: 0, max: 1, default: 1 },
  { id: 'release', name: 'Release', min: 0.01, max: 8, default: 0.6, unit: 's', curve: 'exp' },
  { id: 'velocity', name: 'Velocity Sensitivity', min: 0, max: 1, default: 0.5 },
  ...commonParams(12),
];

class VocalVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  private readonly phase = new Float64Array(MAX_ENSEMBLE);
  private readonly detune = new Float64Array(MAX_ENSEMBLE);
  private readonly vibPhase = new Float64Array(MAX_ENSEMBLE);
  private readonly inc = new Float64Array(MAX_ENSEMBLE);
  private readonly fl = [new Biquad(), new Biquad(), new Biquad(), new Biquad(), new Biquad()];
  private readonly fr = [new Biquad(), new Biquad(), new Biquad(), new Biquad(), new Biquad()];
  private readonly gains = new Float64Array(5);
  private readonly tiltL = new Biquad();
  private readonly tiltR = new Biquad();
  private readonly env = new Envelope();
  private readonly glide = new Glide();
  private velGain = 1;
  private ctl = 0;
  private ampNow = 0;
  private ampStep = 0;

  constructor(private readonly s: VocalSynth, index: number) {
    const r = new Random(0x50ca1 + index * 101);
    for (let k = 0; k < MAX_ENSEMBLE; k++) {
      this.phase[k] = r.next();
      this.detune[k] = r.next() * 2 - 1;
      this.vibPhase[k] = r.next();
    }
  }

  start(note: number, velocity: number, legato: boolean): void {
    const s = this.s;
    this.glide.start(legato || s.glideTime > 0 ? s.lastNote : -1, note, s.glideTime, s.sampleRate, 32);
    this.note = note;
    this.releasing = false;
    this.velGain = 1 - s.velSens + s.velSens * velocity;
    if (!legato) {
      this.env.gateOn();
      if (!this.active) {
        for (const f of [...this.fl, ...this.fr, this.tiltL, this.tiltR]) f.reset();
        this.ampNow = 0;
      }
    }
    this.active = true;
    this.ctl = 0;
  }

  release(): void {
    this.releasing = true;
    this.env.gateOff();
  }

  level(): number {
    return this.env.level;
  }

  kill(): void {
    this.env.kill();
    this.active = false;
  }

  private control(): void {
    const s = this.s;
    const sr = s.sampleRate;
    const level = this.env.advance(s.envShape);
    this.ampStep = (level * this.velGain - this.ampNow) / 32;
    const note = this.glide.next() + s.bendSemis;
    const hz = midiToHz(note);
    const dt = 32 / sr;
    for (let k = 0; k < s.ensemble; k++) {
      // Each singer has a slightly different pitch and vibrato.
      this.vibPhase[k] = (this.vibPhase[k]! + s.vibratoRate * (0.9 + 0.2 * Math.abs(this.detune[k]!)) * dt) % 1;
      const vib = Math.sin(2 * Math.PI * this.vibPhase[k]!) * (s.vibrato + s.modWheel * 0.6) * 0.35;
      const cents = (s.ensemble > 1 ? this.detune[k]! * s.detune * 25 : 0) + vib * 100;
      this.inc[k] = (hz * Math.pow(2, cents / 1200)) / sr;
    }
    // Formants of the current vowel, scaled by voice size (and staying put as pitch changes).
    const vowel = Math.max(0, Math.min(4, s.vowel + s.vowelMotion * 2 * s.motion));
    const i = Math.min(3, Math.floor(vowel));
    const fr = vowel - i;
    const scale = 0.85 + s.size * 0.55;
    for (let f = 0; f < 5; f++) {
      const a = FORMANTS[i]![f]!;
      const b = FORMANTS[i + 1]![f]!;
      const freq = (a[0] + (b[0] - a[0]) * fr) * scale;
      const bw = (a[1] + (b[1] - a[1]) * fr) * (0.8 + s.size * 0.5);
      const gainDb = a[2] + (b[2] - a[2]) * fr;
      const q = freq / bw;
      this.fl[f]!.set('bandpass', freq, q, 0, sr);
      this.fr[f]!.set('bandpass', freq, q, 0, sr);
      this.gains[f] = Math.pow(10, gainDb / 20);
    }
    this.tiltL.set('lowpass', 1200 + s.brightness * 6000, 0.6, 0, sr);
    this.tiltR.set('lowpass', 1200 + s.brightness * 6000, 0.6, 0, sr);
  }

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const s = this.s;
    const count = s.ensemble;
    const spread = s.spread;
    const breath = s.breath;
    const rnd = s.random;
    const norm = 1 / Math.sqrt(count);
    for (let i = 0; i < n; i++) {
      if (this.ctl <= 0) {
        this.control();
        this.ctl = 32;
      }
      this.ctl--;
      let l = 0;
      let r = 0;
      for (let k = 0; k < count; k++) {
        let p = this.phase[k]! + this.inc[k]!;
        if (p >= 1) p -= 1;
        this.phase[k] = p;
        // Glottal pulse: a saw with PolyBLEP edges (its -6 dB/octave slope, then the tilt filter below).
        const dtk = this.inc[k]!;
        let y = 2 * p - 1;
        if (p < dtk) {
          const t = p / dtk;
          y -= t + t - t * t - 1;
        } else if (p > 1 - dtk) {
          const t = (p - 1) / dtk;
          y -= t * t + t + t + 1;
        }
        // Breath: noise that puffs with each glottal opening.
        if (breath > 0) y += (rnd.next() * 2 - 1) * breath * (p < 0.4 ? 1 : 0.3);
        const pan = count === 1 ? 0 : ((k % 2 ? 1 : -1) * spread * (0.4 + 0.6 * (k / count)));
        l += y * (1 - pan);
        r += y * (1 + pan);
      }
      l = this.tiltL.tickL(l * norm);
      r = this.tiltR.tickR(r * norm);
      let ol = 0;
      let or = 0;
      for (let f = 0; f < 5; f++) {
        const g = this.gains[f]!;
        ol += this.fl[f]!.tickL(l) * g;
        or += this.fr[f]!.tickR(r) * g;
      }
      this.ampNow += this.ampStep;
      mixL[offset + i] = mixL[offset + i]! + ol * this.ampNow * 1.2;
      mixR[offset + i] = mixR[offset + i]! + or * this.ampNow * 1.2;
    }
    if (this.env.stage === ENV_IDLE && this.ampNow < 1e-4) {
      this.active = false;
      this.note = -1;
    }
  }
}

export class VocalSynth extends PolyInstrument<VocalVoice> {
  readonly typeId = 'vocal';
  readonly random = new Random(0x0ca1);
  readonly envShape = new EnvelopeShape();
  vowel = 0;
  vowelMotion = 0;
  motion = 0;
  size = 0.4;
  ensemble = 6;
  detune = 0.35;
  spread = 0.7;
  vibrato = 0.25;
  vibratoRate = 5.2;
  breath = 0.15;
  brightness = 0.5;
  velSens = 0.5;
  private motionRate = 0.2;
  private motionPhase = 0;

  constructor(sampleRate = 44100) {
    super(VOCAL_PARAMS, sampleRate, (owner, index) => new VocalVoice(owner as VocalSynth, index), 12);
    this.tailSamples = Math.round(sampleRate * 0.1);
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    this.vowel = v('vowel');
    this.vowelMotion = v('vowelMotion');
    this.motionRate = v('motionRate');
    this.size = v('size');
    this.ensemble = Math.max(1, Math.min(MAX_ENSEMBLE, Math.round(v('ensemble'))));
    this.detune = v('detune');
    this.spread = v('spread');
    this.vibrato = v('vibrato');
    this.vibratoRate = v('vibratoRate');
    this.breath = v('breath') * 0.6;
    this.brightness = v('brightness');
    this.velSens = v('velocity');
    this.envShape.set(this.sampleRate, 32, v('attack'), v('decay'), v('sustain'), v('release'));
  }

  protected override post(_l: Float64Array, _r: Float64Array, n: number): void {
    this.motionPhase += (this.motionRate * n) / this.sampleRate;
    if (this.motionPhase >= 1) this.motionPhase -= 1;
    this.motion = Math.sin(2 * Math.PI * this.motionPhase);
  }

  protected override resetEngine(): void {
    this.motionPhase = 0;
    this.motion = 0;
  }
}

export { VOWEL_NAMES };

import { type Instrument, ParamStore, type ProcessContext } from '../../types';
import { Random, TWO_PI, dbToGain, fastTanh } from '../../util/math';
import { divisionSeconds } from '../../util/sync';
import { ENV_IDLE, Envelope, EnvelopeShape } from '../envelope';
import { VoiceAllocator, type VoiceLike } from '../voices';
import { ANALOG_PARAMS, AP, DEST, MAX_UNISON, NUM_DESTS, NUM_MOD_SLOTS } from './params';

/** Control values (pitch, filter coefficients, envelopes, LFOs) update every CONTROL samples. */
const CONTROL = 16;
const MAX_VOICES = 32;
const NUM_OSC = 3;
// Filter type indices (5 = notch is the switch default).
const F_LP12 = 0, F_LP18 = 1, F_LP24 = 2, F_HP12 = 3, F_BP12 = 4, F_OFF = 6;
/** Per filter and channel: one-pole state, SVF A (ic1, ic2), SVF B (ic1, ic2). */
const FILTER_STATE = 5;
const BUTTERWORTH_K = Math.SQRT2;

const idx = (id: string): number => {
  const i = AP[id];
  if (i === undefined) throw new Error(`Unknown analog synth parameter: ${id}`);
  return i;
};
const OSC = [idx('osc1Wave'), idx('osc2Wave'), idx('osc3Wave')] as const; // +1 octave +2 semi +3 fine +4 level +5 pan +6 pw
const FILTER = [idx('filter1Type'), idx('filter2Type')] as const; // +1 cutoff +2 res +3 drive +4 key +5 env
const ENV = [idx('ampAttack'), idx('fenvAttack'), idx('env3Attack')] as const;
const LFO = [idx('lfo1Wave'), idx('lfo2Wave'), idx('lfo3Wave')] as const; // +1 rate +2 sync +3 division +4 fade +5 retrig
const MOD = idx('mod1Source');
const P = {
  subLevel: idx('subLevel'), subOctave: idx('subOctave'), subWave: idx('subWave'), noiseLevel: idx('noiseLevel'),
  noiseColor: idx('noiseColor'), sync: idx('sync'), ringMod: idx('ringMod'), fm: idx('fm'),
  unisonVoices: idx('unisonVoices'), unisonDetune: idx('unisonDetune'), unisonSpread: idx('unisonSpread'),
  filterRouting: idx('filterRouting'), glide: idx('glide'), voiceMode: idx('voiceMode'), polyphony: idx('polyphony'),
  drift: idx('drift'), bendRange: idx('bendRange'), vibrato: idx('vibrato'), velAmp: idx('velAmp'),
  velFilter: idx('velFilter'), chorusMix: idx('chorusMix'), chorusRate: idx('chorusRate'),
  chorusDepth: idx('chorusDepth'), drive: idx('drive'), level: idx('level'),
} as const;

function polyBlep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/** One band-limited oscillator sample. `t` is phase 0..1, `dt` the phase increment. */
function oscSample(wave: number, t: number, dt: number, pw: number): number {
  switch (wave) {
    case 0:
      return 2 * t - 1 - polyBlep(t, dt);
    case 1: {
      let t2 = t + 1 - pw;
      if (t2 >= 1) t2 -= 1;
      return (t < pw ? 1 : -1) + polyBlep(t, dt) - polyBlep(t2, dt);
    }
    case 2:
      return t < 0.5 ? 4 * t - 1 : 3 - 4 * t;
    default:
      return Math.sin(TWO_PI * t);
  }
}

function lfoSample(wave: number, phase: number, held: number): number {
  switch (wave) {
    case 0: return Math.sin(TWO_PI * phase);
    case 1: return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    case 2: return 1 - 2 * phase;
    case 3: return phase < 0.5 ? 1 : -1;
    default: return held;
  }
}

/** Runs one filter over a chunk in place. `st` holds its state at offset `o`. */
function runFilter(x: Float64Array, n: number, st: Float64Array, o: number, type: number, g: number, k: number, drive: number): void {
  if (type === F_OFF) return;
  let z = st[o]!;
  let a1 = st[o + 1]!;
  let a2 = st[o + 2]!;
  let b1 = st[o + 3]!;
  let b2 = st[o + 4]!;
  const c1 = 1 / (1 + g * (g + k));
  const c2 = g * c1;
  const c3 = g * c2;
  if (drive > 0.001) {
    const pre = 1 + drive * 6;
    const post = 1 / (1 + drive * 2);
    for (let i = 0; i < n; i++) x[i] = fastTanh(x[i]! * pre) * post;
  }
  switch (type) {
    case F_LP12:
      for (let i = 0; i < n; i++) {
        const v3 = x[i]! - a2;
        const v1 = c1 * a1 + c2 * v3;
        const v2 = a2 + c2 * a1 + c3 * v3;
        a1 = 2 * v1 - a1;
        a2 = 2 * v2 - a2;
        x[i] = v2;
      }
      break;
    case F_LP18: {
      const G = g / (1 + g);
      for (let i = 0; i < n; i++) {
        const v = (x[i]! - z) * G;
        const y = v + z;
        z = y + v;
        const v3 = y - a2;
        const v1 = c1 * a1 + c2 * v3;
        const v2 = a2 + c2 * a1 + c3 * v3;
        a1 = 2 * v1 - a1;
        a2 = 2 * v2 - a2;
        x[i] = v2;
      }
      break;
    }
    case F_LP24: {
      const d1 = 1 / (1 + g * (g + BUTTERWORTH_K));
      const d2 = g * d1;
      const d3 = g * d2;
      for (let i = 0; i < n; i++) {
        let v3 = x[i]! - b2;
        let v1 = d1 * b1 + d2 * v3;
        let v2 = b2 + d2 * b1 + d3 * v3;
        b1 = 2 * v1 - b1;
        b2 = 2 * v2 - b2;
        v3 = v2 - a2;
        v1 = c1 * a1 + c2 * v3;
        v2 = a2 + c2 * a1 + c3 * v3;
        a1 = 2 * v1 - a1;
        a2 = 2 * v2 - a2;
        x[i] = v2;
      }
      break;
    }
    case F_HP12:
      for (let i = 0; i < n; i++) {
        const v0 = x[i]!;
        const v3 = v0 - a2;
        const v1 = c1 * a1 + c2 * v3;
        const v2 = a2 + c2 * a1 + c3 * v3;
        a1 = 2 * v1 - a1;
        a2 = 2 * v2 - a2;
        x[i] = v0 - k * v1 - v2;
      }
      break;
    case F_BP12: {
      const norm = k > 1 ? k : 1;
      for (let i = 0; i < n; i++) {
        const v3 = x[i]! - a2;
        const v1 = c1 * a1 + c2 * v3;
        const v2 = a2 + c2 * a1 + c3 * v3;
        a1 = 2 * v1 - a1;
        a2 = 2 * v2 - a2;
        x[i] = v1 * norm;
      }
      break;
    }
    default:
      for (let i = 0; i < n; i++) {
        const v0 = x[i]!;
        const v3 = v0 - a2;
        const v1 = c1 * a1 + c2 * v3;
        const v2 = a2 + c2 * a1 + c3 * v3;
        a1 = 2 * v1 - a1;
        a2 = 2 * v2 - a2;
        x[i] = v0 - k * v1;
      }
  }
  // High resonance can ring far above the input level; fold it back like an overdriven filter core.
  if (k < 0.7) {
    for (let i = 0; i < n; i++) x[i] = fastTanh(x[i]! * 0.6) * 1.6667;
    if (a1 > 24 || a1 < -24 || a2 > 24 || a2 < -24 || !(a1 === a1) || !(a2 === a2)) {
      a1 = a2 = b1 = b2 = z = 0;
    }
  }
  st[o] = z > -1e-20 && z < 1e-20 ? 0 : z;
  st[o + 1] = a1 > -1e-20 && a1 < 1e-20 ? 0 : a1;
  st[o + 2] = a2 > -1e-20 && a2 < 1e-20 ? 0 : a2;
  st[o + 3] = b1 > -1e-20 && b1 < 1e-20 ? 0 : b1;
  st[o + 4] = b2 > -1e-20 && b2 < 1e-20 ? 0 : b2;
}

class AnalogVoice implements VoiceLike {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  velocity = 0;
  random = 0;
  pitch = 60;
  targetPitch = 60;
  needsControl = false;
  seconds = 0;
  amp = 0;
  ampInc = 0;
  panL = 1;
  panR = 1;
  readonly envs = [new Envelope(), new Envelope(), new Envelope()];
  readonly phases = new Float64Array(NUM_OSC * MAX_UNISON);
  readonly incs = new Float64Array(NUM_OSC * MAX_UNISON);
  readonly driftStatic = new Float32Array(NUM_OSC * MAX_UNISON);
  readonly gains = new Float64Array(NUM_OSC * MAX_UNISON * 2);
  readonly pw = new Float64Array(NUM_OSC);
  subPhase = 0;
  subInc = 0;
  subGain = 0;
  noiseGain = 0;
  ringGain = 0;
  fmDepth = 0;
  pink0 = 0;
  pink1 = 0;
  pink2 = 0;
  driftPhase = 0;
  readonly lfoPhase = new Float64Array(3);
  readonly lfoHeld = new Float64Array(3);
  readonly filterState = new Float64Array(2 * 2 * FILTER_STATE);
  readonly fg = new Float64Array(2);
  readonly fk = new Float64Array(2);

  constructor(private readonly synth: AnalogSynth) {}

  start(note: number, velocity: number, legato: boolean): void {
    const s = this.synth;
    const wasActive = this.active;
    this.note = note;
    this.velocity = velocity;
    this.targetPitch = note;
    this.releasing = false;
    this.needsControl = true;
    if (legato && wasActive) return; // glide only: envelopes and phases carry on
    const glides = s.glideTime > 0.0015;
    if (!wasActive) {
      this.pitch = glides && s.lastNote >= 0 ? s.lastNote : note;
      this.amp = 0;
      this.filterState.fill(0);
      this.subPhase = 0;
      this.pink0 = this.pink1 = this.pink2 = 0;
      const rnd = s.random;
      const free = s.drift > 0.001;
      for (let i = 0; i < this.phases.length; i++) {
        // Unison voices start at random phases so they do not sum into one huge transient.
        const u = i % MAX_UNISON;
        this.phases[i] = u === 0 && !free ? 0 : rnd.next();
        this.driftStatic[i] = rnd.bipolar();
      }
      this.driftPhase = rnd.next();
    } else if (!glides) {
      this.pitch = note;
    }
    this.random = s.random.bipolar();
    this.seconds = 0;
    for (let k = 0; k < 3; k++) {
      this.lfoPhase[k] = s.lfoRetrig[k] ? 0 : s.globalLfoPhase[k]!;
      this.lfoHeld[k] = s.random.bipolar();
    }
    this.active = true;
    for (const e of this.envs) e.gateOn();
    s.lastNote = note;
  }

  release(): void {
    this.releasing = true;
    for (const e of this.envs) e.gateOff();
  }

  level(): number {
    return this.envs[0]!.level;
  }

  /** Control-rate update: envelopes, LFOs, modulation matrix, pitch, filter coefficients, gains. */
  control(ctx: ProcessContext): void {
    const s = this.synth;
    const v = s.raw;
    const sr = ctx.sampleRate;
    const dt = CONTROL / sr;
    this.needsControl = false;
    this.seconds += dt;

    const ampEnv = this.envs[0]!.advance(s.envShapes[0]!);
    const filterEnv = this.envs[1]!.advance(s.envShapes[1]!);
    const freeEnv = this.envs[2]!.advance(s.envShapes[2]!);

    // LFOs
    const src = s.modSrc;
    for (let k = 0; k < 3; k++) {
      let rate = s.lfoRate[k]!;
      if (k === 0 && s.lastDest[DEST.lfo1Rate] !== 0) rate *= Math.pow(2, s.lastDest[DEST.lfo1Rate]! * 3);
      let phase = this.lfoPhase[k]! + rate * dt;
      if (phase >= 1) {
        phase -= Math.floor(phase);
        this.lfoHeld[k] = s.random.bipolar();
      }
      this.lfoPhase[k] = phase;
      const fade = s.lfoFade[k]! > 0.001 ? Math.min(1, this.seconds / s.lfoFade[k]!) : 1;
      src[1 + k] = lfoSample(s.lfoWave[k]!, phase, this.lfoHeld[k]!) * fade;
    }
    src[4] = filterEnv;
    src[5] = freeEnv;
    src[6] = this.velocity;
    src[7] = (this.note - 60) / 60;
    src[8] = s.modWheel;
    src[9] = s.pressure;
    src[10] = s.bend;
    src[11] = this.random;

    // Modulation matrix
    const dest = s.dest;
    dest.fill(0);
    for (let i = 0; i < s.modCount; i++) {
      const d = s.modDst[i]!;
      dest[d] = dest[d]! + s.modAmt[i]! * src[s.modSrcIndex[i]!]!;
    }
    s.lastDest.set(dest);

    // Pitch
    if (this.pitch !== this.targetPitch) {
      this.pitch += (this.targetPitch - this.pitch) * s.glideStep;
      if (Math.abs(this.pitch - this.targetPitch) < 0.002) this.pitch = this.targetPitch;
    }
    const vibrato = src[1]! * s.modWheel * v[P.vibrato]! * 0.01;
    const basePitch = this.pitch + s.bend * v[P.bendRange]! + dest[DEST.pitch]! * 12 + vibrato;
    const unison = s.unison;
    const detuneScale = Math.max(0, 1 + dest[DEST.detune]!);
    this.driftPhase += dt * 0.31;
    if (this.driftPhase >= 1) this.driftPhase -= 1;
    const wander = Math.sin(TWO_PI * this.driftPhase);
    const driftCents = s.drift * 7;
    const nyquistInc = 0.49;
    for (let o = 0; o < NUM_OSC; o++) {
      const level = s.oscLevel[o]! * Math.max(0, 1 + dest[DEST.osc1Level + o]!);
      const oscPitch = basePitch + s.oscPitch[o]! + dest[DEST.osc1Pitch + o]! * 12;
      const pw = s.oscPw[o]! + dest[DEST.pulseWidth]! * 0.45;
      this.pw[o] = pw < 0.03 ? 0.03 : pw > 0.97 ? 0.97 : pw;
      for (let u = 0; u < unison; u++) {
        const i = o * MAX_UNISON + u;
        const cents = this.driftStatic[i]! * driftCents + wander * driftCents * 0.4 * (((i * 7) % 5) / 2 - 1);
        const semis = oscPitch + s.unisonDetune[u]! * detuneScale + cents * 0.01;
        const inc = (440 * Math.pow(2, (semis - 69) / 12)) / sr;
        this.incs[i] = inc > nyquistInc ? nyquistInc : inc;
        let pan = s.oscPan[o]! + s.unisonPan[u]! + dest[DEST.pan]!;
        pan = pan < -1 ? -1 : pan > 1 ? 1 : pan;
        const angle = (pan + 1) * 0.7853981633974483;
        const g = level * s.unisonGain;
        this.gains[i * 2] = g * Math.cos(angle) * Math.SQRT2;
        this.gains[i * 2 + 1] = g * Math.sin(angle) * Math.SQRT2;
      }
    }
    this.subInc = (440 * Math.pow(2, (basePitch + s.oscPitch[0]! + 12 * v[P.subOctave]! - 69) / 12)) / sr;
    this.subGain = v[P.subLevel]!;
    this.noiseGain = v[P.noiseLevel]! * Math.max(0, 1 + dest[DEST.noiseLevel]!);
    this.ringGain = v[P.ringMod]!;
    this.fmDepth = Math.max(0, v[P.fm]! + dest[DEST.fm]!) * 4;

    // Filters
    const maxHz = sr * 0.45;
    for (let f = 0; f < 2; f++) {
      const b = FILTER[f]!;
      if (v[b]! === F_OFF) continue;
      const octaves =
        (v[b + 4]! * (this.note - 60)) / 12 +
        v[b + 5]! * filterEnv * 8 +
        dest[DEST.cutoff1 + f]! * 6 +
        v[P.velFilter]! * (this.velocity - 0.5) * 4;
      let hz = v[b + 1]! * Math.pow(2, octaves);
      hz = hz < 16 ? 16 : hz > maxHz ? maxHz : hz;
      this.fg[f] = Math.tan((Math.PI * hz) / sr);
      let res = v[b + 2]! + dest[DEST.resonance]!;
      res = res < 0 ? 0 : res > 1 ? 1 : res;
      this.fk[f] = 2 - 1.98 * res;
    }

    // Amplitude
    const vel = this.velocity;
    const velGain = 1 - v[P.velAmp]! + v[P.velAmp]! * vel * vel;
    const target = ampEnv * velGain * Math.max(0, 1 + dest[DEST.amp]!);
    this.ampInc = (target - this.amp) / CONTROL;
    if (this.envs[0]!.stage === ENV_IDLE && this.releasing) this.ampInc = -this.amp / CONTROL;
  }

  /** Renders `n` samples (n <= CONTROL) and adds them to the synth mix. */
  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const s = this.synth;
    const v = s.raw;
    const bufL = s.chunkL;
    const bufR = s.chunkR;
    const stereo = s.stereo;
    for (let i = 0; i < n; i++) {
      bufL[i] = 0;
      bufR[i] = 0;
    }
    const unison = s.unison;
    const w1 = s.oscWave[0]!;
    const w2 = s.oscWave[1]!;
    const w3 = s.oscWave[2]!;
    const on1 = s.oscLevel[0]! > 0.0001;
    const on2 = s.oscLevel[1]! > 0.0001;
    const on3 = s.oscLevel[2]! > 0.0001;
    const sync = v[P.sync]! > 0.5;
    const ring = this.ringGain;
    const fm = this.fmDepth;
    const needOsc1 = on1 || sync || ring > 0.0001 || fm > 0.0001;
    const pair = on2 || ring > 0.0001;
    const pw1 = this.pw[0]!;
    const pw2 = this.pw[1]!;
    const pw3 = this.pw[2]!;
    const phases = this.phases;
    const incs = this.incs;
    const gains = this.gains;

    for (let u = 0; u < unison; u++) {
      const i1 = u;
      const i2 = MAX_UNISON + u;
      const i3 = 2 * MAX_UNISON + u;
      if (needOsc1 || pair) {
        let p1 = phases[i1]!;
        let p2 = phases[i2]!;
        const d1 = incs[i1]!;
        const d2 = incs[i2]!;
        const g1L = on1 ? gains[i1 * 2]! : 0;
        const g1R = on1 ? gains[i1 * 2 + 1]! : 0;
        const g2L = on2 ? gains[i2 * 2]! : 0;
        const g2R = on2 ? gains[i2 * 2 + 1]! : 0;
        const ringGain = ring * s.unisonGain;
        for (let i = 0; i < n; i++) {
          p1 += d1;
          let wrapped = false;
          if (p1 >= 1) {
            p1 -= 1;
            wrapped = true;
          }
          const s1 = needOsc1 ? oscSample(w1, p1, d1, pw1) : 0;
          let s2 = 0;
          if (pair) {
            let d2m = d2;
            if (fm > 0.0001) {
              d2m = d2 * (1 + fm * s1);
              if (d2m < 0) d2m = -d2m;
              if (d2m > 0.49) d2m = 0.49;
            }
            p2 += d2m;
            if (p2 >= 1) p2 -= 1;
            if (sync && wrapped) p2 = (p1 / d1) * d2m;
            if (p2 >= 1) p2 -= Math.floor(p2);
            s2 = oscSample(w2, p2, d2m, pw2);
          }
          const r = s1 * s2 * ringGain;
          bufL[i] = bufL[i]! + s1 * g1L + s2 * g2L + r;
          if (stereo) bufR[i] = bufR[i]! + s1 * g1R + s2 * g2R + r;
        }
        phases[i1] = p1;
        phases[i2] = p2;
      }
      if (on3) {
        let p3 = phases[i3]!;
        const d3 = incs[i3]!;
        const g3L = gains[i3 * 2]!;
        const g3R = gains[i3 * 2 + 1]!;
        for (let i = 0; i < n; i++) {
          p3 += d3;
          if (p3 >= 1) p3 -= 1;
          const s3 = oscSample(w3, p3, d3, pw3);
          bufL[i] = bufL[i]! + s3 * g3L;
          if (stereo) bufR[i] = bufR[i]! + s3 * g3R;
        }
        phases[i3] = p3;
      }
    }

    // Sub oscillator and noise sit in the centre.
    if (this.subGain > 0.0001) {
      let p = this.subPhase;
      const d = this.subInc;
      const g = this.subGain;
      const square = v[P.subWave]! > 0.5;
      for (let i = 0; i < n; i++) {
        p += d;
        if (p >= 1) p -= 1;
        const x = (square ? (p < 0.5 ? 1 : -1) + polyBlep(p, d) - polyBlep(p < 0.5 ? p + 0.5 : p - 0.5, d) : Math.sin(TWO_PI * p)) * g;
        bufL[i] = bufL[i]! + x;
        if (stereo) bufR[i] = bufR[i]! + x;
      }
      this.subPhase = p;
    }
    if (this.noiseGain > 0.0001) {
      const rnd = s.random;
      const g = this.noiseGain;
      if (v[P.noiseColor]! > 0.5) {
        let b0 = this.pink0;
        let b1 = this.pink1;
        let b2 = this.pink2;
        for (let i = 0; i < n; i++) {
          const white = rnd.bipolar();
          b0 = 0.99765 * b0 + white * 0.099046;
          b1 = 0.963 * b1 + white * 0.2965164;
          b2 = 0.57 * b2 + white * 1.0526913;
          const x = (b0 + b1 + b2 + white * 0.1848) * 0.25 * g;
          bufL[i] = bufL[i]! + x;
          if (stereo) bufR[i] = bufR[i]! + x;
        }
        this.pink0 = b0;
        this.pink1 = b1;
        this.pink2 = b2;
      } else {
        for (let i = 0; i < n; i++) {
          const x = rnd.bipolar() * g;
          bufL[i] = bufL[i]! + x;
          if (stereo) bufR[i] = bufR[i]! + x;
        }
      }
    }

    // Filters
    const t1 = v[FILTER[0]!]!;
    const t2 = v[FILTER[1]!]!;
    const st = this.filterState;
    const channels = stereo ? 2 : 1;
    for (let c = 0; c < channels; c++) {
      const buf = c === 0 ? bufL : bufR;
      const base = c * 2 * FILTER_STATE;
      if (t2 !== F_OFF && v[P.filterRouting]! > 0.5) {
        const par = s.chunkP;
        for (let i = 0; i < n; i++) par[i] = buf[i]!;
        runFilter(buf, n, st, base, t1, this.fg[0]!, this.fk[0]!, v[FILTER[0]! + 3]!);
        runFilter(par, n, st, base + FILTER_STATE, t2, this.fg[1]!, this.fk[1]!, v[FILTER[1]! + 3]!);
        for (let i = 0; i < n; i++) buf[i] = (buf[i]! + par[i]!) * 0.7071;
      } else {
        runFilter(buf, n, st, base, t1, this.fg[0]!, this.fk[0]!, v[FILTER[0]! + 3]!);
        runFilter(buf, n, st, base + FILTER_STATE, t2, this.fg[1]!, this.fk[1]!, v[FILTER[1]! + 3]!);
      }
    }

    // Amplifier
    let amp = this.amp;
    const inc = this.ampInc;
    if (stereo) {
      for (let i = 0; i < n; i++) {
        amp += inc;
        mixL[offset + i] = mixL[offset + i]! + bufL[i]! * amp;
        mixR[offset + i] = mixR[offset + i]! + bufR[i]! * amp;
      }
    } else {
      for (let i = 0; i < n; i++) {
        amp += inc;
        const x = bufL[i]! * amp;
        mixL[offset + i] = mixL[offset + i]! + x;
        mixR[offset + i] = mixR[offset + i]! + x;
      }
    }
    this.amp = amp < 0 ? 0 : amp;
    if (this.envs[0]!.stage === ENV_IDLE && this.amp < 0.0003) {
      this.active = false;
      this.releasing = false;
      this.amp = 0;
    }
  }
}

/**
 * E2: three-oscillator subtractive synthesiser with sub oscillator, noise,
 * sync, ring modulation, FM, unison, two multimode filters, three envelopes,
 * three LFOs, a ten-slot modulation matrix, glide, drift, chorus and drive.
 */
export class AnalogSynth extends ParamStore implements Instrument {
  readonly typeId = 'analog';
  readonly random = new Random(0x51a7e5);
  private readonly voiceList: AnalogVoice[] = [];
  private readonly allocator: VoiceAllocator<AnalogVoice>;
  private dirty = true;
  private sampleRate: number;
  private counter = 0;
  private tail = 0;

  // Derived values read by voices.
  get raw(): Float64Array {
    return this.values;
  }
  readonly oscWave = new Int8Array(NUM_OSC);
  readonly oscPitch = new Float64Array(NUM_OSC);
  readonly oscLevel = new Float64Array(NUM_OSC);
  readonly oscPan = new Float64Array(NUM_OSC);
  readonly oscPw = new Float64Array(NUM_OSC);
  unison = 1;
  unisonGain = 1;
  stereo = false;
  drift = 0;
  glideTime = 0;
  glideStep = 1;
  lastNote = -1;
  readonly unisonDetune = new Float64Array(MAX_UNISON);
  readonly unisonPan = new Float64Array(MAX_UNISON);
  readonly envShapes = [new EnvelopeShape(), new EnvelopeShape(), new EnvelopeShape()];
  readonly lfoWave = new Int8Array(3);
  readonly lfoRate = new Float64Array(3);
  readonly lfoFade = new Float64Array(3);
  readonly lfoRetrig = new Uint8Array(3);
  readonly globalLfoPhase = new Float64Array(3);
  readonly modSrcIndex = new Int8Array(NUM_MOD_SLOTS);
  readonly modDst = new Int8Array(NUM_MOD_SLOTS);
  readonly modAmt = new Float64Array(NUM_MOD_SLOTS);
  modCount = 0;
  readonly modSrc = new Float64Array(12);
  readonly dest = new Float64Array(NUM_DESTS);
  readonly lastDest = new Float64Array(NUM_DESTS);
  modWheel = 0;
  pressure = 0;
  bend = 0;
  readonly chunkL = new Float64Array(CONTROL);
  readonly chunkR = new Float64Array(CONTROL);
  readonly chunkP = new Float64Array(CONTROL);
  private readonly mixL = new Float64Array(128);
  private readonly mixR = new Float64Array(128);

  // Chorus
  private readonly chorusL: Float32Array;
  private readonly chorusR: Float32Array;
  private chorusWrite = 0;
  private chorusPhase = 0;
  private outGain = 0;
  private lastTempo = 120;

  constructor(sampleRate = 44100) {
    super(ANALOG_PARAMS);
    this.sampleRate = sampleRate;
    for (let i = 0; i < MAX_VOICES; i++) this.voiceList.push(new AnalogVoice(this));
    this.allocator = new VoiceAllocator(this.voiceList, 16);
    const size = 4096;
    this.chorusL = new Float32Array(size);
    this.chorusR = new Float32Array(size);
    this.outGain = dbToGain(this.values[P.level]!);
  }

  protected override paramChanged(): void {
    this.dirty = true;
  }

  noteOn(note: number, velocity: number): void {
    if (this.dirty) this.updateDerived(this.lastTempo);
    this.allocator.noteOn(note, velocity);
    this.tail = 4096;
  }
  noteOff(note: number): void {
    this.allocator.noteOff(note);
  }
  controlChange(controller: number, value: number): void {
    switch (controller) {
      case 1: this.modWheel = value / 127; break;
      case 64: this.allocator.setSustain(value >= 64); break;
      case 66: this.allocator.setSostenuto(value >= 64); break;
      case 120:
      case 123: this.allNotesOff(); break;
      default:
    }
  }
  pitchBend(value: number): void {
    this.bend = value < -1 ? -1 : value > 1 ? 1 : value;
  }
  aftertouch(value: number): void {
    this.pressure = value < 0 ? 0 : value > 1 ? 1 : value;
  }
  allNotesOff(): void {
    this.allocator.allNotesOff();
  }

  reset(): void {
    this.allocator.allNotesOff();
    for (const voice of this.voiceList) {
      voice.active = false;
      voice.releasing = false;
      voice.amp = 0;
      for (const e of voice.envs) e.kill();
    }
    this.chorusL.fill(0);
    this.chorusR.fill(0);
    this.modWheel = this.pressure = this.bend = 0;
    this.lastNote = -1;
    this.tail = 0;
    this.counter = 0;
    this.random.seed(0x51a7e5);
  }

  isIdle(): boolean {
    return this.tail <= 0 && this.allocator.activeCount() === 0;
  }

  private updateDerived(tempo: number): void {
    const v = this.values;
    const sr = this.sampleRate;
    this.dirty = false;
    let anyPan = false;
    for (let o = 0; o < NUM_OSC; o++) {
      const b = OSC[o]!;
      this.oscWave[o] = v[b]!;
      this.oscPitch[o] = v[b + 1]! * 12 + v[b + 2]! + v[b + 3]! * 0.01;
      this.oscLevel[o] = v[b + 4]!;
      this.oscPan[o] = v[b + 5]!;
      this.oscPw[o] = v[b + 6]!;
      if (v[b + 4]! > 0.0001 && Math.abs(v[b + 5]!) > 0.001) anyPan = true;
    }
    const unison = v[P.unisonVoices]! | 0;
    this.unison = unison;
    this.unisonGain = 1 / Math.sqrt(unison);
    const detune = v[P.unisonDetune]! * 0.5; // up to ±50 cents
    const spread = v[P.unisonSpread]!;
    for (let u = 0; u < MAX_UNISON; u++) {
      const pos = unison > 1 ? (u / (unison - 1)) * 2 - 1 : 0;
      this.unisonDetune[u] = pos * detune;
      // Alternate sides so neighbouring detunes land on opposite speakers.
      this.unisonPan[u] = unison > 1 ? (u % 2 === 0 ? -1 : 1) * Math.abs(pos) * spread * (unison === 2 ? 1 : 0.9) : 0;
      if (unison === 2) this.unisonPan[u] = (u === 0 ? -1 : 1) * spread;
    }
    this.drift = v[P.drift]!;
    this.glideTime = v[P.glide]!;
    this.glideStep = this.glideTime <= 0.0015 ? 1 : 1 - Math.exp((-CONTROL * 4) / (this.glideTime * sr));
    for (let e = 0; e < 3; e++) {
      const b = ENV[e]!;
      this.envShapes[e]!.set(sr, CONTROL, v[b]!, v[b + 1]!, v[b + 2]!, v[b + 3]!);
    }
    let panMod = false;
    this.modCount = 0;
    for (let i = 0; i < NUM_MOD_SLOTS; i++) {
      const b = MOD + i * 3;
      const source = v[b]! | 0;
      const dst = v[b + 1]! | 0;
      const amount = v[b + 2]!;
      if (source === 0 || dst === 0 || amount === 0) continue;
      this.modSrcIndex[this.modCount] = source;
      this.modDst[this.modCount] = dst;
      this.modAmt[this.modCount] = amount;
      this.modCount++;
      if (dst === DEST.pan) panMod = true;
    }
    this.stereo = anyPan || panMod || (unison > 1 && spread > 0.001);
    this.updateLfoRates(tempo);
    this.allocator.mode = v[P.voiceMode]! | 0;
    // Keep the oscillator count bounded so thick unison patches cannot overload the audio thread.
    const activeOsc = Math.max(1, (v[OSC[0]! + 4]! > 0 ? 1 : 0) + (v[OSC[1]! + 4]! > 0 ? 1 : 0) + (v[OSC[2]! + 4]! > 0 ? 1 : 0));
    const budget = Math.max(4, Math.floor(96 / (unison * activeOsc)));
    this.allocator.polyphony = Math.min(v[P.polyphony]! | 0, budget, MAX_VOICES);
  }

  private updateLfoRates(tempo: number): void {
    const v = this.values;
    for (let k = 0; k < 3; k++) {
      const b = LFO[k]!;
      this.lfoWave[k] = v[b]!;
      this.lfoRate[k] = v[b + 2]! > 0.5 ? 1 / divisionSeconds(v[b + 3]!, tempo) : v[b + 1]!;
      this.lfoFade[k] = v[b + 4]!;
      this.lfoRetrig[k] = v[b + 5]! > 0.5 ? 1 : 0;
    }
  }

  process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    if (this.dirty || ctx.tempo !== this.lastTempo) {
      this.lastTempo = ctx.tempo;
      if (this.dirty) this.updateDerived(ctx.tempo);
      else this.updateLfoRates(ctx.tempo);
    }
    const mixL = this.mixL;
    const mixR = this.mixR;
    for (let i = 0; i < frames; i++) {
      mixL[i] = 0;
      mixR[i] = 0;
    }
    const voices = this.voiceList;
    let done = 0;
    let anyActive = false;
    while (done < frames) {
      const phase = this.counter % CONTROL;
      const n = Math.min(CONTROL - phase, frames - done);
      const tick = phase === 0;
      if (tick) {
        const dt = CONTROL / ctx.sampleRate;
        for (let k = 0; k < 3; k++) {
          let p = this.globalLfoPhase[k]! + this.lfoRate[k]! * dt;
          if (p >= 1) p -= Math.floor(p);
          this.globalLfoPhase[k] = p;
        }
      }
      for (let i = 0; i < voices.length; i++) {
        const voice = voices[i]!;
        if (!voice.active) continue;
        anyActive = true;
        if (tick || voice.needsControl) voice.control(ctx);
        voice.render(mixL, mixR, done, n);
      }
      this.counter += n;
      done += n;
    }
    if (anyActive) this.tail = 4096;
    else if (this.tail > 0) this.tail -= frames;

    const v = this.values;
    // Drive
    const drive = v[P.drive]!;
    if (drive > 0.001) {
      const pre = 1 + drive * 8;
      const post = 1 / (1 + drive * 2.5);
      for (let i = 0; i < frames; i++) {
        mixL[i] = fastTanh(mixL[i]! * pre) * post;
        mixR[i] = fastTanh(mixR[i]! * pre) * post;
      }
    }
    // Chorus
    const chorusMix = v[P.chorusMix]!;
    if (chorusMix > 0.001 || this.tail > 0) {
      const bufL = this.chorusL;
      const bufR = this.chorusR;
      const mask = bufL.length - 1;
      const sr = ctx.sampleRate;
      const rate = v[P.chorusRate]! / sr;
      const depth = v[P.chorusDepth]! * 0.004 * sr;
      const centre = 0.012 * sr;
      let w = this.chorusWrite;
      let ph = this.chorusPhase;
      for (let i = 0; i < frames; i++) {
        const dryL = mixL[i]!;
        const dryR = mixR[i]!;
        bufL[w] = dryL;
        bufR[w] = dryR;
        ph += rate;
        if (ph >= 1) ph -= 1;
        const dL = centre + depth * Math.sin(TWO_PI * ph);
        const dR = centre + depth * Math.sin(TWO_PI * ph + 1.5707963);
        let pos = w - dL;
        let i0 = Math.floor(pos);
        let frac = pos - i0;
        const wetL = bufL[i0 & mask]! * (1 - frac) + bufL[(i0 + 1) & mask]! * frac;
        pos = w - dR;
        i0 = Math.floor(pos);
        frac = pos - i0;
        const wetR = bufR[i0 & mask]! * (1 - frac) + bufR[(i0 + 1) & mask]! * frac;
        mixL[i] = dryL + (wetL - dryL * 0.3) * chorusMix;
        mixR[i] = dryR + (wetR - dryR * 0.3) * chorusMix;
        w = (w + 1) & mask;
      }
      this.chorusWrite = w;
      this.chorusPhase = ph;
    }
    // Output level, smoothed.
    const target = dbToGain(v[P.level]!);
    let g = this.outGain;
    const step = (target - g) / frames;
    for (let i = 0; i < frames; i++) {
      g += step;
      outL[offset + i] = mixL[i]! * g;
      outR[offset + i] = mixR[i]! * g;
    }
    this.outGain = target;
  }
}

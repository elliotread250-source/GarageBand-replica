import { type Instrument, ParamStore, type ParamSpec, type ProcessContext } from '../../types';
import { TWO_PI, dbToGain } from '../../util/math';
import { findPreset, getSoundFont, matchRegions } from '../../soundfont/bank';
import { GEN, type SfRegion } from '../../soundfont/sf2';

/**
 * E1 Sampler: plays SoundFont 2 presets. Per voice: 4-point Hermite
 * interpolation, sustain loops, DAHDSR volume and modulation envelopes,
 * vibrato and modulation LFOs, a resonant low-pass filter, pan, exclusive
 * classes (hi-hat choke), pitch bend, mod wheel vibrato, sustain and
 * sostenuto pedals. Patch-level controls scale the SoundFont's own values.
 */
export const SAMPLER_PARAMS: readonly ParamSpec[] = [
  { id: 'font', name: 'Sound Library', min: 0, max: 0, default: 0, curve: 'int', automatable: false },
  { id: 'bank', name: 'Bank', min: 0, max: 128, default: 0, curve: 'int', automatable: false },
  { id: 'program', name: 'Program', min: 0, max: 127, default: 0, curve: 'int', automatable: false },
  { id: 'level', name: 'Level', min: -60, max: 18, default: 0, unit: 'dB', curve: 'db' },
  { id: 'transpose', name: 'Transpose', min: -24, max: 24, default: 0, unit: 'st', curve: 'int' },
  { id: 'tune', name: 'Fine Tune', min: -100, max: 100, default: 0, unit: 'ct' },
  { id: 'attack', name: 'Attack', min: 0.1, max: 10, default: 1, curve: 'exp' },
  { id: 'decay', name: 'Decay', min: 0.1, max: 10, default: 1, curve: 'exp' },
  { id: 'sustain', name: 'Sustain Offset', min: -48, max: 48, default: 0, unit: 'dB' },
  { id: 'release', name: 'Release', min: 0.1, max: 10, default: 1, curve: 'exp' },
  { id: 'cutoff', name: 'Brightness', min: -48, max: 48, default: 0, unit: 'st' },
  { id: 'resonance', name: 'Resonance', min: 0, max: 24, default: 0, unit: 'dB' },
  { id: 'velSens', name: 'Velocity Sensitivity', min: 0, max: 2, default: 1 },
  { id: 'bendRange', name: 'Pitch Bend Range', min: 0, max: 12, default: 2, unit: 'st', curve: 'int' },
  { id: 'vibrato', name: 'Mod Wheel Vibrato', min: 0, max: 100, default: 50, unit: 'ct' },
  { id: 'width', name: 'Stereo Width', min: 0, max: 1.5, default: 1 },
  { id: 'polyphony', name: 'Polyphony', min: 1, max: 128, default: 64, curve: 'int' },
];
const ids = ['font', 'bank', 'program', 'level', 'transpose', 'tune', 'attack', 'decay', 'sustain', 'release', 'cutoff', 'resonance', 'velSens', 'bendRange', 'vibrato', 'width', 'polyphony'] as const;
const P = Object.fromEntries(ids.map((id) => [id, SAMPLER_PARAMS.findIndex((p) => p.id === id)])) as Record<(typeof ids)[number], number>;

export const SOUNDFONT_IDS = ['gm'] as const;

const MAX_VOICES = 128;
const CONTROL = 32;
const tc = (timecents: number) => (timecents <= -12000 ? 0 : Math.pow(2, timecents / 1200));
const centsToHz = (cents: number) => 8.176 * Math.pow(2, cents / 1200);

/** SF2 default velocity-to-attenuation modulator (negative concave, 960 cB). */
function velocityAttenuation(velocity: number, sens: number): number {
  if (velocity >= 127) return 0;
  const v = Math.max(1, velocity) / 127;
  return Math.min(960, -(400 / 96) * Math.log10(v) * 96) * sens;
}

const STAGE = { off: 0, delay: 1, attack: 2, hold: 3, decay: 4, sustain: 5, release: 6 } as const;

class Env {
  stage: number = STAGE.off;
  level = 0;
  t = 0;
  delay = 0;
  attack = 0;
  hold = 0;
  decay = 0;
  sustain = 1;
  release = 0;

  start(): void {
    this.stage = STAGE.delay;
    this.t = 0;
    this.level = 0;
  }

  releaseNow(): void {
    if (this.stage !== STAGE.off) {
      this.stage = STAGE.release;
      this.t = 0;
    }
  }

  /** Advances by dt seconds and returns the linear level (0..1). Decay and release fall exponentially (-100 dB). */
  advance(dt: number): number {
    switch (this.stage) {
      case STAGE.delay:
        this.t += dt;
        if (this.t >= this.delay) {
          this.stage = STAGE.attack;
          this.t = 0;
        }
        return 0;
      case STAGE.attack:
        this.t += dt;
        this.level = this.attack <= 0 ? 1 : Math.min(1, this.t / this.attack);
        if (this.level >= 1) {
          this.stage = STAGE.hold;
          this.t = 0;
        }
        return this.level;
      case STAGE.hold:
        this.t += dt;
        this.level = 1;
        if (this.t >= this.hold) {
          this.stage = STAGE.decay;
          this.t = 0;
        }
        return 1;
      case STAGE.decay: {
        const k = this.decay <= 0 ? 0 : Math.pow(0.00001, dt / this.decay);
        this.level = this.sustain + (this.level - this.sustain) * k;
        if (Math.abs(this.level - this.sustain) < 0.0005) {
          this.level = this.sustain;
          this.stage = STAGE.sustain;
        }
        return this.level;
      }
      case STAGE.sustain:
        return this.level;
      case STAGE.release: {
        const k = this.release <= 0 ? 0 : Math.pow(0.00001, dt / this.release);
        this.level *= k;
        if (this.level < 0.00005) {
          this.level = 0;
          this.stage = STAGE.off;
        }
        return this.level;
      }
      default:
        return 0;
    }
  }
}

export class SamplerVoice {
  active = false;
  note = -1;
  held = false;
  sustained = false;
  age = 0;
  exclusive = 0;
  region: SfRegion | null = null;
  data: Int16Array = new Int16Array(0);
  pos = 0;
  end = 0;
  loopStart = 0;
  loopEnd = 0;
  loopMode = 0;
  basePitchCents = 0;
  sampleRateRatio = 1;
  gain = 0;
  gainCur = 0;
  panL = 1;
  panR = 1;
  filterCents = 13500;
  filterQdb = 0;
  modEnvToPitch = 0;
  modEnvToFilter = 0;
  modLfoToPitch = 0;
  modLfoToFilter = 0;
  modLfoToVolume = 0;
  vibLfoToPitch = 0;
  modLfoDelay = 0;
  modLfoFreq = 8;
  vibLfoDelay = 0;
  vibLfoFreq = 8;
  lfoT = 0;
  readonly vol = new Env();
  readonly mod = new Env();
  // Biquad state.
  z1 = 0;
  z2 = 0;
  b0 = 1;
  b1 = 0;
  b2 = 0;
  a1 = 0;
  a2 = 0;
  inc = 1;
  amp = 0;
  /** Set by subclasses in `modulate()` each control step: extra pitch, gain and filter. */
  extraCents = 0;
  extraGain = 1;
  extraFilterCents = 0;
  /** Seconds since the voice started, and since its key went up (-1 while held). */
  time = 0;
  releaseTime = -1;
  /** Free slots for subclasses (layer, articulation...). */
  tag = 0;
}

export class Sampler extends ParamStore implements Instrument {
  readonly typeId: string = 'sampler';
  protected readonly voices: SamplerVoice[] = [];
  private readonly matches: SfRegion[] = [];
  private stamp = 1;
  private bend = 0;
  protected modWheel = 0;
  /** Channel pressure, kept for patches that map it (not used by the SoundFont itself). */
  pressure = 0;
  private sustain = false;
  private sostenuto = false;
  private readonly keyDown = new Uint8Array(128);
  private readonly sostenutoNotes = new Uint8Array(128);
  private counter = 0;

  /** `defaults` changes the defaults of the sampler's own parameters for an engine built on it. */
  constructor(protected readonly sampleRate = 44100, extraParams: readonly ParamSpec[] = [], defaults: Record<string, number> = {}) {
    super([...SAMPLER_PARAMS.map((p) => (p.id in defaults ? { ...p, default: defaults[p.id]! } : p)), ...extraParams]);
    for (let i = 0; i < MAX_VOICES; i++) this.voices.push(new SamplerVoice());
  }

  /** True when the SoundFont this patch needs is loaded in this engine. */
  available(): boolean {
    return getSoundFont(SOUNDFONT_IDS[this.values[P.font]! | 0] ?? 'gm') !== undefined;
  }

  /** Which preset a note plays (the drum kit picks a kit per piece). */
  protected presetFor(_note: number): [bank: number, program: number] {
    return [this.values[P.bank]! | 0, this.values[P.program]! | 0];
  }

  /** The key a note plays (the drum kit turns a closed hi-hat into a half-open one by CC 4). */
  protected mapNote(note: number): number {
    return note;
  }

  /** Last word on a voice before it starts (per-piece level, tuning, decay and pan in the drum kit). */
  protected adjustVoice(_voice: SamplerVoice, _note: number, _velocity: number): void {}

  /** Called every control step for every voice: set `extraCents`, `extraGain`, `extraFilterCents`. */
  protected modulate(_voice: SamplerVoice): void {}

  noteOn(note: number, velocity: number): void {
    const font = getSoundFont(SOUNDFONT_IDS[this.values[P.font]! | 0] ?? 'gm');
    if (!font) return;
    const [bank, program] = this.presetFor(note);
    const preset = findPreset(font, bank, program) ?? findPreset(font, this.values[P.bank]! | 0, this.values[P.program]! | 0);
    if (!preset) return;
    const vel = Math.max(1, Math.min(127, Math.round(velocity * 127)));
    const key = this.mapNote(note) + (this.values[P.transpose]! | 0);
    if (key < 0 || key > 127) return;
    this.keyDown[note] = 1;
    const n = matchRegions(preset, key, vel, this.matches);
    for (let i = 0; i < n; i++) {
      const region = this.matches[i]!;
      const g = region.gens;
      const exclusive = g[GEN.exclusiveClass]!;
      if (exclusive) {
        // Exclusive class (e.g. open and closed hi-hat): a new note cuts the others off quickly.
        for (const v of this.voices) {
          if (v.active && v.exclusive === exclusive) {
            v.vol.release = 0.005;
            v.vol.releaseNow();
          }
        }
      }
      this.startVoice(this.pick(note), region, font.data, font.meta.samples[region.sample]!, note, key, vel, exclusive);
    }
  }

  private pick(note: number): SamplerVoice {
    const limit = Math.min(MAX_VOICES, this.values[P.polyphony]! | 0);
    let free: SamplerVoice | null = null;
    let count = 0;
    for (const v of this.voices) {
      if (v.active) count++;
      else if (!free) free = v;
    }
    if (free && count < limit) return free;
    // Steal: the quietest releasing voice, else the oldest.
    let best = this.voices[0]!;
    let score = Infinity;
    for (const v of this.voices) {
      if (!v.active) continue;
      const s = (v.held || v.sustained ? 2 : 0) + v.vol.level + (v.note === note ? -0.5 : 0) + v.age / this.stamp;
      if (s < score) {
        score = s;
        best = v;
      }
    }
    return best;
  }

  private startVoice(v: SamplerVoice, region: SfRegion, data: Int16Array, sh: { start: number; end: number; loopStart: number; loopEnd: number; sampleRate: number; originalPitch: number; pitchCorrection: number }, note: number, key: number, vel: number, exclusive: number): void {
    const g = region.gens;
    const vals = this.values;
    v.active = true;
    v.note = note;
    v.held = true;
    v.sustained = false;
    v.age = this.stamp++;
    v.exclusive = exclusive;
    v.region = region;
    v.data = data;
    v.pos = sh.start + g[GEN.startAddrsOffset]! + g[GEN.startAddrsCoarseOffset]! * 32768;
    v.end = Math.min(data.length - 1, sh.end + g[GEN.endAddrsOffset]! + g[GEN.endAddrsCoarseOffset]! * 32768);
    v.loopStart = sh.loopStart + g[GEN.startloopAddrsOffset]! + g[GEN.startloopAddrsCoarseOffset]! * 32768;
    v.loopEnd = sh.loopEnd + g[GEN.endloopAddrsOffset]! + g[GEN.endloopAddrsCoarseOffset]! * 32768;
    v.loopMode = g[GEN.sampleModes]! & 3;
    if (v.loopEnd <= v.loopStart + 1 || v.loopMode === 2) v.loopMode = 0;
    const effKey = g[GEN.keynum]! >= 0 ? g[GEN.keynum]! : key;
    const effVel = g[GEN.velocity]! >= 0 ? g[GEN.velocity]! : vel;
    const root = g[GEN.overridingRootKey]! >= 0 ? g[GEN.overridingRootKey]! : sh.originalPitch;
    v.basePitchCents = (effKey - root) * g[GEN.scaleTuning]! + g[GEN.coarseTune]! * 100 + g[GEN.fineTune]! + sh.pitchCorrection + vals[P.tune]!;
    v.sampleRateRatio = sh.sampleRate / this.sampleRate;
    // Loudness: SF2 attenuation (centibels) + velocity curve + patch level.
    const atten = Math.max(0, g[GEN.initialAttenuation]!) * 0.4 + velocityAttenuation(effVel, vals[P.velSens]!);
    v.gain = Math.pow(10, -atten / 200) * dbToGain(vals[P.level]!);
    v.gainCur = 0;
    const pan = Math.max(-500, Math.min(500, g[GEN.pan]! * vals[P.width]!)) / 500;
    v.panL = Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    v.panR = Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    v.filterCents = g[GEN.initialFilterFc]! + vals[P.cutoff]! * 100;
    // SF2 default modulator: velocity lowers the filter by up to 2400 cents for soft notes (only if the filter is in use).
    if (g[GEN.initialFilterFc]! < 13500) v.filterCents -= 2400 * (1 - effVel / 127) * 0.5;
    v.filterQdb = Math.max(0, g[GEN.initialFilterQ]! / 10) + vals[P.resonance]!;
    v.modEnvToPitch = g[GEN.modEnvToPitch]!;
    v.modEnvToFilter = g[GEN.modEnvToFilterFc]!;
    v.modLfoToPitch = g[GEN.modLfoToPitch]!;
    v.modLfoToFilter = g[GEN.modLfoToFilterFc]!;
    v.modLfoToVolume = g[GEN.modLfoToVolume]!;
    v.vibLfoToPitch = g[GEN.vibLfoToPitch]!;
    v.modLfoDelay = tc(g[GEN.delayModLFO]!);
    v.modLfoFreq = centsToHz(g[GEN.freqModLFO]!);
    v.vibLfoDelay = tc(g[GEN.delayVibLFO]!);
    v.vibLfoFreq = centsToHz(g[GEN.freqVibLFO]!);
    v.lfoT = 0;
    const keyOff = 60 - effKey;
    const vol = v.vol;
    vol.delay = tc(g[GEN.delayVolEnv]!);
    vol.attack = tc(g[GEN.attackVolEnv]!) * vals[P.attack]!;
    vol.hold = tc(g[GEN.holdVolEnv]! + g[GEN.keynumToVolEnvHold]! * keyOff);
    vol.decay = tc(g[GEN.decayVolEnv]! + g[GEN.keynumToVolEnvDecay]! * keyOff) * vals[P.decay]!;
    vol.sustain = Math.min(1, Math.pow(10, -(Math.max(0, g[GEN.sustainVolEnv]!) / 10 - vals[P.sustain]!) / 20));
    vol.release = Math.max(0.006, tc(g[GEN.releaseVolEnv]!) * vals[P.release]!);
    vol.start();
    const mod = v.mod;
    mod.delay = tc(g[GEN.delayModEnv]!);
    mod.attack = tc(g[GEN.attackModEnv]!);
    mod.hold = tc(g[GEN.holdModEnv]! + g[GEN.keynumToModEnvHold]! * keyOff);
    mod.decay = tc(g[GEN.decayModEnv]! + g[GEN.keynumToModEnvDecay]! * keyOff);
    mod.sustain = 1 - Math.max(0, Math.min(1000, g[GEN.sustainModEnv]!)) / 1000;
    mod.release = tc(g[GEN.releaseModEnv]!);
    mod.start();
    v.z1 = v.z2 = 0;
    v.amp = 0;
    v.extraCents = 0;
    v.extraGain = 1;
    v.extraFilterCents = 0;
    v.time = 0;
    v.releaseTime = -1;
    v.tag = 0;
    this.adjustVoice(v, note, vel / 127);
    this.control(v);
  }

  /** Control-rate update of pitch, filter and amplitude for one voice. */
  private control(v: SamplerVoice): void {
    const dt = CONTROL / this.sampleRate;
    const volLevel = v.vol.advance(dt);
    const modLevel = v.mod.advance(dt);
    v.lfoT += dt;
    v.time += dt;
    if (v.releaseTime >= 0) v.releaseTime += dt;
    else if (v.vol.stage === STAGE.release) v.releaseTime = 0;
    this.modulate(v);
    const modLfo = v.lfoT > v.modLfoDelay ? Math.sin(TWO_PI * v.modLfoFreq * (v.lfoT - v.modLfoDelay)) : 0;
    const vibLfo = v.lfoT > v.vibLfoDelay ? Math.sin(TWO_PI * v.vibLfoFreq * (v.lfoT - v.vibLfoDelay)) : 0;
    const vals = this.values;
    const cents =
      v.basePitchCents +
      this.bend * vals[P.bendRange]! * 100 +
      modLevel * v.modEnvToPitch +
      modLfo * v.modLfoToPitch +
      vibLfo * (v.vibLfoToPitch + this.modWheel * vals[P.vibrato]!) +
      v.extraCents;
    v.inc = Math.pow(2, cents / 1200) * v.sampleRateRatio;
    let fc = v.filterCents + modLevel * v.modEnvToFilter + modLfo * v.modLfoToFilter + v.extraFilterCents;
    if (fc < 13500) {
      fc = Math.max(1500, Math.min(13500, fc));
      const hz = Math.min(this.sampleRate * 0.45, centsToHz(fc));
      const q = Math.pow(10, v.filterQdb / 20) * 0.7071;
      const w = (TWO_PI * hz) / this.sampleRate;
      const alpha = Math.sin(w) / (2 * q);
      const cos = Math.cos(w);
      const a0 = 1 + alpha;
      v.b0 = (1 - cos) / 2 / a0;
      v.b1 = (1 - cos) / a0;
      v.b2 = v.b0;
      v.a1 = (-2 * cos) / a0;
      v.a2 = (1 - alpha) / a0;
    } else {
      v.b0 = 1;
      v.b1 = v.b2 = v.a1 = v.a2 = 0;
    }
    const tremolo = v.modLfoToVolume ? Math.pow(10, (modLfo * v.modLfoToVolume) / 200) : 1;
    v.amp = volLevel * v.gain * tremolo * v.extraGain;
    if (v.vol.stage === STAGE.off) v.active = false;
  }

  noteOff(note: number): void {
    this.keyDown[note] = 0;
    for (const v of this.voices) {
      if (!v.active || v.note !== note || !v.held) continue;
      v.held = false;
      if (this.sustain || this.sostenutoNotes[note]) {
        v.sustained = true;
        continue;
      }
      // Loop-until-release samples play their tail after the loop.
      v.vol.releaseNow();
      v.mod.releaseNow();
    }
  }

  private releaseSustained(): void {
    for (const v of this.voices) {
      if (!v.active || !v.sustained) continue;
      if (this.sostenutoNotes[v.note] || this.keyDown[v.note]) continue;
      v.sustained = false;
      v.vol.releaseNow();
      v.mod.releaseNow();
    }
  }

  controlChange(controller: number, value: number): void {
    switch (controller) {
      case 1: this.modWheel = value / 127; break;
      case 64:
        this.sustain = value >= 64;
        if (!this.sustain) this.releaseSustained();
        break;
      case 66:
        this.sostenuto = value >= 64;
        for (let n = 0; n < 128; n++) this.sostenutoNotes[n] = this.sostenuto ? this.keyDown[n]! : 0;
        if (!this.sostenuto) this.releaseSustained();
        break;
      case 120:
        for (const v of this.voices) v.active = false;
        break;
      case 123: this.allNotesOff(); break;
      default:
    }
  }

  pitchBend(value: number): void {
    this.bend = Math.max(-1, Math.min(1, value));
  }

  aftertouch(value: number): void {
    this.pressure = value;
  }

  allNotesOff(): void {
    this.sustain = false;
    this.sostenuto = false;
    this.keyDown.fill(0);
    this.sostenutoNotes.fill(0);
    for (const v of this.voices) {
      if (!v.active) continue;
      v.held = false;
      v.sustained = false;
      v.vol.releaseNow();
      v.mod.releaseNow();
    }
  }

  reset(): void {
    for (const v of this.voices) v.active = false;
    this.bend = this.modWheel = this.pressure = 0;
    this.sustain = this.sostenuto = false;
    this.keyDown.fill(0);
    this.sostenutoNotes.fill(0);
    this.counter = 0;
  }

  isIdle(): boolean {
    for (const v of this.voices) if (v.active) return false;
    return true;
  }

  process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, _ctx: ProcessContext): void {
    for (let i = 0; i < frames; i++) {
      outL[offset + i] = 0;
      outR[offset + i] = 0;
    }
    let done = 0;
    while (done < frames) {
      const phase = this.counter % CONTROL;
      const n = Math.min(CONTROL - phase, frames - done);
      const tick = phase === 0;
      for (const v of this.voices) {
        if (!v.active) continue;
        if (tick) this.control(v);
        if (!v.active) continue;
        this.render(v, outL, outR, offset + done, n);
      }
      this.counter += n;
      done += n;
    }
  }

  private render(v: SamplerVoice, outL: Float32Array, outR: Float32Array, offset: number, n: number): void {
    const data = v.data;
    let pos = v.pos;
    const inc = v.inc;
    const looping = v.loopMode === 1 || (v.loopMode === 3 && v.vol.stage !== STAGE.release);
    const loopLen = v.loopEnd - v.loopStart;
    const end = v.end;
    let z1 = v.z1;
    let z2 = v.z2;
    const { b0, b1, b2, a1, a2 } = v;
    // Ramp the gain across the chunk so envelope steps never click.
    let g = v.gainCur;
    const gStep = (v.amp - g) / n;
    const s = 1 / 32768;
    for (let i = 0; i < n; i++) {
      if (looping) {
        if (pos >= v.loopEnd) pos -= loopLen;
      } else if (pos >= end - 1) {
        v.active = false;
        break;
      }
      const ip = pos | 0;
      const f = pos - ip;
      // 4-point, 3rd-order Hermite interpolation.
      const xm1 = data[ip > 0 ? ip - 1 : ip]! * s;
      const x0 = data[ip]! * s;
      let i1 = ip + 1;
      let i2 = ip + 2;
      if (looping && i1 >= v.loopEnd) i1 -= loopLen;
      if (looping && i2 >= v.loopEnd) i2 -= loopLen;
      const x1 = data[i1]! * s;
      const x2 = data[i2 < data.length ? i2 : i1]! * s;
      const c1 = 0.5 * (x1 - xm1);
      const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
      const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      let y = ((c3 * f + c2) * f + c1) * f + x0;
      // Low-pass biquad (direct form II transposed).
      const out = b0 * y + z1;
      z1 = b1 * y - a1 * out + z2;
      z2 = b2 * y - a2 * out;
      y = out;
      g += gStep;
      outL[offset + i] = outL[offset + i]! + y * g * v.panL;
      outR[offset + i] = outR[offset + i]! + y * g * v.panR;
      pos += inc;
    }
    v.gainCur = v.amp;
    v.pos = pos;
    v.z1 = Math.abs(z1) < 1e-20 ? 0 : z1;
    v.z2 = Math.abs(z2) < 1e-20 ? 0 : z2;
  }
}

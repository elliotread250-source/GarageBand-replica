import { Biquad } from '../../dsp/biquad';
import { Echo } from '../../effects/echo';
import { Reverb } from '../../effects/reverb';
import type { ParamSpec, ProcessContext } from '../../types';
import { Random, dbToGain, fastTanh } from '../../util/math';
import { InsertFx, PolyInstrument, type PolyVoice, commonParams, sine } from '../poly';

/**
 * E10: drum machine. Sixteen analog-model pads on the General MIDI drum map: a sine-sweep kick with click
 * and drive, a tone-plus-noise snare, a multi-burst clap, six-oscillator metallic hats and cymbals, toms,
 * rim, cowbell, clave, shaker, conga and tambourine. Each pad has tune, decay, tone, drive, level, pan and
 * an effects send (the kit's own room and delay); the hats choke each other. Kit-wide bit-crush,
 * saturation, punch and stereo width.
 */
export const PADS = ['Kick', 'Snare', 'Clap', 'Rim', 'Closed Hat', 'Open Hat', 'Low Tom', 'Mid Tom', 'High Tom', 'Crash', 'Ride', 'Cowbell', 'Clave', 'Shaker', 'Conga', 'Tambourine'] as const;
const PAD = { kick: 0, snare: 1, clap: 2, rim: 3, closedHat: 4, openHat: 5, lowTom: 6, midTom: 7, highTom: 8, crash: 9, ride: 10, cowbell: 11, clave: 12, shaker: 13, conga: 14, tambourine: 15 } as const;

/** General MIDI drum notes → [pad, pitch offset in semitones]. */
export const DRUM_MAP: Readonly<Record<number, readonly [number, number]>> = {
  35: [PAD.kick, -2], 36: [PAD.kick, 0], 37: [PAD.rim, 0], 38: [PAD.snare, 0], 39: [PAD.clap, 0], 40: [PAD.snare, 2],
  41: [PAD.lowTom, -2], 42: [PAD.closedHat, 0], 43: [PAD.lowTom, 0], 44: [PAD.closedHat, -1], 45: [PAD.midTom, -2],
  46: [PAD.openHat, 0], 47: [PAD.midTom, 0], 48: [PAD.highTom, -2], 49: [PAD.crash, 0], 50: [PAD.highTom, 0],
  51: [PAD.ride, 0], 52: [PAD.crash, -3], 53: [PAD.ride, 5], 54: [PAD.tambourine, 0], 55: [PAD.crash, 4], 56: [PAD.cowbell, 0],
  57: [PAD.crash, 2], 59: [PAD.ride, -2], 60: [PAD.conga, 7], 61: [PAD.conga, 4], 62: [PAD.conga, 2], 63: [PAD.conga, 0],
  64: [PAD.conga, -4], 69: [PAD.shaker, 3], 70: [PAD.shaker, 0], 75: [PAD.clave, 0], 76: [PAD.clave, 3], 77: [PAD.clave, -3],
  82: [PAD.shaker, -2],
};

const PAD_DEFAULT_LEVEL = [0, -2, -4, -6, -8, -8, -3, -3, -3, -10, -12, -8, -8, -10, -5, -10];
const PAD_DEFAULT_PAN = [0, 0, 0.1, -0.1, 0.25, 0.25, -0.3, 0, 0.3, -0.3, 0.35, -0.2, 0.2, 0.3, -0.25, 0.2];

function padParams(i: number): ParamSpec[] {
  const name = PADS[i]!;
  const id = `p${i}`;
  return [
    { id: `${id}Tune`, name: `${name} Tune`, min: -24, max: 24, default: 0, unit: 'st' },
    { id: `${id}Decay`, name: `${name} Decay`, min: 0.1, max: 4, default: 1, curve: 'exp' },
    { id: `${id}Tone`, name: `${name} Tone`, min: 0, max: 1, default: 0.5 },
    { id: `${id}Drive`, name: `${name} Drive`, min: 0, max: 1, default: 0 },
    { id: `${id}Level`, name: `${name} Level`, min: -60, max: 6, default: PAD_DEFAULT_LEVEL[i]!, unit: 'dB', curve: 'db' },
    { id: `${id}Pan`, name: `${name} Pan`, min: -1, max: 1, default: PAD_DEFAULT_PAN[i]! },
    { id: `${id}Send`, name: `${name} FX Send`, min: 0, max: 1, default: i === PAD.snare || i === PAD.clap ? 0.2 : 0 },
  ];
}

export const DRUM_MACHINE_PARAMS: ParamSpec[] = [
  ...Array.from({ length: PADS.length }, (_, i) => padParams(i)).flat(),
  { id: 'click', name: 'Kick Click', min: 0, max: 1, default: 0.5 },
  { id: 'snappy', name: 'Snare Snappy', min: 0, max: 1, default: 0.6 },
  { id: 'crush', name: 'Bit Crush', min: 0, max: 1, default: 0 },
  { id: 'saturation', name: 'Saturation', min: 0, max: 1, default: 0.1 },
  { id: 'punch', name: 'Punch', min: 0, max: 1, default: 0.3 },
  { id: 'width', name: 'Stereo Width', min: 0, max: 1.5, default: 1 },
  { id: 'room', name: 'Room Size', min: 0, max: 1, default: 0.35 },
  { id: 'roomLevel', name: 'Room Level', min: 0, max: 1, default: 0.5 },
  { id: 'delayTime', name: 'Delay Note Value', min: 0, max: 13, default: 8, curve: 'enum', options: ['1/1', '1/2.', '1/2', '1/2T', '1/4.', '1/4', '1/4T', '1/8.', '1/8', '1/8T', '1/16.', '1/16', '1/16T', '1/32'] },
  { id: 'delayLevel', name: 'Delay Level', min: 0, max: 1, default: 0 },
  { id: 'velocity', name: 'Velocity Sensitivity', min: 0, max: 1, default: 0.7 },
  ...commonParams(24).filter((p) => p.id === 'level' || p.id === 'polyphony'),
];

/** Metallic oscillator frequencies (the classic six square waves). */
const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];

class DrumVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  pad = 0;
  private t = 0;
  private gain = 0;
  private pitch = 1;
  private decay = 1;
  private tone = 0.5;
  private drive = 0;
  private gl = 0.7;
  private gr = 0.7;
  private send = 0;
  private choke = 1;
  private readonly ph = new Float64Array(6);
  private readonly bp = new Biquad();
  private readonly hp = new Biquad();
  private readonly lp = new Biquad();
  private env = 1;

  constructor(private readonly dm: DrumMachine) {}

  start(note: number, velocity: number): void {
    const d = this.dm;
    const [pad, offset] = DRUM_MAP[note] ?? [PAD.conga, note - 63];
    this.pad = pad;
    this.note = note;
    this.active = true;
    this.releasing = false;
    this.t = 0;
    this.env = 1;
    this.choke = 1;
    this.ph.fill(0);
    const v = d.padValues;
    const b = pad * 7;
    this.pitch = Math.pow(2, (v[b]! + offset) / 12);
    this.decay = v[b + 1]!;
    this.tone = v[b + 2]!;
    this.drive = v[b + 3]!;
    const vel = 1 - d.velSens + d.velSens * velocity;
    this.gain = dbToGain(v[b + 4]!) * vel * vel;
    const pan = v[b + 5]! * d.width;
    this.gl = Math.sqrt(0.5 * (1 - Math.max(-1, Math.min(1, pan))));
    this.gr = Math.sqrt(0.5 * (1 + Math.max(-1, Math.min(1, pan))));
    this.send = v[b + 6]!;
    const sr = d.sampleRate;
    const tone = this.tone;
    switch (pad) {
      case PAD.snare: this.bp.set('highpass', 1200 + tone * 2500, 0.7, 0, sr); break;
      case PAD.clap: this.bp.set('bandpass', 900 + tone * 900, 1.2, 0, sr); break;
      case PAD.rim: this.bp.set('bandpass', 1700 * this.pitch, 6, 0, sr); break;
      case PAD.closedHat:
      case PAD.openHat: this.bp.set('bandpass', 9000 + tone * 3000, 1, 0, sr); this.hp.set('highpass', 7000, 0.7, 0, sr); break;
      case PAD.crash:
      case PAD.ride: this.bp.set('bandpass', 6000 + tone * 4000, 0.7, 0, sr); this.hp.set('highpass', 4000, 0.7, 0, sr); break;
      case PAD.cowbell: this.bp.set('bandpass', 750 * this.pitch, 3, 0, sr); break;
      case PAD.shaker:
      case PAD.tambourine: this.bp.set('highpass', 6000 + tone * 4000, 0.7, 0, sr); this.hp.set('bandpass', 9000, 1.5, 0, sr); break;
      default: this.bp.set('bandpass', 4000, 0.7, 0, sr);
    }
    this.lp.set('lowpass', 2000 + tone * 16000, 0.7, 0, sr);
    // The closed and pedal hats choke an open hat that is still ringing.
    if (pad === PAD.closedHat) for (const other of d.allVoices) if (other !== this && other.active && other.pad === PAD.openHat) other.chokeNow();
  }

  chokeNow(): void {
    this.choke = 0.995;
  }

  release(): void {
    // One-shots: a drum ignores the key going up.
    this.releasing = true;
  }

  level(): number {
    return this.env;
  }

  kill(): void {
    this.active = false;
  }

  /** One sample of the pad's sound (before level, drive and pan). */
  private sample(): number {
    const d = this.dm;
    const sr = d.sampleRate;
    const t = this.t / sr;
    const rnd = d.random;
    const dec = this.decay;
    const pitch = this.pitch;
    let y: number;
    switch (this.pad) {
      case PAD.kick: {
        // A sine dropping from about 3.5 times its base into ~50 Hz, plus a click.
        const base = 50 * pitch;
        const f = base * (1 + 2.5 * Math.exp(-t / 0.03));
        this.ph[0] = this.ph[0]! + f / sr;
        const amp = Math.exp(-t / (0.35 * dec));
        y = sine(this.ph[0]!) * amp;
        if (t < 0.005) y += (rnd.next() * 2 - 1) * d.click * 0.6 * (1 - t / 0.005);
        this.env = amp;
        break;
      }
      case PAD.snare: {
        const amp = Math.exp(-t / (0.12 * dec));
        this.ph[0] = this.ph[0]! + (180 * pitch) / sr;
        this.ph[1] = this.ph[1]! + (330 * pitch) / sr;
        const body = (sine(this.ph[0]!) + 0.6 * sine(this.ph[1]!)) * Math.exp(-t / (0.06 * dec));
        const noise = this.bp.tickL(rnd.next() * 2 - 1) * Math.exp(-t / (0.16 * dec)) * (0.4 + d.snappy * 1.2);
        y = body * 0.7 + noise;
        this.env = amp;
        break;
      }
      case PAD.clap: {
        // Several hand claps a few milliseconds apart, then a short room tail.
        const burst = t < 0.035 ? Math.exp(-((t * 1000) % 10) / 1.6) : 0;
        const tail = Math.exp(-t / (0.18 * dec)) * 0.5;
        y = this.bp.tickL(rnd.next() * 2 - 1) * Math.max(burst, t >= 0.03 ? tail : 0) * 2.5;
        this.env = Math.max(burst, tail);
        break;
      }
      case PAD.rim: {
        y = this.bp.tickL(t < 0.001 ? 1 : 0) * 8 + (t < 0.003 ? (rnd.next() * 2 - 1) * 0.3 : 0);
        this.env = Math.exp(-t / (0.03 * dec));
        y *= this.env;
        break;
      }
      case PAD.closedHat:
      case PAD.openHat:
      case PAD.crash:
      case PAD.ride: {
        // Six square waves at inharmonic ratios, band-passed: the metallic core of every cymbal.
        let m = 0;
        for (let k = 0; k < 6; k++) {
          this.ph[k] = this.ph[k]! + (METAL[k]! * pitch * (this.pad >= PAD.crash ? 1.4 : 1)) / sr;
          m += this.ph[k]! - Math.floor(this.ph[k]!) < 0.5 ? 1 : -1;
        }
        const noise = rnd.next() * 2 - 1;
        const decayTime = this.pad === PAD.closedHat ? 0.05 : this.pad === PAD.openHat ? 0.25 : this.pad === PAD.crash ? 0.6 : 0.5;
        this.env = Math.exp(-t / (decayTime * dec));
        const mixNoise = this.pad === PAD.crash ? 0.6 : this.pad === PAD.ride ? 0.15 : 0.3;
        y = this.hp.tickL(this.bp.tickL(m * (1 - mixNoise) * 0.25 + noise * mixNoise)) * this.env * 2;
        if (this.pad === PAD.ride) {
          // The ride's ping.
          y += sine(t * 2900 * pitch) * 0.08 * Math.exp(-t / (0.6 * dec));
        }
        break;
      }
      case PAD.lowTom:
      case PAD.midTom:
      case PAD.highTom: {
        const base = (this.pad === PAD.lowTom ? 90 : this.pad === PAD.midTom ? 130 : 180) * pitch;
        const f = base * (1 + 0.6 * Math.exp(-t / 0.05));
        this.ph[0] = this.ph[0]! + f / sr;
        this.env = Math.exp(-t / (0.3 * dec));
        y = sine(this.ph[0]!) * this.env + (t < 0.01 ? (rnd.next() * 2 - 1) * 0.15 * (1 - t / 0.01) : 0);
        break;
      }
      case PAD.cowbell: {
        this.ph[0] = this.ph[0]! + (540 * pitch) / sr;
        this.ph[1] = this.ph[1]! + (800 * pitch) / sr;
        const sq = (this.ph[0]! % 1 < 0.5 ? 1 : -1) + (this.ph[1]! % 1 < 0.5 ? 1 : -1);
        this.env = t < 0.01 ? 1 : Math.exp(-(t - 0.01) / (0.15 * dec)) * 0.7;
        y = this.bp.tickL(sq) * this.env * 1.5;
        break;
      }
      case PAD.clave: {
        this.ph[0] = this.ph[0]! + (2500 * pitch) / sr;
        this.env = Math.exp(-t / (0.025 * dec));
        y = sine(this.ph[0]!) * this.env;
        break;
      }
      case PAD.shaker:
      case PAD.tambourine: {
        const shape = this.pad === PAD.shaker ? Math.min(1, t / 0.015) * Math.exp(-t / (0.07 * dec)) : Math.exp(-t / (0.2 * dec));
        this.env = shape;
        let n = this.hp.tickL(this.bp.tickL(rnd.next() * 2 - 1));
        if (this.pad === PAD.tambourine) {
          // Jingles: the metallic bank, quietly.
          let m = 0;
          for (let k = 0; k < 3; k++) {
            this.ph[k] = this.ph[k]! + (METAL[k + 3]! * 6 * pitch) / sr;
            m += this.ph[k]! - Math.floor(this.ph[k]!) < 0.5 ? 1 : -1;
          }
          n += m * 0.1;
        }
        y = n * shape;
        break;
      }
      default: {
        // Conga: a damped sine with a little slap.
        const base = 200 * pitch;
        this.ph[0] = this.ph[0]! + (base * (1 + 0.15 * Math.exp(-t / 0.01))) / sr;
        this.env = Math.exp(-t / (0.22 * dec));
        y = sine(this.ph[0]!) * this.env + (t < 0.004 ? (rnd.next() * 2 - 1) * 0.2 : 0);
      }
    }
    this.t++;
    return y;
  }

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const d = this.dm;
    const g = this.gain;
    const drive = this.drive;
    const pre = 1 + drive * 8;
    const post = 1 / (1 + drive * 2.5);
    const toneLp = this.tone < 0.95;
    for (let i = 0; i < n; i++) {
      let y = this.sample();
      if (toneLp) y = this.lp.tickL(y);
      if (drive > 0.001) y = fastTanh(y * pre) * post;
      y *= g;
      if (this.choke < 1) {
        this.gain *= this.choke;
        if (this.gain < 1e-5) this.env = 0;
      }
      mixL[offset + i] = mixL[offset + i]! + y * this.gl;
      mixR[offset + i] = mixR[offset + i]! + y * this.gr;
      if (this.send > 0) {
        d.sendL[offset + i] = d.sendL[offset + i]! + y * this.send;
        d.sendR[offset + i] = d.sendR[offset + i]! + y * this.send;
      }
    }
    // Done once the hit has fallen 60 dB.
    if (this.env < 1e-3 && this.t > 64) {
      this.active = false;
      this.note = -1;
    }
  }
}

export class DrumMachine extends PolyInstrument<DrumVoice> {
  readonly typeId = 'drum-machine';
  readonly random = new Random(0xd2a7);
  readonly padValues = new Float64Array(PADS.length * 7);
  readonly sendL = new Float64Array(128);
  readonly sendR = new Float64Array(128);
  private readonly echoL = new Float64Array(128);
  private readonly echoR = new Float64Array(128);
  click = 0.5;
  snappy = 0.6;
  width = 1;
  velSens = 0.7;
  private crush = 0;
  private saturation = 0;
  private punch = 0;
  private roomLevel = 0;
  private delayLevel = 0;
  private readonly room: InsertFx;
  private readonly echo: InsertFx;
  private punchEnv = 0;
  private holdL = 0;
  private holdR = 0;
  private holdCount = 0;
  get allVoices(): readonly DrumVoice[] {
    return this.voices;
  }

  constructor(sampleRate = 44100) {
    super(DRUM_MACHINE_PARAMS, sampleRate, (owner) => new DrumVoice(owner as DrumMachine), 24);
    this.room = new InsertFx(new Reverb(sampleRate));
    this.echo = new InsertFx(new Echo(sampleRate));
    this.tailSamples = Math.round(sampleRate * 2);
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    for (let i = 0; i < PADS.length; i++) {
      const id = `p${i}`;
      const b = i * 7;
      this.padValues[b] = v(`${id}Tune`);
      this.padValues[b + 1] = v(`${id}Decay`);
      this.padValues[b + 2] = v(`${id}Tone`);
      this.padValues[b + 3] = v(`${id}Drive`);
      this.padValues[b + 4] = v(`${id}Level`);
      this.padValues[b + 5] = v(`${id}Pan`);
      this.padValues[b + 6] = v(`${id}Send`);
    }
    this.click = v('click');
    this.snappy = v('snappy');
    this.crush = v('crush');
    this.saturation = v('saturation');
    this.punch = v('punch');
    this.width = v('width');
    this.velSens = v('velocity');
    this.roomLevel = v('roomLevel');
    this.delayLevel = v('delayLevel');
    // Only the kit's room and delay ring on after the last hit.
    this.tailSamples = Math.round(this.sampleRate * (this.roomLevel > 0 || this.delayLevel > 0 ? 2.5 : 0.05));
    this.room.set({ size: v('room'), decay: 0.4 + v('room') * 2, preDelay: 8, damping: 0.5, mix: 1 });
    this.echo.set({ sync: 1, division: Math.round(v('delayTime')), feedback: 0.35, mix: 1 });
  }

  override process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    this.sendL.fill(0, 0, frames);
    this.sendR.fill(0, 0, frames);
    super.process(outL, outR, offset, frames, ctx);
  }

  protected override post(l: Float64Array, r: Float64Array, n: number, ctx: ProcessContext): void {
    // The kit's own room and delay, fed by the pads' sends.
    if (this.roomLevel > 0 || this.delayLevel > 0) {
      const sl = this.sendL;
      const sr = this.sendR;
      if (this.delayLevel > 0) {
        const el = this.echoL;
        const er = this.echoR;
        for (let i = 0; i < n; i++) {
          el[i] = sl[i]!;
          er[i] = sr[i]!;
        }
        this.echo.run(el, er, n, ctx);
        for (let i = 0; i < n; i++) {
          l[i] = l[i]! + el[i]! * this.delayLevel;
          r[i] = r[i]! + er[i]! * this.delayLevel;
        }
      }
      if (this.roomLevel > 0) {
        this.room.run(sl, sr, n, ctx);
        for (let i = 0; i < n; i++) {
          l[i] = l[i]! + sl[i]! * this.roomLevel;
          r[i] = r[i]! + sr[i]! * this.roomLevel;
        }
      }
    }
    // Punch: a fast compressor that pushes the transients forward.
    if (this.punch > 0) {
      const thr = 0.25;
      for (let i = 0; i < n; i++) {
        const a = Math.max(Math.abs(l[i]!), Math.abs(r[i]!));
        this.punchEnv = a > this.punchEnv ? this.punchEnv + (a - this.punchEnv) * 0.3 : this.punchEnv * 0.9993;
        const over = this.punchEnv > thr ? thr / this.punchEnv : 1;
        const gain = (1 - this.punch * 0.7 + this.punch * 0.7 * over) * (1 + this.punch * 0.8);
        l[i] = l[i]! * gain;
        r[i] = r[i]! * gain;
      }
    }
    if (this.saturation > 0.001) {
      const pre = 1 + this.saturation * 4;
      const post = 1 / (1 + this.saturation * 1.5);
      for (let i = 0; i < n; i++) {
        l[i] = fastTanh(l[i]! * pre) * post;
        r[i] = fastTanh(r[i]! * pre) * post;
      }
    }
    if (this.crush > 0.001) {
      // Fewer bits and a lower sample rate as the knob goes up (16 bits down to 4, rate down to a quarter).
      const levels = Math.pow(2, 16 - this.crush * 12);
      const hold = 1 + Math.round(this.crush * 3);
      for (let i = 0; i < n; i++) {
        if (this.holdCount <= 0) {
          this.holdL = Math.round(l[i]! * levels) / levels;
          this.holdR = Math.round(r[i]! * levels) / levels;
          this.holdCount = hold;
        }
        this.holdCount--;
        l[i] = this.holdL;
        r[i] = this.holdR;
      }
    }
  }

  protected override resetEngine(): void {
    this.room.reset();
    this.echo.reset();
    this.punchEnv = 0;
  }
}

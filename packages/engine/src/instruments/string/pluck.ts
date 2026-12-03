import { Biquad } from '../../dsp/biquad';
import { AutoFilter } from '../../effects/filters';
import { Phaser } from '../../effects/modulation';
import type { ParamSpec, ProcessContext } from '../../types';
import { Random, fastTanh, midiToHz } from '../../util/math';
import { Glide, InsertFx, PolyInstrument, type PolyVoice, commonParams } from '../poly';
import { StringCore, type StringSettings } from './string-core';

/**
 * E11: plucked and modelled strings. Waveguide strings with pick position and hardness, damping, palm mute
 * (low velocity or CC 2), slides and hammer-ons in legato mode with fret noise, bridge buzz, sympathetic
 * strings and a body resonance per instrument (steel and nylon guitar, banjo, harp, koto).
 */
export const BODIES = ['Electric (none)', 'Steel Guitar', 'Nylon Guitar', 'Banjo', 'Harp', 'Koto'] as const;
/** [frequency, Q, gain] resonances of each body. */
const BODY_MODES: readonly (readonly [number, number, number][])[] = [
  [],
  [[98, 6, 0.9], [205, 4, 0.6], [410, 2.5, 0.35], [2400, 1.5, 0.2]],
  [[92, 5, 1], [190, 4, 0.6], [380, 2, 0.3], [1100, 1.5, 0.12]],
  [[340, 3, 0.8], [1400, 2.5, 0.7], [3600, 2, 0.6]],
  [[150, 2, 0.5], [480, 1.5, 0.4], [1500, 1.2, 0.2]],
  [[240, 3, 0.5], [880, 2, 0.45], [2600, 2, 0.35]],
];

export const PLUCK_PARAMS: ParamSpec[] = [
  { id: 'body', name: 'Body', min: 0, max: BODIES.length - 1, default: 1, curve: 'enum', options: BODIES },
  { id: 'bodyMix', name: 'Body Resonance', min: 0, max: 1, default: 0.6 },
  { id: 'sustain', name: 'Sustain', min: 0.2, max: 20, default: 4, unit: 's', curve: 'exp' },
  { id: 'damping', name: 'Damping', min: 0, max: 1, default: 0.35 },
  { id: 'hardness', name: 'Pick Hardness', min: 0, max: 1, default: 0.6 },
  { id: 'position', name: 'Pick Position', min: 0.03, max: 0.5, default: 0.15 },
  { id: 'release', name: 'Release', min: 0.02, max: 10, default: 0.15, unit: 's', curve: 'exp' },
  { id: 'buzz', name: 'Bridge Buzz', min: 0, max: 1, default: 0 },
  { id: 'sympathetic', name: 'Sympathetic Strings', min: 0, max: 1, default: 0.2 },
  { id: 'fretNoise', name: 'Fret Noise', min: 0, max: 1, default: 0.3 },
  { id: 'muteVelocity', name: 'Palm Mute Below Velocity', min: 0, max: 127, default: 0, curve: 'int' },
  { id: 'vibrato', name: 'Mod Wheel Vibrato', min: 0, max: 1, default: 0.3 },
  { id: 'spread', name: 'Stereo Spread', min: 0, max: 1, default: 0.4 },
  { id: 'tune', name: 'Tune', min: -100, max: 100, default: 0, unit: 'ct' },
  ...commonParams(16),
];

class PluckVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  private readonly string: StringCore;
  private readonly glide = new Glide();
  private pan = 0;
  private squeak = 0;
  private squeakLp = 0;
  private quiet = 0;

  constructor(private readonly synth: StringInstrument, index: number) {
    this.string = new StringCore(synth.sampleRate, new Random(0x5717 + index * 7919));
  }

  start(note: number, velocity: number, legato: boolean): void {
    const s = this.synth;
    const playing = this.active && !this.releasing;
    if (legato && playing) {
      // Slide with glide, otherwise a hammer-on or pull-off.
      this.glide.start(this.note, note, s.glideTime, s.sampleRate, 16);
      if (s.glideTime <= 0.0005) this.string.hammer(velocity);
      this.squeak = s.fretNoise * 0.05;
    } else {
      this.glide.start(-1, note, 0, s.sampleRate);
      const muted = (s.muteVelocity > 0 && velocity * 127 < s.muteVelocity) || s.palmMute;
      s.applyVoiceSettings(this, velocity);
      this.string.pluck(note, velocity, s.settings, muted);
      this.squeak = s.fretNoise * 0.02 * velocity;
    }
    this.note = note;
    this.releasing = false;
    this.active = true;
    this.quiet = 0;
    this.pan = Math.max(-1, Math.min(1, ((note - 55) / 30) * s.spread));
  }

  pluckWith(): StringCore {
    return this.string;
  }

  release(): void {
    this.releasing = true;
    this.string.release();
  }

  level(): number {
    return this.string.energy;
  }

  kill(): void {
    this.string.reset();
    this.active = false;
  }

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const s = this.synth;
    const gl = Math.sqrt(0.5 * (1 - this.pan));
    const gr = Math.sqrt(0.5 * (1 + this.pan));
    let peak = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) this.string.tune(this.glide.next() + s.bendSemis + s.tuneSemis + s.vibratoSemis);
      let y = s.output(this.string, this.string.next());
      if (this.squeak > 1e-5) {
        // Fret noise: a short, bright squeak of the finger on the winding.
        const e = (s.random.next() * 2 - 1) * this.squeak;
        this.squeakLp += (e - this.squeakLp) * 0.3;
        y += e - this.squeakLp;
        this.squeak *= 0.996;
      }
      mixL[offset + i] = mixL[offset + i]! + y * gl;
      mixR[offset + i] = mixR[offset + i]! + y * gr;
      const a = y < 0 ? -y : y;
      if (a > peak) peak = a;
    }
    if (peak < 2e-5 && this.string.energy < 2e-5) {
      if (++this.quiet > 8) {
        this.active = false;
        this.note = -1;
      }
    } else this.quiet = 0;
  }
}

/** Shared by the plucked-string instrument (E11) and the clav (E7). */
export abstract class StringInstrument extends PolyInstrument<PluckVoice> {
  readonly random = new Random(0x5717);
  readonly settings: StringSettings = { sustain: 4, damping: 0.35, hardness: 0.6, position: 0.15, release: 0.15, buzz: 0, impulse: false };
  tuneSemis = 0;
  vibratoSemis = 0;
  fretNoise = 0.3;
  muteVelocity = 0;
  palmMute = false;
  spread = 0.4;
  protected vibratoDepth = 0.3;
  private vibPhase = 0;

  constructor(params: ParamSpec[], sampleRate: number, voices: number) {
    super(params, sampleRate, (owner, index) => new PluckVoice(owner as StringInstrument, index), voices);
    this.tailSamples = Math.round(sampleRate * 0.5);
  }

  /** Per-note adjustments (e.g. the clav's damper) before the string is plucked. */
  applyVoiceSettings(_voice: PluckVoice, _velocity: number): void {}

  /** What the listener hears from a string: its output, or a pickup combination. */
  output(_string: StringCore, y: number): number {
    return y;
  }

  protected override onController(controller: number, value: number): void {
    if (controller === 2) this.palmMute = value >= 64;
  }

  protected vibratoTick(n: number): void {
    this.vibPhase += (5.5 * n) / this.sampleRate;
    if (this.vibPhase >= 1) this.vibPhase -= 1;
    this.vibratoSemis = Math.sin(2 * Math.PI * this.vibPhase) * this.modWheel * this.vibratoDepth * 0.4;
  }
}

export class PluckedString extends StringInstrument {
  readonly typeId = 'pluck';
  private body = 1;
  private bodyMix = 0.6;
  private readonly bodyFilters = [new Biquad(), new Biquad(), new Biquad(), new Biquad()];
  private readonly bodyGains = new Float64Array(4);
  private bodyCount = 0;
  private sympathetic = 0.2;
  /** Six sympathetic strings tuned E2 A2 D3 G3 B3 E4. */
  private readonly sympLines = [40, 45, 50, 55, 59, 64].map((n) => ({ buf: new Float64Array(2048), w: 0, len: Math.round(44100 / midiToHz(n)), lp: 0 }));

  constructor(sampleRate = 44100) {
    super(PLUCK_PARAMS, sampleRate, 16);
    for (const line of this.sympLines) line.len = Math.round(line.len * (sampleRate / 44100));
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    Object.assign(this.settings, { sustain: v('sustain'), damping: v('damping'), hardness: v('hardness'), position: v('position'), release: v('release'), buzz: v('buzz'), impulse: false });
    this.body = Math.round(v('body'));
    this.bodyMix = v('bodyMix');
    this.sympathetic = v('sympathetic');
    this.fretNoise = v('fretNoise');
    this.muteVelocity = v('muteVelocity');
    this.vibratoDepth = v('vibrato');
    this.spread = v('spread');
    this.tuneSemis = v('tune') / 100;
    const modes = BODY_MODES[this.body] ?? [];
    this.bodyCount = Math.min(4, modes.length);
    for (let k = 0; k < this.bodyCount; k++) {
      const [f, q, g] = modes[k]!;
      this.bodyFilters[k]!.set('bandpass', f, q, 0, this.sampleRate);
      this.bodyGains[k] = g;
    }
  }

  protected override post(l: Float64Array, r: Float64Array, n: number): void {
    this.vibratoTick(n);
    const filters = this.bodyFilters;
    const gains = this.bodyGains;
    const mix = this.bodyMix;
    const symp = this.sympathetic;
    for (let i = 0; i < n; i++) {
      let xl = l[i]!;
      let xr = r[i]!;
      if (this.bodyCount > 0 && mix > 0) {
        let bl = 0;
        let br = 0;
        for (let k = 0; k < this.bodyCount; k++) {
          bl += filters[k]!.tickL(xl) * gains[k]!;
          br += filters[k]!.tickR(xr) * gains[k]!;
        }
        xl += bl * mix * 2;
        xr += br * mix * 2;
      }
      if (symp > 0) {
        // Undamped open strings ring along quietly with what is played.
        const drive = (xl + xr) * 0.5 * symp * 0.04;
        let ring = 0;
        for (const line of this.sympLines) {
          const back = line.buf[(line.w - line.len + 2048) & 2047]!;
          line.lp += (back - line.lp) * 0.5;
          const val = drive + line.lp * 0.996;
          line.buf[line.w] = val;
          line.w = (line.w + 1) & 2047;
          ring += line.lp;
        }
        xl += ring * 0.5;
        xr += ring * 0.5;
      }
      l[i] = xl;
      r[i] = xr;
    }
  }

  protected override resetEngine(): void {
    for (const b of this.bodyFilters) b.reset();
    for (const line of this.sympLines) {
      line.buf.fill(0);
      line.lp = 0;
    }
  }
}

export const CLAV_PARAMS: ParamSpec[] = [
  { id: 'pickups', name: 'Pickups', min: 0, max: 3, default: 2, curve: 'enum', options: ['Bridge', 'Neck', 'Both', 'Both, Out of Phase'] },
  { id: 'damper', name: 'Damper', min: 0, max: 1, default: 0 },
  { id: 'brightness', name: 'Brightness', min: 0, max: 1, default: 0.7 },
  { id: 'sustain', name: 'Sustain', min: 0.3, max: 8, default: 2.5, unit: 's', curve: 'exp' },
  { id: 'keyClick', name: 'Key-Off Click', min: 0, max: 1, default: 0.5 },
  { id: 'wah', name: 'Auto-Wah', min: 0, max: 1, default: 0 },
  { id: 'wahSensitivity', name: 'Wah Sensitivity', min: 0, max: 1, default: 0.7 },
  { id: 'phaser', name: 'Phaser', min: 0, max: 1, default: 0 },
  { id: 'phaserRate', name: 'Phaser Rate', min: 0.05, max: 5, default: 0.6, unit: 'Hz', curve: 'exp' },
  { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0 },
  { id: 'spread', name: 'Stereo Spread', min: 0, max: 1, default: 0.3 },
  { id: 'tune', name: 'Tune', min: -100, max: 100, default: 0, unit: 'ct' },
  ...commonParams(16),
];

const BRIDGE = 0.045;
const NECK = 0.3;
/** One-pole coefficient of the neck pickup's aperture (about 850 Hz at 44.1 kHz). */
const NECK_APERTURE = 0.12;
const BRIDGE_NORM = 0.5 / Math.sin(Math.PI * BRIDGE);
const NECK_NORM = 0.5 / Math.sin(Math.PI * NECK);

/**
 * E7: clav. A string struck by a tangent (an impulse near the end of the string), read by two pickups whose
 * positions and phase shape the tone, a yarn damper slider, a key-off thump, and an auto-wah, phaser and
 * drive inside the instrument.
 */
export class Clav extends StringInstrument {
  readonly typeId = 'clav';
  private pickups = 2;
  private damper = 0;
  private keyClick = 0.5;
  private wahMix = 0;
  private phaserMix = 0;
  private drive = 0;
  private readonly wah: InsertFx;
  private readonly phaser: InsertFx;
  private readonly hp = new Biquad();
  private clickLeft = 0;

  constructor(sampleRate = 44100) {
    super(CLAV_PARAMS, sampleRate, 16);
    this.wah = new InsertFx(new AutoFilter(sampleRate));
    this.phaser = new InsertFx(new Phaser(sampleRate));
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    this.pickups = Math.round(v('pickups'));
    this.damper = v('damper');
    // The damper slider presses felt on the strings: shorter and darker.
    Object.assign(this.settings, {
      sustain: v('sustain') * (1 - this.damper * 0.85),
      damping: 0.15 + this.damper * 0.6,
      hardness: v('brightness'),
      position: 0.12,
      release: 0.03 + 0.02 * (1 - this.damper),
      buzz: 0,
      impulse: true,
    });
    this.keyClick = v('keyClick');
    this.wahMix = v('wah');
    const sens = v('wahSensitivity');
    this.wah.set({ type: 2, slope: 0, cutoff: 400, resonance: 4, envAmount: 0.4 + 0.6 * sens, envAttack: 5, envRelease: 120, lfoAmount: 0, mix: 1 });
    this.phaserMix = v('phaser');
    this.phaser.set({ rate: v('phaserRate'), depth: 0.8, feedback: 0.5, mix: 1, stages: 6 });
    this.drive = v('drive');
    this.spread = v('spread');
    this.tuneSemis = v('tune') / 100;
    this.hp.set('highpass', 60, 0.7, 0, this.sampleRate);
  }

  override output(string: StringCore, _y: number): number {
    // A pickup at position p hears harmonic k as sin(πkp). Two taps placed symmetrically around half a
    // period give exactly that, with the same phase for every position, so the pickups can be mixed and,
    // scaled to the same fundamental, cancel it when wired out of phase.
    const bridge = (string.tap(0.5 - BRIDGE / 2) - string.tap(0.5 + BRIDGE / 2)) * BRIDGE_NORM;
    const neckRaw = (string.tap(0.5 - NECK / 2) - string.tap(0.5 + NECK / 2)) * NECK_NORM;
    // The neck pickup is wide compared with the high harmonics' wavelengths: it averages them away.
    string.pickupLp += (neckRaw - string.pickupLp) * NECK_APERTURE;
    const neck = string.pickupLp;
    switch (this.pickups) {
      case 0: return bridge;
      case 1: return neck;
      case 2: return (bridge + neck) * 0.5;
      // Wired out of phase the coils' fundamentals cancel (before either tone network).
      default: return (bridge - neckRaw) * 1.5;
    }
  }

  override noteOff(note: number): void {
    super.noteOff(note);
    this.clickLeft = Math.round(this.sampleRate * 0.006);
  }

  protected override post(l: Float64Array, r: Float64Array, n: number, ctx: ProcessContext): void {
    this.vibratoTick(n);
    if (this.clickLeft > 0 && this.keyClick > 0) {
      // Key-off: the tangent leaves the string with a dull thump.
      for (let i = 0; i < n && this.clickLeft > 0; i++, this.clickLeft--) {
        const thump = (this.random.next() * 2 - 1) * 0.02 * this.keyClick;
        l[i] = l[i]! + thump;
        r[i] = r[i]! + thump;
      }
    }
    for (let i = 0; i < n; i++) {
      l[i] = this.hp.tickL(l[i]!);
      r[i] = this.hp.tickR(r[i]!);
    }
    if (this.wahMix > 0.001) this.wah.run(l, r, n, ctx, this.wahMix);
    if (this.drive > 0.001) {
      const pre = 1 + this.drive * 8;
      const post = 1 / (1 + this.drive * 2.5);
      for (let i = 0; i < n; i++) {
        l[i] = fastTanh(l[i]! * pre) * post;
        r[i] = fastTanh(r[i]! * pre) * post;
      }
    }
    if (this.phaserMix > 0.001) this.phaser.run(l, r, n, ctx, this.phaserMix);
  }

  protected override resetEngine(): void {
    this.wah.reset();
    this.phaser.reset();
    this.hp.reset();
    this.clickLeft = 0;
  }
}

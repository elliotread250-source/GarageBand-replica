import { Biquad } from '../../dsp/biquad';
import { Chorus, Phaser } from '../../effects/modulation';
import type { ParamSpec, ProcessContext } from '../../types';
import { Random, fastTanh, midiToHz } from '../../util/math';
import { Glide, InsertFx, PolyInstrument, type PolyVoice, commonParams } from '../poly';

/**
 * E6: electric piano. Two physical-style models. Tine: a struck cantilever (fundamental plus a short,
 * inharmonic "bell" mode) read by a magnetic pickup whose non-linearity turns harder playing into bark.
 * Reed: a struck steel reed with stronger odd harmonics and an electrostatic pickup, hollower and grittier.
 * Hammer and damper noises, pitch-dependent decay, then stereo tremolo or auto-pan, drive, phaser, chorus
 * and a three-band EQ inside the instrument.
 */
export const EPIANO_PARAMS: ParamSpec[] = [
  { id: 'model', name: 'Model', min: 0, max: 1, default: 0, curve: 'enum', options: ['Tine', 'Reed'] },
  { id: 'bell', name: 'Bell', min: 0, max: 1, default: 0.4 },
  { id: 'pickup', name: 'Pickup Position', min: 0, max: 1, default: 0.4 },
  { id: 'decay', name: 'Decay', min: 0.2, max: 3, default: 1, curve: 'exp' },
  { id: 'release', name: 'Release', min: 0.02, max: 2, default: 0.12, unit: 's', curve: 'exp' },
  { id: 'damper', name: 'Damper Noise', min: 0, max: 1, default: 0.3 },
  { id: 'hammer', name: 'Hammer Noise', min: 0, max: 1, default: 0.3 },
  { id: 'velocity', name: 'Velocity Sensitivity', min: 0, max: 1, default: 0.8 },
  { id: 'tremRate', name: 'Tremolo Rate', min: 0.3, max: 12, default: 4.5, unit: 'Hz', curve: 'exp' },
  { id: 'tremDepth', name: 'Tremolo Depth', min: 0, max: 1, default: 0 },
  { id: 'autopan', name: 'Stereo Tremolo', min: 0, max: 1, default: 1 },
  { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0 },
  { id: 'phaser', name: 'Phaser', min: 0, max: 1, default: 0 },
  { id: 'phaserRate', name: 'Phaser Rate', min: 0.05, max: 5, default: 0.5, unit: 'Hz', curve: 'exp' },
  { id: 'chorus', name: 'Chorus', min: 0, max: 1, default: 0 },
  { id: 'chorusRate', name: 'Chorus Rate', min: 0.05, max: 5, default: 0.6, unit: 'Hz', curve: 'exp' },
  { id: 'eqLow', name: 'Bass', min: -12, max: 12, default: 0, unit: 'dB' },
  { id: 'eqMid', name: 'Mids', min: -12, max: 12, default: 0, unit: 'dB' },
  { id: 'eqHigh', name: 'Treble', min: -12, max: 12, default: 0, unit: 'dB' },
  { id: 'tune', name: 'Tune', min: -100, max: 100, default: 0, unit: 'ct' },
  ...commonParams(32),
];

const MODES = 4;
/** Mode frequency ratios and relative levels. Tine: fundamental, two pickup-coloured harmonics, the bell. */
const TINE_RATIO = [1, 2, 3, 7.1];
const TINE_LEVEL = [1, 0.06, 0.02, 0];
const REED_RATIO = [1, 2, 3, 5];
const REED_LEVEL = [1, 0.18, 0.32, 0.12];

class EpVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  // Quadrature oscillators per mode (cos, sin), their rotation, and per-sample decay.
  private readonly c = new Float64Array(MODES);
  private readonly s = new Float64Array(MODES);
  private readonly decay = new Float64Array(MODES);
  private readonly ratio = new Float64Array(MODES);
  private amp = 0;
  private bark = 0;
  private damp = 1;
  private noise = 0;
  private noiseLeft = 0;
  private releaseNoise = 0;
  private hpState = 0;
  private hpPrev = 0;
  private lpState = 0;
  private readonly glide = new Glide();
  private silent = 0;

  constructor(private readonly ep: EPiano) {}

  start(note: number, velocity: number, legato: boolean): void {
    const e = this.ep;
    const sr = e.sampleRate;
    this.glide.start(legato || e.glideTime > 0 ? e.lastNote : -1, note, e.glideTime, sr, 16);
    this.note = note;
    this.releasing = false;
    this.active = true;
    this.silent = 0;
    if (legato) return;
    const vel = 1 - e.velSens + e.velSens * velocity;
    const reed = e.model === 1;
    const ratios = reed ? REED_RATIO : TINE_RATIO;
    const levels = reed ? REED_LEVEL : TINE_LEVEL;
    // Low notes ring for seconds, high ones for a fraction of that.
    const t = Math.min(14, Math.max(0.35, e.decayScale * (reed ? 4.5 : 6) * Math.pow(2, -(note - 40) / 22)));
    for (let k = 0; k < MODES; k++) {
      this.ratio[k] = ratios[k]!;
      let level = levels[k]!;
      let time = t / (1 + k * 1.5);
      if (!reed && k === MODES - 1) {
        // The bell: a short, inharmonic strike tone, stronger when played hard.
        level = e.bell * 0.45 * (0.3 + 0.7 * velocity);
        time = 0.08 + 0.25 * (1 - note / 127);
      }
      if (reed && k > 0) level *= 0.6 + 0.8 * velocity;
      this.c[k] = 0;
      this.s[k] = level;
      this.decay[k] = Math.exp(-6.9 / (time * sr));
    }
    this.amp = Math.pow(vel, 1.4) * 0.55;
    // Harder playing pushes the tine closer to the pickup: more bark.
    this.bark = e.pickup * (0.25 + 1.2 * velocity) * (reed ? 1.6 : 1);
    this.damp = 1;
    this.noise = e.hammer * 0.06 * velocity;
    this.noiseLeft = Math.round(0.004 * sr);
    this.releaseNoise = 0;
  }

  release(): void {
    this.releasing = true;
    const e = this.ep;
    this.damp = Math.exp(-6.9 / (e.releaseTime * e.sampleRate));
    this.releaseNoise = e.damperNoise * 0.03 * this.amp;
    this.noiseLeft = Math.round(0.012 * e.sampleRate);
  }

  level(): number {
    return Math.abs(this.s[0]!) + Math.abs(this.c[0]!);
  }

  kill(): void {
    this.c.fill(0);
    this.s.fill(0);
    this.active = false;
  }

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const e = this.ep;
    const sr = e.sampleRate;
    const rnd = e.random;
    let cw = 0;
    let sw = 0;
    const cws = e.cosScratch;
    const sws = e.sinScratch;
    let peakAbs = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) {
        const hz = midiToHz(this.glide.next() + e.bendSemis + e.tuneSemis);
        for (let k = 0; k < MODES; k++) {
          const w = (2 * Math.PI * Math.min(hz * this.ratio[k]!, sr * 0.45)) / sr;
          cws[k] = Math.cos(w);
          sws[k] = Math.sin(w);
        }
      }
      let x = 0;
      for (let k = 0; k < MODES; k++) {
        cw = cws[k]!;
        sw = sws[k]!;
        const d = this.decay[k]! * this.damp;
        const c = this.c[k]!;
        const s = this.s[k]!;
        this.c[k] = (c * cw - s * sw) * d;
        this.s[k] = (c * sw + s * cw) * d;
        x += this.s[k]!;
      }
      // Pickup: an asymmetric curve, so the stronger the swing the more second and third harmonic.
      let y = (x + this.bark * x * x - 0.25 * this.bark * x * x * x) * this.amp;
      if (this.noiseLeft > 0) {
        this.noiseLeft--;
        const burst = (rnd.next() * 2 - 1) * (this.releasing ? this.releaseNoise : this.noise);
        // A soft, thumpy noise: low-passed.
        this.lpState += (burst - this.lpState) * 0.15;
        y += this.lpState;
      }
      // Remove the pickup's DC.
      const hp = y - this.hpPrev + 0.995 * this.hpState;
      this.hpPrev = y;
      this.hpState = hp;
      mixL[offset + i] = mixL[offset + i]! + hp;
      mixR[offset + i] = mixR[offset + i]! + hp;
      const a = hp < 0 ? -hp : hp;
      if (a > peakAbs) peakAbs = a;
    }
    if (peakAbs < 1e-5 && this.level() < 1e-4) {
      if (++this.silent > 4) {
        this.active = false;
        this.note = -1;
      }
    } else this.silent = 0;
  }
}

export class EPiano extends PolyInstrument<EpVoice> {
  readonly typeId = 'epiano';
  readonly random = new Random(0x3e91);
  readonly cosScratch = new Float64Array(MODES);
  readonly sinScratch = new Float64Array(MODES);
  model = 0;
  bell = 0.4;
  pickup = 0.4;
  decayScale = 1;
  releaseTime = 0.12;
  damperNoise = 0.3;
  hammer = 0.3;
  velSens = 0.8;
  tuneSemis = 0;
  private tremPhase = 0;
  private tremRate = 4.5;
  private tremDepth = 0;
  private autopan = 1;
  private drive = 0;
  private phaserMix = 0;
  private chorusMix = 0;
  private readonly phaser: InsertFx;
  private readonly chorus: InsertFx;
  private readonly eq = [new Biquad(), new Biquad(), new Biquad()];
  private eqOn = false;
  /** Reed pianos have a band-pass voice: their pickup and amp. */
  private readonly reedTone = new Biquad();

  constructor(sampleRate = 44100) {
    super(EPIANO_PARAMS, sampleRate, (owner) => new EpVoice(owner as EPiano), 32);
    this.phaser = new InsertFx(new Phaser(sampleRate));
    this.chorus = new InsertFx(new Chorus(sampleRate));
    this.tailSamples = Math.round(sampleRate * 0.5);
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    this.model = Math.round(v('model'));
    this.bell = v('bell');
    this.pickup = v('pickup');
    this.decayScale = v('decay');
    this.releaseTime = v('release');
    this.damperNoise = v('damper');
    this.hammer = v('hammer');
    this.velSens = v('velocity');
    this.tuneSemis = v('tune') / 100;
    this.tremRate = v('tremRate');
    this.tremDepth = v('tremDepth');
    this.autopan = v('autopan');
    this.drive = v('drive');
    this.phaserMix = v('phaser');
    this.chorusMix = v('chorus');
    this.phaser.set({ rate: v('phaserRate'), depth: 0.8, feedback: 0.5, mix: 1, stages: 4 });
    this.chorus.set({ rate: v('chorusRate'), intensity: 0.6, mix: 1 });
    const sr = this.sampleRate;
    this.eq[0]!.set('lowshelf', 200, 0.7, v('eqLow'), sr);
    this.eq[1]!.set('peak', 1000, 0.8, v('eqMid'), sr);
    this.eq[2]!.set('highshelf', 4000, 0.7, v('eqHigh'), sr);
    this.eqOn = Math.abs(v('eqLow')) + Math.abs(v('eqMid')) + Math.abs(v('eqHigh')) > 0.01;
    this.reedTone.set('peak', 1100, 0.6, 4, sr);
  }

  protected override post(l: Float64Array, r: Float64Array, n: number, ctx: ProcessContext): void {
    if (this.model === 1) {
      for (let i = 0; i < n; i++) {
        l[i] = this.reedTone.tickL(l[i]!);
        r[i] = this.reedTone.tickR(r[i]!);
      }
    }
    if (this.drive > 0.001) {
      const pre = 1 + this.drive * 6;
      const post = 1 / (1 + this.drive * 2);
      for (let i = 0; i < n; i++) {
        l[i] = fastTanh(l[i]! * pre) * post;
        r[i] = fastTanh(r[i]! * pre) * post;
      }
    }
    if (this.tremDepth > 0.001) {
      const inc = this.tremRate / this.sampleRate;
      for (let i = 0; i < n; i++) {
        this.tremPhase += inc;
        if (this.tremPhase >= 1) this.tremPhase -= 1;
        const m = Math.sin(2 * Math.PI * this.tremPhase);
        // Stereo tremolo pans (the suitcase effect); mono tremolo moves both sides together.
        const gl = 1 - this.tremDepth * 0.5 * (1 + m);
        const gr = 1 - this.tremDepth * 0.5 * (1 + (this.autopan * -m + (1 - this.autopan) * m));
        l[i] = l[i]! * gl;
        r[i] = r[i]! * gr;
      }
    }
    if (this.phaserMix > 0.001) this.phaser.run(l, r, n, ctx, this.phaserMix);
    if (this.chorusMix > 0.001) this.chorus.run(l, r, n, ctx, this.chorusMix);
    if (this.eqOn) {
      for (const f of this.eq) {
        for (let i = 0; i < n; i++) {
          l[i] = f.tickL(l[i]!);
          r[i] = f.tickR(r[i]!);
        }
      }
    }
  }

  protected override resetEngine(): void {
    this.tremPhase = 0;
    this.phaser.reset();
    this.chorus.reset();
    for (const f of [...this.eq, this.reedTone]) f.reset();
  }
}

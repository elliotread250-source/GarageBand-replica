import { Biquad } from '../../dsp/biquad';
import { RotorCabinet, ScannerVibrato } from '../../effects/modulation';
import type { ParamSpec, ProcessContext } from '../../types';
import { Random, midiToHz } from '../../util/math';
import { InsertFx, PolyInstrument, type PolyVoice, commonParams } from '../poly';

/**
 * E5: organ. Tonewheel model: nine drawbars of near-sine tonewheels with the real foldback at both ends,
 * slight wheel detuning, crosstalk from neighbouring wheels, key click, single-trigger percussion,
 * scanner vibrato/chorus, tube drive and a rotary speaker. Transistor "combo" model: divide-down
 * square-ish voices with their own vibrato. Pipe model: ranks with a slower speech, chiff and wind.
 * An optional split gives a lower manual (its own drawbars) and bass pedals.
 */
export const FOOTAGES = ["16'", "5⅓'", "8'", "4'", "2⅔'", "2'", "1⅗'", "1⅓'", "1'"] as const;
/** Harmonic of each drawbar relative to the 8' fundamental. */
const HARMONIC = [0.5, 1.5, 1, 2, 3, 4, 5, 6, 8];
const DEFAULT_DRAWBARS = [8, 8, 8, 0, 0, 0, 0, 0, 0];

export const ORGAN_PARAMS: ParamSpec[] = [
  { id: 'model', name: 'Model', min: 0, max: 2, default: 0, curve: 'enum', options: ['Tonewheel', 'Transistor', 'Pipe'] },
  ...FOOTAGES.map((f, i) => ({ id: `drawbar${i + 1}`, name: `Drawbar ${f}`, min: 0, max: 8, default: DEFAULT_DRAWBARS[i]!, curve: 'linear' as const })),
  ...FOOTAGES.map((f, i) => ({ id: `lower${i + 1}`, name: `Lower ${f}`, min: 0, max: 8, default: i === 2 || i === 3 ? 8 : 0, curve: 'linear' as const })),
  { id: 'pedal16', name: "Pedal 16'", min: 0, max: 8, default: 6 },
  { id: 'pedal8', name: "Pedal 8'", min: 0, max: 8, default: 4 },
  { id: 'split', name: 'Lower Manual Split', min: 0, max: 96, default: 0, curve: 'int', automatable: false },
  { id: 'pedalSplit', name: 'Pedal Split', min: 0, max: 72, default: 0, curve: 'int', automatable: false },
  { id: 'percussion', name: 'Percussion', min: 0, max: 1, default: 0, curve: 'bool' },
  { id: 'percHarmonic', name: 'Percussion Harmonic', min: 0, max: 1, default: 1, curve: 'enum', options: ['Second', 'Third'] },
  { id: 'percSoft', name: 'Percussion Volume', min: 0, max: 1, default: 0, curve: 'enum', options: ['Normal', 'Soft'] },
  { id: 'percFast', name: 'Percussion Decay', min: 0, max: 1, default: 1, curve: 'enum', options: ['Slow', 'Fast'] },
  { id: 'click', name: 'Key Click', min: 0, max: 1, default: 0.4 },
  { id: 'leakage', name: 'Leakage', min: 0, max: 1, default: 0.3 },
  { id: 'vibratoOn', name: 'Vibrato/Chorus', min: 0, max: 1, default: 0, curve: 'bool' },
  { id: 'vibratoType', name: 'Vibrato Type', min: 0, max: 5, default: 5, curve: 'enum', options: ['V1', 'V2', 'V3', 'C1', 'C2', 'C3'] },
  { id: 'drive', name: 'Drive', min: 0, max: 1, default: 0.15 },
  { id: 'rotaryOn', name: 'Rotary Speaker', min: 0, max: 1, default: 1, curve: 'bool' },
  { id: 'rotarySpeed', name: 'Rotary Speed', min: 0, max: 2, default: 0, curve: 'enum', options: ['Slow', 'Brake', 'Fast'] },
  { id: 'rotaryAccel', name: 'Rotor Response', min: 0.1, max: 5, default: 1.2, unit: 's', curve: 'exp' },
  { id: 'micDistance', name: 'Mic Distance', min: 0, max: 1, default: 0.5 },
  { id: 'width', name: 'Stereo Width', min: 0, max: 1, default: 0.7 },
  { id: 'attack', name: 'Attack', min: 0.001, max: 0.5, default: 0.004, unit: 's', curve: 'exp' },
  { id: 'release', name: 'Release', min: 0.005, max: 2, default: 0.01, unit: 's', curve: 'exp' },
  { id: 'tremulant', name: 'Tremulant', min: 0, max: 1, default: 0 },
  { id: 'tune', name: 'Tune', min: -100, max: 100, default: 0, unit: 'ct' },
  ...commonParams(61),
];

const BARS = 9;
/** Tonewheel table: a sine with the wheels' small third harmonic. Combo: a soft square. Pipe: a principal. */
const TABLE = 2048;
function makeTable(fn: (x: number) => number): Float64Array {
  const t = new Float64Array(TABLE + 1);
  let max = 0;
  for (let i = 0; i <= TABLE; i++) {
    t[i] = fn((2 * Math.PI * i) / TABLE);
    max = Math.max(max, Math.abs(t[i]!));
  }
  for (let i = 0; i <= TABLE; i++) t[i] = t[i]! / max;
  return t;
}
const WHEEL = makeTable((x) => Math.sin(x) + 0.02 * Math.sin(3 * x));
const COMBO = makeTable((x) => Math.sin(x) + 0.3 * Math.sin(3 * x) + 0.15 * Math.sin(5 * x) + 0.07 * Math.sin(7 * x) + 0.12 * Math.sin(2 * x));
const PIPE = makeTable((x) => Math.sin(x) + 0.28 * Math.sin(2 * x) + 0.1 * Math.sin(3 * x) + 0.04 * Math.sin(4 * x));
const TABLES = [WHEEL, COMBO, PIPE];

/** Tonewheels run from C at about 32.7 Hz (wheel 1) to F#8; their gearing leaves each a few cents off. */
const WHEEL_DETUNE = (() => {
  const r = new Random(0x70e1);
  return Float64Array.from({ length: 128 }, () => 1 + (r.next() - 0.5) * 0.0016);
})();

function lookup(table: Float64Array, phase: number): number {
  const p = phase * TABLE;
  const i = p | 0;
  return table[i]! + (table[i + 1]! - table[i]!) * (p - i);
}

class OrganVoice implements PolyVoice {
  active = false;
  note = -1;
  releasing = false;
  age = 0;
  private readonly phase = new Float64Array(BARS + 2);
  private readonly inc = new Float64Array(BARS + 2);
  private readonly gain = new Float64Array(BARS + 2);
  private env = 0;
  private envTarget = 0;
  private perc = 0;
  private percDecay = 1;
  private percInc = 0;
  private percPhase = 0;
  private click = 0;
  private clickLeft = 0;
  private chiff = 0;
  private lp = 0;
  private manual = 0; // 0 upper, 1 lower, 2 pedal

  constructor(private readonly organ: Organ) {}

  start(note: number, velocity: number, legato: boolean): void {
    const o = this.organ;
    this.note = note;
    this.releasing = false;
    this.manual = o.pedalSplit > 0 && note < o.pedalSplit ? 2 : o.split > 0 && note < o.split ? 1 : 0;
    this.setPitch();
    if (!this.active) this.phase.fill(0);
    this.active = true;
    this.envTarget = 1;
    if (!legato) {
      // Key contacts close with a click; a pipe "speaks" with a chiff.
      this.click = o.click * (0.5 + 0.5 * velocity) * (o.model === 2 ? 0 : 1);
      this.clickLeft = Math.round(o.sampleRate * 0.004);
      this.chiff = o.model === 2 ? 0.08 : 0;
    }
    // Percussion only on the upper manual and only when no other key was held (single trigger).
    if (this.manual === 0 && o.percussionOn && o.singleTrigger) {
      this.perc = o.percLevel;
      this.percDecay = Math.exp(-6.9 / ((o.percFast ? 0.25 : 1.0) * o.sampleRate));
      this.percPhase = 0;
    } else if (!legato) this.perc = 0;
  }

  setPitch(): void {
    const o = this.organ;
    const sr = o.sampleRate;
    const base = midiToHz(this.note + o.tuneSemis + o.bendSemis);
    const bars = this.manual === 1 ? o.lower : o.upper;
    for (let k = 0; k < BARS; k++) {
      let h = HARMONIC[k]!;
      // Foldback: the lowest octave of the 16' and the top of the high bars wrap back by an octave.
      if (o.model === 0) {
        if (this.note + 12 * Math.log2(h) < 24) h *= 2;
        while (base * h > 6000) h /= 2;
      }
      const wheel = Math.max(0, Math.min(127, Math.round(this.note + 12 * Math.log2(h))));
      this.inc[k] = (base * h * (o.model === 0 ? WHEEL_DETUNE[wheel]! : 1)) / sr;
      this.gain[k] = this.manual === 2 ? 0 : bars[k]!;
    }
    if (this.manual === 2) {
      this.inc[0] = (base * 0.5) / sr;
      this.gain[0] = o.pedal16;
      this.inc[2] = base / sr;
      this.gain[2] = o.pedal8;
    }
    // Leakage: a little of the wheels an octave and a twelfth above, always there on a real console.
    this.inc[BARS] = (base * 2.003) / sr;
    this.gain[BARS] = o.leakage * 0.012;
    this.inc[BARS + 1] = (base * 3.01) / sr;
    this.gain[BARS + 1] = o.leakage * 0.008;
    this.percInc = (base * (o.percThird ? 3 : 2)) / sr;
  }

  release(): void {
    this.releasing = true;
    this.envTarget = 0;
    const o = this.organ;
    if (o.model !== 2) {
      this.click = o.click * 0.35;
      this.clickLeft = Math.round(o.sampleRate * 0.003);
    }
  }

  level(): number {
    return this.env;
  }

  kill(): void {
    this.env = 0;
    this.active = false;
  }

  render(mixL: Float64Array, mixR: Float64Array, offset: number, n: number): void {
    const o = this.organ;
    const table = TABLES[o.model]!;
    const atk = o.attackCoef;
    const rel = o.releaseCoef;
    const rnd = o.random;
    const trem = o.tremValue;
    if (o.pitchDirty) this.setPitch();
    for (let i = 0; i < n; i++) {
      this.env += (this.envTarget - this.env) * (this.envTarget > this.env ? atk : rel);
      let y = 0;
      for (let k = 0; k < BARS + 2; k++) {
        const g = this.gain[k]!;
        let ph = this.phase[k]! + this.inc[k]! * (1 + trem);
        if (ph >= 1) ph -= 1;
        this.phase[k] = ph;
        if (g > 0) y += g * lookup(table, ph);
      }
      y *= 0.06 * this.env;
      if (this.perc > 1e-4) {
        let pp = this.percPhase + this.percInc;
        if (pp >= 1) pp -= 1;
        this.percPhase = pp;
        y += this.perc * lookup(WHEEL, pp) * 0.5;
        this.perc *= this.percDecay;
      }
      if (this.clickLeft > 0) {
        this.clickLeft--;
        const burst = (rnd.next() * 2 - 1) * this.click * 0.2;
        this.lp += (burst - this.lp) * 0.5;
        y += burst - this.lp;
      }
      if (this.chiff > 1e-4) {
        y += (rnd.next() * 2 - 1) * this.chiff * this.env;
        this.chiff *= 0.9985;
      }
      mixL[offset + i] = mixL[offset + i]! + y;
      mixR[offset + i] = mixR[offset + i]! + y;
    }
    if (this.releasing && this.env < 1e-4 && this.clickLeft <= 0) {
      this.active = false;
      this.note = -1;
    }
  }
}

export class Organ extends PolyInstrument<OrganVoice> {
  readonly typeId = 'organ';
  readonly random = new Random(0x0e6a);
  model = 0;
  readonly upper = new Float64Array(BARS);
  readonly lower = new Float64Array(BARS);
  pedal16 = 0;
  pedal8 = 0;
  split = 0;
  pedalSplit = 0;
  percussionOn = false;
  percThird = true;
  percFast = true;
  percLevel = 0.5;
  singleTrigger = true;
  click = 0.4;
  leakage = 0.3;
  attackCoef = 0.01;
  releaseCoef = 0.01;
  tuneSemis = 0;
  pitchDirty = false;
  tremValue = 0;
  private tremPhase = 0;
  private tremulant = 0;
  private lastBend = 0;
  private drive = 0;
  private readonly driveTone = new Biquad();
  private vibratoOn = false;
  private rotaryOn = true;
  private rotarySpeed = 0;
  private fastByWheel = false;
  private readonly scanner: InsertFx;
  private readonly rotor: InsertFx;
  private readonly dcBlock = new Biquad();

  constructor(sampleRate = 44100) {
    super(ORGAN_PARAMS, sampleRate, (owner) => new OrganVoice(owner as Organ), 61);
    this.scanner = new InsertFx(new ScannerVibrato(sampleRate));
    this.rotor = new InsertFx(new RotorCabinet(sampleRate));
    this.tailSamples = Math.round(sampleRate * 1.5);
  }

  override noteOn(note: number, velocity: number): void {
    // Single trigger: the percussion only fires when every key was up.
    this.singleTrigger = this.allocator.activeCount() === 0 || this.voices.every((v) => !v.active || v.releasing);
    super.noteOn(note, velocity);
  }

  protected override onController(controller: number, value: number): void {
    // The mod wheel (or a half-moon switch on CC 1 handled in the base) is read in post(); CC 64 stays sustain.
    void controller;
    void value;
  }

  protected update(): void {
    const v = (id: string) => this.value(id);
    this.model = Math.round(v('model'));
    for (let k = 0; k < BARS; k++) {
      // Drawbar steps are about 3 dB apart: 8 = full, 0 = off.
      const up = v(`drawbar${k + 1}`);
      const lo = v(`lower${k + 1}`);
      this.upper[k] = up <= 0 ? 0 : Math.pow(10, (-3 * (8 - up)) / 20);
      this.lower[k] = lo <= 0 ? 0 : Math.pow(10, (-3 * (8 - lo)) / 20);
    }
    this.percussionOn = v('percussion') >= 0.5 && this.model === 0;
    // The percussion takes the 1' drawbar's place on a tonewheel console.
    if (this.percussionOn) this.upper[8] = 0;
    this.percThird = v('percHarmonic') >= 0.5;
    this.percFast = v('percFast') >= 0.5;
    this.percLevel = v('percSoft') >= 0.5 ? 0.35 : 0.7;
    const bar = (x: number) => (x <= 0 ? 0 : Math.pow(10, (-3 * (8 - x)) / 20));
    this.pedal16 = bar(v('pedal16'));
    this.pedal8 = bar(v('pedal8'));
    this.split = Math.round(v('split'));
    this.pedalSplit = Math.round(v('pedalSplit'));
    this.click = this.model === 2 ? 0 : v('click');
    this.leakage = this.model === 0 ? v('leakage') : 0;
    const sr = this.sampleRate;
    this.attackCoef = 1 - Math.exp(-1 / (Math.max(0.001, v('attack') * (this.model === 2 ? 8 : 1)) * sr * 0.25));
    this.releaseCoef = 1 - Math.exp(-1 / (Math.max(0.005, v('release') * (this.model === 2 ? 6 : 1)) * sr * 0.25));
    this.tuneSemis = v('tune') / 100;
    this.drive = v('drive');
    this.driveTone.set('lowpass', 7000 - this.drive * 3000, 0.7, 0, sr);
    this.vibratoOn = v('vibratoOn') >= 0.5;
    this.scanner.set({ type: Math.round(v('vibratoType')), rate: 6.9, depth: 1 });
    this.rotaryOn = v('rotaryOn') >= 0.5;
    this.rotarySpeed = Math.round(v('rotarySpeed'));
    this.rotor.set({ accel: v('rotaryAccel'), distance: v('micDistance'), angle: v('width'), drive: 0, balance: 0.5 });
    this.tremulant = v('tremulant');
    this.dcBlock.set('highpass', 20, 0.7, 0, sr);
    this.pitchDirty = true;
  }

  protected override post(l: Float64Array, r: Float64Array, n: number, ctx: ProcessContext): void {
    this.pitchDirty = this.bendSemis !== this.lastBend;
    this.lastBend = this.bendSemis;
    // Tremulant (pipe and theatre organs) or the transistor organ's own vibrato: a pitch wobble.
    const vib = this.model === 1 ? (this.vibratoOn ? 0.004 : 0) : this.tremulant * 0.006;
    this.tremPhase += (6.2 * n) / this.sampleRate;
    if (this.tremPhase >= 1) this.tremPhase -= 1;
    this.tremValue = vib * Math.sin(2 * Math.PI * this.tremPhase);
    if (this.model === 0 && this.vibratoOn) this.scanner.run(l, r, n, ctx);
    if (this.drive > 0.001) {
      // Tube pre-amp: asymmetric, so it thickens before it distorts.
      const pre = 1 + this.drive * 9;
      const post = 1 / (1 + this.drive * 3);
      for (let i = 0; i < n; i++) {
        const xl = l[i]! * pre;
        const xr = r[i]! * pre;
        l[i] = this.driveTone.tickL(Math.tanh(xl + 0.15 * xl * xl)) * post;
        r[i] = this.driveTone.tickR(Math.tanh(xr + 0.15 * xr * xr)) * post;
        l[i] = this.dcBlock.tickL(l[i]!);
        r[i] = this.dcBlock.tickR(r[i]!);
      }
    }
    if (this.rotaryOn) {
      // The mod wheel flips Slow and Fast, as the half-moon switch would.
      const wheelFast = this.modWheel >= 0.5;
      if (wheelFast !== this.fastByWheel) this.fastByWheel = wheelFast;
      const speed = this.fastByWheel ? (this.rotarySpeed === 2 ? 0 : 2) : this.rotarySpeed;
      this.rotor.setOne('speed', speed);
      this.rotor.run(l, r, n, ctx);
    }
  }

  protected override resetEngine(): void {
    this.scanner.reset();
    this.rotor.reset();
    this.driveTone.reset();
    this.dcBlock.reset();
    this.tremPhase = 0;
    this.fastByWheel = false;
  }
}

import { Biquad } from '../dsp/biquad';
import { type Effect, ParamStore, type ParamSpec, type ParamValues, type ProcessContext, paramIndex, setState } from '../types';
import type { EffectInfo } from './catalog';

/** One pedal control: a 0..1 knob mapped onto a parameter of the pedal's engine. */
interface Control {
  name: string;
  param: string;
  min: number;
  max: number;
  /** 'switch' shows as a toggle; 'enum' steps through min..max. */
  kind?: 'knob' | 'switch' | 'enum';
  /** Names of a switch's or enum's positions (otherwise taken from the engine's own parameter). */
  labels?: readonly string[];
  exp?: boolean;
  default?: number;
}
export interface PedalDef {
  name: string;
  category: 'Distortion' | 'Pitch' | 'Modulation' | 'Delay & Reverb' | 'Filter' | 'Dynamics' | 'Utility';
  /** Effect type the pedal runs on ('' for Splitter and Mixer). */
  engine: string;
  fixed?: ParamValues;
  controls: Control[];
  colour: string;
}
const k = (name: string, param: string, min: number, max: number, def = 0.5, exp = false): Control => ({ name, param, min, max, default: def, exp });
const sw = (name: string, param: string, min = 0, max = 1, def = 0): Control => ({ name, param, min, max, kind: 'switch', default: def });
const en = (name: string, param: string, min: number, max: number, def = 0, labels?: readonly string[]): Control => ({ name, param, min, max, kind: 'enum', default: def, ...(labels ? { labels } : {}) });

/** 36 original pedals (spec 17.3). */
export const PEDALS: readonly PedalDef[] = [
  { name: 'Sugar Fuzz', category: 'Distortion', engine: 'distortion-2', fixed: { type: 0 }, controls: [k('Drive', 'drive', 0, 1, 0.7), k('Level', 'postGain', -30, 6, 0.6)], colour: '#d65f9b' },
  { name: 'Twin Dragon', category: 'Distortion', engine: 'overdrive', controls: [k('Drive', 'drive', 0, 40, 0.5), k('Tone', 'tone', 500, 12000, 0.5, true), k('Level', 'level', -30, 6, 0.6)], colour: '#2f7a4e' },
  { name: 'Fuzz Engine', category: 'Distortion', engine: 'distortion', controls: [k('Fuzz', 'drive', 10, 50, 0.6), k('Tone', 'tone', 500, 12000, 0.5, true), k('Level', 'level', -40, 6, 0.5)], colour: '#c43c2a' },
  { name: 'Grinder', category: 'Distortion', engine: 'distortion-2', fixed: { type: 2 }, controls: [k('Grind', 'drive', 0, 1, 0.6), k('Filter', 'tone', 500, 12000, 0.5, true), k('Level', 'postGain', -30, 6, 0.5)], colour: '#555a60' },
  { name: 'Smiley Fuzz', category: 'Distortion', engine: 'distortion-2', fixed: { type: 0, tone: 2500 }, controls: [k('Fuzz', 'drive', 0, 1, 0.8), k('Volume', 'postGain', -30, 6, 0.55)], colour: '#d8d2c0' },
  { name: 'High Drive', category: 'Distortion', engine: 'overdrive', fixed: { tone: 7000 }, controls: [k('Level', 'drive', 0, 30, 0.4), sw('Treble/Full', 'tone', 4000, 10000)], colour: '#f0c04a' },
  { name: 'Monster Fuzz', category: 'Distortion', engine: 'distortion-2', fixed: { type: 1 }, controls: [k('Roar', 'drive', 0, 1, 0.7), k('Growl', 'preGain', -12, 24, 0.5), k('Tone', 'tone', 500, 12000, 0.4, true), k('Level', 'postGain', -30, 6, 0.5)], colour: '#6a3d8f' },
  { name: 'Octa-Fuzz', category: 'Distortion', engine: 'distortion-2', fixed: { type: 1, preGain: 12 }, controls: [k('Fuzz', 'drive', 0, 1, 0.7), k('Tone', 'tone', 500, 12000, 0.6, true), k('Level', 'postGain', -30, 6, 0.5)], colour: '#2b4a8f' },
  { name: 'Rock! Distortion', category: 'Distortion', engine: 'distortion', controls: [k('Crunch', 'drive', 6, 40, 0.5), k('Tone', 'tone', 800, 10000, 0.5, true), k('Level', 'level', -40, 6, 0.55)], colour: '#e87a1f' },
  { name: 'Vintage Drive', category: 'Distortion', engine: 'overdrive', controls: [k('Drive', 'drive', 0, 36, 0.4), k('Tone', 'tone', 600, 9000, 0.5, true), k('Level', 'level', -24, 6, 0.6)], colour: '#3f8f6a' },
  { name: 'Tube Burner', category: 'Distortion', engine: 'clip-distortion', controls: [k('Drive', 'drive', 0, 40, 0.5), k('Bias', 'symmetry', 0, 1, 0.3), k('Tone', 'tone', -18, 18, 0.5), k('Filter', 'clipFilter', 1000, 20000, 0.6, true), k('Output', 'output', -30, 6, 0.6)], colour: '#7a5b3a' },
  { name: 'Clean Boost', category: 'Distortion', engine: 'gain', controls: [k('Boost', 'gain', 0, 24, 0.3)], colour: '#e5e5e5' },
  { name: 'Whammer', category: 'Pitch', engine: 'pitch-shifter', fixed: { mode: 0 }, controls: [k('Pedal', 'semitones', -12, 12, 0.5), k('Detune', 'cents', -50, 50, 0.5), k('Mix', 'mix', 0, 1, 1)], colour: '#c72a2a' },
  { name: 'Doctor Octave', category: 'Pitch', engine: 'sub-bass', fixed: { centre: 150 }, controls: [en('Octaves', 'ratio', 1, 2, 0, ['One', 'Two']), k('Octave Level', 'mix', 0, 1, 0.6), k('Tone', 'bandwidth', 0.3, 3, 0.4)], colour: '#3a7fbf' },
  { name: 'Heaven Chorus', category: 'Modulation', engine: 'chorus', controls: [k('Rate', 'rate', 0.05, 5, 0.3, true), k('Depth', 'intensity', 0, 1, 0.6), k('Mix', 'mix', 0, 1, 0.6)], colour: '#7fc3e8' },
  { name: 'Retro Chorus', category: 'Modulation', engine: 'chorus', fixed: { mix: 0.5 }, controls: [k('Rate', 'rate', 0.05, 5, 0.4, true), k('Depth', 'intensity', 0, 1, 0.5)], colour: '#4f9fb8' },
  { name: 'Flange Works', category: 'Modulation', engine: 'flanger', controls: [k('Rate', 'rate', 0.02, 5, 0.3, true), k('Depth', 'intensity', 0, 1, 0.6), k('Feedback', 'feedback', -0.9, 0.9, 0.7), k('Mix', 'mix', 0, 1, 0.5)], colour: '#9b8fd6' },
  { name: 'Robo Flanger', category: 'Modulation', engine: 'flanger', fixed: { feedback: 0.85 }, controls: [k('Rate', 'rate', 0.02, 5, 0.2, true), k('Depth', 'intensity', 0, 1, 0.8)], colour: '#808b96' },
  { name: 'Phase Trip', category: 'Modulation', engine: 'phaser', controls: [k('Rate', 'rate', 0.02, 8, 0.3, true), k('Depth', 'depth', 0, 1, 0.8), k('Feedback', 'feedback', -0.9, 0.9, 0.6), sw('Sync', 'sync')], colour: '#e0802f' },
  { name: 'Phase II', category: 'Modulation', engine: 'phaser', fixed: { stages: 12 }, controls: [k('Rate', 'rate', 0.02, 8, 0.25, true), k('Colour', 'feedback', -0.9, 0.9, 0.6), sw('Sync', 'sync')], colour: '#4a8a5f' },
  { name: 'Roto Phase', category: 'Modulation', engine: 'phaser', fixed: { stages: 4 }, controls: [k('Rate', 'rate', 0.02, 8, 0.4, true), k('Intensity', 'depth', 0, 1, 0.7)], colour: '#b3a14a' },
  { name: 'Spin Cabinet', category: 'Modulation', engine: 'rotor', controls: [en('Speed', 'speed', 0, 2, 0), k('Response', 'accel', 0.1, 5, 0.3, true), k('Drive', 'drive', 0, 1, 0.1)], colour: '#6b4a33' },
  { name: 'Total Trem', category: 'Modulation', engine: 'tremolo', controls: [k('Rate', 'rate', 0.1, 20, 0.4, true), k('Depth', 'depth', 0, 1, 0.6), en('Wave', 'shape', 0, 4, 0), k('Smooth', 'smoothing', 0, 1, 0.3), sw('Sync', 'sync')], colour: '#2d6a8f' },
  { name: 'Trem-o-Tone', category: 'Modulation', engine: 'tremolo', controls: [k('Rate', 'rate', 0.1, 15, 0.4, true), k('Depth', 'depth', 0, 1, 0.5)], colour: '#3c3c3c' },
  { name: 'The Vibe', category: 'Modulation', engine: 'scanner-vibrato', controls: [k('Rate', 'rate', 4, 9, 0.5), k('Depth', 'depth', 0, 1, 0.8), en('Type', 'type', 0, 5, 1)], colour: '#8a5a9a' },
  { name: 'Saucer Ringer', category: 'Modulation', engine: 'ringshifter', fixed: { mode: 0 }, controls: [k('Freq', 'freq', 20, 2000, 0.3, true), k('LFO', 'lfoAmount', 0, 1, 0), k('Mix', 'mix', 0, 1, 0.5)], colour: '#5fbf9f' },
  { name: 'Blue Echo', category: 'Delay & Reverb', engine: 'echo', controls: [k('Time', 'time', 20, 1500, 0.3, true), k('Repeats', 'feedback', 0, 0.9, 0.4), k('Mix', 'mix', 0, 1, 0.3), k('Tone', 'color', -1, 1, 0.4), sw('Sync', 'sync')], colour: '#2f5aa8' },
  { name: 'True Tape Delay', category: 'Delay & Reverb', engine: 'tape-delay', controls: [k('Time', 'time', 20, 1500, 0.3, true), k('Feedback', 'feedback', 0, 1, 0.4), k('Flutter', 'flutter', 0, 1, 0.3), k('Dirt', 'saturation', 0, 1, 0.3), k('Mix', 'mix', 0, 1, 0.3), sw('Sync', 'sync')], colour: '#9a7a4a' },
  { name: 'Tie-Dye Delay', category: 'Delay & Reverb', engine: 'mod-delay', fixed: { delay: 40 }, controls: [k('Feedback', 'feedback', -0.9, 0.9, 0.7), k('Mod', 'depth', 0, 1, 0.5), k('Rate', 'rate', 0.02, 5, 0.3, true), k('Mix', 'mix', 0, 1, 0.4)], colour: '#d63f9f' },
  { name: 'Spring Box', category: 'Delay & Reverb', engine: 'reverb', fixed: { size: 0.25, damping: 0.25, mod: 0.6, lowCut: 250 }, controls: [k('Time', 'decay', 0.5, 4, 0.4, true), k('Tone', 'highCut', 1500, 12000, 0.5, true), k('Mix', 'mix', 0, 1, 0.3)], colour: '#4a4a4a' },
  { name: 'Hi-Fi Delay', category: 'Delay & Reverb', engine: 'echo', fixed: { color: 0 }, controls: [k('Time', 'time', 20, 1500, 0.3, true), k('Feedback', 'feedback', 0, 0.9, 0.35), k('Mix', 'mix', 0, 1, 0.3), sw('Ping-Pong', 'pingPong'), sw('Sync', 'sync')], colour: '#d0d0d0' },
  { name: 'Auto-Funk', category: 'Filter', engine: 'auto-filter', fixed: { type: 2, envAmount: 0.8 }, controls: [k('Sensitivity', 'envAmount', 0, 1, 0.8), k('Cutoff', 'cutoff', 100, 3000, 0.3, true), k('Q', 'resonance', 0.5, 10, 0.4, true), en('BP/LP', 'type', 0, 2, 2)], colour: '#9fd63f' },
  { name: 'Classic Wah', category: 'Filter', engine: 'fuzz-wah', fixed: { mode: 0 }, controls: [k('Pedal', 'pedal', 0, 1, 0.5)], colour: '#202020' },
  { name: 'Modern Wah', category: 'Filter', engine: 'fuzz-wah', controls: [k('Pedal', 'pedal', 0, 1, 0.5), en('Mode', 'mode', 0, 3, 1), k('Auto', 'autoDepth', 0, 1, 0)], colour: '#3f3f8f' },
  { name: 'Graphic EQ', category: 'Filter', engine: 'graphic-eq', controls: [k('100', 'b125', -12, 12, 0.5), k('200', 'b250', -12, 12, 0.5), k('400', 'b500', -12, 12, 0.5), k('800', 'b1000', -12, 12, 0.5), k('1.6k', 'b2000', -12, 12, 0.5), k('3.2k', 'b4000', -12, 12, 0.5), k('6.4k', 'b8000', -12, 12, 0.5), k('Level', 'output', -12, 12, 0.5)], colour: '#c0c0c0' },
  { name: 'Squash Compressor', category: 'Dynamics', engine: 'compressor', fixed: { ratio: 6, knee: 3, autoGain: 1 }, controls: [k('Sustain', 'threshold', 0, -45, 0.5), k('Level', 'makeup', 0, 15, 0.3), sw('Attack', 'attack', 2, 25)], colour: '#3fa0c0' },
  { name: 'Gate Keeper', category: 'Dynamics', engine: 'noise-gate', controls: [k('Threshold', 'threshold', -90, -20, 0.5), k('Release', 'release', 10, 500, 0.3, true)], colour: '#303a30' },
  { name: 'Splitter', category: 'Utility', engine: '', controls: [en('Split', 'mode', 0, 1, 0, ['Level', 'Frequency']), k('Crossover', 'crossover', 100, 5000, 0.4, true)], colour: '#777777' },
  { name: 'Mixer', category: 'Utility', engine: '', controls: [k('A Level', 'a', 0, 1, 0.8), k('B Level', 'b', 0, 1, 0.8), k('A/B Pan', 'pan', -1, 1, 0.5), sw('Invert B', 'invert')], colour: '#777777' },
];

export const MAX_PEDALS = 20;
export const PEDAL_KNOBS = 8;
export const MACROS = 8;
const FIELDS = 3 + PEDAL_KNOBS; // type, on, bus, knob0..7
/** Index of the first macro parameter. */
const MACRO_BASE = MAX_PEDALS * FIELDS;
const MACRO_FIELDS = 4; // slot (0 none, 1..20), knob, cc (0 off), value

/** Pedals with a treadle (mouse wheel and expression pedal). */
export const TREADLE_PEDALS = new Set(['Whammer', 'Classic Wah', 'Modern Wah']);

function buildParams(): ParamSpec[] {
  const out: ParamSpec[] = [];
  for (let s = 0; s < MAX_PEDALS; s++) {
    out.push({ id: `s${s}type`, name: `Slot ${s + 1} Pedal`, min: 0, max: PEDALS.length, default: 0, curve: 'enum', options: ['None', ...PEDALS.map((p) => p.name)], automatable: false });
    out.push({ id: `s${s}on`, name: `Slot ${s + 1} On`, min: 0, max: 1, default: 1, curve: 'bool' });
    out.push({ id: `s${s}bus`, name: `Slot ${s + 1} Bus`, min: 0, max: 1, default: 0, curve: 'enum', options: ['A', 'B'], automatable: false });
    for (let j = 0; j < PEDAL_KNOBS; j++) out.push({ id: `s${s}k${j}`, name: `Slot ${s + 1} Control ${j + 1}`, min: 0, max: 1, default: 0.5 });
  }
  for (let m = 0; m < MACROS; m++) {
    out.push({ id: `m${m}slot`, name: `Macro ${m + 1} Pedal`, min: 0, max: MAX_PEDALS, default: 0, curve: 'int', automatable: false });
    out.push({ id: `m${m}knob`, name: `Macro ${m + 1} Control`, min: 0, max: PEDAL_KNOBS - 1, default: 0, curve: 'int', automatable: false });
    // Macro 1 listens to the expression pedal (CC 11) by default, the others to CC 21..27.
    out.push({ id: `m${m}cc`, name: `Macro ${m + 1} MIDI Controller`, min: 0, max: 127, default: m === 0 ? 11 : 20 + m, curve: 'int', automatable: false });
    out.push({ id: `m${m}value`, name: `Macro ${m + 1}`, min: 0, max: 1, default: 0.5 });
  }
  return out;
}

const map = (c: Control, x: number) => {
  if (c.kind === 'switch') return x >= 0.5 ? c.max : c.min;
  if (c.kind === 'enum') return Math.round(c.min + (c.max - c.min) * x);
  return c.exp && c.min > 0 ? c.min * Math.pow(c.max / c.min, x) : c.min + (c.max - c.min) * x;
};

interface Slot {
  type: number;
  effect: Effect | null;
  /** Engine parameter index for each control. */
  index: Int16Array;
  /** Knob values last applied (NaN = not yet). */
  applied: Float64Array;
}

/** Pedalboard: up to 20 pedals in a row; a Splitter starts a parallel Bus B and a Mixer ends it. */
export class Pedalboard extends ParamStore implements Effect {
  readonly typeId = 'pedalboard';
  private readonly slots: Slot[] = Array.from({ length: MAX_PEDALS }, () => ({ type: 0, effect: null, index: new Int16Array(PEDAL_KNOBS), applied: new Float64Array(PEDAL_KNOBS) }));
  private readonly bL = new Float32Array(128);
  private readonly bR = new Float32Array(128);
  private readonly xLow = [new Biquad(), new Biquad()];
  private readonly xHigh = [new Biquad(), new Biquad()];
  /** Knob values after macros, per slot and control. */
  private readonly knobs = new Float64Array(MAX_PEDALS * PEDAL_KNOBS);
  private structureDirty = true;
  private create: ((typeId: string, sr: number) => Effect | null) | null = null;
  constructor(private readonly sampleRate = 44100) {
    super(buildParams());
  }
  /** The registry injects its factory so pedals can use every effect. */
  useFactory(create: (typeId: string, sr: number) => Effect | null): void {
    this.create = create;
  }
  get latency(): number {
    let n = 0;
    for (const s of this.slots) if (s.effect) n += s.effect.latency;
    return n;
  }
  protected override paramChanged(): void {
    this.structureDirty = true;
  }
  /** A MIDI controller moves every macro listening to it. */
  controlChange(controller: number, value: number): void {
    for (let m = 0; m < MACROS; m++) {
      const base = MACRO_BASE + m * MACRO_FIELDS;
      if (this.values[base + 2] === controller && controller > 0) this.setParam(base + 3, value / 127);
    }
  }
  private sync(): void {
    const v = this.values;
    for (let i = 0; i < MAX_PEDALS * PEDAL_KNOBS; i++) this.knobs[i] = v[Math.floor(i / PEDAL_KNOBS) * FIELDS + 3 + (i % PEDAL_KNOBS)]!;
    for (let m = 0; m < MACROS; m++) {
      const base = MACRO_BASE + m * MACRO_FIELDS;
      const slot = v[base]! | 0;
      if (slot > 0) this.knobs[(slot - 1) * PEDAL_KNOBS + (v[base + 1]! | 0)] = v[base + 3]!;
    }
    for (let s = 0; s < MAX_PEDALS; s++) {
      const slot = this.slots[s]!;
      const type = v[s * FIELDS]! | 0;
      const def = type > 0 ? PEDALS[type - 1] : undefined;
      if (type !== slot.type) {
        slot.type = type;
        slot.effect = def && def.engine && this.create ? this.create(def.engine, this.sampleRate) : null;
        slot.applied.fill(Number.NaN);
        if (slot.effect && def) {
          if (def.fixed) setState(slot.effect, def.fixed);
          def.controls.forEach((c, j) => (slot.index[j] = paramIndex(slot.effect!, c.param)));
        }
      }
      if (slot.effect && def) {
        const controls = def.controls;
        for (let j = 0; j < controls.length; j++) {
          const x = this.knobs[s * PEDAL_KNOBS + j]!;
          if (x === slot.applied[j]) continue;
          slot.applied[j] = x;
          slot.effect.setParam(slot.index[j]!, map(controls[j]!, x));
        }
      }
    }
    this.structureDirty = false;
  }
  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    if (this.structureDirty) this.sync();
    const v = this.values;
    let parallel = false;
    for (let s = 0; s < MAX_PEDALS; s++) {
      const slot = this.slots[s]!;
      if (slot.type === 0) continue;
      const def = PEDALS[slot.type - 1]!;
      const on = v[s * FIELDS + 1]! >= 0.5;
      const knob = (j: number) => map(def.controls[j]!, this.knobs[s * PEDAL_KNOBS + j]!);
      if (def.name === 'Splitter') {
        parallel = true;
        const byFreq = on && knob(0) === 1;
        if (byFreq) {
          for (const f of this.xLow) f.set('lowpass', knob(1), 0.71, 0, this.sampleRate);
          for (const f of this.xHigh) f.set('highpass', knob(1), 0.71, 0, this.sampleRate);
        }
        for (let i = 0; i < frames; i++) {
          if (byFreq) {
            this.bL[i] = this.xHigh[1]!.tickL(this.xHigh[0]!.tickL(l[i]!));
            this.bR[i] = this.xHigh[1]!.tickR(this.xHigh[0]!.tickR(r[i]!));
            l[i] = this.xLow[1]!.tickL(this.xLow[0]!.tickL(l[i]!));
            r[i] = this.xLow[1]!.tickR(this.xLow[0]!.tickR(r[i]!));
          } else {
            this.bL[i] = l[i]!;
            this.bR[i] = r[i]!;
          }
        }
        continue;
      }
      if (def.name === 'Mixer') {
        if (!parallel) continue;
        parallel = false;
        const a = on ? knob(0) : 1;
        const b = (on ? knob(1) : 1) * (on && knob(3) >= 0.5 ? -1 : 1);
        const pan = on ? knob(2) : 0;
        const ga = pan > 0 ? 1 - pan : 1;
        const gb = pan < 0 ? 1 + pan : 1;
        for (let i = 0; i < frames; i++) {
          l[i] = l[i]! * a * ga + this.bL[i]! * b * gb;
          r[i] = r[i]! * a * ga + this.bR[i]! * b * gb;
        }
        continue;
      }
      if (!on || !slot.effect) continue;
      const onB = parallel && v[s * FIELDS + 2]! >= 0.5;
      if (onB) slot.effect.process(this.bL.subarray(0, frames), this.bR.subarray(0, frames), frames, ctx);
      else slot.effect.process(l, r, frames, ctx);
    }
    // A splitter with no mixer: the buses are summed at the end.
    if (parallel) {
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! + this.bL[i]!;
        r[i] = r[i]! + this.bR[i]!;
      }
    }
  }
  tailSeconds(): number {
    let t = 0;
    for (const s of this.slots) if (s.effect) t = Math.max(t, s.effect.tailSeconds());
    return t;
  }
  reset(): void {
    for (const s of this.slots) s.effect?.reset();
    for (const f of [...this.xLow, ...this.xHigh]) f.reset();
    this.bL.fill(0);
    this.bR.fill(0);
  }
}

/** Builds pedalboard settings from a list of pedals: [name, knob values (0..1) in control order, on, bus]. */
export function pedalboardState(pedals: [string, number[]?, boolean?, number?][]): ParamValues {
  const out: ParamValues = {};
  pedals.forEach(([name, knobs = [], on = true, bus = 0], s) => {
    const index = PEDALS.findIndex((p) => p.name === name);
    out[`s${s}type`] = index + 1;
    out[`s${s}on`] = on ? 1 : 0;
    out[`s${s}bus`] = bus;
    const def = PEDALS[index]!;
    def.controls.forEach((c, j) => (out[`s${s}k${j}`] = knobs[j] ?? c.default ?? 0.5));
  });
  return out;
}

export function pedalboardInfo(create: (typeId: string, sr: number) => Effect | null): EffectInfo {
  return {
    typeId: 'pedalboard',
    name: 'Pedalboard',
    category: 'Amps and Pedals',
    create: (sr) => {
      const pb = new Pedalboard(sr);
      pb.useFactory(create);
      return pb;
    },
  };
}

const P = (name: string, pedals: [string, number[]?, boolean?, number?][]) => ({ name, values: pedalboardState(pedals) });
/** Pedalboard presets (spec: at least 40). */
export const PEDALBOARD_PRESETS = [
  P('Funk Machine', [['Squash Compressor', [0.6, 0.4]], ['Auto-Funk', [0.8, 0.25, 0.5]]]),
  P('Shoegaze Wall', [['Monster Fuzz', [0.8, 0.6, 0.4, 0.5]], ['Heaven Chorus', [0.3, 0.8, 0.7]], ['Spring Box', [0.8, 0.4, 0.6]]]),
  P('Slapback Country', [['Squash Compressor'], ['Blue Echo', [0.1, 0.1, 0.35, 0.5, 0]]]),
  P('Ambient Shimmer', [['Heaven Chorus', [0.2, 0.7, 0.6]], ['True Tape Delay', [0.5, 0.6, 0.3, 0.2, 0.4, 0]], ['Spring Box', [0.9, 0.6, 0.5]]]),
  P('Octave Riff', [['Doctor Octave', [0, 0.7, 0.4]], ['Fuzz Engine', [0.6, 0.5, 0.5]]]),
  P('Metal Tight Gate', [['Gate Keeper', [0.6, 0.2]], ['Tube Burner', [0.7, 0.2, 0.55, 0.6, 0.55]]]),
  P('Psychedelic Vibe', [['The Vibe', [0.5, 0.8, 0.2]], ['Smiley Fuzz', [0.85, 0.5]]]),
  P('Clean Boost Lead', [['Clean Boost', [0.4]], ['Blue Echo', [0.35, 0.3, 0.25]]]),
  P('Blues Drive', [['Vintage Drive', [0.45, 0.5, 0.6]]]),
  P('Stacked Drives', [['Vintage Drive', [0.3, 0.5, 0.6]], ['Rock! Distortion', [0.5, 0.5, 0.55]]]),
  P('Fuzz and Wah', [['Classic Wah', [0.5]], ['Fuzz Engine', [0.7, 0.5, 0.5]]]),
  P('Dive Bomb', [['Whammer', [0.0, 0.5, 1]], ['Rock! Distortion']]),
  P('Octave Up Lead', [['Whammer', [1, 0.5, 0.5]], ['Vintage Drive']]),
  P('Jet Flanger', [['Robo Flanger', [0.1, 0.9]]]),
  P('Slow Phase', [['Phase Trip', [0.15, 0.8, 0.6, 0]]]),
  P('Leslie Clean', [['Spin Cabinet', [0, 0.3, 0.2]]]),
  P('Leslie Fast', [['Spin Cabinet', [1, 0.3, 0.3]]]),
  P('Surf Trem', [['Trem-o-Tone', [0.5, 0.6]], ['Spring Box', [0.6, 0.6, 0.45]]]),
  P('Choppy Trem', [['Total Trem', [0.5, 1, 0.5, 0.05, 0]]]),
  P('Ring Robot', [['Saucer Ringer', [0.2, 0, 0.6]]]),
  P('Tape Echo Dream', [['True Tape Delay', [0.45, 0.55, 0.5, 0.4, 0.35, 0]]]),
  P('Hi-Fi Ping-Pong', [['Hi-Fi Delay', [0.35, 0.4, 0.3, 1, 0]]]),
  P('Reverse-ish Swirl', [['Tie-Dye Delay', [0.75, 0.6, 0.3, 0.45]]]),
  P('Gated Fuzz', [['Gate Keeper', [0.55, 0.15]], ['Sugar Fuzz', [0.8, 0.5]]]),
  P('Grunge', [['Grinder', [0.7, 0.4, 0.55]], ['Retro Chorus', [0.3, 0.3]]]),
  P('British Treble Boost', [['High Drive', [0.5, 0]]]),
  P('Thick Twin Dragon', [['Twin Dragon', [0.55, 0.4, 0.6]]]),
  P('Octa-Lead', [['Octa-Fuzz', [0.8, 0.6, 0.5]], ['Blue Echo', [0.3, 0.3, 0.25]]]),
  P('Graphic Mid Push', [['Graphic EQ', [0.5, 0.55, 0.65, 0.75, 0.65, 0.5, 0.45, 0.55]]]),
  P('Modern Wah Auto', [['Modern Wah', [0.2, 0.3, 0.8]]]),
  P('Parallel Clean and Dirt', [['Splitter', [0, 0.4]], ['Rock! Distortion', [0.6, 0.5, 0.5], true, 1], ['Mixer', [0.7, 0.6, 0.5, 0]]]),
  P('Split Bass and Fuzz', [['Splitter', [1, 0.3]], ['Fuzz Engine', [0.7, 0.5, 0.5], true, 1], ['Mixer', [0.8, 0.6, 0.5, 0]]]),
  P('Chorus Delay Clean', [['Retro Chorus', [0.35, 0.4]], ['Blue Echo', [0.35, 0.3, 0.25]]]),
  P('Big Sustain', [['Squash Compressor', [0.8, 0.5]], ['Vintage Drive', [0.3, 0.6, 0.6]]]),
  P('Lo-Fi Crunch', [['Tube Burner', [0.4, 0.5, 0.3, 0.3, 0.6]], ['Spring Box', [0.5, 0.3, 0.4]]]),
  P('Spacey Echoes', [['Hi-Fi Delay', [0.6, 0.6, 0.4, 1, 0]], ['Spring Box', [0.8, 0.5, 0.4]]]),
  P('Detuned Double', [['Whammer', [0.5, 0.6, 0.4]], ['Heaven Chorus', [0.25, 0.4, 0.4]]]),
  P('Funky Phase', [['Phase II', [0.35, 0.6, 0]], ['Squash Compressor']]),
  P('Stoner Doom', [['Monster Fuzz', [1, 0.8, 0.3, 0.55]], ['Doctor Octave', [0, 0.5, 0.4]]]),
  P('Indie Jangle', [['Clean Boost', [0.2]], ['Heaven Chorus', [0.3, 0.4, 0.4]], ['Spring Box', [0.5, 0.6, 0.3]]]),
  P('Vibe Wah', [['The Vibe', [0.4, 0.7, 4]], ['Classic Wah', [0.6]]]),
  P('Clean Gate', [['Gate Keeper', [0.4, 0.3]]]),
];

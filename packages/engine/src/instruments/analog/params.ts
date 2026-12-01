import type { ParamSpec } from '../../types';
import { SYNC_LABELS } from '../../util/sync';

export const WAVES = ['Saw', 'Pulse', 'Triangle', 'Sine'] as const;
export const FILTER_TYPES = ['LP 12', 'LP 18', 'LP 24', 'HP 12', 'BP 12', 'Notch', 'Off'] as const;
export const LFO_WAVES = ['Sine', 'Triangle', 'Saw', 'Square', 'S&H'] as const;
export const MOD_SOURCES = [
  'None', 'LFO 1', 'LFO 2', 'LFO 3', 'Filter Env', 'Free Env', 'Velocity', 'Key Track', 'Mod Wheel', 'Aftertouch',
  'Pitch Bend', 'Random',
] as const;
export const MOD_DESTS = [
  'None', 'Pitch', 'Osc 1 Pitch', 'Osc 2 Pitch', 'Osc 3 Pitch', 'Pulse Width', 'Filter 1 Cutoff', 'Filter 2 Cutoff',
  'Resonance', 'Amp', 'Pan', 'Osc 1 Level', 'Osc 2 Level', 'Osc 3 Level', 'Noise Level', 'FM Amount', 'LFO 1 Rate',
  'Unison Detune',
] as const;
export const DEST = {
  none: 0, pitch: 1, osc1Pitch: 2, osc2Pitch: 3, osc3Pitch: 4, pulseWidth: 5, cutoff1: 6, cutoff2: 7, resonance: 8,
  amp: 9, pan: 10, osc1Level: 11, osc2Level: 12, osc3Level: 13, noiseLevel: 14, fm: 15, lfo1Rate: 16, detune: 17,
} as const;
export const NUM_DESTS = MOD_DESTS.length;
export const NUM_MOD_SLOTS = 10;
export const MAX_UNISON = 8;

const lin = (id: string, name: string, min: number, max: number, def: number, unit?: string): ParamSpec => ({ id, name, min, max, default: def, unit, curve: 'linear' });
const exp = (id: string, name: string, min: number, max: number, def: number, unit?: string): ParamSpec => ({ id, name, min, max, default: def, unit, curve: 'exp' });
const int = (id: string, name: string, min: number, max: number, def: number, unit?: string): ParamSpec => ({ id, name, min, max, default: def, unit, curve: 'int' });
const bool = (id: string, name: string, def: number): ParamSpec => ({ id, name, min: 0, max: 1, default: def, curve: 'bool' });
const choice = (id: string, name: string, options: readonly string[], def: number): ParamSpec => ({ id, name, min: 0, max: options.length - 1, default: def, curve: 'enum', options });

function osc(n: number, wave: number, level: number): ParamSpec[] {
  return [
    choice(`osc${n}Wave`, `Osc ${n} Wave`, WAVES, wave),
    int(`osc${n}Octave`, `Osc ${n} Octave`, -3, 3, 0),
    int(`osc${n}Semi`, `Osc ${n} Semitones`, -12, 12, 0, 'st'),
    lin(`osc${n}Fine`, `Osc ${n} Fine`, -100, 100, 0, 'ct'),
    lin(`osc${n}Level`, `Osc ${n} Level`, 0, 1, level),
    lin(`osc${n}Pan`, `Osc ${n} Pan`, -1, 1, 0),
    lin(`osc${n}Pw`, `Osc ${n} Pulse Width`, 0.05, 0.95, 0.5),
  ];
}

function filter(n: number, type: number): ParamSpec[] {
  return [
    choice(`filter${n}Type`, `Filter ${n} Type`, FILTER_TYPES, type),
    exp(`filter${n}Cutoff`, `Filter ${n} Cutoff`, 20, 20000, n === 1 ? 20000 : 20000, 'Hz'),
    lin(`filter${n}Res`, `Filter ${n} Resonance`, 0, 1, 0),
    lin(`filter${n}Drive`, `Filter ${n} Drive`, 0, 1, 0),
    lin(`filter${n}Key`, `Filter ${n} Key Tracking`, 0, 1, 0),
    lin(`filter${n}Env`, `Filter ${n} Envelope Amount`, -1, 1, 0),
  ];
}

function env(prefix: string, name: string, a: number, d: number, s: number, r: number): ParamSpec[] {
  return [
    exp(`${prefix}Attack`, `${name} Attack`, 0.0005, 20, a, 's'),
    exp(`${prefix}Decay`, `${name} Decay`, 0.001, 20, d, 's'),
    lin(`${prefix}Sustain`, `${name} Sustain`, 0, 1, s),
    exp(`${prefix}Release`, `${name} Release`, 0.001, 20, r, 's'),
  ];
}

function lfo(n: number): ParamSpec[] {
  return [
    choice(`lfo${n}Wave`, `LFO ${n} Wave`, LFO_WAVES, 0),
    exp(`lfo${n}Rate`, `LFO ${n} Rate`, 0.01, 50, n === 1 ? 5 : 1, 'Hz'),
    bool(`lfo${n}Sync`, `LFO ${n} Tempo Sync`, 0),
    choice(`lfo${n}Division`, `LFO ${n} Division`, SYNC_LABELS, 5),
    lin(`lfo${n}Fade`, `LFO ${n} Fade In`, 0, 5, 0, 's'),
    bool(`lfo${n}Retrig`, `LFO ${n} Key Retrigger`, 0),
  ];
}

function modSlots(): ParamSpec[] {
  const out: ParamSpec[] = [];
  for (let i = 1; i <= NUM_MOD_SLOTS; i++) {
    out.push(choice(`mod${i}Source`, `Mod ${i} Source`, MOD_SOURCES, 0));
    out.push(choice(`mod${i}Dest`, `Mod ${i} Destination`, MOD_DESTS, 0));
    out.push(lin(`mod${i}Amount`, `Mod ${i} Amount`, -1, 1, 0));
  }
  return out;
}

/** The analog synth's full parameter list. Order is part of the engine's ABI only within a session; patches store ids. */
export const ANALOG_PARAMS: readonly ParamSpec[] = [
  ...osc(1, 0, 0.8),
  ...osc(2, 0, 0),
  ...osc(3, 0, 0),
  lin('subLevel', 'Sub Level', 0, 1, 0),
  int('subOctave', 'Sub Octave', -2, -1, -1),
  choice('subWave', 'Sub Wave', ['Sine', 'Square'], 0),
  lin('noiseLevel', 'Noise Level', 0, 1, 0),
  choice('noiseColor', 'Noise Colour', ['White', 'Pink'], 0),
  bool('sync', 'Osc 2 Sync', 0),
  lin('ringMod', 'Ring Mod', 0, 1, 0),
  lin('fm', 'FM 1 to 2', 0, 1, 0),
  int('unisonVoices', 'Unison Voices', 1, MAX_UNISON, 1),
  lin('unisonDetune', 'Unison Detune', 0, 1, 0.2),
  lin('unisonSpread', 'Unison Spread', 0, 1, 0.5),
  ...filter(1, 0),
  ...filter(2, 6),
  choice('filterRouting', 'Filter Routing', ['Series', 'Parallel'], 0),
  ...env('amp', 'Amp', 0.002, 0.3, 0.8, 0.15),
  ...env('fenv', 'Filter Env', 0.002, 0.3, 0.3, 0.2),
  ...env('env3', 'Free Env', 0.002, 0.5, 0, 0.3),
  ...lfo(1),
  ...lfo(2),
  ...lfo(3),
  ...modSlots(),
  exp('glide', 'Glide', 0.001, 5, 0.001, 's'),
  choice('voiceMode', 'Voice Mode', ['Poly', 'Mono', 'Legato'], 0),
  int('polyphony', 'Polyphony', 1, 32, 16),
  lin('drift', 'Analog Drift', 0, 1, 0.1),
  int('bendRange', 'Pitch Bend Range', 0, 12, 2, 'st'),
  lin('vibrato', 'Mod Wheel Vibrato', 0, 100, 30, 'ct'),
  lin('velAmp', 'Velocity to Volume', 0, 1, 0.6),
  lin('velFilter', 'Velocity to Filter', 0, 1, 0),
  lin('chorusMix', 'Chorus Mix', 0, 1, 0),
  exp('chorusRate', 'Chorus Rate', 0.05, 8, 0.6, 'Hz'),
  lin('chorusDepth', 'Chorus Depth', 0, 1, 0.5),
  lin('drive', 'Drive', 0, 1, 0),
  { id: 'level', name: 'Level', min: -60, max: 12, default: -6, unit: 'dB', curve: 'db' },
];

/** Index lookup by parameter id, built once. */
export const AP: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(ANALOG_PARAMS.map((p, i) => [p.id, i])),
);

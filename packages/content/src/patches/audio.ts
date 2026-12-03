import type { Processor } from '@gbr/model';
import { knob, send, toggle } from './smart';
import type { PatchDef, SmartControl, SmartLayout, SmartTarget } from './types';
import audioLevels from './audio-levels.json';

/** Output trims (dB) for patches with an amp, measured by the CALIBRATE=1 run of audio.test.ts. */
const AUDIO_LEVELS = audioLevels as Record<string, number>;
const isAmp = (p: Processor) => p.typeId === 'amp-designer' || p.typeId === 'bass-amp-designer';

/**
 * Audio-track patches (spec 16.4): an effect chain plus Smart Controls and send levels.
 * Built from the engine's own effects; the Smart Controls are generated from the chain so
 * every knob drives a parameter that is really there.
 */

/** Pedal names in the engine's order (type index = position + 1). A test keeps this in step with the engine. */
export const PEDAL_NAMES = [
  'Sugar Fuzz', 'Twin Dragon', 'Fuzz Engine', 'Grinder', 'Smiley Fuzz', 'High Drive', 'Monster Fuzz', 'Octa-Fuzz', 'Rock! Distortion', 'Vintage Drive',
  'Tube Burner', 'Clean Boost', 'Whammer', 'Doctor Octave', 'Heaven Chorus', 'Retro Chorus', 'Flange Works', 'Robo Flanger', 'Phase Trip', 'Phase II',
  'Roto Phase', 'Spin Cabinet', 'Total Trem', 'Trem-o-Tone', 'The Vibe', 'Saucer Ringer', 'Blue Echo', 'True Tape Delay', 'Tie-Dye Delay', 'Spring Box',
  'Hi-Fi Delay', 'Auto-Funk', 'Classic Wah', 'Modern Wah', 'Graphic EQ', 'Squash Compressor', 'Gate Keeper', 'Splitter', 'Mixer',
] as const;
type PedalName = (typeof PEDAL_NAMES)[number];
type PedalSpec = [PedalName, number[]?, boolean?, (0 | 1)?];

/** Impulse responses the patches use, by name, with their index in the engine's library (checked by a test). */
export const IR_INDEX = { 'Small Room': 0, 'Drum Room': 5, 'Wood Room': 6, 'Recital Hall': 19, 'Vocal Plate': 21, 'Live Chamber': 36, 'Doubler Ambience': 52, 'Gated 80s': 55 } as const;

const fx = (typeId: string, state: Record<string, number> = {}): Processor => ({ typeId, state });

/** Channel EQ with a high-pass and the four bands most patches touch. */
function eq(o: { hp?: number; lp?: number; low?: number; lowFreq?: number; lowMid?: number; lowMidFreq?: number; mid?: number; midFreq?: number; midQ?: number; presence?: number; presenceFreq?: number; high?: number; highFreq?: number }): Processor {
  return fx('channel-eq', {
    hpOn: o.hp ? 1 : 0, hpFreq: o.hp ?? 30,
    lsOn: 1, lsFreq: o.lowFreq ?? 120, lsGain: o.low ?? 0,
    p1On: 1, p1Freq: o.lowMidFreq ?? 300, p1Gain: o.lowMid ?? 0, p1Q: 1,
    p2On: 1, p2Freq: o.midFreq ?? 1000, p2Gain: o.mid ?? 0, p2Q: o.midQ ?? 1,
    p3On: 1, p3Freq: o.presenceFreq ?? 3000, p3Gain: o.presence ?? 0, p3Q: 1,
    hsOn: 1, hsFreq: o.highFreq ?? 10000, hsGain: o.high ?? 0,
    lpOn: o.lp ? 1 : 0, lpFreq: o.lp ?? 18000,
  });
}
const COMP_MODELS = { clean: 0, opto: 1, fet: 2, vca: 3 } as const;
const comp = (threshold: number, ratio: number, model: keyof typeof COMP_MODELS = 'opto', attack = 10, release = 150, extra: Record<string, number> = {}) =>
  fx('compressor', { threshold, ratio, attack, release, knee: 6, autoGain: 1, model: COMP_MODELS[model], ...extra });
const deEss = (range = 7, freq = 6500) => fx('de-esser', { freq, threshold: -30, range, mode: 0 });
const gate = (threshold: number, release = 120) => fx('noise-gate', { threshold, reduction: -80, attack: 0.5, hold: 30, release });
const space = (ir: keyof typeof IR_INDEX, wet = -12, extra: Record<string, number> = {}) => fx('space-designer', { ir: IR_INDEX[ir], wet, dry: 0, ...extra });

/** [amp, cabinet, mic, eqType, reverbType, gain, bass, mids, treble, reverb, presence, master] */
type AmpRow = [number, number, number, number, number, number, number, number, number, number, number, number];
function amp([a, cab, mic, eqType, reverbType, gain, bass, mids, treble, reverb, presence, master]: AmpRow, extra: Record<string, number> = {}): Processor {
  return fx('amp-designer', { amp: a, cabinet: cab, mic, eqType, reverbType, gain, bass, mids, treble, reverbOn: reverb > 0 ? 1 : 0, reverb, presence, master, output: -6, ...extra });
}
/** [model, cabinet, mic, gain, bass, mid, treble, master, compAmount] */
type BassRow = [number, number, number, number, number, number, number, number, number];
function bassAmp([model, cabinet, mic, gain, bass, mid, treble, master, compAmount]: BassRow, extra: Record<string, number> = {}): Processor {
  return fx('bass-amp-designer', { model, cabinet, mic, gain, bass, mid, treble, master, compOn: compAmount > 0 ? 1 : 0, compAmount, output: -6, ...extra });
}
/** A Pedalboard from [pedal, knobs 0..1 in control order, on, bus]. Macro 1 (expression pedal) can drive one control. */
function pedals(list: PedalSpec[], macro?: { pedal: number; control: number }): Processor {
  const state: Record<string, number> = {};
  list.forEach(([name, knobs = [], on = true, bus = 0], s) => {
    state[`s${s}type`] = PEDAL_NAMES.indexOf(name) + 1;
    state[`s${s}on`] = on ? 1 : 0;
    state[`s${s}bus`] = bus;
    knobs.forEach((x, j) => (state[`s${s}k${j}`] = x));
  });
  if (macro) Object.assign(state, { m0slot: macro.pedal + 1, m0knob: macro.control, m0value: list[macro.pedal]?.[1]?.[macro.control] ?? 0.5 });
  return fx('pedalboard', state);
}

// ---------------------------------------------------------------- Smart Controls from the chain

const E = (slot: number, param: string, min: number, max: number, curve?: 'exp'): SmartTarget => ({ kind: 'effect', slot, param, min, max, ...(curve ? { curve } : {}) });

function controlsFor(p: Processor, i: number): SmartControl[] {
  const s = p.state;
  switch (p.typeId) {
    case 'amp-designer':
      return [
        knob('gain', 'Gain', 0.5, E(i, 'gain', 0, 10)), knob('ampBass', 'Bass', 0.5, E(i, 'bass', 0, 10)), knob('ampMids', 'Mids', 0.5, E(i, 'mids', 0, 10)),
        knob('ampTreble', 'Treble', 0.5, E(i, 'treble', 0, 10)), knob('presence', 'Presence', 0.5, E(i, 'presence', 0, 10)),
        knob('ampReverb', 'Amp Reverb', 0.25, E(i, 'reverb', 0, 10)), knob('master', 'Master', 0.6, E(i, 'master', 0, 10)),
      ];
    case 'bass-amp-designer':
      return [
        knob('gain', 'Gain', 0.4, E(i, 'gain', 0, 10)), knob('ampBass', 'Bass', 0.5, E(i, 'bass', 0, 10)), knob('ampMids', 'Mid', 0.5, E(i, 'mid', 0, 10)),
        knob('ampTreble', 'Treble', 0.5, E(i, 'treble', 0, 10)), knob('bassComp', 'Compressor', 0.4, E(i, 'compAmount', 0, 10)),
        ...(s.flow === 2 ? [knob('blend', 'DI Blend', 0.5, E(i, 'blend', 0, 1))] : []), knob('master', 'Master', 0.6, E(i, 'master', 0, 10)),
      ];
    case 'pedalboard': {
      const out: SmartControl[] = [];
      for (let k = 0; k < 20 && out.length < 4; k++) {
        const name = PEDAL_NAMES[(s[`s${k}type`] ?? 0) - 1];
        if (name && name !== 'Splitter' && name !== 'Mixer') out.push(toggle(`pedal${k}`, name, 1, E(i, `s${k}on`, 0, 1)));
      }
      return out;
    }
    case 'channel-eq':
      return [knob('bass', 'Bass', 0.5, E(i, 'lsGain', -12, 12)), knob('presenceEq', 'Presence', 0.5, E(i, 'p3Gain', -12, 12)), knob('treble', 'Treble', 0.5, E(i, 'hsGain', -12, 12))];
    case 'compressor': return [knob('compression', 'Compression', 0.4, E(i, 'threshold', 0, -40))];
    case 'de-esser': return [knob('deEsser', 'De-Esser', 0.4, E(i, 'range', 0, 16))];
    case 'noise-gate': return [knob('noiseGate', 'Noise Gate', 0.4, E(i, 'threshold', -90, -20))];
    case 'overdrive': case 'distortion': case 'clip-distortion': return [knob('drive', 'Drive', 0.3, E(i, 'drive', 0, 40))];
    case 'distortion-2': return [knob('drive', 'Drive', 0.3, E(i, 'drive', 0, 1))];
    case 'bitcrusher': return [knob('crush', 'Crush', 0.5, E(i, 'mix', 0, 1))];
    case 'chorus': return [knob('chorus', 'Chorus', 0.4, E(i, 'mix', 0, 1))];
    case 'ensemble': return [knob('ensemble', 'Doubling', 0.4, E(i, 'mix', 0, 1))];
    case 'flanger': return [knob('flanger', 'Flanger', 0.4, E(i, 'mix', 0, 1))];
    case 'phaser': return [knob('phaser', 'Phaser', 0.4, E(i, 'mix', 0, 1))];
    case 'tremolo': return [knob('tremolo', 'Tremolo', 0.5, E(i, 'depth', 0, 1))];
    case 'echo': case 'tape-delay': case 'stereo-delay': return [knob('delay', 'Delay', 0.3, E(i, 'mix', 0, 0.7))];
    case 'reverb': case 'plate-reverb': return [knob('room', 'Room', 0.3, E(i, 'mix', 0, 0.7))];
    case 'space-designer': return [knob('room', 'Room', 0.5, E(i, 'wet', -40, 0))];
    case 'pitch-correction': return [knob('tuning', 'Pitch Correction', 0.5, E(i, 'response', 400, 0))];
    case 'vocal-transformer': return [knob('pitch', 'Pitch', 0.5, E(i, 'pitch', -12, 12)), knob('formant', 'Formant', 0.5, E(i, 'formant', -12, 12))];
    case 'ringshifter': return [knob('ring', 'Ring Frequency', 0.5, E(i, 'freq', 20, 2000, 'exp')), knob('ringMix', 'Ring Mix', 0.5, E(i, 'mix', 0, 1))];
    case 'auto-filter': return [knob('filter', 'Filter', 0.5, E(i, 'cutoff', 80, 5000, 'exp'))];
    case 'enveloper': return [knob('attack', 'Attack', 0.5, E(i, 'attackGain', -24, 24))];
    case 'direction-mixer': return [knob('width', 'Width', 0.5, E(i, 'spread', 0, 2))];
    case 'stereo-spread': return [knob('width', 'Width', 0.5, E(i, 'intensity', 0, 1))];
    case 'exciter': return [knob('air', 'Air', 0.3, E(i, 'harmonics', 0, 1))];
    case 'limiter': return [knob('limiter', 'Limiter', 0.2, E(i, 'gain', 0, 12))];
    case 'rotor': return [toggle('rotorFast', 'Fast Rotor', 0, E(i, 'speed', 0, 2))];
    default: return [];
  }
}

/** Smart Controls for an audio chain: up to ten from the effects, then the Echo and Reverb sends. */
export function audioLayout(effects: Processor[], skin: SmartLayout['skin']): SmartLayout {
  const seen = new Set<string>();
  const controls: SmartControl[] = [];
  effects.forEach((p, i) => {
    for (const c of controlsFor(p, i)) {
      if (seen.has(c.id) || controls.length >= 10) continue;
      seen.add(c.id);
      controls.push(c);
    }
  });
  controls.push(knob('echo', 'Echo', 0, send('echo')), knob('reverb', 'Reverb', 0.25, send('reverb')));
  return { skin, controls };
}

// ---------------------------------------------------------------- patch builders

const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

interface AudioOpts {
  reverb?: number;
  echo?: number;
  keywords?: string[];
  /** Input noise gate (dB) the patch turns on in the track's Recording Settings. */
  inputGate?: number;
}

function make(path: string[], icon: string, skin: SmartLayout['skin'], name: string, chain: Processor[], o: AudioOpts = {}): PatchDef {
  const id = `audio/${path.map(slug).join('/')}/${slug(name)}`;
  const trim = AUDIO_LEVELS[id] ?? 0;
  const effects = chain.map((p) => (isAmp(p) && trim ? { ...p, state: { ...p.state, output: Math.max(-60, Math.min(6, (p.state.output ?? -6) + trim)) } } : p));
  return {
    id,
    name,
    path,
    trackType: 'audio',
    icon,
    keywords: [...path.map((p) => p.toLowerCase()), ...(o.keywords ?? [])],
    instrument: null,
    effects,
    layout: audioLayout(effects, skin),
    sends: { reverb: o.reverb ?? 0.2, echo: o.echo ?? 0 },
    ...(o.inputGate !== undefined ? { inputGate: o.inputGate } : {}),
  };
}

const VOICE = ['Voice'];
const ACOUSTIC = ['Acoustic Guitar'];
const EG = 'Electric Guitar and Bass';
const voice = (name: string, effects: Processor[], o?: AudioOpts) => make(VOICE, 'microphone', 'console', name, effects, o);
const acoustic = (name: string, effects: Processor[], o?: AudioOpts) => make(ACOUSTIC, 'acoustic-guitar', 'wood', name, effects, o);
const guitar = (folder: string) => (name: string, effects: Processor[], o?: AudioOpts) => make([EG, folder], 'electric-guitar', 'tolex', name, effects, { reverb: 0.1, inputGate: -60, ...o });
const bass = (folder: string) => (name: string, effects: Processor[], o?: AudioOpts) => make([EG, folder], 'bass-guitar', 'tolex', name, effects, { reverb: 0.03, inputGate: -60, ...o });
const drums = (name: string, effects: Processor[], o?: AudioOpts) => make(['Drums and Percussion'], 'drum-kit', 'console', name, effects, o);
const studio = (name: string, icon: string, effects: Processor[], o?: AudioOpts) => make(['Studio Instruments'], icon, 'wood', name, effects, o);

const voiceEq = (o: Parameters<typeof eq>[0] = {}) => eq({ hp: 80, lowMid: -1.5, presence: 1.5, high: 1.5, ...o });

// ---------------------------------------------------------------- Voice

export const VOICE_PATCHES: PatchDef[] = [
  voice('No Effects', [], { reverb: 0, keywords: ['dry', 'clean'] }),
  voice('Natural Vocal', [voiceEq(), comp(-18, 3, 'opto', 10, 150), deEss(6)], { reverb: 0.25, echo: 0.04 }),
  voice('Bright Vocal', [voiceEq({ hp: 100, presence: 2.5, high: 5 }), comp(-20, 3.5, 'vca', 8, 120), deEss(8), fx('exciter', { freq: 5000, harmonics: 0.25 })], { reverb: 0.2 }),
  voice('Classic Vocal', [voiceEq({ low: 1.5, high: 1 }), comp(-22, 4, 'opto', 15, 250), fx('overdrive', { drive: 2, tone: 8000, level: -2 }), fx('plate-reverb', { decay: 0.75, preDelay: 30, mix: 0.18 })], { reverb: 0.08, keywords: ['tube', 'plate'] }),
  voice('Compressed Vocal', [voiceEq({ presence: 2, high: 2 }), comp(-28, 8, 'fet', 2, 90), deEss(8)], { reverb: 0.15 }),
  voice('Dance Vocal', [voiceEq({ hp: 120, presence: 2, high: 4 }), comp(-24, 4, 'vca', 5, 100), deEss(8), fx('echo', { sync: 1, division: 8, feedback: 0.3, color: -0.2, mix: 0.15 })], { reverb: 0.25, echo: 0.2, keywords: ['delay', 'edm'] }),
  voice('Edgy Vocal', [voiceEq({ hp: 150, presence: 3 }), comp(-20, 4, 'fet', 5, 100), fx('distortion-2', { type: 0, preGain: 0, drive: 0.25, tone: 5000, postGain: -10 })], { reverb: 0.15, keywords: ['drive'] }),
  voice('Fuzz Vocal', [voiceEq({ hp: 200, high: -2 }), comp(-18, 3), fx('distortion', { drive: 30, tone: 3000, level: -20 })], { reverb: 0.1, keywords: ['distortion'] }),
  voice('Tube Vocal', [voiceEq({ low: 2 }), comp(-18, 3, 'opto', 12, 200), fx('overdrive', { drive: 6, tone: 7000, level: -5 })], { reverb: 0.2, keywords: ['warm'] }),
  voice('Telephone Vocal', [eq({ hp: 300, lp: 3400, mid: 6, midFreq: 1500, midQ: 0.8 }), fx('overdrive', { drive: 10, tone: 3000, level: -10 }), comp(-20, 4, 'fet')], { reverb: 0, keywords: ['phone', 'lo-fi', 'band-pass'] }),
  voice('Megaphone Vocal', [eq({ hp: 500, lp: 3000, mid: 9, midFreq: 1800, midQ: 1.5 }), fx('distortion', { drive: 22, tone: 2500, level: -18 }), comp(-18, 3, 'fet')], { reverb: 0.2, keywords: ['bullhorn'] }),
  voice('Radio Vocal', [eq({ hp: 200, lp: 6000, mid: 4, midFreq: 1400 }), comp(-26, 6, 'fet', 3, 80), fx('overdrive', { drive: 4, tone: 6000, level: -4 })], { reverb: 0.05, keywords: ['broadcast'] }),
  voice('Narration Vocal', [gate(-50), voiceEq({ low: 1, lowMid: -2, presence: 2, high: 1 }), comp(-24, 4, 'vca', 5, 100), deEss(9), fx('limiter', { gain: 3, ceiling: -1, release: 100 })], { reverb: 0, keywords: ['podcast', 'speech', 'voiceover'] }),
  voice('Tracking Vocal', [voiceEq(), comp(-16, 2.5)], { reverb: 0.4, keywords: ['monitor', 'comfort'] }),
  voice('Backing Vocals', [voiceEq({ hp: 150, low: -2, high: 2 }), comp(-22, 3), fx('ensemble', { voices: 4, rate: 0.4, depth: 0.3, spread: 0.9, mix: 0.35 }), fx('direction-mixer', { input: 0, spread: 1.6 })], { reverb: 0.35, keywords: ['wide', 'doubled', 'harmony'] }),
  voice('Choir Room', [voiceEq({ hp: 100 }), comp(-16, 2), fx('reverb', { size: 0.8, decay: 3, preDelay: 25, mix: 0.3 })], { reverb: 0.2, keywords: ['choir', 'room'] }),
  voice('Whisper Air', [voiceEq({ presence: 2, high: 6, highFreq: 12000 }), fx('exciter', { freq: 8000, harmonics: 0.4 }), comp(-24, 3), deEss(10)], { reverb: 0.2, keywords: ['breathy', 'air'] }),
  voice('Lo-Fi Vocal', [eq({ hp: 300, lp: 5000 }), fx('bitcrusher', { bits: 10, downsample: 3, mix: 0.6 }), fx('overdrive', { drive: 6, tone: 5000, level: -6 }), comp(-20, 4)], { reverb: 0.15, keywords: ['lofi', 'crushed'] }),
  voice('Robot Vocal', [fx('pitch-correction', { response: 0, scale: 0 }), fx('vocal-transformer', { pitch: 0, formant: 0, robotize: 1, robotNote: 48, mix: 1 }), fx('ringshifter', { mode: 0, freq: 120, mix: 0.35 }), comp(-18, 3)], { reverb: 0.15, keywords: ['experimental', 'robot', 'ring modulator'] }),
  voice('Hard Tune Vocal', [fx('pitch-correction', { response: 0, scale: 0 }), voiceEq({ high: 3 }), comp(-20, 4, 'vca'), deEss(8)], { reverb: 0.2, echo: 0.12, keywords: ['experimental', 'pitch correction', 'tune'] }),
  voice('Deep Monster', [fx('vocal-transformer', { pitch: -7, formant: -8, mix: 1 }), eq({ hp: 40, low: 3 }), comp(-18, 3)], { reverb: 0.2, keywords: ['experimental', 'formant', 'low'] }),
  voice('Helium', [fx('vocal-transformer', { pitch: 7, formant: 8, mix: 1 }), voiceEq(), comp(-18, 3)], { reverb: 0.15, keywords: ['experimental', 'formant', 'high', 'chipmunk'] }),
  voice('Spacey Delay Vocal', [voiceEq(), comp(-20, 3), fx('tape-delay', { sync: 1, division: 4, feedback: 0.55, wow: 0.2, flutter: 0.3, saturation: 0.2, mix: 0.3 })], { reverb: 0.45, echo: 0.2, keywords: ['experimental', 'delay', 'space'] }),
  voice('Vocoder Vocal', [fx('vocal-transformer', { pitch: 0, formant: 0, robotize: 1, robotNote: 45, mix: 1 }), fx('ensemble', { voices: 6, rate: 0.5, depth: 0.4, spread: 1, mix: 0.5 }), voiceEq({ high: 2 }), comp(-18, 3)], { reverb: 0.25, keywords: ['experimental', 'synth voice'] }),
];

// ---------------------------------------------------------------- Acoustic Guitar

const acEq = (o: Parameters<typeof eq>[0] = {}) => eq({ hp: 70, lowMid: -2, lowMidFreq: 250, high: 1.5, ...o });
export const ACOUSTIC_PATCHES: PatchDef[] = [
  acoustic('Natural Acoustic', [acEq(), comp(-18, 2.5)], { reverb: 0.2 }),
  acoustic('Bright Strum', [acEq({ presence: 2, high: 4 }), comp(-22, 3.5, 'vca'), fx('exciter', { freq: 6000, harmonics: 0.2 })], { reverb: 0.18, keywords: ['strumming'] }),
  acoustic('Warm Fingerstyle', [acEq({ low: 2, high: -1 }), comp(-16, 2)], { reverb: 0.25, keywords: ['fingerpicking'] }),
  acoustic('Wide Acoustic', [acEq(), comp(-18, 2.5), fx('sample-delay', { left: 0, right: 600 }), fx('stereo-spread', { order: 8, intensity: 0.5, lower: 300, upper: 12000 })], { reverb: 0.2, keywords: ['doubler', 'stereo'] }),
  acoustic('Compressed Pop Acoustic', [acEq({ lowMid: -3, high: 3 }), comp(-28, 6, 'fet', 5, 100)], { reverb: 0.15, keywords: ['pop'] }),
  acoustic('Roomy Acoustic', [acEq(), comp(-16, 2), space('Wood Room', -10)], { reverb: 0.12, keywords: ['room'] }),
  acoustic('Nylon Sweetener', [eq({ hp: 60, mid: 1.5, midFreq: 900, high: 2, highFreq: 8000 }), comp(-14, 2)], { reverb: 0.3, keywords: ['classical', 'nylon'] }),
  acoustic('Acoustic with Chorus', [acEq(), comp(-18, 2.5), fx('chorus', { rate: 0.6, intensity: 0.4, mix: 0.35 })], { reverb: 0.2, keywords: ['chorus'] }),
];

// ---------------------------------------------------------------- Electric guitar and bass

const clean = guitar('Clean Guitar');
const crunch = guitar('Crunch Guitar');
const dist = guitar('Distorted Guitar');
const expGuitar = guitar('Experimental Guitar');
const cleanBass = bass('Clean Bass');
const crunchBass = bass('Crunch Bass');
const expBass = bass('Experimental Bass');

export const GUITAR_PATCHES: PatchDef[] = [
  clean('Clean Combo', [amp([3, 3, 3, 2, 0, 3, 5, 4.5, 6, 2.5, 5.5, 5])]),
  clean('Sparkling Tremolo', [amp([6, 6, 3, 2, 0, 3.5, 5, 5, 6.5, 3, 5.5, 5], { fxOn: 1, fxType: 0, depth: 6, speed: 5 })], { keywords: ['tremolo'] }),
  clean('Jazz Club Clean', [amp([5, 5, 6, 2, 7, 2.5, 6, 6, 3.5, 2, 3, 5])], { reverb: 0.15, keywords: ['jazz', 'warm'] }),
  clean('Chorus Clean', [pedals([['Heaven Chorus', [0.3, 0.6, 0.5]]]), amp([3, 3, 3, 2, 0, 3, 5, 4.5, 6.5, 2.5, 5.5, 5])], { keywords: ['chorus'] }),
  clean('Surf Reverb Clean', [amp([4, 4, 1, 2, 3, 3, 5, 4, 7, 7, 6, 5])], { keywords: ['surf', 'spring'] }),
  clean('Dublin Delay Clean', [pedals([['Blue Echo', [0.6, 0.45, 0.35, 0.4, 0]]]), amp([11, 11, 1, 4, 3, 4, 4.5, 5, 7, 2, 7, 5])], { keywords: ['delay', 'chime'] }),
  clean('Funk Compressed Clean', [pedals([['Squash Compressor', [0.7, 0.4, 0]]]), amp([3, 3, 3, 2, 1, 2.5, 4, 6, 7, 1, 6, 5])], { keywords: ['funk', 'compressor'] }),
  clean('Country Twang', [pedals([['Squash Compressor', [0.6, 0.4, 0]], ['Blue Echo', [0.37, 0.1, 0.3, 0.5, 0]]]), amp([4, 4, 3, 2, 3, 3.5, 4.5, 5, 7.5, 2, 7, 5])], { keywords: ['country', 'slapback'] }),
  clean('Ambient Swell Clean', [pedals([['Squash Compressor', [0.5, 0.4, 0]], ['True Tape Delay', [0.6, 0.55, 0.3, 0.2, 0.4, 0]], ['Spring Box', [0.8, 0.5, 0.5]]]), amp([3, 3, 0, 2, 0, 3, 5, 4.5, 6, 2, 5, 5]), fx('enveloper', { attackGain: -24, attackTime: 100, releaseGain: 0, releaseTime: 400 })], { reverb: 0.3, keywords: ['ambient', 'swell'] }),
  clean('Wide Stereo Clean', [amp([20, 20, 0, 3, 7, 3, 5, 5, 6.5, 2, 6, 5]), fx('sample-delay', { left: 0, right: 700 }), fx('stereo-spread', { order: 8, intensity: 0.5, lower: 300, upper: 12000 })], { keywords: ['stereo', 'wide'] }),
  clean('Rotary Clean', [pedals([['Spin Cabinet', [0, 0.3, 0.2]]]), amp([3, 3, 3, 2, 0, 3, 5, 5, 6, 1.5, 5, 5])], { keywords: ['rotary', 'organ'] }),
  clean('Wah Clean', [pedals([['Classic Wah', [0.5]]], { pedal: 0, control: 0 }), amp([4, 4, 3, 2, 3, 3.5, 5, 5, 6, 2, 6, 5])], { keywords: ['wah', 'funk'] }),

  crunch('Blues Breakup', [amp([0, 0, 3, 1, 1, 6, 6, 6, 5, 2, 5, 6])], { keywords: ['blues'] }),
  crunch('British Crunch', [amp([8, 8, 3, 0, 8, 6, 5, 7, 6, 1.5, 6, 7])], { keywords: ['british', 'rock'] }),
  crunch('Classic Rock Rhythm', [pedals([['Vintage Drive', [0.3, 0.5, 0.6]]]), amp([8, 8, 3, 0, 8, 6.5, 5.5, 7, 6, 1.5, 6, 7])], { keywords: ['rock', 'rhythm'] }),
  crunch('Tweed Bite', [amp([1, 1, 3, 1, 1, 7, 6, 7, 6, 1.5, 6, 7])], { keywords: ['tweed'] }),
  crunch('Indie Jangle Crunch', [pedals([['Retro Chorus', [0.3, 0.3]]]), amp([12, 12, 1, 4, 3, 5.5, 4, 5, 7, 2, 7, 6])], { keywords: ['indie', 'jangle'] }),
  crunch('Garage Fuzz Crunch', [pedals([['Fuzz Engine', [0.5, 0.5, 0.5]]]), amp([22, 22, 5, 1, 5, 6, 4, 7, 5, 2, 5, 6])], { keywords: ['garage', 'fuzz'] }),
  crunch('Seventies Stack', [amp([8, 8, 3, 0, 8, 7, 6, 6, 5.5, 1.5, 5.5, 8])], { keywords: ['70s', 'rock'] }),
  crunch('Punk Rhythm', [amp([9, 9, 4, 3, 8, 7, 6, 6.5, 6, 0.5, 6, 6])], { keywords: ['punk'] }),
  crunch('Rockabilly Slap', [pedals([['Blue Echo', [0.37, 0.1, 0.35, 0.5, 0]]]), amp([1, 1, 3, 1, 1, 5, 5, 6, 6.5, 2, 6, 6])], { keywords: ['rockabilly', 'slapback'] }),
  crunch('Southern Drive', [pedals([['Vintage Drive', [0.4, 0.6, 0.6]]]), amp([7, 7, 3, 2, 2, 6.5, 6, 6, 6, 1.5, 6, 6])], { keywords: ['southern', 'rock'] }),
  crunch('Power Pop Crunch', [pedals([['Clean Boost', [0.2]]]), amp([11, 11, 3, 4, 3, 6, 5, 6, 6.5, 1.5, 6.5, 6])], { keywords: ['pop'] }),
  crunch('Stoner Crunch', [pedals([['Grinder', [0.4, 0.4, 0.5]]]), amp([15, 15, 3, 0, 9, 6, 7, 6, 4, 1, 4, 7])], { keywords: ['stoner', 'fuzz'] }),

  dist('Arena Lead', [pedals([['Blue Echo', [0.45, 0.35, 0.3, 0.4, 0]]]), amp([10, 10, 3, 0, 8, 8, 6, 6, 6.5, 2.5, 6.5, 7])], { reverb: 0.2, keywords: ['lead', 'solo'] }),
  dist('Modern Metal Rhythm', [pedals([['Gate Keeper', [0.55, 0.2]]]), amp([17, 17, 3, 3, 8, 8.5, 7, 3, 7, 0.5, 7, 6])], { reverb: 0.05, keywords: ['metal'] }),
  dist('Scooped Thrash', [pedals([['Gate Keeper', [0.55, 0.15]]]), amp([19, 19, 4, 3, 8, 8, 7, 2, 7.5, 0.5, 7, 6])], { reverb: 0.05, keywords: ['thrash', 'metal'] }),
  dist('Liquid Sustain Lead', [pedals([['Squash Compressor', [0.6, 0.4, 0]], ['Heaven Chorus', [0.2, 0.3, 0.25]], ['Blue Echo', [0.5, 0.35, 0.25, 0.4, 0]]]), amp([21, 21, 3, 4, 7, 8, 5, 7, 5.5, 2, 5.5, 6])], { reverb: 0.2, keywords: ['lead', 'sustain'] }),
  dist('Grunge Wall', [pedals([['Grinder', [0.7, 0.4, 0.55]]]), amp([9, 9, 3, 3, 8, 7, 7, 4, 6, 1, 6, 7])], { keywords: ['grunge'] }),
  dist('Fuzz Monster', [pedals([['Monster Fuzz', [0.85, 0.6, 0.4, 0.5]]]), amp([15, 15, 3, 0, 9, 5, 7, 6, 4.5, 1, 4.5, 7])], { keywords: ['fuzz'] }),
  dist('Octave Fuzz Lead', [pedals([['Octa-Fuzz', [0.8, 0.6, 0.5]], ['Blue Echo', [0.45, 0.3, 0.25, 0.4, 0]]]), amp([8, 8, 3, 0, 8, 6, 5, 7, 6, 1.5, 6, 7])], { keywords: ['octave', 'fuzz', 'lead'] }),
  dist('Doom Stack', [pedals([['Doctor Octave', [0, 0.5, 0.4]], ['Fuzz Engine', [0.7, 0.4, 0.5]]]), amp([15, 15, 3, 0, 9, 8, 8, 5, 4, 1, 4, 8])], { keywords: ['doom', 'sludge'] }),
  dist('Djent Tight', [pedals([['Gate Keeper', [0.6, 0.15]], ['Clean Boost', [0.3]]]), amp([18, 18, 4, 3, 8, 8.5, 4, 5, 7, 0, 8, 5], { micX: 0.1, micY: 0.1 })], { reverb: 0.04, keywords: ['djent', 'metal', 'tight'] }),
  dist('Echo Lead', [pedals([['True Tape Delay', [0.45, 0.5, 0.3, 0.3, 0.35, 0]]]), amp([10, 10, 3, 0, 8, 7.5, 6, 6, 6.5, 2, 6.5, 7])], { reverb: 0.2, keywords: ['lead', 'delay'] }),
  dist('Shred Lead', [pedals([['Clean Boost', [0.25]], ['Hi-Fi Delay', [0.35, 0.35, 0.25, 1, 0]]]), amp([18, 18, 3, 3, 8, 8, 5, 6, 6.5, 1.5, 7, 6])], { reverb: 0.15, keywords: ['shred', 'lead'] }),
  dist('Industrial Crusher', [pedals([['Gate Keeper', [0.55, 0.15]], ['Tube Burner', [0.7, 0.2, 0.55, 0.6, 0.5]]]), amp([19, 19, 4, 3, 8, 8, 6, 5, 7, 0, 7, 6]), fx('bitcrusher', { bits: 8, downsample: 2, mix: 0.4 })], { reverb: 0.05, keywords: ['industrial', 'crushed'] }),
  dist('Classic Metal', [pedals([['High Drive', [0.5, 0]]]), amp([9, 9, 3, 3, 8, 8, 6, 6, 6.5, 1, 6.5, 7])], { keywords: ['metal', '80s'] }),
  dist('Shoegaze Wash', [pedals([['Monster Fuzz', [0.8, 0.6, 0.4, 0.5]], ['Heaven Chorus', [0.3, 0.8, 0.7]], ['True Tape Delay', [0.55, 0.6, 0.4, 0.3, 0.4, 0]], ['Spring Box', [0.9, 0.5, 0.6]]]), amp([3, 3, 0, 2, 0, 6, 5, 5, 6, 3, 5, 6])], { reverb: 0.4, keywords: ['shoegaze', 'wall'] }),

  expGuitar('Ring Mod Robot', [pedals([['Saucer Ringer', [0.3, 0, 0.6]]]), amp([20, 20, 3, 3, 7, 4, 5, 5, 6, 1.5, 6, 5])], { keywords: ['ring modulator', 'robot'] }),
  expGuitar('Reverse Feel Swells', [pedals([['Tie-Dye Delay', [0.7, 0.6, 0.3, 0.5]]]), amp([3, 3, 0, 2, 0, 3, 5, 5, 6, 2.5, 5, 5]), fx('enveloper', { attackGain: -24, attackTime: 100, releaseGain: 3, releaseTime: 500 })], { reverb: 0.35, keywords: ['reverse', 'swell', 'ambient'] }),
  expGuitar('Bit-Crushed Guitar', [amp([22, 22, 5, 1, 5, 6, 4, 7, 5, 1, 5, 6]), fx('bitcrusher', { bits: 6, downsample: 6, mix: 0.7 })], { keywords: ['bitcrusher', 'lo-fi'] }),
  expGuitar('Auto-Filter Funkatron', [pedals([['Squash Compressor', [0.6, 0.4, 0]], ['Auto-Funk', [0.85, 0.25, 0.6, 1]]]), amp([3, 3, 3, 2, 1, 3, 5, 5, 6.5, 1, 6, 5])], { keywords: ['envelope filter', 'funk'] }),
  expGuitar('Pitch Whammy Dive', [pedals([['Whammer', [0.5, 0.5, 1]]], { pedal: 0, control: 0 }), amp([10, 10, 3, 0, 8, 7.5, 6, 6, 6.5, 1.5, 6.5, 7])], { keywords: ['whammy', 'pitch', 'dive bomb'] }),
  expGuitar('Tremolo Chopper', [pedals([['Total Trem', [0.6, 1, 0.5, 0.05, 1]]]), amp([20, 20, 3, 3, 7, 4, 5, 5, 6, 1.5, 6, 5])], { keywords: ['tremolo', 'chop', 'gate'] }),
  expGuitar('Glitch Delay', [pedals([['Hi-Fi Delay', [0.1, 0.85, 0.4, 1, 0]]]), amp([20, 20, 3, 3, 7, 4, 5, 5, 6, 1, 6, 5]), fx('bitcrusher', { bits: 12, downsample: 2, mix: 0.3 })], { keywords: ['glitch', 'delay'] }),
  expGuitar('Organ-ish Guitar', [pedals([['Doctor Octave', [1, 0.6, 0.6]], ['Spin Cabinet', [1, 0.3, 0.3]]]), amp([3, 3, 3, 2, 0, 3.5, 5, 5, 5.5, 1.5, 5, 5])], { keywords: ['organ', 'rotary', 'octave'] }),

  cleanBass('Clean DI Bass', [bassAmp([3, 7, 0, 3, 5, 5, 5, 6, 3], { flow: 1 })], { keywords: ['direct', 'di'] }),
  cleanBass('Round Vintage Bass', [bassAmp([1, 4, 1, 4, 6, 5, 4, 6, 4])], { keywords: ['vintage', 'motown'] }),
  cleanBass('Modern Hi-Fi Bass', [bassAmp([2, 2, 0, 4, 5.5, 5, 6.5, 6, 4], { flow: 2, blend: 0.4 })], { keywords: ['modern', 'hi-fi'] }),
  cleanBass('Compressed Studio Bass', [bassAmp([2, 1, 2, 4, 5.5, 5.5, 5.5, 6, 7]), comp(-20, 4, 'fet', 10, 120)], { keywords: ['compressed', 'studio'] }),
  cleanBass('Jazz Fingers', [bassAmp([1, 6, 1, 3.5, 6, 6, 3.5, 6, 3])], { reverb: 0.06, keywords: ['jazz', 'fingerstyle'] }),
  cleanBass('Reggae Deep', [bassAmp([0, 3, 1, 3.5, 8, 4, 2, 6, 3]), eq({ lp: 2500 })], { keywords: ['reggae', 'dub', 'deep'] }),

  crunchBass('Rock Grit Bass', [bassAmp([0, 3, 2, 7, 6, 6, 5.5, 6, 4])], { keywords: ['rock', 'grit'] }),
  crunchBass('Tube Growl Bass', [bassAmp([0, 3, 1, 8, 6, 6, 5, 6, 3], { bright: 1 })], { keywords: ['tube', 'growl'] }),
  crunchBass('Punk Pick Bass', [bassAmp([2, 1, 2, 6.5, 5, 6, 7, 6, 4])], { keywords: ['punk', 'pick'] }),
  crunchBass('Fuzz Bass', [pedals([['Splitter', [1, 0.3]], ['Fuzz Engine', [0.6, 0.5, 0.5], true, 1], ['Mixer', [0.8, 0.6, 0.5, 0]]]), bassAmp([1, 4, 2, 5, 6, 5, 5, 6, 4])], { keywords: ['fuzz'] }),
  crunchBass('Metal Clank', [pedals([['Gate Keeper', [0.5, 0.2]]]), bassAmp([2, 5, 2, 7.5, 6, 3, 8, 6, 5])], { keywords: ['metal', 'clank'] }),

  expBass('Envelope Funk Bass', [pedals([['Auto-Funk', [0.8, 0.2, 0.5, 1]]]), bassAmp([2, 2, 0, 4, 5, 5, 6, 6, 4])], { keywords: ['envelope filter', 'funk'] }),
  expBass('Octave Sub Bass', [pedals([['Doctor Octave', [0, 0.7, 0.4]]]), bassAmp([2, 0, 0, 4, 6, 5, 5, 6, 4])], { keywords: ['octave', 'sub'] }),
  expBass('Chorus Fretless', [pedals([['Heaven Chorus', [0.3, 0.5, 0.45]]]), bassAmp([1, 4, 0, 3.5, 5.5, 6, 5, 6, 3])], { reverb: 0.15, keywords: ['chorus', 'fretless'] }),
  expBass('Synth-Bass Pedals', [pedals([['Doctor Octave', [0, 0.5, 0.4]], ['Auto-Funk', [0.9, 0.2, 0.7, 1]]]), bassAmp([2, 2, 0, 5, 6, 5, 5, 6, 5])], { keywords: ['synth', 'filter'] }),
];

// ---------------------------------------------------------------- Drums and Percussion, Studio Instruments

export const DRUM_AND_STUDIO_PATCHES: PatchDef[] = [
  drums('Punchy Kick', [eq({ hp: 30, low: 4, lowFreq: 60, lowMid: -4, lowMidFreq: 350, presence: 3, presenceFreq: 3500 }), comp(-18, 4, 'fet', 15, 80), fx('enveloper', { attackGain: 4, attackTime: 15 })], { reverb: 0.02, keywords: ['kick', 'bass drum'] }),
  drums('Tight Snare', [gate(-35, 80), eq({ hp: 80, lowMid: 2, lowMidFreq: 200, presence: 2, presenceFreq: 5000 }), comp(-20, 4, 'fet', 5, 90)], { reverb: 0.15, keywords: ['snare'] }),
  drums('Room Toms', [gate(-40, 200), eq({ hp: 50, low: 2, lowFreq: 100, lowMid: -3, lowMidFreq: 400 }), comp(-16, 3)], { reverb: 0.35, keywords: ['toms'] }),
  drums('Crisp Overheads', [eq({ hp: 200, high: 3 }), comp(-12, 2), fx('exciter', { freq: 7000, harmonics: 0.15 })], { reverb: 0.15, keywords: ['overheads', 'cymbals'] }),
  drums('Drum Bus Glue', [eq({ hp: 30, low: 1, high: 1.5 }), comp(-16, 2, 'vca', 30, 100)], { reverb: 0.12, keywords: ['bus', 'glue'] }),
  drums('Parallel Smash', [eq({ hp: 30, low: 2, high: 2 }), comp(-36, 20, 'fet', 1, 80, { mix: 0.4 })], { reverb: 0.1, keywords: ['parallel', 'compression', 'smash'] }),
  drums('Lo-Fi Drum Bus', [eq({ hp: 80, lp: 7000 }), fx('bitcrusher', { bits: 10, downsample: 3, mix: 0.5 }), fx('overdrive', { drive: 4, tone: 6000, level: -4 }), comp(-20, 4)], { reverb: 0.1, keywords: ['lo-fi', 'lofi', 'hip hop'] }),
  drums('Percussion Sparkle', [eq({ hp: 200, high: 4 }), fx('exciter', { freq: 6000, harmonics: 0.3 }), fx('stereo-spread', { order: 8, intensity: 0.5, lower: 500, upper: 12000 })], { reverb: 0.3, keywords: ['percussion', 'shaker', 'bright'] }),
  drums('Cajon Warmth', [eq({ low: 3, lowFreq: 80, lowMid: 1, lowMidFreq: 200, high: -1 }), comp(-16, 2.5)], { reverb: 0.2, keywords: ['cajon', 'hand drum'] }),
  drums('Gated 80s Snare', [eq({ hp: 80, lowMid: 2, lowMidFreq: 220, presence: 3, presenceFreq: 5000 }), comp(-20, 4, 'fet', 5, 80), space('Gated 80s', -6)], { reverb: 0, keywords: ['80s', 'gated reverb', 'snare'] }),

  studio('Horn Section Mic', 'brass', [eq({ hp: 80, mid: 2, midFreq: 1200, high: 2 }), comp(-18, 3), fx('stereo-spread', { order: 8, intensity: 0.3, lower: 300, upper: 10000 })], { reverb: 0.25, keywords: ['horns', 'brass'] }),
  studio('Solo Sax', 'saxophone', [eq({ hp: 90, lowMid: -2, high: 2 }), comp(-20, 3)], { reverb: 0.3, keywords: ['saxophone'] }),
  studio('Trumpet Bright', 'trumpet', [eq({ hp: 120, presence: 2, high: 3 }), comp(-16, 2.5)], { reverb: 0.25, keywords: ['trumpet'] }),
  studio('String Section Room', 'strings', [eq({ hp: 60, high: 1 }), comp(-12, 1.8), space('Recital Hall', -14)], { reverb: 0.2, keywords: ['strings', 'orchestra'] }),
  studio('Solo Violin', 'violin', [eq({ hp: 150, presence: -2, high: 1 }), comp(-16, 2)], { reverb: 0.3, keywords: ['violin', 'fiddle'] }),
  studio('Cello Warm', 'cello', [eq({ hp: 50, low: 2, lowFreq: 150, high: -1 }), comp(-14, 2)], { reverb: 0.3, keywords: ['cello'] }),
  studio('Flute Air', 'flute', [eq({ hp: 200, high: 3, highFreq: 9000 }), fx('exciter', { freq: 7000, harmonics: 0.2 }), comp(-16, 2)], { reverb: 0.3, keywords: ['flute'] }),
  studio('Piano Mic’d Stereo', 'grand-piano', [eq({ hp: 40, lowMid: -2, high: 1.5 }), comp(-14, 2), fx('direction-mixer', { input: 0, spread: 1.3 })], { reverb: 0.2, keywords: ['piano', 'acoustic piano'] }),
  studio('Upright Bass Mic', 'upright-bass', [eq({ hp: 35, low: 2, lowFreq: 80, lowMid: -3, lowMidFreq: 250, high: -2 }), comp(-18, 3)], { reverb: 0.1, keywords: ['double bass', 'upright'] }),
  studio('Harmonica Amp', 'harmonica', [amp([2, 2, 3, 1, 2, 6.5, 5, 7, 4, 1.5, 4, 6])], { reverb: 0.15, keywords: ['harmonica', 'blues harp'] }),
];

export const AUDIO_PATCHES: PatchDef[] = [...VOICE_PATCHES, ...ACOUSTIC_PATCHES, ...GUITAR_PATCHES, ...DRUM_AND_STUDIO_PATCHES];

/** New audio tracks: a microphone track starts with Natural Vocal, a guitar or bass track with Clean Combo (spec 6.1). */
export const DEFAULT_VOICE_PATCH_ID = 'audio/voice/natural-vocal';
export const DEFAULT_GUITAR_PATCH_ID = 'audio/electric-guitar-and-bass/clean-guitar/clean-combo';

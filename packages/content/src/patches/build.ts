import levels from './levels.json';
import { knob, send, toggle } from './smart';
import type { PatchDef, Processor, SmartControl, SmartLayout, SmartTarget } from './types';

/**
 * Patch builders for every engine (spec 13). Each builder gives the engine's default Smart Controls layout
 * (spec 13 heading: pianos, synths, organs, drums...) and applies the calibrated level offset from
 * levels.json so every patch sits near the same loudness.
 */
const LEVELS = levels as Record<string, number>;

export const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/['’′]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const patchId = (path: string[], name: string) => `${path.map(slug).join('/')}/${slug(name)}`;

const I = (param: string, min: number, max: number, curve: 'lin' | 'exp' = 'lin'): SmartTarget => ({ kind: 'instrument', param, min, max, curve });
const E = (slot: number, param: string, min: number, max: number, curve?: 'exp'): SmartTarget => ({ kind: 'effect', slot, param, min, max, ...(curve ? { curve } : {}) });
const L = (param: string, min: number, max: number, curve: 'lin' | 'exp' = 'lin'): SmartTarget => ({ kind: 'layer', param, min, max, curve });
const echoKnob = () => knob('echo', 'Delay', 0, send('echo'));
const reverbKnob = (def = 0.2) => knob('reverb', 'Reverb', def, send('reverb'));
export const fx = (typeId: string, state: Record<string, number> = {}): Processor => ({ typeId, state });

export interface Opts {
  icon?: string;
  keywords?: string[];
  sends?: { echo?: number; reverb?: number };
  /** Effects after the engine's own chain. */
  effects?: Processor[];
  /** Arpeggiator settings (turns it on). */
  arp?: Record<string, number>;
  /** A second instrument layered with the first, and a Smart Control for its level. */
  layer?: Processor;
  layerLabel?: string;
  fallback?: Processor;
  smart?: Record<string, number>;
  skin?: SmartLayout['skin'];
  /** Changes to the engine's standard effect chain, by slot (e.g. { 1: { threshold: -18 } }). */
  tweak?: Record<number, Record<string, number>>;
}

/** Starting level (dB) of each engine before calibration. */
const BASE_LEVEL: Record<string, number> = {
  sampler: 0, analog: -8, fm: -2, epiano: 0, organ: 0, pluck: 0, clav: 0, 'drum-machine': 0, drumkit: 0, wavetable: -2, vocal: 0, tapekeys: 0,
  'studio-strings': 0, 'studio-horns': 0,
};

interface Engine {
  typeId: string;
  state: Record<string, number>;
  /** Effects every patch of this engine starts with (Smart Controls may point at them). */
  chain?: Processor[];
  controls: SmartControl[];
  skin: SmartLayout['skin'];
}

function make(path: string[], name: string, engine: Engine, o: Opts): PatchDef {
  const id = patchId(path, name);
  const level = (engine.state.level ?? BASE_LEVEL[engine.typeId] ?? 0) + (LEVELS[id] ?? 0);
  const controls = [...engine.controls];
  if (o.layer) controls.splice(Math.max(0, controls.length - 2), 0, knob('layerLevel', o.layerLabel ?? 'Layer', 0.5, L('level', -30, 6)));
  return {
    id,
    name,
    path,
    trackType: 'instrument',
    icon: o.icon ?? 'keyboard',
    keywords: o.keywords ?? [],
    instrument: { typeId: engine.typeId, state: { ...engine.state, level } },
    fallback: o.fallback ?? null,
    effects: [...(engine.chain ?? []).map((p, i) => (o.tweak?.[i] ? { ...p, state: { ...p.state, ...o.tweak[i] } } : p)), ...(o.effects ?? [])],
    layout: { skin: o.skin ?? engine.skin, controls },
    sends: { reverb: 0.15, ...o.sends },
    smartDefaults: o.smart,
    ...(o.arp ? { arp: { typeId: 'arpeggiator', state: { on: 1, ...o.arp } } } : {}),
    ...(o.layer ? { layer: o.layer } : {}),
  };
}

// ---------------------------------------------------------------- E1 sampler (pianos and acoustic sounds)

/** Bass, Treble, Sustain, Compressor, Chorus, Delay, Reverb, Ambience (spec 13: sampler pianos). */
const SAMPLER_CHAIN = (): Processor[] => [
  fx('channel-eq', { lsFreq: 150, lsGain: 0, hsFreq: 6000, hsGain: 0 }),
  fx('compressor', { threshold: 0, ratio: 2.5, attack: 15, release: 150, model: 1 }),
  fx('chorus', { rate: 0.5, intensity: 0.4, mix: 0 }),
  fx('reverb', { size: 0.25, decay: 0.7, preDelay: 4, mix: 0.08 }),
];
const SAMPLER_CONTROLS: SmartControl[] = [
  knob('bass', 'Bass', 0.5, E(0, 'lsGain', -12, 12)),
  knob('treble', 'Treble', 0.5, E(0, 'hsGain', -12, 12)),
  knob('sustain', 'Sustain', 0.5, I('release', 0.1, 10, 'exp')),
  knob('compressor', 'Compressor', 0, E(1, 'threshold', 0, -36)),
  knob('chorus', 'Chorus', 0, E(2, 'mix', 0, 0.8)),
  echoKnob(),
  reverbKnob(),
  knob('ambience', 'Ambience', 0.2, E(3, 'mix', 0, 0.4)),
];
export function sampled(path: string[], name: string, program: number, params: Record<string, number> = {}, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'sampler', state: { bank: 0, program, ...params }, chain: SAMPLER_CHAIN(), controls: SAMPLER_CONTROLS, skin: 'wood' }, { fallback: standInFor(program, params.bank ?? 0), ...o });
}

/** The synth stand-in for a General MIDI program, by instrument family. */
export function standInFor(program: number, bank = 0): Processor {
  if (bank === 128) return STAND_IN.drums;
  const families = ['keys', 'mallet', 'organ', 'pluck', 'bass', 'strings', 'strings', 'brass', 'reed', 'flute', 'reed', 'strings', 'choir', 'pluck', 'mallet', 'drums'] as const;
  return STAND_IN[families[Math.floor(program / 8)] ?? 'keys'];
}

// ---------------------------------------------------------------- E2 analog synth

const SYNTH_CONTROLS: SmartControl[] = [
  knob('cutoff', 'Cutoff', 0.7, I('filter1Cutoff', 40, 18000, 'exp')),
  knob('resonance', 'Resonance', 0.15, I('filter1Res', 0, 0.95)),
  knob('attack', 'Attack', 0.05, I('ampAttack', 0.0005, 4, 'exp')),
  knob('release', 'Release', 0.3, I('ampRelease', 0.005, 6, 'exp')),
  knob('glide', 'Glide', 0, I('glide', 0.001, 1, 'exp')),
  knob('lfoRate', 'LFO Rate', 0.4, I('lfo1Rate', 0.05, 20, 'exp')),
  knob('lfoDepth', 'LFO Depth', 0, I('mod1Amount', 0, 0.6)),
  knob('drive', 'Drive', 0, I('drive', 0, 1)),
  knob('chorus', 'Chorus', 0.2, I('chorusMix', 0, 1)),
  echoKnob(),
  reverbKnob(0.15),
  toggle('mono', 'Mono', 0, I('voiceMode', 0, 2)),
];
export function analog(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'analog', state: { drift: 0.12, ...state }, controls: SYNTH_CONTROLS, skin: 'aluminium' }, { icon: 'synth', ...o });
}

// ---------------------------------------------------------------- E3 FM

const FM_CONTROLS: SmartControl[] = [
  knob('brightness', 'Brightness', 0.5, I('brightness', 0, 2)),
  knob('feedback', 'Feedback', 0, I('feedback', 0, 1)),
  knob('attack', 'Attack', 0.05, I('op1Attack', 0.0005, 4, 'exp')),
  knob('decay', 'Decay', 0.4, I('op1Decay', 0.005, 20, 'exp')),
  knob('release', 'Release', 0.3, I('op1Release', 0.005, 10, 'exp')),
  knob('tremolo', 'Tremolo', 0, I('tremolo', 0, 1)),
  knob('vibrato', 'Vibrato', 0, I('vibrato', 0, 1)),
  knob('cutoff', 'Cutoff', 1, I('cutoff', 200, 20000, 'exp')),
  echoKnob(),
  reverbKnob(),
];
export function fm(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'fm', state, controls: FM_CONTROLS, skin: 'aluminium' }, { icon: 'synth', ...o });
}

// ---------------------------------------------------------------- E4 wavetable

const WT_CONTROLS: SmartControl[] = [
  knob('position', 'Position', 0.3, I('osc1Position', 0, 1)),
  knob('motion', 'Motion', 0, I('lfoPosition', 0, 1)),
  knob('cutoff', 'Cutoff', 0.7, I('cutoff', 40, 20000, 'exp')),
  knob('resonance', 'Resonance', 0.15, I('resonance', 0, 1)),
  knob('attack', 'Attack', 0.05, I('ampAttack', 0.0005, 6, 'exp')),
  knob('release', 'Release', 0.3, I('ampRelease', 0.005, 10, 'exp')),
  knob('detune', 'Detune', 0.2, I('osc1Detune', 0, 1)),
  knob('drive', 'Drive', 0, I('drive', 0, 1)),
  echoKnob(),
  reverbKnob(),
];
export function wavetable(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'wavetable', state, controls: WT_CONTROLS, skin: 'aluminium' }, { icon: 'synth', ...o });
}

// ---------------------------------------------------------------- E5 organ

const ORGAN_CONTROLS: SmartControl[] = [
  ...["16'", "5⅓'", "8'", "4'", "2⅔'", "2'", "1⅗'", "1⅓'", "1'"].map((f, i) => knob(`drawbar${i + 1}`, f, 0, I(`drawbar${i + 1}`, 0, 8))),
  toggle('percussion', 'Percussion', 0, I('percussion', 0, 1)),
  toggle('vibrato', 'Vibrato/Chorus', 0, I('vibratoOn', 0, 1)),
  toggle('rotaryFast', 'Rotary Fast', 0, I('rotarySpeed', 0, 2)),
  knob('drive', 'Drive', 0.15, I('drive', 0, 1)),
  reverbKnob(),
];
export function organ(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'organ', state, controls: ORGAN_CONTROLS, skin: 'wood' }, { icon: 'organ', ...o });
}

// ---------------------------------------------------------------- E6 electric piano

const EP_CONTROLS: SmartControl[] = [
  knob('bell', 'Bell', 0.4, I('bell', 0, 1)),
  knob('bark', 'Bark', 0.4, I('pickup', 0, 1)),
  knob('decay', 'Decay', 0.5, I('decay', 0.2, 3, 'exp')),
  knob('tremDepth', 'Tremolo', 0, I('tremDepth', 0, 1)),
  knob('tremRate', 'Tremolo Rate', 0.5, I('tremRate', 0.3, 12, 'exp')),
  knob('drive', 'Drive', 0, I('drive', 0, 1)),
  knob('phaser', 'Phaser', 0, I('phaser', 0, 1)),
  knob('chorus', 'Chorus', 0, I('chorus', 0, 1)),
  knob('treble', 'Treble', 0.5, I('eqHigh', -12, 12)),
  reverbKnob(),
];
export function epiano(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'epiano', state, controls: EP_CONTROLS, skin: 'cream' }, { icon: 'electric-piano', ...o });
}

// ---------------------------------------------------------------- E7 clav

const CLAV_CONTROLS: SmartControl[] = [
  knob('pickups', 'Pickups', 0.67, I('pickups', 0, 3)),
  knob('damper', 'Damper', 0, I('damper', 0, 1)),
  knob('brightness', 'Brightness', 0.7, I('brightness', 0, 1)),
  knob('wah', 'Wah', 0, I('wah', 0, 1)),
  knob('phaser', 'Phaser', 0, I('phaser', 0, 1)),
  knob('drive', 'Drive', 0, I('drive', 0, 1)),
  echoKnob(),
  reverbKnob(0.1),
];
export function clav(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'clav', state, controls: CLAV_CONTROLS, skin: 'tolex' }, { icon: 'clav', ...o });
}

// ---------------------------------------------------------------- E8 tape keys

const TAPE_CONTROLS: SmartControl[] = [
  knob('blend', 'A/B Blend', 0, I('blend', 0, 1)),
  knob('wow', 'Wow', 0.35, I('wow', 0, 1)),
  knob('flutter', 'Flutter', 0.3, I('flutter', 0, 1)),
  knob('hiss', 'Hiss', 0.25, I('hiss', 0, 1)),
  knob('tone', 'Tone', 0.5, I('toneTape', 0, 1)),
  knob('length', 'Tape Length', 0.6, I('length', 2, 12)),
  echoKnob(),
  reverbKnob(0.25),
];
export function tape(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'tapekeys', state, controls: TAPE_CONTROLS, skin: 'wood' }, { icon: 'keyboard', ...o });
}

// ---------------------------------------------------------------- E9 acoustic kit, E10 drum machine

const KIT_CONTROLS: SmartControl[] = [
  knob('kick', 'Kick', 0.77, I('k0Level', -40, 12)),
  knob('snare', 'Snare', 0.77, I('k1Level', -40, 12), I('k2Level', -40, 12)),
  knob('hihat', 'Hi-Hat', 0.77, I('k3Level', -40, 12)),
  knob('toms', 'Toms', 0.77, I('k4Level', -40, 12), I('k5Level', -40, 12), I('k6Level', -40, 12)),
  knob('cymbals', 'Cymbals', 0.77, I('k7Level', -40, 12), I('k8Level', -40, 12), I('k9Level', -40, 12)),
  knob('percussion', 'Percussion', 0.77, I('k10Level', -40, 12), I('k11Level', -40, 12)),
  knob('compression', 'Compression', 0.2, I('compression', 0, 1)),
  knob('room', 'Room', 0.25, I('room', 0, 1)),
  knob('tone', 'Tone', 0.5, I('overheads', 0, 1)),
];
export function kit(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'drumkit', state: { bank: 128, ...state }, controls: KIT_CONTROLS, skin: 'console' }, { icon: 'drum-kit', sends: { reverb: 0.08 }, ...o });
}

const MACHINE_CONTROLS: SmartControl[] = [
  knob('kick', 'Kick', 0.9, I('p0Level', -60, 6)),
  knob('snare', 'Snare', 0.88, I('p1Level', -60, 6), I('p2Level', -60, 6)),
  knob('hats', 'Hi-Hats', 0.85, I('p4Level', -60, 6), I('p5Level', -60, 6)),
  knob('toms', 'Toms', 0.86, I('p6Level', -60, 6), I('p7Level', -60, 6), I('p8Level', -60, 6)),
  knob('cymbals', 'Cymbals', 0.8, I('p9Level', -60, 6), I('p10Level', -60, 6)),
  knob('percussion', 'Percussion', 0.82, I('p11Level', -60, 6), I('p12Level', -60, 6), I('p13Level', -60, 6), I('p14Level', -60, 6), I('p15Level', -60, 6)),
  knob('crush', 'Crush', 0, I('crush', 0, 1)),
  knob('punch', 'Punch', 0.3, I('punch', 0, 1)),
  knob('room', 'Room', 0.5, I('roomLevel', 0, 1)),
];
export function machine(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'drum-machine', state, controls: MACHINE_CONTROLS, skin: 'console' }, { icon: 'drum-machine', sends: { reverb: 0.05 }, ...o });
}

// ---------------------------------------------------------------- E11 plucked string

const PLUCK_CONTROLS: SmartControl[] = [
  knob('brightness', 'Brightness', 0.6, I('hardness', 0, 1)),
  knob('damping', 'Damping', 0.35, I('damping', 0, 1)),
  knob('position', 'Pick Position', 0.25, I('position', 0.03, 0.5)),
  knob('body', 'Body', 0.6, I('bodyMix', 0, 1)),
  knob('sustain', 'Sustain', 0.5, I('sustain', 0.2, 20, 'exp')),
  knob('sympathetic', 'Resonance', 0.2, I('sympathetic', 0, 1)),
  echoKnob(),
  reverbKnob(),
];
export function pluck(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'pluck', state, controls: PLUCK_CONTROLS, skin: 'wood' }, { icon: 'acoustic-guitar', ...o });
}

// ---------------------------------------------------------------- E12 studio strings and horns

const studioControls = (horns: boolean): SmartControl[] => [
  knob('articulation', 'Articulation', 0, I('articulation', 0, horns ? 8 : 9)),
  knob('dynamics', 'Dynamics', 0.75, I('dynamics', 0, 1)),
  knob('vibrato', 'Vibrato', 0.3, I('studioVibrato', 0, 1)),
  knob('section', 'Section Size', 0.6, I('sectionSize', 0, 1)),
  knob('attack', 'Attack', 0.3, I('attack', 0.1, 10, 'exp')),
  knob('release', 'Release', 0.3, I('release', 0.1, 10, 'exp')),
  reverbKnob(0.25),
];
export function studio(path: string[], name: string, horns: boolean, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: horns ? 'studio-horns' : 'studio-strings', state, controls: studioControls(horns), skin: 'wood' }, { icon: horns ? 'brass' : 'strings', ...o });
}

// ---------------------------------------------------------------- E13 vocal

const VOCAL_CONTROLS: SmartControl[] = [
  knob('vowel', 'Vowel', 0, I('vowel', 0, 4)),
  knob('motion', 'Motion', 0, I('vowelMotion', 0, 1)),
  knob('size', 'Size', 0.4, I('size', 0, 1)),
  knob('ensemble', 'Ensemble', 0.33, I('ensemble', 1, 16)),
  knob('breath', 'Breath', 0.15, I('breath', 0, 1)),
  knob('vibrato', 'Vibrato', 0.25, I('vibrato', 0, 1)),
  knob('attack', 'Attack', 0.3, I('attack', 0.005, 5, 'exp')),
  knob('release', 'Release', 0.3, I('release', 0.01, 8, 'exp')),
  reverbKnob(0.3),
];
export function vocal(path: string[], name: string, state: Record<string, number>, o: Opts = {}): PatchDef {
  return make(path, name, { typeId: 'vocal', state, controls: VOCAL_CONTROLS, skin: 'aluminium' }, { icon: 'choir', ...o });
}

// ---------------------------------------------------------------- shared fallbacks for sampled engines

const A = (state: Record<string, number>): Processor => ({ typeId: 'analog', state: { drift: 0.1, level: -8, ...state } });
/** Synth stand-ins used by sampled engines when the sample library is missing. */
export const STAND_IN = {
  strings: A({ osc1Wave: 0, osc2Wave: 0, osc2Level: 0.7, osc2Fine: 8, unisonVoices: 3, unisonDetune: 0.25, filter1Type: 1, filter1Cutoff: 2500, ampAttack: 0.25, ampSustain: 0.9, ampRelease: 0.6, chorusMix: 0.5 }),
  brass: A({ osc1Wave: 0, osc2Wave: 0, osc2Level: 0.6, osc2Fine: 6, filter1Type: 2, filter1Cutoff: 700, filter1Env: 0.5, fenvAttack: 0.06, fenvDecay: 0.4, fenvSustain: 0.5, ampAttack: 0.03, ampSustain: 0.85, ampRelease: 0.2, velFilter: 0.4 }),
  choir: A({ osc1Wave: 1, osc1Pw: 0.45, osc2Wave: 0, osc2Level: 0.5, osc2Fine: 7, unisonVoices: 2, filter1Type: 4, filter1Cutoff: 900, filter1Res: 0.35, ampAttack: 0.35, ampSustain: 0.9, ampRelease: 0.7, chorusMix: 0.6 }),
  flute: A({ osc1Wave: 3, noiseLevel: 0.06, noiseColor: 1, filter1Type: 0, filter1Cutoff: 4000, ampAttack: 0.05, ampSustain: 0.9, ampRelease: 0.2 }),
  keys: A({ osc1Wave: 1, osc1Pw: 0.3, osc2Wave: 0, osc2Level: 0.4, filter1Type: 2, filter1Cutoff: 900, filter1Env: 0.45, filter1Key: 0.5, fenvDecay: 0.7, fenvSustain: 0.1, ampAttack: 0.002, ampDecay: 2.5, ampSustain: 0.15, ampRelease: 0.35 }),
  mallet: A({ osc1Wave: 3, osc2Wave: 3, osc2Level: 0.25, osc2Octave: 2, ampAttack: 0.001, ampDecay: 1.2, ampSustain: 0, ampRelease: 0.6, filter1Type: 6 }),
  pluck: A({ osc1Wave: 0, osc2Wave: 1, osc2Level: 0.4, filter1Type: 2, filter1Cutoff: 500, filter1Env: 0.7, filter1Key: 0.6, fenvDecay: 0.35, fenvSustain: 0, ampAttack: 0.001, ampDecay: 1.8, ampSustain: 0, ampRelease: 0.3 }),
  bass: A({ osc1Wave: 0, subLevel: 0.6, filter1Type: 2, filter1Cutoff: 400, filter1Env: 0.4, fenvDecay: 0.3, fenvSustain: 0.2, ampAttack: 0.002, ampDecay: 1, ampSustain: 0.6, ampRelease: 0.12 }),
  reed: A({ osc1Wave: 1, osc1Pw: 0.25, filter1Type: 4, filter1Cutoff: 1400, filter1Res: 0.3, ampAttack: 0.04, ampSustain: 0.9, ampRelease: 0.15 }),
  organ: A({ osc1Wave: 3, osc2Wave: 3, osc2Level: 0.6, osc2Octave: 1, osc3Wave: 3, osc3Level: 0.35, osc3Octave: 2, filter1Type: 6, ampAttack: 0.004, ampSustain: 1, ampRelease: 0.05, chorusMix: 0.35 }),
  drums: A({ osc1Level: 0, noiseLevel: 1, filter1Type: 4, filter1Cutoff: 2500, filter1Key: 0.8, ampAttack: 0.0005, ampDecay: 0.18, ampSustain: 0, ampRelease: 0.12, subLevel: 0.6 }),
} as const;

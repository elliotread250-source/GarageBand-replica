import { MASTER_PATCHES } from './master';
import { AUDIO_PATCHES } from './audio';
import type { Processor } from '@gbr/model';
import { GM_KITS, GM_PROGRAMS } from './gm';
import levels from './levels.json';
import { samplerLayout } from './smart';
import { ACOUSTIC_PATCHES } from './cat-acoustic';
import { KEYS_PATCHES } from './cat-keys';
import { SYNTH_A_PATCHES } from './cat-synth-a';
import { SYNTH_B_PATCHES } from './cat-synth-b';
import { CINEMATIC_PATCHES, DRUM_PATCHES, WORLD_PATCHES } from './cat-world';
import type { PatchDef, SmartLayout } from './types';

/** Level offsets (dB) measured by tools/calibrate-patches.mjs so each patch sits near -16 dBFS RMS. */
const LEVELS = levels as Record<string, number>;

// ---------------------------------------------------------------- synthesised fallbacks

const A = (state: Record<string, number>): Processor => ({ typeId: 'analog', state: { drift: 0.1, level: -8, ...state } });

/** Stand-ins used when the General MIDI library is not installed, one per instrument family. */
export const FALLBACKS = {
  keys: A({ osc1Wave: 1, osc1Pw: 0.3, osc2Wave: 0, osc2Level: 0.4, filter1Type: 2, filter1Cutoff: 900, filter1Env: 0.45, filter1Key: 0.5, fenvDecay: 0.7, fenvSustain: 0.1, ampAttack: 0.002, ampDecay: 2.5, ampSustain: 0.15, ampRelease: 0.35, velAmp: 0.7, velFilter: 0.5 }),
  organ: A({ osc1Wave: 3, osc2Wave: 3, osc2Level: 0.6, osc2Octave: 1, osc3Wave: 3, osc3Level: 0.35, osc3Octave: 2, filter1Type: 6, ampAttack: 0.004, ampDecay: 0.1, ampSustain: 1, ampRelease: 0.05, velAmp: 0, chorusMix: 0.35 }),
  strings: A({ osc1Wave: 0, osc2Wave: 0, osc2Level: 0.7, osc2Fine: 8, unisonVoices: 3, unisonDetune: 0.25, filter1Type: 1, filter1Cutoff: 2500, ampAttack: 0.25, ampSustain: 0.9, ampRelease: 0.6, chorusMix: 0.5 }),
  brass: A({ osc1Wave: 0, osc2Wave: 0, osc2Level: 0.6, osc2Fine: 6, filter1Type: 2, filter1Cutoff: 700, filter1Env: 0.5, fenvAttack: 0.06, fenvDecay: 0.4, fenvSustain: 0.5, ampAttack: 0.03, ampSustain: 0.85, ampRelease: 0.2, velFilter: 0.4 }),
  reed: A({ osc1Wave: 1, osc1Pw: 0.25, filter1Type: 4, filter1Cutoff: 1400, filter1Res: 0.3, ampAttack: 0.04, ampSustain: 0.9, ampRelease: 0.15, lfo1Rate: 5, lfo1Fade: 0.4, mod1Source: 1, mod1Dest: 1, mod1Amount: 0.008 }),
  pipe: A({ osc1Wave: 3, noiseLevel: 0.06, noiseColor: 1, filter1Type: 0, filter1Cutoff: 4000, ampAttack: 0.05, ampSustain: 0.9, ampRelease: 0.2, lfo1Rate: 5, lfo1Fade: 0.5, mod1Source: 1, mod1Dest: 1, mod1Amount: 0.006 }),
  pluck: A({ osc1Wave: 0, osc2Wave: 1, osc2Level: 0.4, filter1Type: 2, filter1Cutoff: 500, filter1Env: 0.7, filter1Key: 0.6, fenvDecay: 0.35, fenvSustain: 0, ampAttack: 0.001, ampDecay: 1.8, ampSustain: 0, ampRelease: 0.3, velFilter: 0.5 }),
  bass: A({ osc1Wave: 0, osc1Octave: 0, subLevel: 0.6, filter1Type: 2, filter1Cutoff: 400, filter1Env: 0.4, fenvDecay: 0.3, fenvSustain: 0.2, ampAttack: 0.002, ampDecay: 1, ampSustain: 0.6, ampRelease: 0.12 }),
  mallet: A({ osc1Wave: 3, osc2Wave: 3, osc2Level: 0.25, osc2Octave: 2, osc2Semi: 0, ampAttack: 0.001, ampDecay: 1.2, ampSustain: 0, ampRelease: 0.6, filter1Type: 6 }),
  choir: A({ osc1Wave: 1, osc1Pw: 0.45, osc2Wave: 0, osc2Level: 0.5, osc2Fine: 7, unisonVoices: 2, filter1Type: 4, filter1Cutoff: 900, filter1Res: 0.35, ampAttack: 0.35, ampSustain: 0.9, ampRelease: 0.7, chorusMix: 0.6 }),
  drums: A({ osc1Level: 0, noiseLevel: 1, filter1Type: 4, filter1Cutoff: 2500, filter1Key: 0.8, ampAttack: 0.0005, ampDecay: 0.18, ampSustain: 0, ampRelease: 0.12, subLevel: 0.6, velAmp: 0.8 }),
} as const;
type Family = keyof typeof FALLBACKS;

/** Picks a fallback from the General MIDI program family. */
export function fallbackForProgram(program: number, bank = 0): Family {
  if (bank === 128) return 'drums';
  const family = Math.floor(program / 8);
  return (['keys', 'mallet', 'organ', 'pluck', 'bass', 'strings', 'strings', 'brass', 'reed', 'pipe', 'reed', 'strings', 'choir', 'pluck', 'mallet', 'drums'] as const)[family] ?? 'keys';
}

// ---------------------------------------------------------------- builders

interface Options {
  icon?: string;
  keywords?: string[];
  smart?: Record<string, number>;
  sends?: { echo?: number; reverb?: number };
  skin?: SmartLayout['skin'];
  bank?: number;
  fallback?: Family;
  /** Extra sampler parameters (attack, release, cutoff, width, tune...). */
  params?: Record<string, number>;
}

const slug = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function sampled(path: string[], name: string, program: number, o: Options = {}): PatchDef {
  const id = `${path.map(slug).join('/')}/${slug(name)}`;
  const bank = o.bank ?? 0;
  return {
    id,
    name,
    path,
    trackType: 'instrument',
    icon: o.icon ?? 'keyboard',
    keywords: o.keywords ?? [],
    instrument: { typeId: 'sampler', state: { bank, program, ...o.params, level: LEVELS[id] ?? 0 } },
    fallback: FALLBACKS[o.fallback ?? fallbackForProgram(program, bank)],
    effects: [],
    layout: samplerLayout(o.skin ?? 'wood'),
    sends: { reverb: 0.15, ...o.sends },
    smartDefaults: o.smart,
  };
}

// ---------------------------------------------------------------- the instrument library (spec 13.1-13.29)

/** Every designed instrument patch, in Library order. */
export const CURATED: PatchDef[] = [...KEYS_PATCHES, ...SYNTH_A_PATCHES, ...SYNTH_B_PATCHES, ...ACOUSTIC_PATCHES, ...DRUM_PATCHES, ...WORLD_PATCHES, ...CINEMATIC_PATCHES];

// ---------------------------------------------------------------- General MIDI bank (spec 13.30)

const LEGACY = ['Legacy', 'General MIDI'];
const LEGACY_KITS = ['Legacy', 'General MIDI Drum Kits'];

export const GENERAL_MIDI: PatchDef[] = [
  ...GM_PROGRAMS.map((name, program) => sampled(LEGACY, `${String(program + 1).padStart(3, '0')} ${name}`, program, { icon: 'keyboard', skin: 'wood' })),
  ...GM_KITS.map(([program, name]) => sampled(LEGACY_KITS, name, program, { bank: 128, icon: 'drum-kit', skin: 'console' })),
];

export const ALL_PATCHES: PatchDef[] = [...CURATED, ...GENERAL_MIDI];

const byId = new Map([...ALL_PATCHES, ...AUDIO_PATCHES, ...MASTER_PATCHES].map((p) => [p.id, p]));
// Projects from before the audio patch library named the dry audio patch differently.
byId.set('audio/no-effects', byId.get('audio/voice/no-effects')!);
export function findPatch(id: string): PatchDef | undefined {
  return byId.get(id);
}

/** Patch used by File > New templates and new software instrument tracks. */
export const DEFAULT_INSTRUMENT_PATCH_ID = 'electric-piano/classic-electric-piano';

/** The General MIDI patch for a program number (0-127), or the nearest GM drum kit for channel 10. */
export function generalMidiPatch(program: number, drums = false): PatchDef {
  const programs = GENERAL_MIDI.length - GM_KITS.length;
  if (drums) {
    let kit = 0;
    GM_KITS.forEach(([p], i) => {
      if (p <= program) kit = i;
    });
    return GENERAL_MIDI[programs + kit]!;
  }
  return GENERAL_MIDI[Math.max(0, Math.min(127, program))]!;
}

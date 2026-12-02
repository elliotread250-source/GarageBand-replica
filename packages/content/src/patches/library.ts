import { MASTER_PATCHES } from './master';
import { AUDIO_PATCHES } from './audio';
import type { Processor } from '@gbr/model';
import { GM_KITS, GM_PROGRAMS } from './gm';
import levels from './levels.json';
import { samplerLayout, synthLayout } from './smart';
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

function synth(path: string[], name: string, state: Record<string, number>, o: Options = {}): PatchDef {
  const id = `${path.map(slug).join('/')}/${slug(name)}`;
  return {
    id,
    name,
    path,
    trackType: 'instrument',
    icon: o.icon ?? 'synth',
    keywords: o.keywords ?? [],
    instrument: { typeId: 'analog', state: { drift: 0.12, ...state, level: (state.level ?? -8) + (LEVELS[id] ?? 0) } },
    effects: [],
    layout: synthLayout(),
    sends: { reverb: 0.15, ...o.sends },
    smartDefaults: o.smart,
  };
}

// ---------------------------------------------------------------- curated patches

const PIANO = ['Piano'];
const EP = ['Electric Piano'];
const ORGAN = ['Organ'];
const KEYS = ['Harpsichord and Keyboard Oddities'];
const MALLET = ['Mallet'];
const BASS = ['Bass'];
const GUITAR = ['Guitar'];
const ORCH = ['Orchestral'];
const REEDS = ['Woodwind and Solo Reeds'];
const WORLD = ['World'];
const SBASS = ['Synthesizer', 'Bass'];
const SLEAD = ['Synthesizer', 'Lead'];
const SPAD = ['Synthesizer', 'Pad'];
const SPLUCK = ['Synthesizer', 'Plucked'];
const SCLASSIC = ['Synthesizer', 'Classics'];
const SFX = ['Synthesizer', 'FX'];
const DRUMS = ['Drum Kit'];
const EDRUMS = ['Electronic Drum Kit'];

const pianoIcon = { icon: 'grand-piano' };

export const CURATED: PatchDef[] = [
  // Piano
  sampled(PIANO, 'Concert Grand', 0, { ...pianoIcon, keywords: ['bright', 'wide'], sends: { reverb: 0.22 } }),
  sampled(PIANO, 'Studio Grand', 0, { ...pianoIcon, params: { cutoff: -6, width: 0.8 }, sends: { reverb: 0.12 } }),
  sampled(PIANO, 'Mellow Grand', 0, { ...pianoIcon, params: { cutoff: -26, velSens: 0.8 }, sends: { reverb: 0.2 } }),
  sampled(PIANO, 'Bright Pop Grand', 1, { ...pianoIcon, params: { velSens: 0.6 }, sends: { reverb: 0.12 } }),
  sampled(PIANO, 'Jazz Grand', 0, { ...pianoIcon, params: { cutoff: -10, width: 0.6 }, sends: { reverb: 0.06 } }),
  sampled(PIANO, 'Classical Hall Grand', 0, { ...pianoIcon, params: { width: 1.2, release: 1.6 }, sends: { reverb: 0.45 } }),
  sampled(PIANO, 'Upright Piano', 0, { ...pianoIcon, params: { cutoff: -16, width: 0.5, release: 0.6 }, sends: { reverb: 0.1 } }),
  sampled(PIANO, 'Felt Piano', 0, { ...pianoIcon, params: { cutoff: -34, attack: 2.5, velSens: 0.7 }, sends: { reverb: 0.25 } }),
  sampled(PIANO, 'Honky-Tonk Piano', 3, { ...pianoIcon, sends: { reverb: 0.1 } }),
  sampled(PIANO, 'Piano on a Stage', 0, { ...pianoIcon, params: { width: 1.3 }, sends: { reverb: 0.5, echo: 0.08 } }),
  // Electric Piano
  sampled(EP, 'Classic Electric Piano', 4, { icon: 'electric-piano', skin: 'cream', sends: { reverb: 0.15 } }),
  sampled(EP, 'Bell Tine', 4, { icon: 'electric-piano', skin: 'cream', params: { cutoff: 8, velSens: 0.7 } }),
  sampled(EP, 'Mellow Late Night', 4, { icon: 'electric-piano', skin: 'cream', params: { cutoff: -20, release: 1.5 }, sends: { reverb: 0.3 } }),
  sampled(EP, 'Digital FM Piano', 5, { icon: 'electric-piano', skin: 'cream' }),
  sampled(EP, 'FM Ballad Keys', 5, { icon: 'electric-piano', skin: 'cream', params: { release: 1.8, width: 1.3 }, sends: { reverb: 0.4, echo: 0.12 } }),
  sampled(EP, 'Electric Grand', 2, { icon: 'electric-piano', skin: 'cream', sends: { reverb: 0.2 } }),
  // Organ
  sampled(ORGAN, 'Classic Rock Organ', 18, { icon: 'organ', skin: 'cream', sends: { reverb: 0.12 } }),
  sampled(ORGAN, 'Jazz Organ', 16, { icon: 'organ', skin: 'cream', params: { cutoff: -8 }, sends: { reverb: 0.1 } }),
  sampled(ORGAN, 'Percussive Organ', 17, { icon: 'organ', skin: 'cream' }),
  sampled(ORGAN, 'Cathedral Pipe Organ', 19, { icon: 'pipe-organ', skin: 'wood', sends: { reverb: 0.6 } }),
  sampled(ORGAN, 'Reed Pump Organ', 20, { icon: 'organ', skin: 'wood' }),
  sampled(ORGAN, 'Accordion-style Organ', 21, { icon: 'accordion', skin: 'wood' }),
  // Keyboard oddities
  sampled(KEYS, 'Classic Clav', 7, { icon: 'clav', skin: 'cream', sends: { reverb: 0.08 } }),
  sampled(KEYS, 'Harpsichord', 6, { icon: 'harpsichord' }),
  sampled(KEYS, 'Celesta', 8, { icon: 'celesta', sends: { reverb: 0.3 } }),
  sampled(KEYS, 'Music Box', 10, { icon: 'music-box', sends: { reverb: 0.35 } }),
  sampled(KEYS, 'Toy Piano', 10, { icon: 'music-box', params: { transpose: 12, cutoff: -8 } }),
  // Mallet
  sampled(MALLET, 'Vibraphone', 11, { icon: 'vibraphone', sends: { reverb: 0.25 } }),
  sampled(MALLET, 'Marimba', 12, { icon: 'marimba' }),
  sampled(MALLET, 'Xylophone', 13, { icon: 'marimba' }),
  sampled(MALLET, 'Glockenspiel', 9, { icon: 'glockenspiel', sends: { reverb: 0.25 } }),
  sampled(MALLET, 'Tubular Bells', 14, { icon: 'bells', sends: { reverb: 0.4 } }),
  sampled(MALLET, 'Steel Drums', 114, { icon: 'steel-drum' }),
  sampled(MALLET, 'Kalimba', 108, { icon: 'kalimba' }),
  // Bass
  sampled(BASS, 'Fingerstyle Electric Bass', 33, { icon: 'bass-guitar', sends: { reverb: 0.04 } }),
  sampled(BASS, 'Picked Electric Bass', 34, { icon: 'bass-guitar', sends: { reverb: 0.04 } }),
  sampled(BASS, 'Fretless Bass', 35, { icon: 'bass-guitar', sends: { reverb: 0.08 } }),
  sampled(BASS, 'Slap Bass', 36, { icon: 'bass-guitar', sends: { reverb: 0.04 } }),
  sampled(BASS, 'Upright Jazz Bass', 32, { icon: 'upright-bass', sends: { reverb: 0.08 } }),
  // Guitar
  sampled(GUITAR, 'Nylon Classical Guitar', 24, { icon: 'acoustic-guitar' }),
  sampled(GUITAR, 'Steel-String Acoustic', 25, { icon: 'acoustic-guitar' }),
  sampled(GUITAR, 'Warm Jazz Guitar', 26, { icon: 'electric-guitar', params: { cutoff: -12 } }),
  sampled(GUITAR, 'Clean Electric Guitar', 27, { icon: 'electric-guitar' }),
  sampled(GUITAR, 'Muted Electric Guitar', 28, { icon: 'electric-guitar' }),
  sampled(GUITAR, 'Crunch Electric', 29, { icon: 'electric-guitar' }),
  sampled(GUITAR, 'Lead Distortion Guitar', 30, { icon: 'electric-guitar', sends: { echo: 0.15 } }),
  sampled(GUITAR, 'Electric Harmonics', 31, { icon: 'electric-guitar', sends: { reverb: 0.3 } }),
  // Orchestral
  sampled(ORCH, 'String Ensemble', 48, { icon: 'strings', sends: { reverb: 0.35 } }),
  sampled(ORCH, 'Chamber Strings', 49, { icon: 'strings', params: { width: 0.8 }, sends: { reverb: 0.25 } }),
  sampled(ORCH, 'Tremolo Strings', 44, { icon: 'strings', sends: { reverb: 0.35 } }),
  sampled(ORCH, 'Pizzicato Strings', 45, { icon: 'strings', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Solo Violin', 40, { icon: 'violin', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Solo Viola', 41, { icon: 'violin', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Solo Cello', 42, { icon: 'cello', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Solo Double Bass', 43, { icon: 'upright-bass', sends: { reverb: 0.25 } }),
  sampled(ORCH, 'Harp', 46, { icon: 'harp', sends: { reverb: 0.35 } }),
  sampled(ORCH, 'Timpani', 47, { icon: 'timpani', sends: { reverb: 0.35 } }),
  sampled(ORCH, 'Trumpet', 56, { icon: 'trumpet', sends: { reverb: 0.25 } }),
  sampled(ORCH, 'Muted Trumpet', 59, { icon: 'trumpet', sends: { reverb: 0.25 } }),
  sampled(ORCH, 'Trombone', 57, { icon: 'trombone', sends: { reverb: 0.25 } }),
  sampled(ORCH, 'Tuba', 58, { icon: 'tuba', sends: { reverb: 0.25 } }),
  sampled(ORCH, 'French Horn', 60, { icon: 'french-horn', sends: { reverb: 0.35 } }),
  sampled(ORCH, 'Full Brass Section', 61, { icon: 'brass', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Piccolo', 72, { icon: 'flute', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Flute', 73, { icon: 'flute', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Oboe', 68, { icon: 'oboe', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'English Horn', 69, { icon: 'oboe', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Clarinet', 71, { icon: 'clarinet', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Bassoon', 70, { icon: 'bassoon', sends: { reverb: 0.3 } }),
  sampled(ORCH, 'Mixed Choir Aahs', 52, { icon: 'choir', sends: { reverb: 0.45 } }),
  sampled(ORCH, 'Choir Oohs', 53, { icon: 'choir', sends: { reverb: 0.45 } }),
  // Woodwind and solo reeds
  sampled(REEDS, 'Soprano Sax', 64, { icon: 'saxophone', skin: 'rack' }),
  sampled(REEDS, 'Alto Sax', 65, { icon: 'saxophone', skin: 'rack' }),
  sampled(REEDS, 'Tenor Sax', 66, { icon: 'saxophone', skin: 'rack' }),
  sampled(REEDS, 'Baritone Sax', 67, { icon: 'saxophone', skin: 'rack' }),
  sampled(REEDS, 'Harmonica', 22, { icon: 'harmonica', skin: 'rack' }),
  sampled(REEDS, 'Accordion', 21, { icon: 'accordion', skin: 'rack' }),
  // World
  sampled(WORLD, 'Sitar', 104, { icon: 'sitar' }),
  sampled(WORLD, 'Banjo', 105, { icon: 'banjo' }),
  sampled(WORLD, 'Shamisen', 106, { icon: 'shamisen' }),
  sampled(WORLD, 'Koto', 107, { icon: 'koto' }),
  sampled(WORLD, 'Bagpipes', 109, { icon: 'bagpipes' }),
  sampled(WORLD, 'Fiddle', 110, { icon: 'violin' }),
  sampled(WORLD, 'Shehnai', 111, { icon: 'oboe' }),
  sampled(WORLD, 'Pan Flute', 75, { icon: 'pan-flute', sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Tin Whistle', 78, { icon: 'flute' }),
  sampled(WORLD, 'Recorder', 74, { icon: 'flute' }),
  sampled(WORLD, 'Shakuhachi', 77, { icon: 'flute', sends: { reverb: 0.35 } }),
  sampled(WORLD, 'Taiko Drums', 116, { icon: 'taiko', sends: { reverb: 0.3 } }),
  // Drum kits from the General MIDI library (the Drummer's own kits arrive in Phase 7)
  sampled(DRUMS, 'Studio Standard Kit', 0, { bank: 128, icon: 'drum-kit', skin: 'console', sends: { reverb: 0.1 } }),
  sampled(DRUMS, 'Live Room Kit', 8, { bank: 128, icon: 'drum-kit', skin: 'console', sends: { reverb: 0.2 } }),
  sampled(DRUMS, 'Arena Power Kit', 16, { bank: 128, icon: 'drum-kit', skin: 'console', sends: { reverb: 0.25 } }),
  sampled(DRUMS, 'Jazz Ride Kit', 32, { bank: 128, icon: 'drum-kit', skin: 'console', sends: { reverb: 0.12 } }),
  sampled(DRUMS, 'Brush Kit', 40, { bank: 128, icon: 'drum-kit', skin: 'console', sends: { reverb: 0.15 } }),
  sampled(EDRUMS, 'Eighties Drum Computer', 24, { bank: 128, icon: 'drum-machine', skin: 'console' }),
  sampled(EDRUMS, 'Boom Box Kit', 25, { bank: 128, icon: 'drum-machine', skin: 'console' }),
  // Synthesizer: Bass
  synth(SBASS, 'Sub Bass', { osc1Wave: 3, osc1Octave: -1, subLevel: 0.3, filter1Type: 6, ampAttack: 0.003, ampSustain: 1, ampRelease: 0.08, voiceMode: 1, velAmp: 0.3, chorusMix: 0, drift: 0 }),
  synth(SBASS, 'Analog Saw Bass', { osc1Wave: 0, osc1Octave: -1, osc2Wave: 0, osc2Level: 0.6, osc2Fine: -7, filter1Type: 2, filter1Cutoff: 600, filter1Env: 0.35, fenvDecay: 0.25, fenvSustain: 0.25, ampSustain: 0.8, ampRelease: 0.1, voiceMode: 1 }),
  synth(SBASS, 'Square Bass', { osc1Wave: 1, osc1Octave: -1, osc1Pw: 0.5, subLevel: 0.4, filter1Type: 2, filter1Cutoff: 900, filter1Env: 0.2, ampSustain: 0.85, ampRelease: 0.1, voiceMode: 1 }),
  synth(SBASS, 'Classic Mono Bass', { osc1Wave: 0, osc1Octave: -1, subLevel: 0.5, filter1Type: 2, filter1Cutoff: 280, filter1Res: 0.35, filter1Env: 0.6, fenvDecay: 0.22, fenvSustain: 0.05, ampSustain: 0.7, ampRelease: 0.08, voiceMode: 2, glide: 0.04 }),
  synth(SBASS, 'Acid Bass', { osc1Wave: 0, osc1Octave: -1, filter1Type: 1, filter1Cutoff: 350, filter1Res: 0.82, filter1Env: 0.7, fenvDecay: 0.18, fenvSustain: 0.05, filter1Drive: 0.5, ampSustain: 0.85, ampRelease: 0.06, voiceMode: 2, glide: 0.06, velFilter: 0.6 }),
  synth(SBASS, 'Reese Bass', { osc1Wave: 0, osc1Octave: -1, osc2Wave: 0, osc2Level: 0.9, osc2Octave: -1, osc2Fine: 14, unisonVoices: 2, unisonDetune: 0.15, filter1Type: 2, filter1Cutoff: 700, ampSustain: 1, ampRelease: 0.12, voiceMode: 1, drive: 0.2 }),
  synth(SBASS, 'Wobble Bass', { osc1Wave: 0, osc1Octave: -1, osc2Wave: 1, osc2Level: 0.7, osc2Octave: -1, filter1Type: 2, filter1Cutoff: 500, filter1Res: 0.5, lfo1Sync: 1, lfo1Division: 8, mod1Source: 1, mod1Dest: 6, mod1Amount: 0.55, ampSustain: 1, ampRelease: 0.08, voiceMode: 1, drive: 0.35 }),
  synth(SBASS, 'Pluck Bass', { osc1Wave: 0, osc1Octave: -1, osc2Wave: 1, osc2Level: 0.5, osc2Octave: -1, filter1Type: 2, filter1Cutoff: 300, filter1Env: 0.6, fenvDecay: 0.12, fenvSustain: 0, ampDecay: 0.6, ampSustain: 0.2, ampRelease: 0.1, voiceMode: 1 }),
  // Synthesizer: Lead
  synth(SLEAD, 'Classic Saw Lead', { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.6, osc2Fine: 9, filter1Type: 2, filter1Cutoff: 3500, filter1Env: 0.2, ampSustain: 0.9, ampRelease: 0.15, voiceMode: 2, glide: 0.03, lfo1Rate: 5.5, lfo1Fade: 0.5, mod1Source: 1, mod1Dest: 1, mod1Amount: 0.006 }, { sends: { echo: 0.15, reverb: 0.15 } }),
  synth(SLEAD, 'Square Lead', { osc1Wave: 1, osc1Pw: 0.5, filter1Type: 2, filter1Cutoff: 3000, ampSustain: 0.9, ampRelease: 0.12, voiceMode: 2 }, { sends: { echo: 0.12 } }),
  synth(SLEAD, 'Mono Glide Lead', { osc1Wave: 0, osc2Wave: 1, osc2Level: 0.5, osc2Octave: 1, filter1Type: 2, filter1Cutoff: 2400, filter1Res: 0.3, ampSustain: 0.9, ampRelease: 0.2, voiceMode: 2, glide: 0.15 }, { sends: { echo: 0.2 } }),
  synth(SLEAD, 'Sync Lead', { osc1Wave: 0, osc2Wave: 0, osc2Level: 1, osc1Level: 0, sync: 1, osc2Semi: 7, mod1Source: 4, mod1Dest: 3, mod1Amount: 0.5, fenvDecay: 0.6, fenvSustain: 0.2, filter1Type: 2, filter1Cutoff: 5000, ampSustain: 0.9, voiceMode: 2 }, { sends: { echo: 0.12 } }),
  synth(SLEAD, 'Soft Sine Lead', { osc1Wave: 3, osc2Wave: 2, osc2Level: 0.25, osc2Octave: 1, filter1Type: 6, ampAttack: 0.02, ampSustain: 1, ampRelease: 0.3, voiceMode: 2, glide: 0.05, lfo1Rate: 5, lfo1Fade: 0.6, mod1Source: 1, mod1Dest: 1, mod1Amount: 0.006 }, { sends: { echo: 0.2, reverb: 0.25 } }),
  synth(SLEAD, 'Detuned Super Saw Lead', { osc1Wave: 0, unisonVoices: 7, unisonDetune: 0.35, unisonSpread: 0.9, filter1Type: 2, filter1Cutoff: 6000, ampSustain: 0.9, ampRelease: 0.25 }, { sends: { reverb: 0.3, echo: 0.15 } }),
  synth(SLEAD, 'Chiptune Lead', { osc1Wave: 1, osc1Pw: 0.125, filter1Type: 6, ampAttack: 0.0005, ampSustain: 1, ampRelease: 0.02, voiceMode: 1, drift: 0, chorusMix: 0 }, { sends: { reverb: 0.05 } }),
  synth(SLEAD, 'Fifths Lead', { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.8, osc2Semi: 7, filter1Type: 2, filter1Cutoff: 2800, filter1Env: 0.25, ampSustain: 0.9, voiceMode: 2 }, { sends: { echo: 0.12 } }),
  // Synthesizer: Pad
  synth(SPAD, 'Warm Analog Pad', { osc1Wave: 0, osc2Wave: 1, osc2Level: 0.6, osc2Fine: 8, filter1Type: 2, filter1Cutoff: 1400, ampAttack: 0.6, ampSustain: 0.9, ampRelease: 1.2, chorusMix: 0.5, level: -10 }, { sends: { reverb: 0.35 } }),
  synth(SPAD, 'Slow Strings Pad', { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.8, osc2Fine: 10, unisonVoices: 3, unisonDetune: 0.2, filter1Type: 1, filter1Cutoff: 2200, ampAttack: 1.2, ampSustain: 0.9, ampRelease: 1.5, chorusMix: 0.6, level: -10 }, { sends: { reverb: 0.4 } }),
  synth(SPAD, 'Dark Pad', { osc1Wave: 0, osc2Wave: 2, osc2Level: 0.6, osc2Octave: -1, filter1Type: 2, filter1Cutoff: 500, filter1Res: 0.25, ampAttack: 0.9, ampSustain: 0.9, ampRelease: 2, chorusMix: 0.3, level: -10 }, { sends: { reverb: 0.45 } }),
  synth(SPAD, 'Bright Airy Pad', { osc1Wave: 0, osc2Wave: 1, osc2Level: 0.5, osc2Octave: 1, noiseLevel: 0.12, noiseColor: 1, filter1Type: 2, filter1Cutoff: 6000, ampAttack: 0.8, ampSustain: 0.85, ampRelease: 1.8, chorusMix: 0.6, level: -11 }, { sends: { reverb: 0.5 } }),
  synth(SPAD, 'Sweep Pad', { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.7, osc2Fine: 12, filter1Type: 2, filter1Cutoff: 900, filter1Res: 0.45, lfo1Rate: 0.12, mod1Source: 1, mod1Dest: 6, mod1Amount: 0.5, ampAttack: 0.7, ampSustain: 0.9, ampRelease: 1.6, chorusMix: 0.5, level: -10 }, { sends: { reverb: 0.45 } }),
  synth(SPAD, 'PWM Pad', { osc1Wave: 1, osc2Wave: 1, osc2Level: 0.8, osc2Fine: 6, lfo1Rate: 0.6, mod1Source: 1, mod1Dest: 5, mod1Amount: 0.6, filter1Type: 2, filter1Cutoff: 2000, ampAttack: 0.5, ampSustain: 0.9, ampRelease: 1.3, chorusMix: 0.4, level: -10 }, { sends: { reverb: 0.4 } }),
  synth(SPAD, 'Detuned Saw Pad', { osc1Wave: 0, unisonVoices: 6, unisonDetune: 0.3, unisonSpread: 1, filter1Type: 2, filter1Cutoff: 2500, ampAttack: 0.4, ampSustain: 0.9, ampRelease: 1.4, level: -11 }, { sends: { reverb: 0.4 } }),
  // Synthesizer: Plucked
  synth(SPLUCK, 'Analog Pluck', { osc1Wave: 0, osc2Wave: 1, osc2Level: 0.5, osc2Fine: 6, filter1Type: 2, filter1Cutoff: 600, filter1Env: 0.6, fenvDecay: 0.2, fenvSustain: 0, ampDecay: 0.6, ampSustain: 0, ampRelease: 0.3 }, { sends: { echo: 0.15, reverb: 0.25 } }),
  synth(SPLUCK, 'Short Saw Pluck', { osc1Wave: 0, filter1Type: 2, filter1Cutoff: 800, filter1Env: 0.55, fenvDecay: 0.1, fenvSustain: 0, ampDecay: 0.25, ampSustain: 0, ampRelease: 0.1 }, { sends: { echo: 0.2 } }),
  synth(SPLUCK, 'Sine Pluck', { osc1Wave: 3, osc2Wave: 3, osc2Level: 0.3, osc2Octave: 1, filter1Type: 6, ampDecay: 0.5, ampSustain: 0, ampRelease: 0.4 }, { sends: { reverb: 0.3, echo: 0.15 } }),
  // Synthesizer: Classics
  synth(SCLASSIC, 'Classic Poly Synth', { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.7, osc2Fine: 7, filter1Type: 2, filter1Cutoff: 1800, filter1Env: 0.3, fenvDecay: 0.6, fenvSustain: 0.4, ampAttack: 0.01, ampSustain: 0.85, ampRelease: 0.4, chorusMix: 0.45 }, { sends: { reverb: 0.25 } }),
  synth(SCLASSIC, 'Brass Poly', { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.8, osc2Fine: 5, filter1Type: 2, filter1Cutoff: 500, filter1Env: 0.6, fenvAttack: 0.08, fenvDecay: 0.5, fenvSustain: 0.45, ampAttack: 0.04, ampSustain: 0.9, ampRelease: 0.25 }, { sends: { reverb: 0.2 } }),
  synth(SCLASSIC, 'String Machine', { osc1Wave: 0, osc1Octave: 0, osc2Wave: 0, osc2Level: 0.6, osc2Octave: 1, filter1Type: 2, filter1Cutoff: 3000, ampAttack: 0.15, ampSustain: 0.9, ampRelease: 0.6, chorusMix: 0.9, chorusDepth: 0.8, level: -10 }, { sends: { reverb: 0.3 } }),
  // Synthesizer: FX
  synth(SFX, 'Wind', { osc1Level: 0, noiseLevel: 1, noiseColor: 1, filter1Type: 4, filter1Cutoff: 700, filter1Res: 0.6, lfo1Rate: 0.2, mod1Source: 1, mod1Dest: 6, mod1Amount: 0.6, ampAttack: 1.2, ampSustain: 1, ampRelease: 2, level: -10 }, { sends: { reverb: 0.4 } }),
  synth(SFX, 'Riser', { osc1Level: 0.4, osc1Wave: 0, noiseLevel: 0.9, filter1Type: 2, filter1Cutoff: 200, filter1Env: 0.9, fenvAttack: 4, fenvSustain: 1, ampAttack: 3, ampSustain: 1, ampRelease: 0.5, level: -10 }, { sends: { reverb: 0.4 } }),
];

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

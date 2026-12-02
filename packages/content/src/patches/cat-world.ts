import { analog, fm, fx, kit, machine, pluck, sampled, vocal, wavetable } from './build';
import { DST, F, SRC, T, W, fmOps, syn, wt } from './synth-dsl';
import type { PatchDef } from './types';

/** Spec 13.25-13.29: Drum Kit, Electronic Drum Kit, Percussion, World, Cinematic. */
const KIT = ['Drum Kit'];
const EKIT = ['Electronic Drum Kit'];
const PERC = ['Percussion'];
const WORLD = ['World'];
const CINE = ['Cinematic'];

/** Kit indices of the acoustic kit engine (E9). */
const K = { standard: 0, room: 1, power: 2, jazz: 3, brush: 4, electronic: 5, orchestra: 6 } as const;
/** Swap one piece for another kit's (k{n}Kit): 0 keeps the kit, else kit index + 1. */
const from = (kitIndex: number) => kitIndex + 1;
/** Group levels for the kit's Smart Controls (pieces under one knob share a level). */
const kitLevels = (l: { kick?: number; snare?: number; hat?: number; toms?: number; cym?: number; perc?: number }): Record<string, number> => {
  const out: Record<string, number> = {};
  const put = (ids: number[], v?: number) => v !== undefined && ids.forEach((i) => (out[`k${i}Level`] = v));
  put([0], l.kick); put([1, 2], l.snare); put([3], l.hat); put([4, 5, 6], l.toms); put([7, 8, 9], l.cym); put([10, 11], l.perc);
  return out;
};
/** Same for the drum machine's pads (E10). */
const padLevels = (l: { kick?: number; snare?: number; hats?: number; toms?: number; cym?: number; perc?: number }): Record<string, number> => {
  const out: Record<string, number> = {};
  const put = (ids: number[], v?: number) => v !== undefined && ids.forEach((i) => (out[`p${i}Level`] = v));
  put([0], l.kick); put([1, 2], l.snare); put([4, 5], l.hats); put([6, 7, 8], l.toms); put([9, 10], l.cym); put([11, 12, 13, 14, 15], l.perc);
  return out;
};
/** A membrane drum from two FM operators with a fast pitch-ish drop (the modulator's decay). */
const membrane = (ratio: number, decay: number, mod: number, extra: Record<string, number> = {}) =>
  fmOps(5, [[1, 1, 0.001, decay, 0, decay * 0.6, 0.6], [ratio, mod, 0.001, decay * 0.15, 0, 0.05, 0.8], [1.5, 0.2, 0.001, decay * 0.5, 0, decay * 0.4, 0.5], [2.3, 0.15, 0.001, decay * 0.3, 0, 0.1, 0.6]], { ...extra });
const metallic = (ratio: number, decay: number, mod = 0.5) =>
  fmOps(4, [[1, 1, 0.001, decay, 0, decay * 0.5, 0.4], [ratio, mod, 0.001, decay * 0.7, 0, decay * 0.4, 0.7], [1.003, 0.6, 0.001, decay * 0.9, 0, decay * 0.5, 0.4], [ratio * 1.51, mod * 0.6, 0.001, decay * 0.4, 0, decay * 0.3, 0.6]], { spread: 0.6 });
const verb = (mix = 0.35, decay = 4) => fx('reverb', { size: 0.85, decay, preDelay: 25, mix });

export const DRUM_PATCHES: PatchDef[] = [
  // 13.25 Drum Kit (E9)
  kit(KIT, 'Studio Standard Kit', { kit: K.standard }, { keywords: ['standard', 'all-round', 'pop'] }),
  kit(KIT, 'Big Room Kit', { kit: K.room, room: 0.55, roomSize: 0.7, overheads: 0.6 }, { keywords: ['room', 'big', 'live'] }),
  kit(KIT, 'Power Rock Kit', { kit: K.power, compression: 0.5, room: 0.4, kickMic: 0.7 }, { keywords: ['rock', 'power', 'loud'] }),
  kit(KIT, 'Jazz Club Kit', { kit: K.jazz, room: 0.3, compression: 0.05, overheads: 0.7 }, { keywords: ['jazz', 'ride', 'club'] }),
  kit(KIT, 'Brushes Kit', { kit: K.brush, room: 0.3, compression: 0.1 }, { keywords: ['brushes', 'soft', 'ballad'] }),
  kit(KIT, 'Vintage Sixties Kit', { kit: K.room, overheads: 0.25, room: 0.35, roomSize: 0.3, k1Tune: 2, k2Tune: 2, k0Tune: 2, kickMic: 0.2 }, { keywords: ['vintage', '60s', 'retro'] }),
  kit(KIT, 'Tight Funk Kit', { kit: K.standard, k1Tune: 3, k2Tune: 3, k1Decay: 0.5, k2Decay: 0.5, k0Decay: 0.5, room: 0.1, compression: 0.45, snareTone: 0.3 }, { keywords: ['funk', 'tight', 'dry'] }),
  kit(KIT, 'Dry Pop Kit', { kit: K.standard, room: 0.05, compression: 0.35, overheads: 0.4 }, { keywords: ['pop', 'dry', 'modern'] }),
  kit(KIT, 'Stadium Kit', { kit: K.power, room: 0.75, roomSize: 0.95, compression: 0.55, kickMic: 0.8 }, { keywords: ['stadium', 'arena', 'huge'], sends: { reverb: 0.2 } }),
  kit(KIT, 'Garage Kit', { kit: K.room, room: 0.6, roomSize: 0.45, compression: 0.7, overheads: 0.75 }, { keywords: ['garage', 'trashy', 'raw'] }),
  kit(KIT, 'Indie Kit', { kit: K.standard, k1Kit: from(K.room), k2Kit: from(K.room), room: 0.4, compression: 0.3, k0Tune: -1 }, { keywords: ['indie', 'alternative'] }),
  kit(KIT, 'Soul Kit', { kit: K.jazz, k0Kit: from(K.standard), room: 0.25, compression: 0.3, k1Decay: 0.6, k2Decay: 0.6 }, { keywords: ['soul', 'rnb', 'warm'] }),
  kit(KIT, 'Reggae Kit', { kit: K.standard, k1Tune: 5, k2Tune: 5, k1Decay: 0.45, k2Decay: 0.45, room: 0.3, snareTone: 0.25 }, { keywords: ['reggae', 'one drop', 'rim'], effects: [fx('echo', { sync: 1, division: 9, feedback: 0.25, mix: 0.12 })] }),
  kit(KIT, 'Metal Kit', { kit: K.power, kickMic: 0.95, k0Decay: 0.45, compression: 0.65, room: 0.2, overheads: 0.65 }, { keywords: ['metal', 'double kick', 'tight'] }),
  kit(KIT, 'Punk Kit', { kit: K.power, compression: 0.8, room: 0.45, overheads: 0.8, k1Tune: 1, k2Tune: 1 }, { keywords: ['punk', 'fast', 'raw'] }),
  kit(KIT, 'Ballad Kit', { kit: K.room, room: 0.65, roomSize: 0.8, compression: 0.15, k1Tune: -2, k2Tune: -2 }, { keywords: ['ballad', 'big snare'], sends: { reverb: 0.25 } }),
  kit(KIT, 'Lo-Fi Kit', { kit: K.standard, overheads: 0.15, room: 0.15, compression: 0.6, k3Decay: 0.5 }, { keywords: ['lo-fi', 'dusty'], effects: [fx('bitcrusher', { bits: 10, downsample: 3, mix: 0.6 }), fx('channel-eq', { lsGain: 2, hsFreq: 5000, hsGain: -8 })] }),
  kit(KIT, 'Live Hip-Hop Kit', { kit: K.standard, k0Tune: -2, k0Decay: 0.8, compression: 0.55, room: 0.2, kickMic: 0.75 }, { keywords: ['hip-hop', 'boom bap', 'live'] }),
  kit(KIT, 'Country Kit', { kit: K.room, k1Kit: from(K.brush), k2Kit: from(K.brush), room: 0.35, compression: 0.25 }, { keywords: ['country', 'train beat'] }),
  kit(KIT, 'Gospel Kit', { kit: K.standard, k1Tune: 4, k2Tune: 4, compression: 0.45, room: 0.35, overheads: 0.6 }, { keywords: ['gospel', 'chops', 'bright'] }),

  // 13.26 Electronic Drum Kit (E10)
  machine(EKIT, 'Boom Box Kit', { p0Tune: -5, p0Decay: 3, click: 0.2, punch: 0.4, saturation: 0.2 }, { keywords: ['boom', 'long kick', 'trap'] }),
  machine(EKIT, 'Classic Analog Kit', { saturation: 0.15, punch: 0.3 }, { keywords: ['analog', 'classic', 'drum machine'] }),
  machine(EKIT, 'Punchy House Kit', { p0Decay: 0.9, click: 0.7, punch: 0.6, p5Decay: 1.4, roomLevel: 0.3 }, { keywords: ['house', 'four on the floor'] }),
  machine(EKIT, 'Techno Warehouse Kit', { p0Tune: -2, p0Drive: 0.4, p1Tone: 0.7, punch: 0.7, saturation: 0.35, room: 0.8, roomLevel: 0.6 }, { keywords: ['techno', 'warehouse', 'industrial'] }),
  machine(EKIT, 'Trap Kit', { p0Tune: -7, p0Decay: 3.5, p4Decay: 0.5, p2Tone: 0.65, punch: 0.45, saturation: 0.25 }, { keywords: ['trap', 'hi-hat rolls', '808'] }),
  machine(EKIT, 'Lo-Fi Beat Kit', { crush: 0.35, saturation: 0.3, p4Tone: 0.3, p1Tone: 0.35, roomLevel: 0.2 }, { keywords: ['lo-fi', 'chill', 'dusty'] }),
  machine(EKIT, 'Boom Bap Machine', { p0Decay: 0.8, p1Tone: 0.4, crush: 0.2, punch: 0.6, saturation: 0.3 }, { keywords: ['boom bap', 'hip-hop', '90s'] }),
  machine(EKIT, 'Electro Kit', { p0Decay: 1.3, p1Tune: 3, snappy: 0.85, p3Tune: 5, punch: 0.4, delayLevel: 0.15 }, { keywords: ['electro', 'breakdance', '80s'] }),
  machine(EKIT, 'Synth-Pop Kit', { p1Tone: 0.7, snappy: 0.75, roomLevel: 0.7, room: 0.7, p6Tune: 4, p7Tune: 4, p8Tune: 4 }, { keywords: ['synth-pop', '80s', 'gated'] }),
  machine(EKIT, 'Minimal Kit', { p0Decay: 0.6, p1Decay: 0.5, p2Decay: 0.5, p4Decay: 0.6, punch: 0.2, roomLevel: 0.15 }, { keywords: ['minimal', 'clicky'] }),
  machine(EKIT, 'Drum and Bass Kit', { p0Decay: 0.7, p1Tune: 6, p1Tone: 0.75, snappy: 0.8, punch: 0.65, roomLevel: 0.25 }, { keywords: ['drum and bass', 'jungle', 'breakbeat'] }),
  machine(EKIT, 'Dubstep Kit', { p0Tune: -3, p0Drive: 0.3, p1Tune: -4, p1Decay: 1.6, room: 0.9, roomLevel: 0.6, punch: 0.7 }, { keywords: ['dubstep', 'half-time', 'big snare'] }),
  machine(EKIT, 'Glitch Kit', { crush: 0.7, p4Tune: 12, p11Tune: 7, p12Tune: -7, delayTime: 12, delayLevel: 0.3 }, { keywords: ['glitch', 'idm', 'broken'] }),
  machine(EKIT, 'Industrial Kit', { p0Drive: 0.8, p1Drive: 0.7, saturation: 0.7, crush: 0.25, room: 0.85, roomLevel: 0.55 }, { keywords: ['industrial', 'distorted', 'harsh'] }),
  machine(EKIT, 'Future Bass Kit', { p0Decay: 1.2, p2Tone: 0.7, p2Decay: 1.5, roomLevel: 0.55, room: 0.75, punch: 0.45 }, { keywords: ['future bass', 'big claps'] }),
  machine(EKIT, 'Afrobeats Machine', { p3Tune: 4, p12Tune: 3, p14Tune: 2, p13Decay: 0.7, punch: 0.4, roomLevel: 0.3 }, { keywords: ['afrobeats', 'amapiano', 'log drum'] }),
  machine(EKIT, 'Reggaeton Kit', { p0Decay: 1.1, p1Tone: 0.65, snappy: 0.7, punch: 0.55, roomLevel: 0.25 }, { keywords: ['reggaeton', 'dembow'] }),
  machine(EKIT, 'Chiptune Kit', { crush: 0.95, saturation: 0.1, p4Tone: 0.8, roomLevel: 0 }, { keywords: ['chiptune', '8-bit', 'game'] }),
  machine(EKIT, 'Retro Rhythm Box', { p0Decay: 0.5, p0Tone: 0.3, p1Tone: 0.3, snappy: 0.3, p4Tone: 0.35, crush: 0.15, roomLevel: 0.1, punch: 0.1 }, { keywords: ['rhythm box', 'organ preset', 'vintage'] }),
  machine(EKIT, 'Big Beat Kit', { p0Drive: 0.5, p1Drive: 0.4, saturation: 0.55, punch: 0.8, roomLevel: 0.35 }, { keywords: ['big beat', 'breaks', 'crunchy'] }),
  machine(EKIT, 'Deep House Kit', { p0Tone: 0.3, p0Decay: 1.1, p2Decay: 1.3, p5Tone: 0.4, roomLevel: 0.45, delayTime: 7, delayLevel: 0.12 }, { keywords: ['deep house', 'warm'] }),
  machine(EKIT, 'Hyperpop Kit', { p0Drive: 0.6, p1Tune: 7, p2Tune: 5, crush: 0.3, saturation: 0.6, punch: 0.9 }, { keywords: ['hyperpop', 'loud', 'pitched'] }),
  machine(EKIT, 'Cinematic Hybrid Kit', { p0Tune: -6, p0Decay: 2.5, p6Tune: -8, p7Tune: -8, p8Tune: -8, room: 1, roomLevel: 0.8, punch: 0.6 }, { keywords: ['hybrid', 'cinematic', 'trailer'], sends: { reverb: 0.3 } }),
  machine(EKIT, 'Vaporwave Kit', { p0Tune: -3, p1Tune: -3, p2Tune: -3, roomLevel: 0.7, room: 0.85, delayTime: 5, delayLevel: 0.2, crush: 0.1 }, { keywords: ['vaporwave', 'slowed', 'dreamy'] }),
  machine(EKIT, 'Garage Two-Step Kit', { p0Decay: 0.75, p3Tune: 6, p1Tone: 0.7, snappy: 0.7, p4Decay: 0.6, roomLevel: 0.25 }, { keywords: ['uk garage', 'two-step', 'shuffle'] }),
  machine(EKIT, 'Footwork Kit', { p0Tune: -4, p0Decay: 2.2, p2Decay: 0.6, p4Decay: 0.5, p3Tune: 8, punch: 0.5 }, { keywords: ['footwork', 'juke', '160'] }),

  // 13.27 Percussion
  kit(PERC, 'Latin Percussion', { kit: K.standard, ...kitLevels({ kick: -40, snare: -40, hat: -40, toms: -40, cym: -40, perc: 0 }) }, { icon: 'conga', keywords: ['latin', 'congas', 'bongos', 'timbales'] }),
  kit(PERC, 'Orchestral Percussion', { kit: K.orchestra, room: 0.6, roomSize: 0.85, ...kitLevels({ kick: -40, snare: -40, hat: -40, toms: -40, cym: -40, perc: 0 }) }, { icon: 'timpani', keywords: ['orchestral', 'triangle', 'castanets'], sends: { reverb: 0.3 } }),
  kit(PERC, 'Brush Percussion', { kit: K.brush, room: 0.3, ...kitLevels({ kick: -40, snare: -40, hat: -40, toms: -40, cym: -40, perc: 0 }) }, { icon: 'conga', keywords: ['soft', 'brushes', 'hand percussion'] }),
  sampled(PERC, 'Agogo Bells', 113, {}, { icon: 'cowbell', keywords: ['agogo', 'samba', 'bells'] }),
  sampled(PERC, 'Woodblock', 115, {}, { icon: 'woodblock', keywords: ['woodblock', 'click'] }),
  sampled(PERC, 'Taiko Drums', 116, {}, { icon: 'taiko', keywords: ['taiko', 'japan', 'big drums'], sends: { reverb: 0.3 } }),
  sampled(PERC, 'Melodic Toms', 117, {}, { icon: 'drum-kit', keywords: ['toms', 'tuned'] }),
  sampled(PERC, 'Tinkle Bells', 112, {}, { icon: 'bells', keywords: ['bells', 'sleigh', 'christmas'], sends: { reverb: 0.3 } }),
  analog(PERC, 'Reverse Cymbal', syn({ l1: 0, noise: 1, ft: F.hp, cut: 2000, res: 0.25, key: 0, a: 1.8, d: 0.1, s: 1, r: 0.04, ea: 1.8, es: 1, mods: [[SRC.env3, DST.noise, 1]], drv: 0.4, lvl: 6 }), { icon: 'cymbal', keywords: ['reverse', 'swell', 'transition'], effects: [fx('ensemble', { voices: 4, rate: 3, depth: 0.15, spread: 1, mix: 0.4 })] }),
  machine(PERC, 'Hand Percussion Machine', { ...padLevels({ kick: -60, snare: -60, hats: -60, cym: -60, perc: -4 }), p6Tone: 0.3, p7Tone: 0.3, p8Tone: 0.3, roomLevel: 0.35 }, { icon: 'conga', keywords: ['congas', 'shaker', 'cowbell', 'machine'] }),
  machine(PERC, 'Electronic Percussion', { ...padLevels({ kick: -60, snare: -60, cym: -60 }), p11Tune: 5, p12Tune: 3, p14Tune: 4, delayTime: 9, delayLevel: 0.2, roomLevel: 0.3 }, { icon: 'drum-machine', keywords: ['electronic', 'percussion', 'blips'] }),
  machine(PERC, 'Claps and Snaps', { ...padLevels({ kick: -60, hats: -60, toms: -60, cym: -60, perc: -60 }), p1Tone: 0.8, p1Decay: 0.4, p2Decay: 1.4, roomLevel: 0.5 }, { icon: 'drum-machine', keywords: ['claps', 'snaps', 'body percussion'] }),
  sampled(PERC, 'Taiko Ensemble', 116, { transpose: -5 }, { icon: 'taiko', keywords: ['taiko', 'ensemble', 'epic'], layer: { typeId: 'sampler', state: { program: 117, transpose: -12, level: -8 } }, layerLabel: 'Low Toms', sends: { reverb: 0.35 } }),
  sampled(PERC, 'Frame Drum', 117, { transpose: -12, cutoff: -14, release: 0.6 }, { icon: 'frame-drum', keywords: ['frame drum', 'tar', 'bendir'], sends: { reverb: 0.25 } }),
  wavetable(PERC, 'Tuned Gongs', wt({ t1: T.gong, p1: 0.35, t2: T.chime, l2: 0.4, a: 0.003, d: 5, s: 0, r: 3, cut: 9000, ep: 0.2, md: 2 }), { icon: 'gong', keywords: ['gongs', 'tuned', 'metal'], sends: { reverb: 0.4 } }),
  fm(PERC, 'Steel Tongue Drum', metallic(2, 3, 0.25), { icon: 'steel-drum', keywords: ['tongue drum', 'hank drum', 'meditative'], sends: { reverb: 0.4 } }),
];

export const WORLD_PATCHES: PatchDef[] = [
  // 13.28 World: East Asia
  sampled(WORLD, 'Koto', 107, {}, { icon: 'koto', keywords: ['koto', 'japan', 'zither'], sends: { reverb: 0.25 } }),
  pluck(WORLD, 'Bright Koto', { body: 5, bodyMix: 0.7, hardness: 0.8, damping: 0.25, position: 0.1, buzz: 0.15, sustain: 4 }, { icon: 'koto', keywords: ['koto', 'japan', 'plucked'], sends: { reverb: 0.25 } }),
  sampled(WORLD, 'Shamisen', 106, {}, { icon: 'shamisen', keywords: ['shamisen', 'japan', 'lute'] }),
  sampled(WORLD, 'Shakuhachi', 77, {}, { icon: 'flute', keywords: ['shakuhachi', 'japan', 'bamboo flute'], sends: { reverb: 0.4 } }),
  pluck(WORLD, 'Pipa', { body: 5, bodyMix: 0.6, hardness: 0.75, damping: 0.4, position: 0.08, sustain: 2.5 }, { icon: 'lute', keywords: ['pipa', 'china', 'lute'], sends: { reverb: 0.25 } }),
  pluck(WORLD, 'Pipa Tremolo', { body: 5, bodyMix: 0.6, hardness: 0.7, damping: 0.4, position: 0.08, sustain: 2.5 }, { icon: 'lute', keywords: ['pipa', 'tremolo', 'china'], arp: { order: 4, rate: 9, octaves: 1, gate: 0.9 }, sends: { reverb: 0.25 } }),
  sampled(WORLD, 'Guzheng', 107, { release: 2, cutoff: 3 }, { icon: 'koto', keywords: ['guzheng', 'china', 'zither'], layer: { typeId: 'pluck', state: { body: 5, bodyMix: 0.5, hardness: 0.6, sustain: 5, sympathetic: 0.5, level: -10 } }, layerLabel: 'Resonance', sends: { reverb: 0.35 } }),
  sampled(WORLD, 'Erhu', 110, { cutoff: -5, vibrato: 30 }, { icon: 'violin', keywords: ['erhu', 'china', 'two-string fiddle'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Dizi', 73, { cutoff: 5 }, { icon: 'flute', keywords: ['dizi', 'china', 'bamboo flute'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Yangqin', 15, { cutoff: 4 }, { icon: 'dulcimer', keywords: ['yangqin', 'china', 'hammered'], sends: { reverb: 0.3 } }),
  fm(WORLD, 'Gamelan Metallophone', metallic(2.76, 2.5, 0.45), { icon: 'gamelan', keywords: ['gamelan', 'bali', 'java', 'metallophone'], effects: [fx('chorus', { rate: 6, intensity: 0.2, mix: 0.4 })], sends: { reverb: 0.35 } }),
  wavetable(WORLD, 'Gamelan Gongs', wt({ t1: T.gong, p1: 0.5, t2: T.metalBell, l2: 0.5, a: 0.002, d: 6, s: 0, r: 4, cut: 7000 }), { icon: 'gong', keywords: ['gamelan', 'gong', 'bali'], sends: { reverb: 0.45 } }),
  fm(WORLD, 'Bonang', metallic(3.5, 1.6, 0.35), { icon: 'gamelan', keywords: ['bonang', 'gamelan', 'pot gongs'], sends: { reverb: 0.3 } }),
  fm(WORLD, 'Temple Bells', metallic(5.4, 5, 0.3), { icon: 'bells', keywords: ['temple', 'bells', 'meditation'], sends: { reverb: 0.5 } }),
  sampled(WORLD, 'Angklung', 13, {}, { icon: 'xylophone', keywords: ['angklung', 'bamboo', 'indonesia'], effects: [fx('tremolo', { rate: 14, depth: 0.8, shape: 0 })], sends: { reverb: 0.3 } }),
  // South Asia
  sampled(WORLD, 'Sitar', 104, {}, { icon: 'sitar', keywords: ['sitar', 'india', 'raga'], sends: { reverb: 0.25 } }),
  sampled(WORLD, 'Sitar with Drone', 104, {}, { icon: 'sitar', keywords: ['sitar', 'drone', 'sympathetic'], layer: { typeId: 'pluck', state: { body: 1, bodyMix: 0.4, hardness: 0.4, sustain: 12, sympathetic: 0.9, buzz: 0.7, transpose: -12, level: -12 } }, layerLabel: 'Drone', sends: { reverb: 0.3 } }),
  pluck(WORLD, 'Tanpura', { body: 1, bodyMix: 0.5, hardness: 0.35, damping: 0.1, position: 0.2, sustain: 15, buzz: 0.85, sympathetic: 0.8, release: 3 }, { icon: 'sitar', keywords: ['tanpura', 'drone', 'india'], sends: { reverb: 0.35 } }),
  sampled(WORLD, 'Sarangi', 110, { cutoff: -3, vibrato: 25 }, { icon: 'violin', keywords: ['sarangi', 'india', 'bowed'], effects: [fx('chorus', { rate: 0.3, intensity: 0.3, mix: 0.35 })], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Shehnai', 111, {}, { icon: 'oboe', keywords: ['shehnai', 'india', 'reed'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Bansuri', 73, { cutoff: -8, attack: 1.4 }, { icon: 'flute', keywords: ['bansuri', 'india', 'bamboo flute'], sends: { reverb: 0.35 } }),
  sampled(WORLD, 'Santoor', 15, {}, { icon: 'dulcimer', keywords: ['santoor', 'india', 'kashmir'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Harmonium', 20, {}, { icon: 'accordion', keywords: ['harmonium', 'india', 'reed organ'] }),
  fm(WORLD, 'Tabla Tones', membrane(2.1, 0.5, 0.7, { brightness: 1.1 }), { icon: 'tabla', keywords: ['tabla', 'india', 'pitched drum'] }),
  // Middle East and North Africa
  pluck(WORLD, 'Oud', { body: 2, bodyMix: 0.8, hardness: 0.75, damping: 0.4, position: 0.1, sustain: 2.5, fretNoise: 0 }, { icon: 'lute', keywords: ['oud', 'arabic', 'lute', 'fretless'], sends: { reverb: 0.25 } }),
  pluck(WORLD, 'Saz', { body: 1, bodyMix: 0.6, hardness: 0.85, damping: 0.3, position: 0.07, sustain: 3, sympathetic: 0.4 }, { icon: 'lute', keywords: ['saz', 'baglama', 'turkey'], sends: { reverb: 0.25 } }),
  pluck(WORLD, 'Bouzouki', { body: 1, bodyMix: 0.55, hardness: 0.85, damping: 0.25, position: 0.08, sustain: 4 }, { icon: 'lute', keywords: ['bouzouki', 'greece'], layer: { typeId: 'pluck', state: { body: 1, bodyMix: 0.4, hardness: 0.8, sustain: 4, transpose: 12, level: -8 } }, layerLabel: 'Octave Course', sends: { reverb: 0.25 } }),
  sampled(WORLD, 'Ney', 77, { cutoff: -6, attack: 1.3 }, { icon: 'flute', keywords: ['ney', 'end-blown flute', 'sufi'], sends: { reverb: 0.4 } }),
  pluck(WORLD, 'Qanun', { body: 4, bodyMix: 0.6, hardness: 0.7, damping: 0.25, position: 0.1, sustain: 4, sympathetic: 0.3 }, { icon: 'harp', keywords: ['qanun', 'kanun', 'zither'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Mizmar', 111, { cutoff: 4 }, { icon: 'oboe', keywords: ['mizmar', 'zurna', 'double reed'], effects: [fx('overdrive', { drive: 3, tone: 4000, level: -3 })] }),
  fm(WORLD, 'Darbuka Tones', membrane(3.2, 0.35, 0.55, { brightness: 1.3 }), { icon: 'darbuka', keywords: ['darbuka', 'doumbek', 'goblet drum'] }),
  sampled(WORLD, 'Duduk', 68, { cutoff: -12, vibrato: 20, attack: 1.5 }, { icon: 'oboe', keywords: ['duduk', 'armenia', 'apricot wood'], sends: { reverb: 0.4 } }),
  // Africa
  sampled(WORLD, 'Mbira', 108, { cutoff: 3 }, { icon: 'kalimba', keywords: ['mbira', 'thumb piano', 'zimbabwe', 'buzz'], effects: [fx('overdrive', { drive: 2, tone: 6000, level: -2 })], sends: { reverb: 0.25 } }),
  pluck(WORLD, 'Kora', { body: 4, bodyMix: 0.7, hardness: 0.6, damping: 0.3, position: 0.12, sustain: 4, sympathetic: 0.35 }, { icon: 'harp', keywords: ['kora', 'west africa', 'harp-lute'], sends: { reverb: 0.3 } }),
  pluck(WORLD, 'Ngoni', { body: 3, bodyMix: 0.65, hardness: 0.8, damping: 0.45, position: 0.08, sustain: 1.8, buzz: 0.25 }, { icon: 'banjo', keywords: ['ngoni', 'mali', 'lute'] }),
  fm(WORLD, 'Djembe Tones', membrane(1.6, 0.45, 0.8, { brightness: 0.9 }), { icon: 'djembe', keywords: ['djembe', 'west africa', 'hand drum'] }),
  analog(WORLD, 'Talking Drum', syn({ w1: W.sine, w2: W.tri, l2: 0.3, ft: F.lp12, cut: 1200, a: 0.001, d: 0.5, s: 0, r: 0.3, mono: 2, glide: 0.08, noise: 0.08, ea: 0.001, ed: 0.08, es: 0, mods: [[SRC.env3, DST.pitch, 0.08], [SRC.wheel, DST.pitch, 0.2]] }), { icon: 'talking-drum', keywords: ['talking drum', 'pitch bend', 'yoruba'] }),
  sampled(WORLD, 'Log Drum', 12, { transpose: -12, cutoff: -10, decay: 0.6 }, { icon: 'marimba', keywords: ['log drum', 'slit drum', 'amapiano'] }),
  fm(WORLD, 'Udu', membrane(0.5, 0.6, 0.4, { brightness: 0.6 }), { icon: 'udu', keywords: ['udu', 'clay pot', 'nigeria'] }),
  // Europe
  sampled(WORLD, 'Bagpipes', 109, {}, { icon: 'bagpipes', keywords: ['bagpipes', 'scotland', 'drone'] }),
  sampled(WORLD, 'Celtic Fiddle', 110, {}, { icon: 'violin', keywords: ['fiddle', 'celtic', 'ireland'] }),
  sampled(WORLD, 'Tin Whistle', 78, {}, { icon: 'whistle', keywords: ['tin whistle', 'penny whistle', 'ireland'], sends: { reverb: 0.25 } }),
  pluck(WORLD, 'Celtic Harp', { body: 4, bodyMix: 0.75, hardness: 0.5, damping: 0.2, position: 0.18, sustain: 6, sympathetic: 0.4 }, { icon: 'harp', keywords: ['celtic harp', 'clarsach'], sends: { reverb: 0.35 } }),
  fm(WORLD, 'Frame Drum Tones', membrane(1.4, 0.7, 0.5, { brightness: 0.7 }), { icon: 'frame-drum', keywords: ['bodhran', 'frame drum', 'celtic'] }),
  sampled(WORLD, 'Hurdy-Gurdy', 110, { cutoff: 2 }, { icon: 'violin', keywords: ['hurdy-gurdy', 'medieval', 'drone'], layer: { typeId: 'sampler', state: { program: 109, transpose: -12, level: -12 } }, layerLabel: 'Drone', effects: [fx('overdrive', { drive: 1.5, tone: 5000, level: -2 })] }),
  pluck(WORLD, 'Mandolin', { body: 1, bodyMix: 0.65, hardness: 0.85, damping: 0.3, position: 0.08, sustain: 2.5 }, { icon: 'mandolin', keywords: ['mandolin', 'bluegrass', 'italy'], layer: { typeId: 'pluck', state: { body: 1, bodyMix: 0.5, hardness: 0.85, sustain: 2.5, tune: 6, level: -6 } }, layerLabel: 'Second String' }),
  pluck(WORLD, 'Mandolin Tremolo', { body: 1, bodyMix: 0.65, hardness: 0.8, damping: 0.3, position: 0.08, sustain: 2.5 }, { icon: 'mandolin', keywords: ['mandolin', 'tremolo', 'italy'], arp: { order: 4, rate: 9, octaves: 1, gate: 0.85 } }),
  pluck(WORLD, 'Balalaika', { body: 3, bodyMix: 0.55, hardness: 0.8, damping: 0.35, position: 0.1, sustain: 2 }, { icon: 'balalaika', keywords: ['balalaika', 'russia'] }),
  sampled(WORLD, 'Musette Accordion', 21, {}, { icon: 'accordion', keywords: ['accordion', 'musette', 'france'], layer: { typeId: 'sampler', state: { program: 21, tune: 14, level: -4 } }, layerLabel: 'Wet Reed' }),
  pluck(WORLD, 'Alpine Zither', { body: 4, bodyMix: 0.55, hardness: 0.65, damping: 0.2, position: 0.1, sustain: 5, sympathetic: 0.45 }, { icon: 'harp', keywords: ['zither', 'alpine', 'austria'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Hammered Dulcimer', 15, {}, { icon: 'dulcimer', keywords: ['hammered dulcimer', 'appalachian', 'cimbalom'], sends: { reverb: 0.3 } }),
  sampled(WORLD, 'Alphorn', 60, { transpose: -12, cutoff: -10, attack: 1.6 }, { icon: 'french-horn', keywords: ['alphorn', 'switzerland'], sends: { reverb: 0.5 } }),
  // Americas and Oceania
  sampled(WORLD, 'Pan Flute', 75, {}, { icon: 'pan-flute', keywords: ['pan flute', 'andes', 'zampoña'], sends: { reverb: 0.35 } }),
  pluck(WORLD, 'Charango', { body: 1, bodyMix: 0.5, hardness: 0.85, damping: 0.3, position: 0.07, sustain: 2 }, { icon: 'ukulele', keywords: ['charango', 'andes'], layer: { typeId: 'pluck', state: { body: 1, bodyMix: 0.4, hardness: 0.8, sustain: 2, transpose: 12, level: -10 } }, layerLabel: 'Octave Course' }),
  sampled(WORLD, 'Quena', 73, { cutoff: -4, vibrato: 25 }, { icon: 'flute', keywords: ['quena', 'andes', 'notched flute'], sends: { reverb: 0.35 } }),
  sampled(WORLD, 'Tenor Steel Pan', 114, { transpose: 12 }, { icon: 'steel-drum', keywords: ['steel pan', 'trinidad', 'calypso'], sends: { reverb: 0.25 } }),
  sampled(WORLD, 'Bandoneon', 23, {}, { icon: 'accordion', keywords: ['bandoneon', 'tango', 'argentina'] }),
  pluck(WORLD, 'Cuatro', { body: 2, bodyMix: 0.7, hardness: 0.7, damping: 0.4, position: 0.1, sustain: 2 }, { icon: 'ukulele', keywords: ['cuatro', 'venezuela', 'puerto rico'] }),
  sampled(WORLD, 'Five-String Banjo', 105, {}, { icon: 'banjo', keywords: ['banjo', 'bluegrass', 'clawhammer'] }),
  sampled(WORLD, 'Wooden Flute', 77, { cutoff: -10, attack: 1.2 }, { icon: 'flute', keywords: ['wooden flute', 'cedar flute', 'breathy'], sends: { reverb: 0.45 } }),
  pluck(WORLD, 'Berimbau', { body: 3, bodyMix: 0.5, hardness: 0.95, damping: 0.5, position: 0.05, sustain: 1.5, buzz: 0.6 }, { icon: 'berimbau', keywords: ['berimbau', 'capoeira', 'brazil'], effects: [fx('auto-filter', { cutoff: 900, resonance: 4, envAmount: 0.5, lfoAmount: 0 })] }),
  pluck(WORLD, 'Ukulele', { body: 2, bodyMix: 0.65, hardness: 0.6, damping: 0.4, position: 0.15, sustain: 1.6 }, { icon: 'ukulele', keywords: ['ukulele', 'hawaii'] }),
  pluck(WORLD, 'Hawaiian Steel Guitar', { body: 1, bodyMix: 0.4, hardness: 0.55, damping: 0.2, sustain: 8, voiceMode: 2, glide: 0.25, vibrato: 0.35 }, { icon: 'electric-guitar', keywords: ['lap steel', 'hawaiian', 'slide'], sends: { reverb: 0.3 } }),
  vocal(WORLD, 'Didgeridoo', { vowel: 1.2, vowelMotion: 0.6, motionRate: 0.7, size: 1, ensemble: 1, breath: 0.25, brightness: 0.3, vibrato: 0, attack: 0.08, release: 0.3, transpose: -24 }, { icon: 'didgeridoo', keywords: ['didgeridoo', 'australia', 'drone'], effects: [fx('overdrive', { drive: 2.5, tone: 2500, level: -3 })] }),
];

export const CINEMATIC_PATCHES: PatchDef[] = [
  // 13.29 Cinematic
  sampled(CINE, 'Epic Strings Ensemble', 48, { attack: 1.3 }, { icon: 'strings', keywords: ['epic', 'strings', 'trailer'], layer: { typeId: 'sampler', state: { program: 49, transpose: -12, level: -6 } }, layerLabel: 'Low Octave', effects: [verb(0.3, 5)] }),
  sampled(CINE, 'Braam Brass', 61, { cutoff: -6 }, { icon: 'brass', keywords: ['braam', 'trailer', 'horns', 'massive'], layer: { typeId: 'analog', state: { ...syn({ w1: W.saw, o1: -1, uni: 4, det: 0.2, cut: 600, fe: 0.4, fa: 0.3, fd: 1.5, fs: 0.4, a: 0.05, r: 1.2, drv: 0.4 }), level: -12 } }, layerLabel: 'Synth Growl', effects: [fx('distortion-2', { type: 1, drive: 0.25, tone: 3000, postGain: -13 }), verb(0.35, 6)] }),
  sampled(CINE, 'Trailer Hit', 55, {}, { icon: 'impact', keywords: ['hit', 'stab', 'impact'], layer: { typeId: 'sampler', state: { program: 116, transpose: -12, level: -4 } }, layerLabel: 'Taiko', effects: [verb(0.4, 4)] }),
  wavetable(CINE, 'Dark Drone', wt({ t1: T.hollow, p1: 0.3, t2: T.formantSaw, l2: 0.6, o2: -1, u1: 4, d1: 0.15, cut: 900, res: 0.3, a: 2.5, s: 1, r: 4, lp: 0.4, lr: 0.05, lc: 0.25 }), { icon: 'pad', keywords: ['drone', 'dark', 'horror'], effects: [verb(0.5, 8)] }),
  sampled(CINE, 'Tension Strings', 44, { cutoff: -4 }, { icon: 'strings', keywords: ['tension', 'tremolo', 'suspense'], effects: [verb(0.35, 5)] }),
  analog(CINE, 'Cinematic Riser', syn({ w1: W.saw, uni: 5, det: 0.35, noise: 0.5, cut: 250, res: 0.35, fe: 0.95, fa: 6, fs: 1, a: 4, s: 1, r: 1.5, ea: 6, es: 1, mods: [[SRC.env3, DST.pitch, 0.25]] }), { icon: 'riser', keywords: ['riser', 'build', 'swell'], effects: [verb(0.4, 6)] }),
  fm(CINE, 'Impact Boom', fmOps(5, [[0.5, 1, 0.001, 3, 0, 2, 0.6], [1, 0.8, 0.001, 0.15, 0, 0.1, 0.8], [0.5, 0.3, 0.001, 1.5, 0, 1, 0.5], [7.1, 0.2, 0.001, 0.08, 0, 0.05, 0.8]], { feedback: 0.3 }), { icon: 'impact', keywords: ['boom', 'impact', 'sub hit'], effects: [fx('overdrive', { drive: 3, tone: 3000, level: -6 }), verb(0.3, 5)] }),
  sampled(CINE, 'Heroic Horns', 60, { attack: 1.2 }, { icon: 'french-horn', keywords: ['heroic', 'horns', 'adventure'], layer: { typeId: 'sampler', state: { program: 57, transpose: -12, level: -8 } }, layerLabel: 'Trombones', effects: [verb(0.35, 5)] }),
  sampled(CINE, 'Choir of Doom', 52, { transpose: -12, cutoff: -4 }, { icon: 'choir', keywords: ['choir', 'doom', 'dark', 'epic'], layer: { typeId: 'vocal', state: { vowel: 0, size: 1, ensemble: 12, detune: 0.4, attack: 0.6, release: 2, transpose: -12, level: -12 } }, layerLabel: 'Low Voices', effects: [verb(0.45, 7)] }),
  sampled(CINE, 'Epic Taiko', 116, { transpose: -7 }, { icon: 'taiko', keywords: ['taiko', 'epic', 'war drums'], effects: [fx('compressor', { threshold: -18, ratio: 4, attack: 5, release: 120 }), verb(0.4, 4)] }),
  analog(CINE, 'Pulsing Ostinato', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, pw2: 0.3, cut: 800, res: 0.3, fe: 0.5, fd: 0.18, fs: 0.1, d: 0.25, s: 0.3, r: 0.15 }), { icon: 'synth', keywords: ['ostinato', 'pulse', 'action'], arp: { order: 0, rate: 6, octaves: 2, gate: 0.6 }, effects: [fx('echo', { sync: 1, division: 7, feedback: 0.35, mix: 0.2 })] }),
  wavetable(CINE, 'Ethereal Shimmer', wt({ t1: T.glass, p1: 0.4, t2: T.chime, l2: 0.5, o2: 1, u1: 3, d1: 0.25, cut: 9000, a: 1.5, s: 0.9, r: 5, lp: 0.3, lr: 0.15 }), { icon: 'pad', keywords: ['shimmer', 'ethereal', 'heaven'], effects: [fx('pitch-shifter', { semitones: 12, mix: 0.25 }), verb(0.55, 9)] }),
  analog(CINE, 'Sub Drop', syn({ w1: W.sine, l1: 1, ft: F.off, a: 0.001, d: 2.5, s: 0, r: 0.8, ea: 0.001, ed: 2.2, es: 0, mods: [[SRC.env3, DST.pitch, 0.5]], mono: 2 }), { icon: 'impact', keywords: ['sub drop', 'downlifter', 'transition'], effects: [verb(0.25, 4)] }),
  pluck(CINE, 'Ticking Clock Pulse', { body: 0, hardness: 0.95, damping: 0.8, sustain: 0.4, position: 0.05 }, { icon: 'clock', keywords: ['ticking', 'clock', 'suspense'], arp: { order: 4, rate: 6, octaves: 1, gate: 0.4 }, effects: [fx('echo', { sync: 1, division: 9, feedback: 0.4, mix: 0.25 })] }),
  wavetable(CINE, 'Dystopian Pad', wt({ t1: T.ringMetal, p1: 0.2, t2: T.vowelsBreathy, l2: 0.5, o2: -1, u1: 3, d1: 0.3, cut: 2200, res: 0.25, a: 1.8, s: 0.9, r: 4, lp: 0.6, lr: 0.08, lc: 0.2 }), { icon: 'pad', keywords: ['dystopian', 'sci-fi', 'dark'], effects: [verb(0.5, 8)] }),
  sampled(CINE, 'Hybrid Low Strings', 42, { attack: 1.1 }, { icon: 'cello', keywords: ['low strings', 'hybrid', 'pulse'], layer: { typeId: 'analog', state: { ...syn({ w1: W.saw, sub: 0.6, cut: 500, fe: 0.3, fd: 0.4, fs: 0.3, a: 0.02, r: 0.4 }), level: -14 } }, layerLabel: 'Synth Bass', effects: [verb(0.3, 4)] }),
];

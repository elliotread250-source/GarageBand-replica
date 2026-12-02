import type { ParamValues } from '../types';

type P = { name: string; values: ParamValues };
/** [name, amp, cabinet, mic, eqType, reverbType, gain, bass, mids, treble, reverb, presence, master, extras] */
type Row = [string, number, number, number, number, number, number, number, number, number, number, number, number, ParamValues?];

const rows: Row[] = [
  ['Clean Sparkle', 3, 3, 3, 2, 0, 3, 5, 4, 6.5, 3, 6, 5],
  ['Tremolo Dream', 6, 6, 6, 2, 0, 3.5, 5, 5, 6, 3.5, 5, 5, { fxOn: 1, fxType: 0, depth: 6, speed: 5 }],
  ['Jazz Box', 5, 5, 0, 2, 7, 2.5, 6, 6, 3.5, 2, 3, 5],
  ['Blues Breakup', 0, 0, 3, 1, 1, 6, 6, 6, 5, 2, 5, 6],
  ['Tweed Roar', 1, 1, 3, 1, 1, 8, 6, 7, 6, 1.5, 6, 7],
  ['Harp Blues', 2, 2, 5, 1, 2, 7, 5, 7, 4, 1, 4, 6],
  ['Chime Machine', 11, 11, 1, 4, 3, 4.5, 4, 5, 7, 2.5, 7, 6],
  ['Jangle Pop', 12, 12, 1, 4, 3, 4, 4, 5, 7.5, 2, 7, 5],
  ['Classic Crunch', 8, 8, 3, 0, 8, 6.5, 5, 7, 6, 1.5, 6, 7],
  ['Hot Lead', 10, 10, 3, 0, 8, 8.5, 5, 7, 6, 2, 6, 6, { micX: 0.2 }],
  ['Brown Sound', 10, 10, 4, 0, 8, 8, 6, 6, 6.5, 2, 6.5, 7],
  ['Stadium Clean', 16, 16, 0, 3, 7, 3, 5, 5, 6.5, 3, 6, 6],
  ['Sunshine Fuzz', 15, 15, 3, 0, 9, 9, 7, 6, 4, 1, 4, 7],
  ['Metal Scoop', 17, 17, 3, 3, 8, 9, 7, 2.5, 7, 0.5, 7, 6],
  ['Tight Djent', 18, 18, 4, 3, 8, 8.5, 4, 5, 7, 0, 8, 5, { micX: 0.1, micY: 0.1 }],
  ['Pawnshop Rasp', 22, 22, 5, 1, 5, 7, 4, 7, 5, 2, 5, 6],
  ['Acoustic Direct', 24, 24, 0, 2, 7, 1, 5, 5, 5.5, 2, 5, 5],
  ['Transparent DI', 23, 23, 0, 2, 7, 0.5, 5, 5, 5, 0, 5, 5, { reverbOn: 0 }],
  ['Surf Reverb', 4, 4, 1, 2, 0, 3, 5, 4, 7, 7, 6, 5],
  ['Country Twang', 4, 4, 3, 2, 3, 3.5, 4.5, 5, 7.5, 2, 7, 5],
  ['Funk Clean', 3, 3, 3, 2, 1, 2.5, 4, 6, 7, 1, 6, 5],
  ['Indie Edge', 14, 14, 3, 4, 6, 5.5, 5, 6, 6, 2, 6, 6],
  ['Seventies Stack', 8, 8, 3, 0, 8, 7, 6, 6, 5.5, 1.5, 5.5, 8],
  ['Punk Rhythm', 9, 9, 3, 3, 8, 7.5, 6, 6, 6.5, 0.5, 6, 7],
  ['Southern Drive', 7, 7, 3, 2, 8, 6.5, 6, 6, 6, 1.5, 6, 7],
  ['Power Pop', 13, 13, 3, 0, 6, 6, 5, 6, 6.5, 1.5, 6.5, 6],
  ['Stoner Crunch', 15, 15, 6, 0, 9, 8, 8, 5, 4, 1, 4, 8],
  ['Grunge Wall', 9, 9, 3, 3, 8, 8.5, 6, 4, 6, 0.5, 6, 7],
  ['Liquid Lead', 21, 21, 3, 4, 7, 8, 5, 7, 5, 2.5, 5, 6, { micX: 0.4 }],
  ['Arena Lead', 10, 10, 3, 0, 8, 8, 5, 7, 6.5, 3, 6.5, 7],
  ['Doom Stack', 15, 15, 6, 0, 9, 9.5, 8.5, 4, 3.5, 0.5, 4, 8],
  ['Shred Lead', 18, 18, 3, 3, 8, 9.5, 5, 6, 7, 1.5, 7.5, 6],
  ['Classic Metal', 19, 19, 3, 3, 8, 8, 6, 6.5, 6.5, 1, 7, 7],
  ['Shoegaze Wash', 16, 16, 0, 3, 7, 6, 5, 5, 5, 6, 5, 6],
  ['Studio Clean', 20, 20, 0, 3, 7, 3, 5, 5, 6, 2, 6, 5],
  ['Studio Lead', 20, 20, 3, 3, 7, 8, 5, 6, 6, 2, 6, 6],
  ['Retro Smooth Lead', 21, 21, 6, 4, 7, 7.5, 5.5, 6.5, 5, 2.5, 5, 6],
  ['Vibe Clean', 6, 6, 6, 2, 0, 3, 5, 5, 6, 3, 5, 5, { fxOn: 1, fxType: 1, depth: 4, speed: 6 }],
  ['Rockabilly Slap', 0, 0, 3, 1, 3, 5, 5, 6, 6, 1, 6, 6],
  ['Dark Jazz', 5, 5, 6, 2, 9, 2, 6.5, 5, 3, 2, 2.5, 5],
  ['Boutique Chime', 14, 14, 1, 4, 6, 4, 4.5, 5, 6.5, 2, 6.5, 5],
  ['Wide Room Mic', 3, 3, 0, 2, 7, 3.5, 5, 5, 6, 2, 6, 5, { micY: 0.9 }],
  ['Edge of the Cone', 8, 8, 3, 0, 8, 6.5, 5, 7, 6, 1.5, 6, 7, { micX: 0.95 }],
];

export const AMP_PRESETS: P[] = rows.map(([name, amp, cabinet, mic, eqType, reverbType, gain, bass, mids, treble, reverb, presence, master, extras]) => ({
  name,
  values: { amp, cabinet, mic, eqType, reverbType, gain, bass, mids, treble, reverb, presence, master, reverbOn: reverb > 0 ? 1 : 0, ...extras },
}));

/** [name, model, cabinet, mic, gain, bass, mid, treble, master, compAmount, flow, blend, extras] */
type BassRow = [string, number, number, number, number, number, number, number, number, number, number, number, ParamValues?];
const bassRows: BassRow[] = [
  ['Clean DI', 3, 7, 0, 3, 5, 5, 5, 5, 3, 1, 0],
  ['Round Vintage', 0, 3, 1, 4, 6.5, 5, 4, 6, 4, 0, 0.5],
  ['Motown Thump', 1, 4, 1, 3.5, 7, 4.5, 3, 6, 3, 0, 0.5],
  ['Modern Hi-Fi', 2, 2, 0, 4, 5.5, 5, 6.5, 6, 4, 2, 0.6],
  ['Compressed Studio', 0, 3, 1, 4, 6, 5.5, 5, 6, 8, 2, 0.5],
  ['Jazz Fingers', 1, 4, 0, 3, 6, 5, 4, 5, 3, 2, 0.4],
  ['Reggae Deep', 1, 6, 1, 3, 8, 3.5, 2.5, 6, 4, 0, 0.5],
  ['Rock Grit', 0, 3, 2, 7, 6, 6, 5.5, 7, 4, 2, 0.7],
  ['Tube Growl', 0, 3, 2, 8, 6, 6.5, 5, 8, 3, 0, 0.5],
  ['Punk Pick', 2, 1, 2, 6.5, 5, 6, 7, 7, 5, 2, 0.7],
  ['Fuzz Bass', 0, 3, 2, 10, 6, 5, 6, 8, 2, 0, 0.5, { eqMode: 1, g250: 3 }],
  ['Metal Clank', 2, 5, 2, 7, 6, 4, 8, 7, 6, 2, 0.6, { eqMode: 1, g4000: 5, g500: -3 }],
  ['Envelope Funk', 2, 2, 0, 4, 5, 6, 6.5, 6, 5, 2, 0.6],
  ['Octave Sub', 1, 6, 1, 3, 8, 4, 3, 6, 5, 0, 0.5],
  ['Chorus Fretless', 2, 2, 0, 3, 5, 5.5, 5.5, 5, 4, 2, 0.5],
  ['Synth-Bass Pedals', 3, 7, 0, 5, 7, 4, 6, 6, 6, 1, 0],
  ['Slap Bright', 2, 1, 0, 3.5, 6, 3.5, 7.5, 6, 6, 2, 0.5, { eqMode: 2, p3Gain: 4, p2Gain: -4 }],
  ['Pick Rock 8×10', 0, 3, 2, 6, 5.5, 6, 6, 7, 4, 0, 0.5],
  ['Warm Flip Top', 1, 4, 1, 4, 6, 5, 3.5, 6, 3, 0, 0.5],
  ['Hi-Fi DI Blend', 2, 2, 0, 3, 5, 5, 6, 6, 5, 2, 0.35],
  ['Vintage 2×15', 0, 6, 1, 5, 7, 5, 4, 6, 3, 0, 0.5],
];

export const BASS_AMP_PRESETS: P[] = bassRows.map(([name, model, cabinet, mic, gain, bass, mid, treble, master, compAmount, flow, blend, extras]) => ({
  name,
  values: { model, cabinet, mic, gain, bass, mid, treble, master, compAmount, compOn: compAmount > 0 ? 1 : 0, flow, blend, ...extras },
}));

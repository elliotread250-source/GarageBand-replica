import { STAND_IN, fm, fx, kit, pluck, sampled, studio, vocal, wavetable } from './build';
import { T, W, syn, wt } from './synth-dsl';
import type { PatchDef } from './types';

/** Spec 13.18-13.24: Bass, Guitar, Mallet, Orchestral, Studio Strings, Studio Horns, Woodwind and Solo Reeds. */
const BASS = ['Bass'];
const GUITAR = ['Guitar'];
const MALLET = ['Mallet'];
const ORCH = ['Orchestral'];
const SSTR = ['Studio Strings'];
const SHRN = ['Studio Horns'];
const REEDS = ['Woodwind and Solo Reeds'];

/** Amp Designer settings for guitar patches: [amp, gain, bass, mids, treble, reverb, extra]. */
/** Output trims high-gain settings down, since distortion holds its level whatever goes in. */
const amp = (a: number, gain: number, bass: number, mids: number, treble: number, reverb: number, extra: Record<string, number> = {}) =>
  fx('amp-designer', { amp: a, cabinet: a, mic: 3, gain, bass, mids, treble, reverbOn: reverb > 0 ? 1 : 0, reverb, presence: 5.5, master: 5, output: gain >= 5 ? -13 : -8, ...extra });
const bassAmp = (model: number, gain: number, extra: Record<string, number> = {}) => fx('bass-amp-designer', { model, cabinet: model === 0 ? 3 : model === 1 ? 4 : 2, gain, compOn: 1, compAmount: 4, output: -8, ...extra });
const ens = (mix = 0.4) => fx('ensemble', { voices: 4, rate: 0.4, depth: 0.25, spread: 0.8, mix });
const orch = (path: string[], name: string, program: number, params: Record<string, number> = {}, o: Parameters<typeof sampled>[4] = {}) =>
  sampled(path, name, program, params, { sends: { reverb: 0.35 }, ...o });

export const ACOUSTIC_PATCHES: PatchDef[] = [
  // 13.18 Bass
  sampled(BASS, 'Fingerstyle Electric Bass', 33, {}, { icon: 'bass-guitar', keywords: ['fingerstyle', 'round'], sends: { reverb: 0.03 } }),
  sampled(BASS, 'Picked Electric Bass', 34, {}, { icon: 'bass-guitar', keywords: ['pick', 'bright attack'], sends: { reverb: 0.03 } }),
  sampled(BASS, 'Muted Electric Bass', 33, { decay: 0.25, sustain: -30, release: 0.3, cutoff: -10 }, { icon: 'bass-guitar', keywords: ['muted', 'palm mute', 'short'], sends: { reverb: 0.02 } }),
  sampled(BASS, 'Slap Bass', 36, {}, { icon: 'bass-guitar', keywords: ['slap', 'funk'], tweak: { 1: { threshold: -18 } }, sends: { reverb: 0.03 } }),
  sampled(BASS, 'Fretless Bass', 35, {}, { icon: 'bass-guitar', keywords: ['fretless', 'smooth'], tweak: { 2: { mix: 0.2 } }, sends: { reverb: 0.08 } }),
  sampled(BASS, 'Vintage Hollow Bass', 33, { cutoff: -18 }, { icon: 'bass-guitar', keywords: ['vintage', 'hollow', '60s'], tweak: { 0: { lsGain: 3, hsGain: -6 } }, sends: { reverb: 0.05 } }),
  sampled(BASS, 'Modern Active Bass', 33, { cutoff: 6 }, { icon: 'bass-guitar', keywords: ['active', 'modern', 'bright'], tweak: { 0: { hsGain: 4, lsGain: 2 }, 1: { threshold: -20 } }, sends: { reverb: 0.03 } }),
  sampled(BASS, 'Rock Bass', 34, {}, { icon: 'bass-guitar', keywords: ['rock', 'driven'], effects: [bassAmp(0, 7)], sends: { reverb: 0.03 } }),
  sampled(BASS, 'Sub Fingered Bass', 33, {}, { icon: 'bass-guitar', keywords: ['sub', 'layer'], layer: { typeId: 'analog', state: { ...syn({ w1: W.sine, l1: 1, ft: 6, s: 1, r: 0.12, mono: 0 }), level: -14 } }, layerLabel: 'Sub', sends: { reverb: 0.02 } }),
  sampled(BASS, 'Upright Jazz Bass', 32, {}, { icon: 'upright-bass', keywords: ['upright', 'jazz', 'double bass', 'pizzicato'], sends: { reverb: 0.1 } }),
  sampled(BASS, 'Upright Bowed Bass', 43, {}, { icon: 'upright-bass', keywords: ['bowed', 'arco', 'double bass'], sends: { reverb: 0.25 } }),
  pluck(BASS, 'Acoustic Bass Guitar', { body: 1, bodyMix: 0.7, hardness: 0.45, damping: 0.45, sustain: 3, release: 0.15, sympathetic: 0 }, { icon: 'bass-guitar', keywords: ['acoustic', 'bass guitar'], sends: { reverb: 0.06 } }),
  sampled(BASS, 'Six-String Bass', 33, { cutoff: 4 }, { icon: 'bass-guitar', keywords: ['six-string', 'extended range'], tweak: { 0: { hsGain: 3 } }, sends: { reverb: 0.04 } }),
  sampled(BASS, 'Fuzz Bass', 34, {}, { icon: 'bass-guitar', keywords: ['fuzz'], effects: [fx('distortion-2', { type: 0, drive: 0.6, tone: 2500, postGain: -12 }), bassAmp(1, 5)], sends: { reverb: 0.03 } }),

  // 13.19 Guitar
  sampled(GUITAR, 'Steel-String Acoustic', 25, {}, { icon: 'acoustic-guitar', keywords: ['acoustic', 'steel', 'fingerpicked'] }),
  sampled(GUITAR, 'Strummed Acoustic', 25, { attack: 1.5, velSens: 0.8 }, { icon: 'acoustic-guitar', keywords: ['strummed', 'acoustic'], tweak: { 1: { threshold: -16 } } }),
  sampled(GUITAR, 'Nylon Classical Guitar', 24, {}, { icon: 'acoustic-guitar', keywords: ['nylon', 'classical'], sends: { reverb: 0.25 } }),
  sampled(GUITAR, 'Twelve-String Acoustic', 25, {}, { icon: 'acoustic-guitar', keywords: ['twelve-string', 'jangle'], layer: { typeId: 'sampler', state: { program: 25, transpose: 12, tune: 6, level: -9 } }, layerLabel: 'Octave Strings' }),
  sampled(GUITAR, 'Clean Electric Guitar', 27, {}, { icon: 'electric-guitar', keywords: ['clean', 'single-coil'], effects: [amp(3, 3, 5, 4.5, 6.5, 2.5)] }),
  sampled(GUITAR, 'Warm Jazz Guitar', 26, { cutoff: -8 }, { icon: 'electric-guitar', keywords: ['jazz', 'warm', 'humbucker'], effects: [amp(5, 2.5, 6, 6, 3.5, 2)] }),
  sampled(GUITAR, 'Chorus Clean Electric', 27, {}, { icon: 'electric-guitar', keywords: ['chorus', 'clean'], tweak: { 2: { mix: 0.5 } }, effects: [amp(3, 3, 5, 4.5, 6.5, 2.5)] }),
  sampled(GUITAR, 'Tremolo Electric', 27, {}, { icon: 'electric-guitar', keywords: ['tremolo'], effects: [amp(6, 3.5, 5, 5, 6.5, 3, { fxOn: 1, fxType: 0, depth: 6, speed: 5 })] }),
  sampled(GUITAR, 'Funk Electric', 27, { cutoff: 4 }, { icon: 'electric-guitar', keywords: ['funk', 'compressed', 'bridge'], tweak: { 1: { threshold: -22 } }, effects: [amp(3, 2.5, 4, 6, 7, 1)] }),
  sampled(GUITAR, 'Crunch Electric', 29, {}, { icon: 'electric-guitar', keywords: ['crunch', 'overdrive'], effects: [amp(8, 5.5, 5, 7, 6, 1.5)] }),
  sampled(GUITAR, 'Hard Rock Guitar', 30, {}, { icon: 'electric-guitar', keywords: ['hard rock', 'power chords', 'stack'], effects: [amp(10, 7, 6, 6, 6.5, 1)] }),
  sampled(GUITAR, 'Lead Distortion Guitar', 30, {}, { icon: 'electric-guitar', keywords: ['lead', 'sustain', 'distortion'], effects: [amp(10, 8, 6, 6, 6.5, 2), fx('echo', { sync: 1, division: 7, feedback: 0.3, mix: 0.2 })] }),
  sampled(GUITAR, 'Muted Electric Guitar', 28, {}, { icon: 'electric-guitar', keywords: ['muted', 'palm mute'], effects: [amp(3, 3, 5, 5, 6, 1)] }),
  sampled(GUITAR, 'Electric Harmonics', 31, {}, { icon: 'electric-guitar', keywords: ['harmonics', 'chime'], effects: [amp(3, 3, 5, 4.5, 6.5, 3)], sends: { reverb: 0.25 } }),
  pluck(GUITAR, 'Slide Guitar', { body: 0, hardness: 0.6, damping: 0.25, sustain: 6, voiceMode: 2, glide: 0.18, vibrato: 0.6 }, { icon: 'electric-guitar', keywords: ['slide', 'bottleneck'], effects: [amp(1, 4.5, 6, 6, 6, 2)] }),
  pluck(GUITAR, 'Pedal Steel', { body: 0, hardness: 0.4, damping: 0.2, sustain: 10, release: 1.5, voiceMode: 2, glide: 0.3, vibrato: 0.3 }, { icon: 'electric-guitar', keywords: ['pedal steel', 'country'], effects: [amp(4, 2.5, 5, 5, 7, 3), fx('enveloper', { attackGain: -12, attackTime: 60 })] }),
  pluck(GUITAR, 'Resonator Guitar', { body: 3, bodyMix: 0.7, hardness: 0.7, damping: 0.3, buzz: 0.3, sustain: 4 }, { icon: 'acoustic-guitar', keywords: ['resonator', 'dobro', 'metallic'] }),
  sampled(GUITAR, 'Baritone Twang Guitar', 27, { tune: 0 }, { icon: 'electric-guitar', keywords: ['baritone', 'twang', 'surf'], effects: [amp(4, 3, 5.5, 4, 7.5, 4, { reverbType: 3 })] }),

  // 13.20 Mallet
  sampled(MALLET, 'Marimba', 12, {}, { icon: 'marimba', keywords: ['marimba', 'wood'] }),
  sampled(MALLET, 'Vibraphone', 11, {}, { icon: 'vibraphone', keywords: ['vibes', 'motor'], effects: [fx('tremolo', { rate: 5.5, depth: 0.35, shape: 0 })], sends: { reverb: 0.25 } }),
  sampled(MALLET, 'Xylophone', 13, {}, { icon: 'xylophone', keywords: ['xylophone'] }),
  sampled(MALLET, 'Glockenspiel', 9, {}, { icon: 'glockenspiel', keywords: ['glockenspiel', 'bells'], sends: { reverb: 0.3 } }),
  sampled(MALLET, 'Tubular Bells', 14, {}, { icon: 'bells', keywords: ['tubular bells', 'chimes'], sends: { reverb: 0.4 } }),
  sampled(MALLET, 'Celesta', 8, {}, { icon: 'celesta', keywords: ['celesta'], sends: { reverb: 0.3 } }),
  fm(MALLET, 'Crotales', { algorithm: 4, op1Ratio: 1, op1Decay: 4, op1Sustain: 0, op1Release: 2, op2Ratio: 2.76, op2Level: 0.25, op2Decay: 2, op2Sustain: 0, op3Ratio: 1, op3Level: 0.5, op3Decay: 3, op3Sustain: 0, op4Ratio: 5.4, op4Level: 0.15, op4Decay: 1, op4Sustain: 0, tune: 0 }, { icon: 'bells', keywords: ['crotales', 'antique cymbals'], sends: { reverb: 0.4 } }),
  sampled(MALLET, 'Steel Drums', 114, {}, { icon: 'steel-drum', keywords: ['steel pan', 'caribbean'], sends: { reverb: 0.2 } }),
  sampled(MALLET, 'Kalimba', 108, {}, { icon: 'kalimba', keywords: ['kalimba', 'thumb piano'], sends: { reverb: 0.25 } }),
  sampled(MALLET, 'Balafon', 12, { cutoff: 4 }, { icon: 'marimba', keywords: ['balafon', 'west africa', 'buzz'], effects: [fx('overdrive', { drive: 4, tone: 5000, level: -4 })] }),
  fm(MALLET, 'Hand Bells', { algorithm: 4, op1Ratio: 1, op1Attack: 0.005, op1Decay: 3, op1Sustain: 0, op1Release: 1.5, op2Ratio: 3, op2Level: 0.25, op2Decay: 1.5, op2Sustain: 0, op3Ratio: 1, op3Level: 0.4, op3Decay: 2, op3Sustain: 0, op4Ratio: 4.2, op4Level: 0.1, op4Decay: 0.8, op4Sustain: 0 }, { icon: 'bells', keywords: ['hand bells', 'church'], sends: { reverb: 0.45 } }),
  fm(MALLET, 'Bowed Vibraphone', { algorithm: 6, op1Ratio: 1, op1Attack: 0.6, op1Decay: 4, op1Sustain: 0.8, op1Release: 2, op2Ratio: 4, op2Attack: 0.6, op2Level: 0.25, op2Sustain: 0.6, op3Ratio: 10, op3Attack: 0.8, op3Level: 0.1, op3Sustain: 0.4, op4Ratio: 1, op4Level: 0.15, op4Attack: 0.6, op4Sustain: 0.5, vibrato: 0.1 }, { icon: 'vibraphone', keywords: ['bowed', 'vibes', 'ethereal'], sends: { reverb: 0.45 } }),

  // 13.21 Orchestral: strings
  orch(ORCH, 'String Ensemble', 48, {}, { icon: 'strings', keywords: ['strings', 'section'] }),
  orch(ORCH, 'Violins 1', 40, {}, { icon: 'violin', keywords: ['violins', 'section'], effects: [ens(0.45)] }),
  orch(ORCH, 'Violins 2', 40, { cutoff: -6 }, { icon: 'violin', keywords: ['violins', 'second'], effects: [ens(0.45)] }),
  orch(ORCH, 'Violas', 41, {}, { icon: 'violin', keywords: ['violas', 'section'], effects: [ens(0.4)] }),
  orch(ORCH, 'Cellos', 42, {}, { icon: 'cello', keywords: ['cellos', 'section'], effects: [ens(0.4)] }),
  orch(ORCH, 'Double Basses', 43, {}, { icon: 'upright-bass', keywords: ['basses', 'contrabass'], effects: [ens(0.35)] }),
  orch(ORCH, 'Solo Violin', 40, {}, { icon: 'violin', keywords: ['solo', 'violin'] }),
  orch(ORCH, 'Solo Viola', 41, {}, { icon: 'violin', keywords: ['solo', 'viola'] }),
  orch(ORCH, 'Solo Cello', 42, {}, { icon: 'cello', keywords: ['solo', 'cello'] }),
  orch(ORCH, 'Solo Double Bass', 43, {}, { icon: 'upright-bass', keywords: ['solo', 'double bass'] }),
  orch(ORCH, 'Pizzicato Strings', 45, {}, { icon: 'strings', keywords: ['pizzicato', 'plucked'] }),
  orch(ORCH, 'Tremolo Strings', 44, {}, { icon: 'strings', keywords: ['tremolo', 'tension'] }),
  orch(ORCH, 'Staccato Strings', 48, { decay: 0.12, sustain: -40, release: 0.3 }, { icon: 'strings', keywords: ['staccato', 'short'] }),
  orch(ORCH, 'Chamber Strings', 49, { width: 0.7 }, { icon: 'strings', keywords: ['chamber', 'intimate'], sends: { reverb: 0.25 } }),
  orch(ORCH, 'Harp', 46, {}, { icon: 'harp', keywords: ['harp', 'concert harp'] }),
  orch(ORCH, 'Glissando Harp', 46, {}, { icon: 'harp', keywords: ['glissando', 'harp', 'gliss'], arp: { order: 2, rate: 9, octaves: 3, gate: 1 } }),
  // woodwinds
  orch(ORCH, 'Piccolo', 72, {}, { icon: 'flute', keywords: ['piccolo'] }),
  orch(ORCH, 'Flute', 73, {}, { icon: 'flute', keywords: ['flute'] }),
  orch(ORCH, 'Alto Flute', 73, { cutoff: -10 }, { icon: 'flute', keywords: ['alto flute', 'breathy'] }),
  orch(ORCH, 'Oboe', 68, {}, { icon: 'oboe', keywords: ['oboe'] }),
  orch(ORCH, 'English Horn', 69, {}, { icon: 'oboe', keywords: ['english horn', 'cor anglais'] }),
  orch(ORCH, 'Clarinet', 71, {}, { icon: 'clarinet', keywords: ['clarinet'] }),
  orch(ORCH, 'Bass Clarinet', 71, { cutoff: -12 }, { icon: 'clarinet', keywords: ['bass clarinet'] }),
  orch(ORCH, 'Bassoon', 70, {}, { icon: 'bassoon', keywords: ['bassoon'] }),
  orch(ORCH, 'Contrabassoon', 70, { cutoff: -14 }, { icon: 'bassoon', keywords: ['contrabassoon'] }),
  orch(ORCH, 'Woodwind Ensemble', 73, {}, { icon: 'flute', keywords: ['woodwinds', 'ensemble'], layer: { typeId: 'sampler', state: { program: 71, level: -6 } }, layerLabel: 'Clarinets' }),
  // brass
  orch(ORCH, 'Trumpet', 56, {}, { icon: 'trumpet', keywords: ['trumpet'] }),
  orch(ORCH, 'Muted Trumpet', 59, {}, { icon: 'trumpet', keywords: ['muted', 'harmon'] }),
  orch(ORCH, 'Trumpet Section', 56, {}, { icon: 'trumpet', keywords: ['trumpets', 'section'], effects: [ens(0.5)] }),
  orch(ORCH, 'French Horn', 60, {}, { icon: 'french-horn', keywords: ['french horn'] }),
  orch(ORCH, 'French Horn Section', 60, {}, { icon: 'french-horn', keywords: ['horns', 'section'], effects: [ens(0.5)] }),
  orch(ORCH, 'Trombone', 57, {}, { icon: 'trombone', keywords: ['trombone'] }),
  orch(ORCH, 'Bass Trombone', 57, { cutoff: -10 }, { icon: 'trombone', keywords: ['bass trombone'] }),
  orch(ORCH, 'Trombone Section', 57, {}, { icon: 'trombone', keywords: ['trombones', 'section'], effects: [ens(0.5)] }),
  orch(ORCH, 'Tuba', 58, {}, { icon: 'tuba', keywords: ['tuba'] }),
  orch(ORCH, 'Full Brass Section', 61, {}, { icon: 'brass', keywords: ['brass', 'section', 'full'] }),
  // percussion and keys
  orch(ORCH, 'Timpani', 47, {}, { icon: 'timpani', keywords: ['timpani', 'kettle drums'], sends: { reverb: 0.4 } }),
  kit(ORCH, 'Orchestral Kit', { kit: 6, room: 0.5, roomSize: 0.8 }, { icon: 'timpani', keywords: ['orchestral', 'percussion', 'cymbals', 'triangle'], sends: { reverb: 0.35 } }),
  kit(ORCH, 'Concert Bass Drum', { kit: 6, k0Level: 6, room: 0.6, roomSize: 0.9 }, { icon: 'timpani', keywords: ['bass drum', 'concert'], sends: { reverb: 0.4 } }),
  kit(ORCH, 'Piatti/Cymbals', { kit: 6, k8Level: 4, k9Level: 4, room: 0.5, roomSize: 0.8 }, { icon: 'timpani', keywords: ['cymbals', 'piatti', 'crash'], sends: { reverb: 0.4 } }),
  wavetable(ORCH, 'Tam-Tam', wt({ t1: T.gong, p1: 0.5, a: 0.02, d: 8, s: 0, r: 4, cut: 8000, lp: 0.2, lr: 0.1 }), { icon: 'gong', keywords: ['tam-tam', 'gong'], sends: { reverb: 0.5 } }),
  orch(ORCH, 'Orchestral Chimes', 14, {}, { icon: 'bells', keywords: ['chimes', 'tubular bells'] }),
  // voices
  orch(ORCH, 'Mixed Choir Aahs', 52, {}, { icon: 'choir', keywords: ['choir', 'aah'] }),
  orch(ORCH, 'Choir Oohs', 53, {}, { icon: 'choir', keywords: ['choir', 'ooh'] }),
  orch(ORCH, 'Boys Choir', 52, { cutoff: 4 }, { icon: 'choir', keywords: ['boys choir', 'treble'], layer: { typeId: 'vocal', state: { vowel: 3.6, size: 1, ensemble: 8, attack: 0.3, release: 1, level: -14 } }, layerLabel: 'Trebles' }),
  vocal(ORCH, 'Solo Soprano Ooh', { vowel: 3.6, size: 0.9, ensemble: 1, vibrato: 0.5, vibratoRate: 5.5, breath: 0.15, attack: 0.25, release: 0.8 }, { keywords: ['soprano', 'solo', 'ooh'], sends: { reverb: 0.45 } }),

  // 13.22 Studio Strings (E12)
  ...(['Studio String Section', 'Studio Violins', 'Studio Violas', 'Studio Cellos', 'Studio Basses', 'Studio Solo Violin', 'Studio Solo Viola', 'Studio Solo Cello', 'Studio Disco Strings'] as const).map((name, instrument) =>
    studio(SSTR, name, false, { instrument }, { keywords: ['studio', 'strings', 'articulations'], fallback: STAND_IN.strings, sends: { reverb: 0.3 } })),
  // 13.23 Studio Horns (E12)
  ...(['Studio Horn Section', 'Studio Trumpet', 'Studio Trumpet Section', 'Studio Trombone', 'Studio Alto Sax', 'Studio Tenor Sax', 'Studio Baritone Sax', 'Funk Horn Stabs', 'Pop Horn Section', 'Mariachi Brass'] as const).map((name, instrument) =>
    studio(SHRN, name, true, { instrument, ...(name === 'Funk Horn Stabs' ? { articulation: 1 } : name === 'Mariachi Brass' ? { studioVibrato: 0.8 } : {}) }, { keywords: ['studio', 'horns', 'articulations'], fallback: STAND_IN.brass, sends: { reverb: 0.25 } })),

  // 13.24 Woodwind and Solo Reeds
  sampled(REEDS, 'Soprano Sax', 64, {}, { icon: 'saxophone', keywords: ['soprano sax'], sends: { reverb: 0.25 } }),
  sampled(REEDS, 'Alto Sax', 65, {}, { icon: 'saxophone', keywords: ['alto sax'], sends: { reverb: 0.25 } }),
  sampled(REEDS, 'Tenor Sax', 66, {}, { icon: 'saxophone', keywords: ['tenor sax'], sends: { reverb: 0.25 } }),
  sampled(REEDS, 'Baritone Sax', 67, {}, { icon: 'saxophone', keywords: ['baritone sax'], sends: { reverb: 0.2 } }),
  sampled(REEDS, 'Harmonica', 22, {}, { icon: 'harmonica', keywords: ['harmonica'] }),
  sampled(REEDS, 'Blues Harp', 22, {}, { icon: 'harmonica', keywords: ['blues harp', 'amped'], effects: [amp(2, 6.5, 5, 7, 4, 1.5, { mic: 5 })] }),
  sampled(REEDS, 'Accordion', 21, {}, { icon: 'accordion', keywords: ['accordion'] }),
  sampled(REEDS, 'Melodica', 22, { cutoff: -6, vibrato: 0 }, { icon: 'harmonica', keywords: ['melodica', 'pianica'] }),
];



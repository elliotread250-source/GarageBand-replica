import type { ParamValues } from '../types';

type P = { name: string; values: ParamValues };
const p = (name: string, values: ParamValues): P => ({ name, values });

/** Channel EQ presets (spec 16.1: at least 40). Band keys: hp, ls, p1..p4, hs, lp. */
const eq = (name: string, bands: Partial<Record<'hp' | 'ls' | 'p1' | 'p2' | 'p3' | 'p4' | 'hs' | 'lp', [number, number?, number?]>>): P => {
  const values: ParamValues = {};
  for (const [k, [freq, gain, q]] of Object.entries(bands) as [string, [number, number?, number?]][]) {
    values[`${k}On`] = 1;
    values[`${k}Freq`] = freq;
    if (gain !== undefined) values[`${k}Gain`] = gain;
    if (q !== undefined) values[`${k}Q`] = q;
  }
  return { name, values };
};

const CHANNEL_EQ: P[] = [
  eq('Vocal Presence', { hp: [90], p2: [400, -2, 1.2], p3: [3200, 3, 1], hs: [11000, 2] }),
  eq('Bass Boost', { ls: [90, 6] }),
  eq('Reduce Mud', { p1: [300, -5, 1.4] }),
  eq('Air', { hs: [12000, 5, 0.6] }),
  eq('Telephone', { hp: [400, undefined, 1], lp: [3200, undefined, 1], p2: [1500, 6, 1] }),
  eq('Kick Punch', { hp: [30], p1: [60, 4, 1.2], p2: [350, -6, 1.5], p4: [4000, 4, 1.4] }),
  eq('Snare Crack', { hp: [80], p1: [200, 3, 1.2], p2: [900, -3, 1.5], p4: [5000, 5, 1.2] }),
  eq('Acoustic Guitar Sparkle', { hp: [80], p1: [250, -3, 1.2], p4: [5000, 3, 1], hs: [10000, 3] }),
  eq('Warm Vocal', { hp: [80], ls: [200, 2], p3: [3000, -1.5, 1], hs: [9000, -2] }),
  eq('Bright Vocal', { hp: [100], p3: [3500, 3, 1], hs: [10000, 4] }),
  eq('De-Boxy', { p1: [450, -4, 1.6] }),
  eq('Podcast Voice', { hp: [80], p1: [200, 2, 1], p2: [600, -2, 1.2], p3: [3000, 3, 1], lp: [14000] }),
  eq('Electric Guitar Cut', { hp: [100], p2: [800, 2, 1], p4: [6000, -3, 1] }),
  eq('Bass Guitar Definition', { hp: [35], p1: [100, 3, 1], p2: [700, 3, 1.2], lp: [8000] }),
  eq('Piano Clarity', { hp: [40], p1: [300, -2, 1], p4: [5000, 2, 1], hs: [12000, 1.5] }),
  eq('Strings Silk', { hp: [60], p3: [2500, -2, 1], hs: [12000, 3] }),
  eq('Brass Bite', { p3: [2000, 3, 1.2], hs: [9000, -2] }),
  eq('Overheads Shine', { hp: [150], hs: [10000, 4] }),
  eq('Toms Thump', { hp: [60], p1: [100, 4, 1], p2: [500, -4, 1.5] }),
  eq('Hi-Hat Smooth', { hp: [300], p4: [6000, -3, 1.2] }),
  eq('Loudness', { ls: [80, 5], hs: [10000, 4] }),
  eq('Lo-Fi Radio', { hp: [300], lp: [5000], p2: [1200, 4, 0.8] }),
  eq('Megaphone', { hp: [600], lp: [3000], p2: [1500, 8, 1.5] }),
  eq('Smile Curve', { ls: [100, 4], p2: [1000, -3, 0.8], hs: [8000, 4] }),
  eq('Mid Forward', { p2: [1000, 3, 0.8], p3: [2500, 2, 1] }),
  eq('Tame Harshness', { p3: [3000, -3, 2], p4: [6000, -2, 1.5] }),
  eq('Remove Rumble', { hp: [60, undefined, 0.9] }),
  eq('Low Cut 100', { hp: [100] }),
  eq('High Cut 10k', { lp: [10000] }),
  eq('Synth Pad Space', { hp: [150], p1: [300, -3, 1], hs: [9000, 2] }),
  eq('Synth Bass Weight', { ls: [60, 4], p1: [250, -3, 1.2] }),
  eq('Lead Synth Cut', { hp: [200], p3: [2500, 3, 1.4] }),
  eq('Room Mic Dark', { hs: [6000, -6] }),
  eq('Choir Air', { hp: [120], hs: [11000, 4] }),
  eq('Drum Bus', { ls: [70, 2], p2: [450, -2, 1], hs: [9000, 2] }),
  eq('Master Polish', { hp: [25], p1: [250, -1, 1], hs: [12000, 1.5] }),
  eq('Master Warmth', { ls: [120, 1.5], hs: [10000, -1] }),
  eq('Master Clarity', { p1: [300, -1.5, 1], p3: [3000, 1, 0.8], hs: [12000, 1] }),
  eq('Narrow Notch 60 Hz', { p1: [60, -24, 12] }),
  eq('Narrow Notch 50 Hz', { p1: [50, -24, 12] }),
  eq('Vintage Console', { ls: [100, 2], p3: [3000, 1.5, 0.7], hs: [12000, 1] }),
  eq('Thin Out', { hp: [250, undefined, 0.8], ls: [400, -3] }),
];

const ECHO: P[] = [
  p('Eighth Note', { sync: 1, division: 8, feedback: 0.35, mix: 0.3 }),
  p('Dotted Eighth', { sync: 1, division: 7, feedback: 0.4, mix: 0.3 }),
  p('Quarter', { sync: 1, division: 5, feedback: 0.35, mix: 0.3 }),
  p('Slapback', { sync: 0, time: 110, feedback: 0.05, mix: 0.3, color: 0.1 }),
  p('Ping-Pong', { sync: 1, division: 8, feedback: 0.45, pingPong: 1, mix: 0.3 }),
  p('Tape Echo', { sync: 0, time: 320, feedback: 0.45, color: -0.6, mix: 0.3 }),
  p('Dub Echo', { sync: 1, division: 7, feedback: 0.7, color: -0.4, mix: 0.35 }),
  p('Analog Warm', { sync: 0, time: 280, feedback: 0.4, color: -0.7, mix: 0.25 }),
  p('Long Space', { sync: 0, time: 900, feedback: 0.6, color: -0.3, mix: 0.3 }),
  p('Sixteenth Ripple', { sync: 1, division: 11, feedback: 0.5, mix: 0.25 }),
];

const ROOM: P[] = [
  p('Small Room', { size: 0.3, decay: 0.6, damping: 0.5, preDelay: 5 }),
  p('Bright Room', { size: 0.4, decay: 0.9, damping: 0.15, highCut: 16000 }),
  p('Studio', { size: 0.45, decay: 1, damping: 0.45 }),
  p('Large Hall', { size: 0.95, decay: 3.2, damping: 0.4, preDelay: 30 }),
  p('Concert Hall', { size: 0.85, decay: 2.4, damping: 0.45, preDelay: 25 }),
  p('Cathedral', { size: 1, decay: 7, damping: 0.5, preDelay: 45 }),
  p('Plate', { size: 0.5, decay: 1.8, damping: 0.2, preDelay: 0, mod: 0.4 }),
  p('Vocal Plate', { size: 0.5, decay: 1.5, damping: 0.3, preDelay: 20, lowCut: 200 }),
  p('Spring', { size: 0.25, decay: 1.6, damping: 0.2, mod: 0.6, lowCut: 300 }),
  p('Ambience', { size: 0.2, decay: 0.35, damping: 0.4 }),
  p('Chamber', { size: 0.6, decay: 1.4, damping: 0.35, preDelay: 12 }),
  p('Club', { size: 0.55, decay: 1.1, damping: 0.55 }),
  p('Stadium', { size: 1, decay: 4.5, damping: 0.55, preDelay: 70 }),
];

/** Factory presets per effect type. Keys are param ids; missing params keep their defaults. */
export const EFFECT_PRESETS: Record<string, P[]> = {
  'channel-eq': CHANNEL_EQ,
  echo: ECHO,
  reverb: ROOM,
  'stereo-delay': [p('Wide Eighths', { leftDivision: 8, rightDivision: 7 }), p('Haas Thickener', { sync: 0, leftTime: 12, rightTime: 25, feedback: 0, mix: 0.4 }), p('Cross Repeats', { crossfeed: 0.5, feedback: 0.2 })],
  'tape-delay': [p('Vintage Tape', { saturation: 0.5, wow: 0.4, flutter: 0.4 }), p('Clean Tape', { saturation: 0.1, wow: 0.05, flutter: 0.05 }), p('Runaway Dub', { feedback: 0.95, highCut: 3000 })],
  'delay-designer': [p('Four Taps Wide', {}), p('Rising Fifths', { pitch1: 7, pitch2: 12, pitch3: 19 }), p('Rhythmic Bounce', { time0: 0.25, time1: 0.75, time2: 1, time3: 1.5 })],
  compressor: [p('Vocal Gentle', { threshold: -20, ratio: 2.5, attack: 15, release: 150 }), p('Vocal Firm', { threshold: -24, ratio: 4, attack: 5, release: 100, model: 2 }), p('Drum Bus Glue', { threshold: -15, ratio: 2, attack: 30, release: 100, model: 3 }), p('Parallel Smash', { threshold: -35, ratio: 10, attack: 1, release: 60, mix: 0.4, model: 2 }), p('Bass Even', { threshold: -22, ratio: 4, attack: 10, release: 200, model: 1 }), p('Opto Smooth', { model: 1, threshold: -18, ratio: 3, release: 300 })],
  limiter: [p('Master Safe', { gain: 0, ceiling: -1 }), p('Loud Master', { gain: 6, ceiling: -0.3 }), p('Broadcast', { gain: 3, ceiling: -1, release: 300 })],
  'noise-gate': [p('Guitar Hum Killer', { threshold: -55, release: 80 }), p('Tight Drums', { threshold: -30, hold: 20, release: 40 }), p('Vocal Breaths', { threshold: -45, reduction: -20 })],
  'de-esser': [p('Female Vocal', { freq: 7500, threshold: -32 }), p('Male Vocal', { freq: 5500, threshold: -30 }), p('Gentle', { range: 4 })],
  enveloper: [p('More Attack', { attackGain: 8 }), p('Less Room', { releaseGain: -10 }), p('Soften Hits', { attackGain: -8 })],
  multipressor: [p('Master Glue', {}), p('Vocal Control', { thr2: -25, ratio2: 3 }), p('Bass Tamer', { thr0: -25, ratio0: 4 })],
  'graphic-eq': [p('Loudness', { b31: 4, b63: 3, b8000: 2, b16000: 3 }), p('Radio', { b31: -12, b63: -12, b125: -6, b1000: 4, b2000: 4, b16000: -12 })],
  'single-eq': [p('Low Cut', { type: 1, freq: 100 }), p('High Cut', { type: 0, freq: 8000 }), p('Presence Bump', { type: 4, freq: 3000, gain: 4, q: 1 })],
  'auto-filter': [p('Funky Envelope', { type: 2, envAmount: 0.8, resonance: 5 }), p('Slow Sweep', { lfoAmount: 0.6, lfoRate: 0.2, envAmount: 0 }), p('Synced Wobble', { lfoAmount: 0.8, lfoSync: 1, lfoDivision: 8, envAmount: 0, resonance: 4 })],
  'fuzz-wah': [p('Classic Wah', { mode: 0, pedal: 0.5 }), p('Auto Wah', { autoDepth: 0.8, pedal: 0.1 }), p('Fuzz Wah', { fuzz: 0.7, autoDepth: 0.6 })],
  overdrive: [p('Light Crunch', { drive: 8 }), p('Warm Drive', { drive: 18, tone: 2500 })],
  distortion: [p('Heavy', { drive: 40 }), p('Buzz', { drive: 30, tone: 6000 })],
  'distortion-2': [p('Growl', { type: 0, drive: 0.7 }), p('Bity', { type: 1, drive: 0.5 }), p('Nasty', { type: 2, drive: 0.9 })],
  bitcrusher: [p('8-Bit', { bits: 8, downsample: 1 }), p('Lo-Fi Sampler', { bits: 12, downsample: 4 }), p('Destroyed', { bits: 3, downsample: 20, drive: 12 })],
  chorus: [p('Subtle', { intensity: 0.3, mix: 0.3 }), p('Lush', { intensity: 0.8, rate: 0.5, mix: 0.6 })],
  ensemble: [p('String Machine', { voices: 8, depth: 0.7 }), p('Wide Doubler', { voices: 4, depth: 0.3, spread: 1 })],
  flanger: [p('Jet', { rate: 0.1, feedback: 0.8 }), p('Gentle', { feedback: 0.3, mix: 0.3 })],
  phaser: [p('Slow Swirl', { rate: 0.2 }), p('Synced 1/8', { sync: 1, division: 8 }), p('Deep 12 Stage', { stages: 12, feedback: 0.7 })],
  tremolo: [p('Classic', { rate: 5, depth: 0.6 }), p('Auto Pan', { rate: 2, depth: 1, phase: 0.5 }), p('Choppy 1/16', { sync: 1, division: 11, depth: 1, shape: 2, smoothing: 0.1 })],
  rotor: [p('Slow Rotor', { speed: 0 }), p('Fast Rotor', { speed: 2 }), p('Brake', { speed: 1 })],
  'scanner-vibrato': [p('C3 Chorus', { type: 5 }), p('V2 Vibrato', { type: 1 })],
  ringshifter: [p('Robot', { mode: 0, freq: 80, mix: 0.6 }), p('Detune Shift', { mode: 1, freq: 5, mix: 0.5 }), p('Bell Ring', { mode: 0, freq: 900, mix: 0.4 })],
  'pitch-shifter': [p('Octave Up', { semitones: 12, mix: 0.5 }), p('Octave Down', { semitones: -12, mix: 0.5 }), p('Fifth Up', { semitones: 7, mix: 0.4 }), p('Doubler', { cents: 12, mix: 0.5 })],
  'vocal-transformer': [p('Deep Monster', { pitch: -7, formant: -6 }), p('Helium', { pitch: 7, formant: 7 }), p('Robot', { robotize: 1 }), p('Formant Only Up', { formant: 4 })],
  'pitch-correction': [p('Hard Tune', { response: 0 }), p('Natural', { response: 80 }), p('Major Key', { scale: 1, response: 30 })],
  'plate-reverb': [p('Bright Plate', { shape: 0, damping: 0.1 }), p('Vocal Plate', { shape: 0, decay: 0.6, preDelay: 30 }), p('Concert Hall', { shape: 1, size: 1.3, decay: 0.8 }), p('Small Hall', { shape: 1, size: 0.8, decay: 0.6 })],
  'envelope-reverb': [p('Gated Snare', { attack: 0, hold: 200, decay: 50, sustain: 0, release: 30 }), p('Reverse Swell', { attack: 600, hold: 0, decay: 5, sustain: 1, release: 20 }), p('Long Tail', { hold: 500, decay: 2000, sustain: 0.6, release: 2000 })],
  'space-designer': [p('Concert Hall', { ir: 13 }), p('Vocal Plate', { ir: 21 }), p('Drum Room', { ir: 5 }), p('Cathedral', { ir: 40 }), p('Short Spring', { ir: 28 }), p('Reverse Swell', { ir: 54 })],
  exciter: [p('Vocal Air', { freq: 6000, harmonics: 0.3 }), p('Guitar Sparkle', { freq: 3000, harmonics: 0.4, colour: 1 })],
  'sub-bass': [p('One Octave', { ratio: 1, mix: 0.5 }), p('Two Octaves', { ratio: 2, mix: 0.4 })],
  gain: [p('Mono', { mono: 1 }), p('Invert Phase', { invertL: 1, invertR: 1 }), p('Swap Sides', { swap: 1 })],
};

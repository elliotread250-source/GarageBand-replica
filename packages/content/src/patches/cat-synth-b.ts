import { analog, epiano, fm, fx, pluck, sampled, studio, vocal, wavetable } from './build';
import { DIV, DST, F, SRC, T, W, fmOps, syn, wt } from './synth-dsl';
import type { PatchDef } from './types';

/** Spec 13.10-13.17: Bell, Plucked, Classics, Strings and Brass, Rhythmic, Soundscape, FX and Arpeggiator. */
const BELL = ['Synthesizer', 'Bell'];
const PLUCKED = ['Synthesizer', 'Plucked'];
const CLASSICS = ['Synthesizer', 'Classics'];
const SB = ['Synthesizer', 'Strings and Brass'];
const RHYTHM = ['Synthesizer', 'Rhythmic'];
const SCAPE = ['Synthesizer', 'Soundscape'];
const SFX = ['Synthesizer', 'FX'];
const ARP = ['Arpeggiator'];

const echo = (division: number, feedback = 0.35, mix = 0.22) => fx('echo', { sync: 1, division, feedback, mix, color: -0.3 });
const trem = (division: number, depth: number, shape = 2, smoothing = 0.15) => fx('tremolo', { sync: 1, division, depth, shape, smoothing });
const bigVerb = (mix = 0.4, decay = 5) => fx('reverb', { size: 0.9, decay, preDelay: 30, mix });
/** Arpeggiator steps: "x" on, "o" softer, "-" rest, "_" tie. */
const steps = (p: string): Record<string, number> => {
  const out: Record<string, number> = { pattern: 1, patternLength: p.length };
  [...p].forEach((c, i) => {
    out[`step${i + 1}On`] = c === '-' ? 0 : 1;
    out[`step${i + 1}Vel`] = c === 'x' ? 1 : 0.6;
    out[`step${i + 1}Tie`] = c === '_' ? 1 : 0;
  });
  return out;
};
const R = { q: 0, e: 3, eDot: 4, eT: 5, s: 6, sT: 8, t: 9 } as const;

/** A struck FM bell: carrier and modulator ratios, decay, brightness. */
const bell = (ratio: number, decay: number, mod = 0.4, extra: Partial<Record<string, number>> = {}) =>
  fmOps(4, [[1, 1, 0.001, decay, 0, decay * 0.5, 0.4], [ratio, mod, 0.001, decay * 0.6, 0, decay * 0.4, 0.7], [1, 0.5, 0.001, decay * 0.8, 0, decay * 0.5, 0.4], [ratio * 2.01, mod * 0.5, 0.001, decay * 0.3, 0, decay * 0.3, 0.6]], { spread: 0.5, ...extra } as Record<string, number>);
const pad = (cut: number, extra: Parameters<typeof syn>[0] = {}) => syn({ w1: W.saw, uni: 3, det: 0.3, cut, a: 0.4, r: 1, cho: 0.4, ...extra });

export const SYNTH_B_PATCHES: PatchDef[] = [
  // 13.10 Bell
  fm(BELL, 'FM Bell', bell(3.5, 3), { icon: 'bells', keywords: ['bell', 'fm'], sends: { reverb: 0.35 } }),
  fm(BELL, 'Tubular FM', bell(3.01, 5, 0.3), { icon: 'bells', keywords: ['tubular', 'chime'], sends: { reverb: 0.4 } }),
  fm(BELL, 'Glass Bell', fmOps(0, [[1, 1, 0.001, 3, 0, 1.5, 0.4], [2.76, 0.3, 0.001, 2, 0, 1, 0.6], [5.4, 0.2, 0.001, 1, 0, 0.8, 0.6], [1, 0, 0.001, 1, 0, 1, 0]], { spread: 0.5 }), { icon: 'bells', keywords: ['glass'], sends: { reverb: 0.4 } }),
  fm(BELL, 'Crystal Bells', fmOps(7, [[1, 0.8, 0.001, 3, 0, 1.5, 0.5], [2.76, 0.45, 0.001, 1.8, 0, 1, 0.5], [5.4, 0.3, 0.001, 1, 0, 0.7, 0.5], [8.93, 0.2, 0.001, 0.6, 0, 0.5, 0.5]], { spread: 0.7 }), { icon: 'bells', keywords: ['crystal'], sends: { reverb: 0.45 } }),
  fm(BELL, 'Music Box Synth', bell(4, 1.2, 0.3), { icon: 'music-box', keywords: ['music box'], sends: { reverb: 0.3 } }),
  wavetable(BELL, 'Digital Chime', wt({ t1: T.chime, p1: 0.5, d: 2, s: 0, r: 1, cut: 12000 }), { icon: 'bells', keywords: ['chime', 'digital'], sends: { reverb: 0.4 } }),
  fm(BELL, 'Toy Bell', bell(7.2, 0.8, 0.35), { icon: 'bells', keywords: ['toy'] }),
  fm(BELL, 'Ice Bell', bell(4.2, 2.5, 0.5), { icon: 'bells', keywords: ['ice', 'cold'], sends: { reverb: 0.5 } }),
  fm(BELL, 'Bell Pad', bell(3.5, 4, 0.35), { icon: 'bells', keywords: ['bell', 'pad', 'layer'], layer: { typeId: 'analog', state: { ...pad(1800, { a: 1.2, r: 2 }), level: -16 } }, layerLabel: 'Pad', sends: { reverb: 0.45 } }),
  epiano(BELL, 'Tine Bell', { model: 0, bell: 1, pickup: 0.1, decay: 1.5, eqHigh: 4 }, { icon: 'bells', keywords: ['tine', 'bell'], sends: { reverb: 0.3 } }),
  fm(BELL, 'Kalimba Synth', bell(5.3, 0.6, 0.35), { icon: 'kalimba', keywords: ['kalimba', 'thumb piano'], sends: { reverb: 0.25 } }),
  wavetable(BELL, 'Steel Bell', wt({ t1: T.steel, p1: 0.4, d: 3, s: 0, r: 1.5, cut: 10000 }), { icon: 'bells', keywords: ['steel', 'metal'], sends: { reverb: 0.4 } }),
  fm(BELL, 'Wind Chime Synth', bell(3.7, 1.8, 0.35), { icon: 'bells', keywords: ['wind chime', 'random'], arp: { order: 3, rate: R.s, octaves: 2, gate: 0.3 }, sends: { reverb: 0.5 } }),
  fm(BELL, 'Vibe Bell', bell(4, 2.5, 0.25), { icon: 'vibraphone', keywords: ['vibes', 'tremolo'], effects: [fx('tremolo', { rate: 5, depth: 0.45, shape: 0 })], sends: { reverb: 0.3 } }),
  wavetable(BELL, 'Gamelan Synth', wt({ t1: T.gong, p1: 0.4, d: 3, s: 0, r: 1.5 }), { icon: 'gamelan', keywords: ['gamelan', 'metallophone'], sends: { reverb: 0.4 } }),
  fm(BELL, 'Christmas Bells', bell(2.4, 3, 0.45), { icon: 'bells', keywords: ['christmas', 'sleigh', 'church'], effects: [echo(DIV['1/4.'], 0.3, 0.2)], sends: { reverb: 0.5 } }),

  // 13.11 Plucked
  analog(PLUCKED, 'Analog Pluck', syn({ w1: W.saw, w2: W.pulse, l2: 0.4, cut: 500, fe: 0.7, key: 0.6, fd: 0.35, fs: 0, a: 0.001, d: 1.8, s: 0, r: 0.3, velF: 0.5 }), { keywords: ['pluck', 'analog'], sends: { reverb: 0.2 } }),
  analog(PLUCKED, 'Short Saw Pluck', syn({ w1: W.saw, cut: 400, fe: 0.8, fd: 0.12, fs: 0, d: 0.3, s: 0, r: 0.1 }), { keywords: ['short', 'saw'] }),
  wavetable(PLUCKED, 'Wavetable Pluck', wt({ t1: T.classic, p1: 0.2, ep: 0.5, md: 0.2, d: 0.6, s: 0, r: 0.3, cut: 9000 }), { keywords: ['wavetable'] }),
  fm(PLUCKED, 'FM Pluck', fmOps(4, [[1, 1, 0.001, 0.5, 0, 0.2, 0.4], [2, 0.5, 0.001, 0.12, 0, 0.1, 0.8], [1, 0.6, 0.001, 0.4, 0, 0.2, 0.4], [3, 0.3, 0.001, 0.08, 0, 0.1, 0.8]]), { keywords: ['fm'] }),
  fm(PLUCKED, 'Marimba Pluck', fmOps(4, [[1, 1, 0.001, 0.5, 0, 0.2, 0.4], [4, 0.35, 0.001, 0.1, 0, 0.1, 0.7], [1, 0.4, 0.001, 0.4, 0, 0.2, 0.4], [10, 0.1, 0.001, 0.05, 0, 0.05, 0.7]]), { icon: 'marimba', keywords: ['marimba', 'wood'] }),
  pluck(PLUCKED, 'Harp Pluck Synth', { body: 4, bodyMix: 0.5, hardness: 0.4, damping: 0.4, position: 0.3, sustain: 4, release: 2 }, { icon: 'harp', keywords: ['harp'], sends: { reverb: 0.3 } }),
  pluck(PLUCKED, 'Koto Pluck Synth', { body: 5, bodyMix: 0.5, hardness: 0.7, damping: 0.3, position: 0.12, buzz: 0.2, sustain: 3 }, { icon: 'koto', keywords: ['koto', 'japan'] }),
  analog(PLUCKED, 'Deep House Pluck', syn({ w1: W.saw, w2: W.sine, l2: 0.5, cut: 300, fe: 0.6, fd: 0.2, fs: 0, d: 0.4, s: 0 }), { keywords: ['deep house', 'house'], sends: { reverb: 0.3 } }),
  analog(PLUCKED, 'Trance Pluck', syn({ w1: W.saw, uni: 3, det: 0.3, cut: 500, fe: 0.8, fd: 0.2, fs: 0, d: 0.4, s: 0 }), { keywords: ['trance'], effects: [echo(DIV['1/8.'], 0.4, 0.25)], sends: { reverb: 0.3 } }),
  fm(PLUCKED, 'Tropical Pluck', fmOps(4, [[1, 1, 0.001, 0.6, 0, 0.2, 0.4], [3, 0.35, 0.001, 0.2, 0, 0.1, 0.6], [2, 0.5, 0.001, 0.4, 0, 0.2, 0.4], [5, 0.15, 0.001, 0.1, 0, 0.1, 0.6]]), { icon: 'steel-drum', keywords: ['tropical', 'steel drum'], sends: { reverb: 0.25 } }),
  wavetable(PLUCKED, 'Future Pluck', wt({ t1: T.softSaw, p1: 0.6, u1: 5, d1: 0.3, ft: 1, cut: 1200, fe: 0.6, md: 0.2, d: 0.4, s: 0 }), { keywords: ['future bass', 'pluck'], sends: { reverb: 0.35 } }),
  analog(PLUCKED, 'Sine Pluck', syn({ w1: W.sine, w2: W.sine, l2: 0.3, o2: 1, ft: F.off, d: 0.5, s: 0, r: 0.4 }), { keywords: ['sine'], sends: { reverb: 0.3, echo: 0.15 } }),
  analog(PLUCKED, 'Resonant Pluck', syn({ w1: W.saw, cut: 300, res: 0.7, fe: 0.8, fd: 0.15, fs: 0, d: 0.5, s: 0 }), { keywords: ['resonant'] }),
  analog(PLUCKED, 'Staccato Strings Synth', syn({ w1: W.saw, uni: 3, det: 0.25, ft: F.lp12, cut: 2000, d: 0.25, s: 0, r: 0.1 }), { keywords: ['staccato', 'strings'] }),
  analog(PLUCKED, 'Pizzicato Synth', syn({ w1: W.tri, cut: 1200, fe: 0.4, fd: 0.1, fs: 0, d: 0.25, s: 0, r: 0.15 }), { keywords: ['pizzicato'] }),
  pluck(PLUCKED, 'Guitar-ish Pluck', { body: 1, bodyMix: 0.5, hardness: 0.6, sustain: 3 }, { keywords: ['guitar'] }),
  pluck(PLUCKED, 'Muted Pluck', { body: 0, damping: 0.85, hardness: 0.4, sustain: 0.3, release: 0.05 }, { keywords: ['muted'] }),
  analog(PLUCKED, 'Delay Pluck', syn({ w1: W.saw, w2: W.pulse, l2: 0.3, cut: 500, fe: 0.7, fd: 0.2, fs: 0, d: 0.5, s: 0 }), { keywords: ['delay'], effects: [echo(DIV['1/8.'], 0.5, 0.35)] }),
  analog(PLUCKED, 'Chord Pluck', syn({ w1: W.saw, w2: W.saw, l2: 0.7, s2: 7, w3: W.saw, l3: 0.5, o3: 1, cut: 600, fe: 0.7, fd: 0.25, fs: 0, d: 0.5, s: 0 }), { keywords: ['chord', 'fifths', 'stacked'] }),
  analog(PLUCKED, 'Bit Pluck', syn({ w1: W.pulse, pw1: 0.25, cut: 3000, fe: 0.4, fd: 0.1, d: 0.3, s: 0 }), { keywords: ['bit', 'chip'], effects: [fx('bitcrusher', { bits: 6, downsample: 4, mix: 0.6 })] }),

  // 13.12 Classics
  analog(CLASSICS, 'Classic Poly Synth', syn({ w1: W.saw, w2: W.saw, l2: 0.7, f2: 7, cut: 1800, fe: 0.3, fd: 0.6, fs: 0.4, a: 0.01, r: 0.4, cho: 0.45 }), { keywords: ['poly', '80s'], sends: { reverb: 0.25 } }),
  analog(CLASSICS, 'Brass Poly', syn({ w1: W.saw, w2: W.saw, l2: 0.8, f2: 5, cut: 500, fe: 0.6, fa: 0.08, fd: 0.5, fs: 0.45, a: 0.04, r: 0.25 }), { keywords: ['brass', 'poly'], sends: { reverb: 0.2 } }),
  analog(CLASSICS, 'Jump Brass', syn({ w1: W.saw, w2: W.saw, l2: 0.8, f2: 7, cut: 1500, fe: 0.5, fa: 0.01, fd: 0.2, fs: 0.6, a: 0.005, r: 0.2 }), { keywords: ['jump', 'brass', 'stab'], sends: { reverb: 0.2 } }),
  analog(CLASSICS, 'Sync Sweep Classic', syn({ w1: W.saw, w2: W.saw, l2: 0.9, sync: true, cut: 5000, ea: 0.3, ed: 1.5, es: 0.3, mods: [[SRC.env3, DST.osc2, 0.8]] }), { keywords: ['sync', 'sweep'] }),
  analog(CLASSICS, 'PWM Strings Classic', syn({ w1: W.pulse, pw1: 0.3, w2: W.pulse, l2: 0.6, f2: 5, cut: 3000, a: 0.3, r: 0.8, lr2: 0.4, cho: 0.5, mods: [[SRC.lfo2, DST.pw, 0.3]] }), { keywords: ['pwm', 'strings'], sends: { reverb: 0.3 } }),
  analog(CLASSICS, 'String Machine', syn({ w1: W.saw, o1: 0, w2: W.saw, l2: 0.6, o2: 1, cut: 3000, a: 0.15, r: 0.6, cho: 0.9 }), { keywords: ['string machine', 'divide-down'], sends: { reverb: 0.3 } }),
  analog(CLASSICS, 'Vintage Ensemble', syn({ w1: W.saw, w2: W.saw, l2: 0.6, o2: 1, cut: 3500, a: 0.2, r: 0.7, cho: 0.6 }), { keywords: ['ensemble', 'triple chorus'], effects: [fx('ensemble', { voices: 6, rate: 0.6, depth: 0.7, spread: 1, mix: 0.7 })], sends: { reverb: 0.3 } }),
  analog(CLASSICS, 'Mono Ladder Classic', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, cut: 800, res: 0.45, fe: 0.5, fd: 0.4, fs: 0.3, mono: 2, glide: 0.05 }), { keywords: ['mono', 'ladder'] }),
  analog(CLASSICS, 'Wire Lead Classic', syn({ w1: W.pulse, pw1: 0.1, cut: 3000, res: 0.5, mono: 2, vib: 30 }), { keywords: ['wire', 'thin', 'lead'] }),
  wavetable(CLASSICS, 'Digital Wave Classic', wt({ t1: T.bars, p1: 0, ep: 1, md: 2, ms: 0.3, cut: 9000, a: 0.005, r: 0.5 }), { keywords: ['digital', 'wavetable', 'early 80s'], sends: { reverb: 0.25 } }),
  fm(CLASSICS, 'FM Classic E-Piano', fmOps(4, [[1, 1, 0.001, 2.5, 0.2, 0.4, 0.4], [14, 0.2, 0.001, 0.2, 0, 0.1, 0.9], [1, 0.8, 0.001, 2.2, 0.15, 0.4, 0.4], [1, 0.4, 0.001, 1, 0.1, 0.3, 0.8]], { spread: 0.3 }), { icon: 'electric-piano', keywords: ['fm', 'e-piano'] }),
  fm(CLASSICS, 'FM Classic Bass', fmOps(4, [[1, 1, 0.001, 1, 0.4, 0.12, 0.3], [1, 0.7, 0.001, 0.2, 0.15, 0.1, 0.9], [0.5, 0.6, 0.001, 0.8, 0.3, 0.12, 0.3], [1, 0.25, 0.001, 0.25, 0, 0.1, 0.8]], { voiceMode: 2 }), { icon: 'bass-synth', keywords: ['fm', 'bass'] }),
  fm(CLASSICS, 'FM Classic Brass', fmOps(0, [[1, 1, 0.05, 1, 0.8, 0.2, 0.3], [1, 0.55, 0.1, 0.8, 0.6, 0.2, 0.6], [1, 0.3, 0.15, 0.8, 0.5, 0.2, 0.5], [1, 0.15, 0.2, 0.8, 0.4, 0.2, 0.5]], { feedback: 0.3 }), { icon: 'brass', keywords: ['fm', 'brass'], sends: { reverb: 0.2 } }),
  fm(CLASSICS, 'Fantasy Keys', bell(5, 1.2, 0.4), { keywords: ['fantasy', 'late 80s', 'digital'], layer: { typeId: 'analog', state: { ...pad(4000, { a: 0.6, r: 1.5, noise: 0.05 }), level: -14 } }, layerLabel: 'Air', sends: { reverb: 0.4 } }),
  sampled(CLASSICS, 'House Keys', 1, { velSens: 0.5 }, { icon: 'keyboard', keywords: ['house', '90s', 'stab'], tweak: { 0: { hsGain: 4 }, 1: { threshold: -22 } }, layer: { typeId: 'organ', state: { drawbar3: 8, drawbar4: 8, drawbar1: 0, drawbar2: 0, rotaryOn: 0, drive: 0.1, level: -10 } }, layerLabel: 'Organ' }),
  wavetable(CLASSICS, 'Vector Sweep', wt({ t1: T.formant, p1: 0.2, t2: T.glass, l2: 0.8, p2: 0.5, lp: 0.8, lr: 0.12, a: 0.3, r: 1, u1: 2 }), { keywords: ['vector', 'sweep'], sends: { reverb: 0.3 } }),
  vocal(CLASSICS, 'Vocoder Chords', { vowel: 1.5, vowelMotion: 0.5, motionRate: 0.3, ensemble: 3, breath: 0, brightness: 0.9, size: 0.3, attack: 0.02, release: 0.3, vibrato: 0 }, { keywords: ['vocoder', 'robot', 'chords'], effects: [fx('ringshifter', { mode: 1, freq: 3, mix: 0.2 })], sends: { reverb: 0.25 } }),
  analog(CLASSICS, 'Fat Poly', syn({ w1: W.saw, uni: 2, det: 0.25, w2: W.saw, l2: 0.7, f2: 8, cut: 1800, fe: 0.4, fd: 0.5, fs: 0.5, poly: 8 }), { keywords: ['fat', 'poly', 'brassy'] }),
  analog(CLASSICS, 'Chorus Poly', syn({ w1: W.saw, cut: 2500, fe: 0.2, fd: 0.4, fs: 0.5, cho: 1 }), { keywords: ['chorus', 'poly'], sends: { reverb: 0.3 } }),
  analog(CLASSICS, 'Poly Sync', syn({ w1: W.saw, w2: W.saw, l2: 0.9, sync: true, cut: 4000, lr2: 0.3, mods: [[SRC.lfo2, DST.osc2, 0.4]] }), { keywords: ['sync', 'poly-mod'] }),

  // 13.13 Strings and Brass (synthetic)
  analog(SB, 'Analog Strings', syn({ w1: W.saw, uni: 3, det: 0.3, ft: F.lp12, cut: 3000, a: 0.3, r: 0.8, cho: 0.5 }), { icon: 'strings', keywords: ['strings'], sends: { reverb: 0.3 } }),
  analog(SB, 'Slow Synth Strings', syn({ w1: W.saw, uni: 3, det: 0.3, ft: F.lp12, cut: 2500, a: 1.5, r: 1.5, cho: 0.5 }), { icon: 'strings', keywords: ['slow', 'strings'], sends: { reverb: 0.35 } }),
  analog(SB, 'Bright Synth Strings', syn({ w1: W.saw, uni: 4, det: 0.3, ft: F.lp12, cut: 8000, a: 0.25, r: 0.8, cho: 0.4 }), { icon: 'strings', keywords: ['bright', 'strings'], sends: { reverb: 0.3 } }),
  analog(SB, 'Octave Strings', syn({ w1: W.saw, w2: W.saw, l2: 0.6, o2: 1, uni: 2, det: 0.25, cut: 3500, a: 0.3, r: 0.9, cho: 0.5 }), { icon: 'strings', keywords: ['octave', 'strings'], sends: { reverb: 0.3 } }),
  analog(SB, 'Phased Strings', syn({ w1: W.saw, uni: 3, det: 0.3, cut: 3000, a: 0.3, r: 0.9 }), { icon: 'strings', keywords: ['phaser', 'strings'], effects: [fx('phaser', { rate: 0.25, depth: 0.8, feedback: 0.5, mix: 0.6 })], sends: { reverb: 0.3 } }),
  analog(SB, 'Synth Brass Section', syn({ w1: W.saw, w2: W.saw, l2: 0.8, f2: 7, cut: 700, fe: 0.5, fa: 0.08, fd: 0.4, fs: 0.5, a: 0.03, r: 0.25 }), { icon: 'brass', keywords: ['brass', 'section'], sends: { reverb: 0.25 } }),
  analog(SB, 'Soft Synth Brass', syn({ w1: W.saw, w2: W.saw, l2: 0.7, f2: 5, cut: 500, fe: 0.35, fa: 0.2, fd: 0.6, fs: 0.6, a: 0.08, r: 0.4 }), { icon: 'brass', keywords: ['soft', 'brass'], sends: { reverb: 0.3 } }),
  analog(SB, 'Stab Brass', syn({ w1: W.saw, w2: W.saw, l2: 0.8, f2: 7, cut: 1200, fe: 0.6, fa: 0.01, fd: 0.2, fs: 0.2, a: 0.005, d: 0.3, s: 0.2, r: 0.15 }), { icon: 'brass', keywords: ['stab'], sends: { reverb: 0.2 } }),
  analog(SB, 'Sforzando Brass', syn({ w1: W.saw, w2: W.saw, l2: 0.8, f2: 6, cut: 600, fe: 0.8, fa: 0.01, fd: 0.15, fs: 0.3, a: 0.005, d: 0.2, s: 0.6, r: 0.3 }), { icon: 'brass', keywords: ['sforzando', 'sfz'], sends: { reverb: 0.25 } }),
  analog(SB, 'Fanfare Brass', syn({ w1: W.saw, uni: 3, det: 0.25, cut: 1500, fe: 0.6, fa: 0.04, fd: 0.4, fs: 0.6, a: 0.02, r: 0.3 }), { icon: 'brass', keywords: ['fanfare', 'heroic'], sends: { reverb: 0.4 } }),
  analog(SB, 'Synth Horns', syn({ w1: W.pulse, pw1: 0.45, w2: W.saw, l2: 0.5, cut: 1200, fe: 0.3, fa: 0.1, fd: 0.5, fs: 0.6, a: 0.06, r: 0.3 }), { icon: 'brass', keywords: ['horns', 'mellow'], sends: { reverb: 0.3 } }),
  analog(SB, 'Brass Swell', syn({ w1: W.saw, w2: W.saw, l2: 0.8, f2: 6, cut: 600, fe: 0.5, fa: 1.2, fd: 1, fs: 0.7, a: 1.2, r: 0.5 }), { icon: 'brass', keywords: ['swell', 'crescendo'], sends: { reverb: 0.3 } }),
  fm(SB, 'FM Brass', fmOps(0, [[1, 1, 0.04, 1, 0.8, 0.2, 0.3], [1, 0.6, 0.08, 0.6, 0.55, 0.2, 0.6], [2, 0.2, 0.1, 0.5, 0.3, 0.2, 0.5], [1, 0.1, 0.1, 0.5, 0.3, 0.2, 0.5]], { feedback: 0.4 }), { icon: 'brass', keywords: ['fm', 'brass'], sends: { reverb: 0.25 } }),
  analog(SB, 'Mellow Brass Pad', syn({ w1: W.saw, w2: W.saw, l2: 0.7, f2: 6, cut: 800, fe: 0.3, fa: 0.5, fd: 1, fs: 0.6, a: 0.4, r: 0.9 }), { icon: 'brass', keywords: ['mellow', 'brass', 'pad'], sends: { reverb: 0.35 } }),

  // 13.14 Rhythmic
  analog(RHYTHM, 'Pulsing Bass Sequence', syn({ w1: W.saw, cut: 450, res: 0.35, fe: 0.6, fd: 0.12, fs: 0, d: 0.3, s: 0 }), { icon: 'bass-synth', keywords: ['pulsing', 'sequence', 'bass'], arp: { order: 0, rate: R.s, octaves: 1, gate: 0.45 } }),
  analog(RHYTHM, 'Eighth-Note Pulse', pad(2500, { a: 0.02 }), { keywords: ['eighth', 'pulse', 'gate'], effects: [trem(DIV['1/8'], 0.9)] }),
  analog(RHYTHM, 'Sixteenth Gate', pad(3000, { a: 0.01 }), { keywords: ['sixteenth', 'gate'], effects: [trem(DIV['1/16'], 1, 2, 0.1)] }),
  analog(RHYTHM, 'Sidechain Chords', syn({ w1: W.saw, uni: 4, det: 0.3, cut: 4000, a: 0.01, r: 0.4 }), { keywords: ['sidechain', 'pumping', 'chords'], effects: [trem(DIV['1/4'], 0.8, 3, 0.4)], sends: { reverb: 0.25 } }),
  analog(RHYTHM, 'Stutter Pad', pad(3000, { a: 0.01 }), { keywords: ['stutter'], effects: [trem(DIV['1/32'], 1, 2, 0.05)] }),
  analog(RHYTHM, 'Trance Gate', syn({ w1: W.saw, uni: 5, det: 0.35, cut: 5000, a: 0.01, r: 0.4 }), { keywords: ['trance', 'gate'], effects: [trem(DIV['1/16'], 1, 2, 0.1)], sends: { reverb: 0.35 } }),
  fm(RHYTHM, 'Polyrhythm Bells', bell(3.5, 1, 0.4), { icon: 'bells', keywords: ['polyrhythm', 'triplets', 'bells'], arp: { order: 4, rate: R.eT, octaves: 1, gate: 0.4, ...steps('xoxox') }, sends: { reverb: 0.35 } }),
  analog(RHYTHM, 'Dotted Delay Pluck', syn({ w1: W.saw, cut: 600, fe: 0.7, fd: 0.2, fs: 0, d: 0.4, s: 0 }), { keywords: ['dotted', 'delay'], effects: [echo(DIV['1/8.'], 0.55, 0.4)] }),
  analog(RHYTHM, 'Rhythm Chords', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, cut: 2000, fe: 0.4, fd: 0.2, fs: 0.2, d: 0.3, s: 0.3 }), { keywords: ['rhythm', 'chords', 'stab'], arp: { order: 5, rate: R.e, octaves: 1, gate: 0.3, ...steps('x-xox-xo') } }),
  analog(RHYTHM, 'Filter Sequence', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, cut: 2000, a: 0.01, r: 0.3 }), { keywords: ['filter', 'sequence'], effects: [fx('auto-filter', { type: 0, slope: 1, cutoff: 600, resonance: 4, lfoAmount: 0.8, lfoSync: 1, lfoDivision: DIV['1/16'], envAmount: 0, mix: 1 })] }),
  analog(RHYTHM, 'Random Step Filter', syn({ w1: W.saw, uni: 2, det: 0.2, cut: 900, res: 0.5, lw: 4, lsync: true, ldiv: DIV['1/16'], lfoCut: 0.5, a: 0.01, r: 0.3 }), { keywords: ['random', 'sample and hold', 'filter'] }),
  analog(RHYTHM, 'Sample-and-Hold Bleeps', syn({ w1: W.pulse, pw1: 0.3, cut: 5000, lw: 4, lsync: true, ldiv: DIV['1/16'], lfoPitch: 0.4, a: 0.002, r: 0.1 }), { keywords: ['sample and hold', 'bleeps', 'random'], effects: [echo(DIV['1/8.'], 0.3, 0.2)] }),
  epiano(RHYTHM, 'Tremolo Keys', { model: 0, bell: 0.4, pickup: 0.4 }, { keywords: ['tremolo', 'keys', 'triplets'], effects: [trem(DIV['1/8T'], 0.85, 0, 0.5)] }),
  vocal(RHYTHM, 'Chopped Voices', { vowel: 0.8, ensemble: 6, attack: 0.02, release: 0.2, vowelMotion: 0.6, motionRate: 2 }, { keywords: ['chopped', 'voices', 'gate'], effects: [trem(DIV['1/16'], 1, 2, 0.1)] }),
  analog(RHYTHM, 'Morse Pulse', syn({ w1: W.sine, ft: F.off, a: 0.002, d: 0.08, s: 0.8, r: 0.02 }), { keywords: ['morse', 'pulse', 'beep'], arp: { order: 0, rate: R.s, octaves: 1, gate: 0.35, ...steps('x-x-xx-x--x-x---') } }),
  fm(RHYTHM, 'Bouncing Ball', bell(2.2, 0.3, 0.3), { keywords: ['bouncing', 'delay'], effects: [fx('echo', { sync: 0, time: 140, feedback: 0.7, mix: 0.45, color: 0.2 })] }),
  fm(RHYTHM, 'Clockwork', bell(6.1, 0.12, 0.5), { keywords: ['clockwork', 'ticks', 'mechanical'], arp: { order: 0, rate: R.e, octaves: 1, gate: 0.15 } }),
  analog(RHYTHM, 'Helicopter Pad', syn({ w1: W.saw, sub: 0.5, cut: 800, a: 0.2, r: 0.5 }), { keywords: ['helicopter', 'chopper'], effects: [trem(DIV['1/32'], 1, 2, 0.3)] }),

  // 13.15 Soundscape
  wavetable(SCAPE, 'Deep Space', wt({ t1: T.glass, p1: 0.3, u1: 3, lp: 0.5, lr: 0.03, a: 3, r: 5, cut: 5000 }), { keywords: ['space', 'ambient'], effects: [echo(DIV['1/2.'], 0.6, 0.3), bigVerb(0.5, 8)] }),
  analog(SCAPE, 'Alien Jungle', syn({ w1: W.sine, w2: W.pulse, l2: 0.3, cut: 4000, lw: 4, lr: 7, lfoPitch: 0.6, a: 0.5, r: 2, ring: 0.3 }), { keywords: ['alien', 'jungle', 'sci-fi'], effects: [bigVerb(0.45)] }),
  analog(SCAPE, 'Arctic Wind', syn({ l1: 0, noise: 1, pink: true, ft: F.bp, cut: 900, res: 0.6, lfoCut: 0.35, lr: 0.08, a: 2, r: 3 }), { keywords: ['wind', 'arctic', 'cold'], effects: [bigVerb(0.4)] }),
  fm(SCAPE, 'Cavern Drips', fmOps(7, [[1, 1, 0.001, 0.3, 0, 0.2, 0.5], [1, 0, 0.001, 0.1, 0, 0.1, 0], [1, 0, 0.001, 0.1, 0, 0.1, 0], [1, 0, 0.001, 0.1, 0, 0.1, 0]], { op1KeyScale: 0 }), { keywords: ['drips', 'cave', 'water'], arp: { order: 3, rate: R.s, octaves: 3, gate: 0.4, ...steps('x-o-x--o-xo--x-o') }, effects: [bigVerb(0.6, 6)] }),
  analog(SCAPE, 'Distant Thunder Pad', syn({ l1: 0, noise: 1, pink: true, cut: 250, a: 1.5, r: 4, lw: 4, lr: 0.6, mods: [[SRC.lfo1, DST.amp, 0.6]] }), { keywords: ['thunder', 'storm', 'rumble'], effects: [bigVerb(0.5, 7)] }),
  analog(SCAPE, 'Machine Room', syn({ w1: W.saw, o1: -1, w2: W.pulse, l2: 0.5, ring: 0.5, cut: 700, res: 0.4, lfoCut: 0.2, lr: 0.3, a: 0.6, r: 1.5 }), { keywords: ['machine', 'industrial', 'hum'], effects: [fx('reverb', { size: 0.5, decay: 2, mix: 0.3 })] }),
  analog(SCAPE, 'Ocean Floor', syn({ l1: 0, noise: 1, pink: true, cut: 600, lfoCut: 0.5, lr: 0.07, sub: 0.3, a: 2, r: 4 }), { keywords: ['ocean', 'waves', 'underwater'], effects: [bigVerb(0.45)] }),
  analog(SCAPE, 'Radio Static Dreams', syn({ w1: W.saw, uni: 2, noise: 0.4, ft: F.bp, cut: 1500, res: 0.4, a: 1, r: 2 }), { keywords: ['radio', 'static', 'lo-fi'], effects: [fx('bitcrusher', { bits: 8, downsample: 6, mix: 0.4 }), bigVerb(0.4)] }),
  wavetable(SCAPE, 'Solar Flare', wt({ t1: T.syncSaw, p1: 0, ep: 1, ma: 2, md: 4, ms: 0.6, a: 1.5, r: 3, u1: 3 }), { keywords: ['solar', 'sweep', 'bright'], effects: [fx('phaser', { rate: 0.1, depth: 0.9, feedback: 0.6, mix: 0.5 }), bigVerb(0.4)] }),
  vocal(SCAPE, 'Haunted Hall', { vowel: 3.5, ensemble: 8, vibrato: 0.8, vibratoRate: 3.5, breath: 0.4, attack: 1.5, release: 3, size: 0.3 }, { keywords: ['haunted', 'ghost', 'eerie'], effects: [bigVerb(0.6, 8)] }),
  analog(SCAPE, 'Morning Mist', syn({ w1: W.tri, w2: W.saw, l2: 0.3, noise: 0.08, pink: true, ft: F.lp12, cut: 2500, a: 2, r: 3, cho: 0.7 }), { keywords: ['mist', 'morning', 'soft'], effects: [bigVerb(0.45)] }),
  wavetable(SCAPE, 'Dark Matter', wt({ t1: T.fmGrowl, p1: 0.2, cut: 900, res: 0.3, lp: 0.5, lr: 0.04, a: 2.5, r: 4 }), { keywords: ['dark', 'ominous'], effects: [bigVerb(0.5, 8)] }),
  wavetable(SCAPE, 'Metallic Forest', wt({ t1: T.metalBell, p1: 0.3, t2: T.wire, l2: 0.6, p2: 0.6, lp: 0.6, lr: 0.06, a: 1, r: 3 }), { keywords: ['metallic', 'forest'], effects: [echo(DIV['1/4.'], 0.55, 0.3), bigVerb(0.4)] }),
  vocal(SCAPE, 'Whispers', { vowel: 1.5, vowelMotion: 0.8, motionRate: 0.4, ensemble: 6, breath: 1, brightness: 0.8, attack: 1, release: 2, vibrato: 0 }, { keywords: ['whispers', 'breath', 'eerie'], effects: [bigVerb(0.5)] }),
  wavetable(SCAPE, 'Time Stretch Texture', wt({ t1: T.grain, p1: 0.4, lp: 0.7, lr: 0.05, a: 0.6, r: 3, u1: 4 }), { keywords: ['texture', 'stretch', 'granular'], effects: [fx('tape-delay', { sync: 0, time: 400, feedback: 0.5, wow: 0.6, flutter: 0.3, mix: 0.35 }), bigVerb(0.4)] }),
  fm(SCAPE, 'Glass Rain', bell(2.76, 0.8, 0.35), { keywords: ['glass', 'rain', 'random'], arp: { order: 3, rate: R.t, octaves: 3, gate: 0.3 }, effects: [bigVerb(0.5)] }),
  analog(SCAPE, 'Sub Rumble', syn({ w1: W.sine, o1: -1, noise: 0.3, cut: 120, a: 1, r: 3, lr: 0.3, mods: [[SRC.lfo1, DST.amp, 0.4]] }), { keywords: ['sub', 'rumble'] }),
  wavetable(SCAPE, 'Aurora', wt({ t1: T.choirPad, p1: 0.4, u1: 4, d1: 0.3, lp: 0.4, lr: 0.05, a: 2, r: 4 }), { keywords: ['aurora', 'shimmer'], effects: [fx('pitch-shifter', { semitones: 12, mode: 1, mix: 0.25 }), bigVerb(0.5, 8)] }),

  // 13.16 FX
  analog(SFX, 'Riser', syn({ w1: W.saw, l1: 0.5, noise: 0.9, cut: 200, res: 0.4, fe: 0.95, fa: 4, fd: 1, fs: 1, a: 3, s: 1, r: 0.3, ea: 4, es: 1, mods: [[SRC.env3, DST.pitch, 0.5]] }), { keywords: ['riser', 'build-up', 'sweep up'], sends: { reverb: 0.4 } }),
  analog(SFX, 'Downlifter', syn({ w1: W.saw, l1: 0.5, noise: 0.8, cut: 8000, fe: -0.8, fa: 2.5, fs: 1, ea: 2.5, es: 1, a: 0.01, s: 1, r: 1, mods: [[SRC.env3, DST.pitch, -1]] }), { keywords: ['downlifter', 'sweep down'], sends: { reverb: 0.4 } }),
  analog(SFX, 'Impact Boom', syn({ w1: W.sine, l1: 1, noise: 0.5, cut: 800, d: 2, s: 0, r: 1, ea: 0.001, ed: 0.3, es: 0, mods: [[SRC.env3, DST.pitch, 0.4]], drv: 0.4 }), { keywords: ['impact', 'boom', 'hit'], effects: [bigVerb(0.5, 4)] }),
  analog(SFX, 'Reverse Cymbal Synth', syn({ l1: 0, noise: 1, ft: F.hp, cut: 5000, a: 2, s: 1, r: 0.03 }), { keywords: ['reverse', 'cymbal', 'swell'], sends: { reverb: 0.3 } }),
  analog(SFX, 'Laser Zap', syn({ w1: W.pulse, cut: 6000, d: 0.2, s: 0, ea: 0.001, ed: 0.12, es: 0, mods: [[SRC.env3, DST.pitch, 1]] }), { keywords: ['laser', 'zap', 'pew'] }),
  analog(SFX, 'Siren', syn({ w1: W.saw, cut: 4000, lw: 1, lr: 0.5, lfoPitch: 0.4, s: 1 }), { keywords: ['siren', 'alarm'] }),
  analog(SFX, 'Dive Bomb', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, cut: 3000, drv: 0.6, ea: 2, es: 1, mods: [[SRC.env3, DST.pitch, -1]], s: 1 }), { keywords: ['dive bomb', 'falling'] }),
  analog(SFX, 'Computer Bleeps', syn({ w1: W.pulse, pw1: 0.3, cut: 6000, lw: 4, lsync: true, ldiv: DIV['1/16'], lfoPitch: 0.6, s: 1 }), { keywords: ['computer', 'bleeps', 'retro'] }),
  analog(SFX, 'Vinyl Stop', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, cut: 3000, ea: 1, es: 1, mods: [[SRC.env3, DST.pitch, -1], [SRC.env3, DST.amp, -0.95]], s: 1 }), { keywords: ['vinyl', 'stop', 'slow down'] }),
  analog(SFX, 'Tape Rewind', syn({ w1: W.saw, noise: 0.4, cut: 3000, lw: 2, lr: 6, lfoPitch: 0.5, s: 1 }), { keywords: ['tape', 'rewind'] }),
  analog(SFX, 'Sub Drop', syn({ w1: W.sine, l1: 1, ft: F.off, d: 2, s: 0, r: 0.5, ea: 0.001, ed: 1.2, es: 0, mods: [[SRC.env3, DST.pitch, 1]] }), { keywords: ['sub drop', 'bass drop'] }),
  analog(SFX, 'Wind', syn({ l1: 0, noise: 1, pink: true, ft: F.bp, cut: 700, res: 0.5, lfoCut: 0.4, lr: 0.15, a: 1, s: 1, r: 2 }), { keywords: ['wind'] }),
  analog(SFX, 'Rain', syn({ l1: 0, noise: 1, ft: F.hp, cut: 2500, lw: 4, lr: 20, mods: [[SRC.lfo1, DST.amp, 0.7]], a: 0.5, s: 1, r: 1 }), { keywords: ['rain', 'water'], sends: { reverb: 0.3 } }),
  analog(SFX, 'Thunder', syn({ l1: 0, noise: 1, pink: true, cut: 200, lw: 4, lr: 3, mods: [[SRC.lfo1, DST.amp, 0.8]], a: 0.05, d: 4, s: 0, r: 2 }), { keywords: ['thunder', 'storm'], effects: [bigVerb(0.6, 6)] }),
  analog(SFX, 'Sci-Fi Door', syn({ w1: W.saw, w2: W.pulse, l2: 0.6, cut: 800, res: 0.5, fe: 0.7, fa: 0.4, fd: 0.4, fs: 0, ea: 0.4, ed: 0.3, es: 0, mods: [[SRC.env3, DST.pitch, 0.3]], d: 0.8, s: 0 }), { keywords: ['sci-fi', 'door', 'whoosh'], effects: [fx('phaser', { rate: 2, depth: 1, feedback: 0.7, mix: 0.6 })] }),
  analog(SFX, 'Glitch Burst', syn({ w1: W.pulse, w2: W.saw, l2: 0.6, cut: 6000, lw: 4, lr: 20, lfoPitch: 0.6, d: 0.4, s: 0 }), { keywords: ['glitch', 'burst'], effects: [fx('bitcrusher', { bits: 5, downsample: 8, mix: 0.7 })] }),
  analog(SFX, 'Noise Sweep', syn({ l1: 0, noise: 1, cut: 500, res: 0.6, lfoCut: 0.6, lr: 0.25, s: 1 }), { keywords: ['noise', 'sweep'] }),
  vocal(SFX, 'Vocoder Robot', { vowel: 1, vowelMotion: 1, motionRate: 3, ensemble: 1, breath: 0, brightness: 1, vibrato: 0, attack: 0.01, release: 0.1 }, { keywords: ['vocoder', 'robot'], effects: [fx('ringshifter', { mode: 0, freq: 80, mix: 0.5 })] }),
  analog(SFX, 'Alarm', syn({ w1: W.pulse, pw1: 0.5, cut: 5000, lw: 3, lr: 2, lfoPitch: 0.4, s: 1 }), { keywords: ['alarm', 'warning'] }),
  analog(SFX, 'Heartbeat', syn({ w1: W.sine, l1: 1, o1: -1, ft: F.off, d: 0.2, s: 0, r: 0.1, ea: 0.001, ed: 0.05, es: 0, mods: [[SRC.env3, DST.pitch, 0.15]] }), { keywords: ['heartbeat', 'pulse'], arp: { order: 0, rate: R.s, octaves: 1, gate: 0.4, ...steps('xo--------------') } }),

  // 13.17 Arpeggiator (the arpeggiator is on)
  analog(ARP, 'Classic Up Arp', syn({ w1: W.saw, cut: 800, fe: 0.6, fd: 0.2, fs: 0.1, d: 0.3, s: 0.2 }), { keywords: ['up'], arp: { order: 0, rate: R.s, octaves: 1, gate: 0.5 } }),
  analog(ARP, 'Down and Dirty Arp', syn({ w1: W.saw, w2: W.pulse, l2: 0.5, cut: 1200, res: 0.3, drv: 0.6, d: 0.3, s: 0.3 }), { keywords: ['down', 'dirty'], arp: { order: 1, rate: R.s, octaves: 2, gate: 0.5 } }),
  fm(ARP, 'Up/Down Glass Arp', bell(2.76, 0.8, 0.3), { icon: 'bells', keywords: ['glass', 'up and down'], arp: { order: 2, rate: R.s, octaves: 2, gate: 0.4 }, sends: { reverb: 0.35 } }),
  analog(ARP, 'Random Bleep Arp', syn({ w1: W.pulse, pw1: 0.3, cut: 4000, d: 0.12, s: 0 }), { keywords: ['random', 'bleeps'], arp: { order: 3, rate: R.s, octaves: 2, gate: 0.3 } }),
  analog(ARP, '80s Sequence', syn({ w1: W.saw, w2: W.saw, l2: 0.6, f2: 7, cut: 1500, fe: 0.4, fd: 0.2, fs: 0.3, d: 0.3, s: 0.4 }), { keywords: ['80s', 'sequence'], arp: { order: 0, rate: R.s, octaves: 1, gate: 0.5 }, sends: { reverb: 0.25 } }),
  analog(ARP, 'Synthwave Runner', syn({ w1: W.saw, uni: 2, det: 0.2, cut: 2000, fe: 0.3, fd: 0.2, fs: 0.3, cho: 0.5 }), { keywords: ['synthwave', 'runner'], arp: { order: 0, rate: R.s, octaves: 2, gate: 0.5 }, effects: [echo(DIV['1/8.'], 0.35, 0.2)] }),
  analog(ARP, 'Trance Arp', syn({ w1: W.saw, uni: 3, det: 0.3, cut: 900, fe: 0.7, fd: 0.2, fs: 0, d: 0.3, s: 0 }), { keywords: ['trance'], arp: { order: 2, rate: R.s, octaves: 3, gate: 0.5 }, effects: [echo(DIV['1/8.'], 0.4, 0.25)], sends: { reverb: 0.35 } }),
  fm(ARP, 'Bell Cascade', bell(3.5, 1.2, 0.35), { icon: 'bells', keywords: ['cascade', 'bells', 'triplets'], arp: { order: 1, rate: R.sT, octaves: 3, gate: 0.6 }, sends: { reverb: 0.4 } }),
  analog(ARP, 'Pluck Ladder', syn({ w1: W.saw, cut: 600, fe: 0.7, fd: 0.25, fs: 0, d: 0.5, s: 0 }), { keywords: ['pluck', 'ladder'], arp: { order: 0, rate: R.e, octaves: 4, gate: 0.6 } }),
  analog(ARP, 'Bass Sequencer 16ths', syn({ w1: W.saw, cut: 350, res: 0.4, fe: 0.6, fd: 0.12, fs: 0, d: 0.25, s: 0, mono: 1 }), { icon: 'bass-synth', keywords: ['bass', 'sequencer'], arp: { order: 4, rate: R.s, octaves: 1, gate: 0.5 } }),
  analog(ARP, 'Octave Jumper', syn({ w1: W.saw, w2: W.pulse, l2: 0.4, cut: 1500, fe: 0.4, fd: 0.2, fs: 0.2 }), { keywords: ['octave', 'jump'], arp: { order: 0, rate: R.s, octaves: 2, gate: 0.5 } }),
  analog(ARP, 'Dotted Dream Arp', syn({ w1: W.sine, w2: W.tri, l2: 0.4, ft: F.lp12, cut: 5000, d: 0.5, s: 0.2 }), { keywords: ['dotted', 'dream'], arp: { order: 0, rate: R.eDot, octaves: 2, gate: 0.6 }, effects: [echo(DIV['1/4.'], 0.45, 0.3)], sends: { reverb: 0.4 } }),
  pluck(ARP, 'Triplet Harp Arp', { body: 4, bodyMix: 0.5, hardness: 0.4, sustain: 4, release: 2 }, { icon: 'harp', keywords: ['harp', 'triplets'], arp: { order: 0, rate: R.eT, octaves: 2, gate: 0.9 }, sends: { reverb: 0.35 } }),
  pluck(ARP, 'Chord Strummer', { body: 1, bodyMix: 0.6, hardness: 0.6, sustain: 3, release: 0.5 }, { icon: 'acoustic-guitar', keywords: ['strum', 'chord', 'guitar'], arp: { order: 0, rate: R.t, octaves: 1, gate: 1, latch: 0 } }),
  analog(ARP, 'Hypnotic Minimal', syn({ w1: W.sine, w2: W.saw, l2: 0.2, cut: 2000, d: 0.2, s: 0 }), { keywords: ['minimal', 'hypnotic'], arp: { order: 4, rate: R.s, octaves: 1, gate: 0.4, ...steps('x-ox-ox-x-ox-xo-') }, effects: [echo(DIV['1/8.'], 0.4, 0.2)] }),
  analog(ARP, 'Acid Runner', syn({ w1: W.saw, ft: F.lp18, cut: 350, res: 0.8, fe: 0.7, fd: 0.15, fs: 0, mono: 1, velF: 0.6, drv: 0.3 }), { icon: 'bass-synth', keywords: ['acid'], arp: { order: 4, rate: R.s, octaves: 2, gate: 0.6, velocityMode: 2, ...steps('xoxoxxoxoxxoxoxo') } }),
  analog(ARP, 'Chip Arp', syn({ w1: W.pulse, pw1: 0.25, ft: F.off, drift: 0 }), { keywords: ['chiptune', '8-bit'], arp: { order: 0, rate: R.t, octaves: 1, gate: 0.9 } }),
  analog(ARP, 'Ambient Slow Arp', syn({ w1: W.tri, w2: W.saw, l2: 0.3, cut: 2500, a: 0.2, d: 1, s: 0.4, r: 1.5, cho: 0.5 }), { keywords: ['ambient', 'slow'], arp: { order: 2, rate: R.q, octaves: 2, gate: 0.9 }, effects: [echo(DIV['1/4.'], 0.5, 0.3)], sends: { reverb: 0.5 } }),
  fm(ARP, 'Polyrhythmic Arp', bell(4, 0.6, 0.35), { keywords: ['polyrhythm'], arp: { order: 0, rate: R.eT, octaves: 2, gate: 0.5, ...steps('xox-o') }, sends: { reverb: 0.3 } }),
  analog(ARP, 'Gate Dancer', syn({ w1: W.saw, uni: 2, det: 0.2, cut: 2500, d: 0.2, s: 0.5 }), { keywords: ['gate', 'dance'], arp: { order: 0, rate: R.s, octaves: 1, gate: 0.3, ...steps('x-xxx-x-xx-xx-x-') } }),
  sampled(ARP, 'Piano Arpeggio', 0, {}, { icon: 'grand-piano', keywords: ['piano', 'arpeggio'], arp: { order: 2, rate: R.e, octaves: 2, gate: 0.9 }, sends: { reverb: 0.3 } }),
  sampled(ARP, 'Marimba Runner', 12, {}, { icon: 'marimba', keywords: ['marimba', 'runner'], arp: { order: 0, rate: R.s, octaves: 2, gate: 0.6 } }),
  pluck(ARP, 'Guitar Picker', { body: 1, bodyMix: 0.6, hardness: 0.55, sustain: 3, release: 0.4 }, { icon: 'acoustic-guitar', keywords: ['guitar', 'picking', 'fingerstyle'], arp: { order: 4, rate: R.e, octaves: 1, gate: 0.9, ...steps('xoxoxoxo') } }),
  studio(ARP, 'Cinematic Ostinato Strings', false, { articulation: 2, dynamics: 0.85, wheelDynamics: 0 }, { keywords: ['ostinato', 'cinematic', 'strings'], arp: { order: 2, rate: R.s, octaves: 1, gate: 0.6 }, sends: { reverb: 0.35 } }),
];

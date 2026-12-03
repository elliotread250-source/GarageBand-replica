import { STAND_IN, clav, epiano, fm, fx, organ, pluck, sampled, tape } from './build';
import type { PatchDef } from './types';

/** Spec 13.1-13.6: Piano, Electric Piano, Organ, Clav, Tape Keys, Harpsichord and Keyboard Oddities. */
const PIANO = ['Piano'];
const EP = ['Electric Piano'];
const ORGAN = ['Organ'];
const CLAV = ['Clav'];
const TAPE = ['Tape Keys'];
const ODD = ['Harpsichord and Keyboard Oddities'];
const grand = { icon: 'grand-piano' };

/** Drawbar registration from the classic nine-digit string, e.g. "888000000". */
const bars = (reg: string): Record<string, number> => Object.fromEntries([...reg].map((d, i) => [`drawbar${i + 1}`, Number(d)]));

const warmPad = { typeId: 'analog', state: { osc1Wave: 0, osc2Wave: 0, osc2Level: 0.7, osc2Fine: 9, filter1Type: 2, filter1Cutoff: 1400, ampAttack: 0.9, ampSustain: 0.9, ampRelease: 1.4, chorusMix: 0.6, drift: 0.2, level: -16 } };

export const KEYS_PATCHES: PatchDef[] = [
  // 13.1 Piano (E1)
  sampled(PIANO, 'Concert Grand', 0, { width: 1.15 }, { ...grand, keywords: ['bright', 'wide', 'grand'], sends: { reverb: 0.22 } }),
  sampled(PIANO, 'Studio Grand', 0, { cutoff: -6, width: 0.85 }, { ...grand, keywords: ['warm', 'close'], sends: { reverb: 0.12 } }),
  sampled(PIANO, 'Mellow Grand', 0, { cutoff: -24, velSens: 0.8 }, { ...grand, keywords: ['soft', 'dark'], sends: { reverb: 0.2 } }),
  sampled(PIANO, 'Bright Pop Grand', 1, { velSens: 0.6 }, { ...grand, keywords: ['pop', 'bright', 'compressed'], tweak: { 0: { hsGain: 3 }, 1: { threshold: -20 } }, sends: { reverb: 0.12 } }),
  sampled(PIANO, 'Jazz Grand', 0, { cutoff: -10, width: 0.6 }, { ...grand, keywords: ['jazz', 'dry'], tweak: { 0: { lsGain: -2 } }, sends: { reverb: 0.06 } }),
  sampled(PIANO, 'Classical Hall Grand', 0, { width: 1.25, release: 1.6 }, { ...grand, keywords: ['classical', 'hall'], tweak: { 3: { mix: 0 } }, sends: { reverb: 0.45 } }),
  sampled(PIANO, 'Upright Piano', 0, { cutoff: -16, width: 0.5, release: 0.6 }, { ...grand, keywords: ['upright', 'intimate'], tweak: { 0: { lsGain: -3 } }, sends: { reverb: 0.1 } }),
  sampled(PIANO, 'Felt Piano', 0, { cutoff: -34, attack: 2.5, velSens: 0.7 }, { ...grand, keywords: ['felt', 'soft', 'muted'], tweak: { 3: { mix: 0.18 } }, sends: { reverb: 0.25 } }),
  sampled(PIANO, 'Honky-Tonk Piano', 3, {}, { ...grand, keywords: ['honky-tonk', 'detuned'], sends: { reverb: 0.1 } }),
  sampled(PIANO, 'Saloon Upright', 3, { cutoff: -20, tune: 14, width: 0.4 }, { ...grand, keywords: ['saloon', 'lo-fi', 'western'], tweak: { 0: { hsGain: -5 } }, sends: { reverb: 0.08 } }),
  sampled(PIANO, 'Grand Piano and Pad', 0, {}, { ...grand, keywords: ['layer', 'pad'], layer: warmPad, layerLabel: 'Pad', sends: { reverb: 0.3 } }),
  sampled(PIANO, 'Grand Piano and Strings', 0, {}, { ...grand, keywords: ['layer', 'strings'], layer: { typeId: 'sampler', state: { program: 48, attack: 3, release: 1.5, level: -9 } }, layerLabel: 'Strings', sends: { reverb: 0.3 } }),
  sampled(PIANO, 'Piano on a Stage', 0, { width: 1.3 }, { ...grand, keywords: ['stage', 'live', 'wide'], sends: { reverb: 0.5, echo: 0.08 } }),
  sampled(PIANO, 'Lo-Fi Tape Piano', 0, { cutoff: -14 }, {
    ...grand,
    keywords: ['lo-fi', 'tape', 'wobble'],
    tweak: { 0: { hsGain: -8, lsGain: 2 } },
    effects: [fx('tape-delay', { sync: 0, time: 12, feedback: 0, wow: 0.7, flutter: 0.5, saturation: 0.5, mix: 0.5 }), fx('bitcrusher', { bits: 12, downsample: 2, mix: 0.25 })],
    sends: { reverb: 0.15 },
  }),

  // 13.2 Electric Piano (E6 unless stated)
  epiano(EP, 'Classic Electric Piano', { model: 0, bell: 0.4, pickup: 0.4, tremDepth: 0.25, tremRate: 4.5, autopan: 1 }, { keywords: ['tine', 'tremolo'] }),
  epiano(EP, 'Suitcase Tremolo', { model: 0, bell: 0.45, pickup: 0.45, tremDepth: 0.65, tremRate: 5.2, autopan: 1 }, { keywords: ['suitcase', 'auto-pan', 'stereo'] }),
  epiano(EP, 'Bell Tine', { model: 0, bell: 0.9, pickup: 0.2, eqHigh: 3 }, { keywords: ['bell', 'clean'] }),
  epiano(EP, 'Barky Stage Tine', { model: 0, bell: 0.3, pickup: 0.95, drive: 0.35, eqMid: 3 }, { keywords: ['bark', 'stage', 'driven'] }),
  epiano(EP, 'Phased Tine', { model: 0, bell: 0.4, pickup: 0.45, phaser: 0.65, phaserRate: 0.4 }, { keywords: ['phaser'] }),
  epiano(EP, 'Chorus Tine', { model: 0, bell: 0.55, pickup: 0.3, chorus: 0.65, eqHigh: 2 }, { keywords: ['chorus', '80s', 'ballad'], sends: { reverb: 0.25 } }),
  epiano(EP, 'Reed Classic', { model: 1, pickup: 0.5, bell: 0 }, { keywords: ['reed', 'gritty'] }),
  epiano(EP, 'Reed Tremolo Soul', { model: 1, pickup: 0.55, tremDepth: 0.5, tremRate: 5, autopan: 0 }, { keywords: ['reed', 'tremolo', 'soul'] }),
  epiano(EP, 'Driven Reed', { model: 1, pickup: 0.75, drive: 0.6 }, { keywords: ['reed', 'overdrive'], effects: [fx('overdrive', { drive: 8, tone: 3500, level: -6 })] }),
  epiano(EP, 'Wah Reed', { model: 1, pickup: 0.6 }, { keywords: ['reed', 'wah', 'funk'], effects: [fx('fuzz-wah', { mode: 0, pedal: 0.25, autoDepth: 0.85, autoAttack: 8, autoRelease: 220 })] }),
  fm(EP, 'Digital FM Piano', {
    algorithm: 4, op1Ratio: 1, op1Level: 1, op1Decay: 3, op1Sustain: 0.2, op1Release: 0.4, op2Ratio: 14, op2Level: 0.22, op2Decay: 0.25, op2Sustain: 0, op2Velocity: 0.9,
    op3Ratio: 1, op3Level: 0.8, op3Decay: 2.5, op3Sustain: 0.15, op3Release: 0.4, op4Ratio: 1, op4Level: 0.35, op4Decay: 1.2, op4Sustain: 0.1, op4Velocity: 0.8, spread: 0.3,
  }, { icon: 'electric-piano', keywords: ['fm', 'digital', '80s', 'glassy'] }),
  fm(EP, 'FM Ballad Keys', {
    algorithm: 4, op1Ratio: 1, op1Level: 1, op1Decay: 3.5, op1Sustain: 0.25, op1Release: 0.8, op2Ratio: 14, op2Level: 0.15, op2Decay: 0.3, op2Sustain: 0, op3Ratio: 1, op3Level: 0.7,
    op3Decay: 3, op3Sustain: 0.2, op3Release: 0.8, op4Ratio: 1, op4Level: 0.28, op4Decay: 1.5, op4Sustain: 0.1, spread: 0.5,
  }, { icon: 'electric-piano', keywords: ['fm', 'ballad', 'chorus'], effects: [fx('chorus', { rate: 0.6, intensity: 0.5, mix: 0.45 })], sends: { reverb: 0.35 } }),
  epiano(EP, 'Dyno Bright', { model: 0, bell: 0.75, pickup: 0.35, eqLow: -3, eqMid: -4, eqHigh: 6 }, { keywords: ['bright', 'sparkling', 'scooped'], effects: [fx('compressor', { threshold: -20, ratio: 3, model: 3 })] }),
  epiano(EP, 'Mellow Late Night', { model: 0, bell: 0.1, pickup: 0.15, eqHigh: -6, tremDepth: 0.3, tremRate: 2.5, decay: 1.3 }, { keywords: ['mellow', 'dark', 'late night'], sends: { reverb: 0.3 } }),
  epiano(EP, 'Lo-Fi Keys', { model: 0, bell: 0.3, pickup: 0.4, tremDepth: 0.2, eqHigh: -4 }, { keywords: ['lo-fi', 'hip hop'], effects: [fx('bitcrusher', { bits: 10, downsample: 3, mix: 0.45 }), fx('channel-eq', { hpOn: 1, hpFreq: 150, lpOn: 1, lpFreq: 6000 })] }),
  sampled(EP, 'Electric Grand', 2, {}, { icon: 'electric-piano', keywords: ['electric grand', 'chorus'], tweak: { 2: { mix: 0.45 } } }),

  // 13.3 Organ (E5)
  organ(ORGAN, 'Classic Rock Organ', { ...bars('888000000'), percussion: 1, percHarmonic: 1, percFast: 1, drive: 0.5, rotarySpeed: 2 }, { keywords: ['rock', 'rotary', 'driven'] }),
  organ(ORGAN, 'Jazz Organ', { ...bars('838000000'), percussion: 1, percHarmonic: 1, percSoft: 1, drive: 0.1, vibratoOn: 1, vibratoType: 5 }, { keywords: ['jazz', 'percussion'] }),
  organ(ORGAN, 'Gospel Organ', { ...bars('888888888'), vibratoOn: 1, vibratoType: 5, drive: 0.3, rotarySpeed: 2 }, { keywords: ['gospel', 'full'], sends: { reverb: 0.25 } }),
  organ(ORGAN, 'Blues Organ', { ...bars('888600000'), drive: 0.45 }, { keywords: ['blues', 'crunch'] }),
  organ(ORGAN, 'Ballad Organ', { ...bars('008600000'), drive: 0, vibratoOn: 1, vibratoType: 4 }, { keywords: ['ballad', 'soft', 'flutes'], sends: { reverb: 0.3 } }),
  organ(ORGAN, 'Full Drawbars', { ...bars('888888888'), drive: 0.2 }, { keywords: ['full', 'drawbars'] }),
  organ(ORGAN, 'Percussive Organ', { ...bars('006000000'), percussion: 1, percHarmonic: 0, percFast: 1, click: 1 }, { keywords: ['percussive', 'click'] }),
  organ(ORGAN, 'Reggae Bubble Organ', { ...bars('008800000'), release: 0.005, click: 0.7, rotaryOn: 0, drive: 0.05 }, { keywords: ['reggae', 'bubble', 'short'] }),
  organ(ORGAN, 'Soul Organ', { ...bars('868000000'), vibratoOn: 1, vibratoType: 5, drive: 0.2 }, { keywords: ['soul'] }),
  organ(ORGAN, 'Dirty Overdriven Organ', { ...bars('888800000'), drive: 0.95, rotarySpeed: 2 }, { keywords: ['dirty', 'overdrive', 'distortion'], effects: [fx('overdrive', { drive: 10, tone: 4000, level: -8 })] }),
  organ(ORGAN, 'Cathedral Pipe Organ', { model: 2, ...bars('888866044'), rotaryOn: 0, drive: 0, release: 0.08 }, { icon: 'pipe-organ', keywords: ['pipe', 'cathedral', 'church'], sends: { reverb: 0.65 } }),
  organ(ORGAN, 'Small Chapel Organ', { model: 2, ...bars('008800000'), rotaryOn: 0, drive: 0 }, { icon: 'pipe-organ', keywords: ['chapel', 'flute'], sends: { reverb: 0.45 } }),
  organ(ORGAN, 'Full Organ Tutti with Reeds', { model: 2, ...bars('888888888'), rotaryOn: 0, drive: 0.25 }, { icon: 'pipe-organ', keywords: ['tutti', 'full', 'pipe'], sends: { reverb: 0.55 } }),
  organ(ORGAN, 'Pipe Organ Pedals', { model: 2, ...bars('880800000'), rotaryOn: 0, drive: 0 }, { icon: 'pipe-organ', keywords: ['pedals', 'bass', 'pipe'], sends: { reverb: 0.5 } }),
  organ(ORGAN, 'Combo Organ Bright', { model: 1, ...bars('008888000'), vibratoOn: 1, rotaryOn: 0, drive: 0.1 }, { keywords: ['combo', 'transistor', '60s'] }),
  organ(ORGAN, 'Combo Organ Surf', { model: 1, ...bars('008080800'), vibratoOn: 1, rotaryOn: 0 }, { keywords: ['combo', 'surf'], sends: { reverb: 0.4 } }),
  organ(ORGAN, 'Tab Organ', { model: 1, ...bars('006606000'), rotaryOn: 0 }, { keywords: ['transistor', 'tab', 'rocker'] }),
  organ(ORGAN, 'Reed Pump Organ', { model: 1, ...bars('008400000'), rotaryOn: 0, attack: 0.03, release: 0.06, tremulant: 0.25 }, { keywords: ['harmonium', 'pump', 'reed'], sends: { reverb: 0.3 } }),
  organ(ORGAN, 'Accordion-style Organ', { model: 1, ...bars('008808000'), rotaryOn: 0, attack: 0.02, tremulant: 0.55 }, { keywords: ['accordion', 'musette'] }),
  organ(ORGAN, 'Theatre Organ', { model: 2, ...bars('888888000'), rotaryOn: 0, tremulant: 0.8 }, { icon: 'pipe-organ', keywords: ['theatre', 'tremulant'], sends: { reverb: 0.35 } }),

  // 13.4 Clav (E7)
  clav(CLAV, 'Classic Clav', { pickups: 2 }, { keywords: ['funk', 'clavinet'] }),
  clav(CLAV, 'Funky Wah Clav', { pickups: 2, wah: 0.9, wahSensitivity: 0.8 }, { keywords: ['wah', 'funk'] }),
  clav(CLAV, 'Phaser Clav', { pickups: 2, phaser: 0.7, phaserRate: 0.5 }, { keywords: ['phaser'] }),
  clav(CLAV, 'Muted Clav', { pickups: 2, damper: 0.8 }, { keywords: ['muted', 'damper'] }),
  clav(CLAV, 'Bright Bridge Clav', { pickups: 0, brightness: 0.9 }, { keywords: ['bright', 'bridge'] }),
  clav(CLAV, 'Dirty Amp Clav', { pickups: 2, drive: 0.6 }, { keywords: ['dirty', 'amp', 'drive'] }),
  clav(CLAV, 'Stereo Clav', { pickups: 2, spread: 0.95 }, { keywords: ['stereo', 'chorus'], effects: [fx('chorus', { rate: 0.7, intensity: 0.5, mix: 0.45 })] }),
  clav(CLAV, 'Harpsi-Clav', { pickups: 3, brightness: 0.95, damper: 0.2 }, { keywords: ['thin', 'baroque'] }),

  // 13.5 Tape Keys (E8)
  ...([
    ['Tape Flutes', 0, 0, 'flute'], ['Tape Three Violins', 1, 1, 'strings'], ['Tape String Section', 2, 2, 'strings'], ['Tape Mixed Choir', 3, 3, 'choir'],
    ['Tape Male Choir', 4, 4, 'choir'], ['Tape Female Choir', 5, 5, 'choir'], ['Tape Brass', 6, 6, 'brass'], ['Tape Cello', 7, 7, 'strings'], ['Tape Vibes', 8, 8, 'mallet'],
  ] as const).map(([name, a, b, family]) => tape(TAPE, name, { soundA: a, soundB: b, blend: 0 }, { keywords: ['tape', 'vintage', 'mellow'], fallback: STAND_IN[family] })),
  tape(TAPE, 'Tape Strings and Flutes', { soundA: 2, soundB: 0, blend: 0.5 }, { keywords: ['tape', 'blend'], fallback: STAND_IN.strings }),

  // 13.6 Harpsichord and Keyboard Oddities
  sampled(ODD, 'Harpsichord', 6, {}, { icon: 'harpsichord', keywords: ['baroque'] }),
  sampled(ODD, "Harpsichord 8'+4'", 6, {}, { icon: 'harpsichord', keywords: ['baroque', 'octave'], layer: { typeId: 'sampler', state: { program: 6, transpose: 12, level: -6 } }, layerLabel: "4' Rank" }),
  pluck(ODD, 'Lute Harpsichord', { body: 2, bodyMix: 0.4, damping: 0.7, hardness: 0.3, position: 0.1, sustain: 1.2, release: 0.3, sympathetic: 0 }, { icon: 'harpsichord', keywords: ['lute stop', 'buff'] }),
  sampled(ODD, 'Celesta', 8, {}, { icon: 'celesta', keywords: ['bell', 'celeste'] }),
  fm(ODD, 'Toy Piano', { algorithm: 4, op1Ratio: 1, op1Decay: 0.6, op1Sustain: 0, op1Release: 0.2, op2Ratio: 7.6, op2Level: 0.3, op2Decay: 0.15, op2Sustain: 0, op3Ratio: 3.02, op3Level: 0.4, op3Decay: 0.4, op3Sustain: 0, op4Ratio: 9.1, op4Level: 0.2, op4Decay: 0.1, op4Sustain: 0 }, { icon: 'keyboard', keywords: ['toy', 'cute'] }),
  sampled(ODD, 'Music Box', 10, {}, { icon: 'music-box', keywords: ['music box', 'lullaby'], sends: { reverb: 0.3 } }),
];



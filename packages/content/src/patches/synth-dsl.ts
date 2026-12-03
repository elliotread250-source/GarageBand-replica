/**
 * Short-hand for synth patches, so hundreds of sounds stay readable. Keys map onto the engines' parameters.
 */

/** Analog synth (E2) waves and filter types. */
export const W = { saw: 0, pulse: 1, tri: 2, sine: 3 } as const;
export const F = { lp12: 0, lp18: 1, lp24: 2, hp: 3, bp: 4, notch: 5, off: 6 } as const;
/** Modulation sources and destinations of the analog synth's matrix. */
export const SRC = { lfo1: 1, lfo2: 2, lfo3: 3, fenv: 4, env3: 5, vel: 6, key: 7, wheel: 8, touch: 9, random: 11 } as const;
export const DST = { pitch: 1, osc1: 2, osc2: 3, osc3: 4, pw: 5, cutoff: 6, cutoff2: 7, res: 8, amp: 9, pan: 10, noise: 14, fm: 15, lfoRate: 16, detune: 17 } as const;

export interface SynthSpec {
  w1?: number; w2?: number; w3?: number;
  l1?: number; l2?: number; l3?: number;
  o1?: number; o2?: number; o3?: number;
  s1?: number; s2?: number; s3?: number;
  f1?: number; f2?: number; f3?: number;
  pw1?: number; pw2?: number;
  sub?: number; subOct?: number; noise?: number; pink?: boolean;
  sync?: boolean; ring?: number; fm?: number;
  uni?: number; det?: number; spr?: number;
  ft?: number; cut?: number; res?: number; fdrv?: number; key?: number; fe?: number;
  a?: number; d?: number; s?: number; r?: number;
  fa?: number; fd?: number; fs?: number; fr?: number;
  ea?: number; ed?: number; es?: number; er?: number;
  lr?: number; lw?: number; lsync?: boolean; ldiv?: number; lfade?: number;
  lr2?: number; lw2?: number; lsync2?: boolean; ldiv2?: number;
  /** LFO 1 to cutoff (or pitch with lfoPitch) through mod slot 1 (the LFO Depth knob). */
  lfoCut?: number; lfoPitch?: number;
  /** Further routings: [source, destination, amount]. */
  mods?: [number, number, number][];
  glide?: number; mono?: 0 | 1 | 2; cho?: number; drv?: number; vib?: number; velF?: number; velA?: number;
  lvl?: number; poly?: number; drift?: number;
}

export function syn(x: SynthSpec): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (id: string, v: number | boolean | undefined) => {
    if (v !== undefined) out[id] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
  };
  put('osc1Wave', x.w1 ?? W.saw); put('osc2Wave', x.w2); put('osc3Wave', x.w3);
  put('osc1Level', x.l1 ?? 0.8); put('osc2Level', x.l2); put('osc3Level', x.l3);
  put('osc1Octave', x.o1); put('osc2Octave', x.o2); put('osc3Octave', x.o3);
  put('osc1Semi', x.s1); put('osc2Semi', x.s2); put('osc3Semi', x.s3);
  put('osc1Fine', x.f1); put('osc2Fine', x.f2); put('osc3Fine', x.f3);
  put('osc1Pw', x.pw1); put('osc2Pw', x.pw2);
  put('subLevel', x.sub); put('subOctave', x.subOct); put('noiseLevel', x.noise); put('noiseColor', x.pink);
  put('sync', x.sync); put('ringMod', x.ring); put('fm', x.fm);
  put('unisonVoices', x.uni); put('unisonDetune', x.det); put('unisonSpread', x.spr);
  put('filter1Type', x.ft ?? F.lp24); put('filter1Cutoff', x.cut ?? 3000); put('filter1Res', x.res); put('filter1Drive', x.fdrv); put('filter1Key', x.key ?? 0.4); put('filter1Env', x.fe);
  put('ampAttack', x.a ?? 0.003); put('ampDecay', x.d ?? 0.4); put('ampSustain', x.s ?? 0.85); put('ampRelease', x.r ?? 0.2);
  put('fenvAttack', x.fa); put('fenvDecay', x.fd); put('fenvSustain', x.fs); put('fenvRelease', x.fr);
  put('env3Attack', x.ea); put('env3Decay', x.ed); put('env3Sustain', x.es); put('env3Release', x.er);
  put('lfo1Rate', x.lr); put('lfo1Wave', x.lw); put('lfo1Sync', x.lsync); put('lfo1Division', x.ldiv); put('lfo1Fade', x.lfade);
  put('lfo2Rate', x.lr2); put('lfo2Wave', x.lw2); put('lfo2Sync', x.lsync2); put('lfo2Division', x.ldiv2);
  // Slot 1 is always LFO 1 (the LFO Depth Smart Control): to the cutoff unless the patch asks for pitch.
  out.mod1Source = SRC.lfo1;
  out.mod1Dest = x.lfoPitch !== undefined ? DST.pitch : DST.cutoff;
  out.mod1Amount = x.lfoPitch ?? x.lfoCut ?? 0;
  (x.mods ?? []).forEach(([src, dst, amt], i) => {
    out[`mod${i + 2}Source`] = src;
    out[`mod${i + 2}Dest`] = dst;
    out[`mod${i + 2}Amount`] = amt;
  });
  put('glide', x.glide); put('voiceMode', x.mono); put('chorusMix', x.cho); put('drive', x.drv); put('vibrato', x.vib);
  put('velFilter', x.velF); put('velAmp', x.velA); put('level', x.lvl); put('polyphony', x.poly); put('drift', x.drift);
  return out;
}

/** Note values for synced LFOs and delays (index into the engine's sync list). */
export const DIV = { '1/1': 0, '1/2.': 1, '1/2': 2, '1/2T': 3, '1/4.': 4, '1/4': 5, '1/4T': 6, '1/8.': 7, '1/8': 8, '1/8T': 9, '1/16.': 10, '1/16': 11, '1/16T': 12, '1/32': 13 } as const;

/** FM (E3) operators: [ratio, level, attack, decay, sustain, release, velocity, keyScale?]. */
export type Op = [number, number, number, number, number, number, number, number?];
export function fmOps(alg: number, ops: [Op, Op, Op, Op], extra: Record<string, number> = {}): Record<string, number> {
  const out: Record<string, number> = { algorithm: alg, ...extra };
  ops.forEach(([ratio, level, a, d, s, r, vel, ks], k) => {
    const n = k + 1;
    Object.assign(out, { [`op${n}Ratio`]: ratio, [`op${n}Level`]: level, [`op${n}Attack`]: a, [`op${n}Decay`]: d, [`op${n}Sustain`]: s, [`op${n}Release`]: r, [`op${n}Velocity`]: vel, [`op${n}KeyScale`]: ks ?? 0 });
  });
  return out;
}

/** Wavetable (E4) short-hand. Table numbers index the 64 tables in order. */
export interface WtSpec {
  t1: number; p1?: number; t2?: number; p2?: number; l2?: number; l1?: number;
  o2?: number; s2?: number; u1?: number; d1?: number; u2?: number; d2?: number; spr?: number;
  noise?: number; ft?: number; cut?: number; res?: number; drv?: number; key?: number; fe?: number;
  a?: number; d?: number; s?: number; r?: number; ma?: number; md?: number; ms?: number; mr?: number;
  ep?: number; lp?: number; lr?: number; lsync?: boolean; ldiv?: number; lshape?: number; lc?: number; lpitch?: number; lamp?: number;
  glide?: number; mono?: 0 | 1 | 2; lvl?: number;
}
export function wt(x: WtSpec): Record<string, number> {
  const out: Record<string, number> = {
    osc1Table: x.t1, osc1Position: x.p1 ?? 0, osc1Level: x.l1 ?? 1, osc1Unison: x.u1 ?? 1, osc1Detune: x.d1 ?? 0.2, osc1Spread: x.spr ?? 0.6,
    osc2Table: x.t2 ?? x.t1, osc2Position: x.p2 ?? 0, osc2Level: x.l2 ?? 0, osc2Octave: x.o2 ?? 0, osc2Semi: x.s2 ?? 0, osc2Unison: x.u2 ?? 1, osc2Detune: x.d2 ?? 0.2, osc2Spread: x.spr ?? 0.6,
    noise: x.noise ?? 0, filterType: x.ft ?? 1, cutoff: x.cut ?? 6000, resonance: x.res ?? 0.15, drive: x.drv ?? 0, keytrack: x.key ?? 0.5, filterEnv: x.fe ?? 0,
    ampAttack: x.a ?? 0.005, ampDecay: x.d ?? 0.5, ampSustain: x.s ?? 0.85, ampRelease: x.r ?? 0.3,
    modAttack: x.ma ?? 0.01, modDecay: x.md ?? 0.8, modSustain: x.ms ?? 0, modRelease: x.mr ?? 0.5,
    envPosition: x.ep ?? 0, lfoPosition: x.lp ?? 0, lfoRate: x.lr ?? 0.5, lfoSync: x.lsync ? 1 : 0, lfoDivision: x.ldiv ?? 5, lfoShape: x.lshape ?? 0,
    lfoCutoff: x.lc ?? 0, lfoPitch: x.lpitch ?? 0, lfoAmp: x.lamp ?? 0, glide: x.glide ?? 0, voiceMode: x.mono ?? 0,
  };
  if (x.lvl !== undefined) out.level = x.lvl;
  return out;
}
export const T = {
  sineSaw: 0, sineSquare: 1, triSaw: 2, sawSquare: 3, classic: 4, softSaw: 5, roundSquare: 6, doubleSaw: 7, pwm: 8, narrowPulse: 9, pulseSaw: 10, twinPulse: 11,
  formant: 12, narrowFormant: 13, wideFormant: 14, lowFormant: 15, highFormant: 16, twinFormant: 17, formantSaw: 18, resonant: 19,
  vowelsMale: 20, vowelsFemale: 21, vowelsChild: 22, vowelsBreathy: 23, vowelsSharp: 24, ahOo: 25, eeAh: 26, choirPad: 27,
  odd: 28, even: 29, harmonicSweep: 30, octaves: 31, fifths: 32, organBars: 33, bitSteps: 34, comb: 35, bars: 36, glass: 37, hollow: 38, bright: 39,
  metalBell: 40, ringMetal: 41, clang: 42, gong: 43, steel: 44, wire: 45, chime: 46, tin: 47,
  syncSaw: 48, syncSquare: 49, syncSine: 50, syncTri: 51, fm11: 52, fm12: 53, fm13: 54, fm21: 55, fm15: 56, fmGrowl: 57,
  sineFold: 58, triFold: 59, tanh: 60, asym: 61, noise: 62, grain: 63,
} as const;

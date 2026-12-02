import type { DrummerDef, DrummerNote, DrummerSettings, DrummerStyle, PercPiece } from './types';

/** Ticks per quarter note (matches @gbr/shared PPQ). */
const PPQ = 960;

/** General MIDI drum notes the kits and drum machines understand. */
export const GM = {
  kick: 36, sidestick: 37, snare: 38, clap: 39, hat: 42, pedalHat: 44, openHat: 46, crash: 49, crash2: 57, ride: 51, rideBell: 53,
  tomHigh: 50, tomHighMid: 48, tomLowMid: 47, tomLow: 45, tomFloor: 43, tambourine: 54, cowbell: 56, congaHigh: 62, congaOpen: 63,
  congaLow: 64, bongoHigh: 60, bongoLow: 61, shaker: 70, cabasa: 69, clave: 75,
} as const;

const PERC_NOTE: Record<PercPiece, number> = { tambourine: GM.tambourine, shaker: GM.shaker, clap: GM.clap, cowbell: GM.cowbell, conga: GM.congaHigh };

export const DEFAULT_SETTINGS: DrummerSettings = {
  drummer: '', preset: '', complexity: 0.45, loudness: 0.55, kickSnare: true, kickPattern: 2, cymbals: true, cymbalPattern: 2,
  cymbalPiece: 'auto', perc: false, percPattern: 2, percPiece: 'auto', toms: true, fill: 0.4, swing: 0, swingGrid: '16',
  feel: 0, ghost: 0.5, hatOpen: 0.2, tempoFeel: 'normal', follow: '',
};

/** Reads a region's stored settings, filling anything missing or malformed with defaults. */
export function readSettings(raw: Record<string, number | string | boolean>): DrummerSettings {
  const out = { ...DEFAULT_SETTINGS } as Record<string, number | string | boolean>;
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = raw[k];
    if (v !== undefined && typeof v === typeof def) out[k] = v;
  }
  const s = out as unknown as DrummerSettings;
  const unit = (x: number) => Math.max(0, Math.min(1, x));
  return {
    ...s,
    complexity: unit(s.complexity), loudness: unit(s.loudness), fill: unit(s.fill), swing: unit(s.swing), ghost: unit(s.ghost), hatOpen: unit(s.hatOpen),
    feel: Math.max(-1, Math.min(1, s.feel)),
    kickPattern: Math.max(0, Math.min(7, Math.round(s.kickPattern))), cymbalPattern: Math.max(0, Math.min(7, Math.round(s.cymbalPattern))), percPattern: Math.max(0, Math.min(7, Math.round(s.percPattern))),
  };
}

/** Small fast deterministic random generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEIGHT: Record<string, number> = { X: 1, x: 0.85, O: 0.85, o: 0.62, g: 0.32 };

export interface GenerateInput {
  /** Absolute tick range the region shows. */
  start: number;
  end: number;
  settings: Record<string, number | string | boolean>;
  seed: number;
  numerator: number;
  denominator: number;
  /** Note-on ticks of the followed track (absolute), when following. */
  follow?: readonly number[];
  /** True when the region starts a section (gets a crash when fills are on). */
  crashAtStart?: boolean;
}

/**
 * Plays a drummer region: a deterministic function of the drummer, the settings, the seed and the bar grid,
 * so a region always plays the same until its settings or seed change. Bars are counted from the song start,
 * so patterns and fills line up with the bar lines whatever the region's edges.
 */
export function generateDrummer(def: DrummerDef, input: GenerateInput): DrummerNote[] {
  const st = def.style;
  const s = readSettings(input.settings);
  const barTicks = Math.round((PPQ * 4 * input.numerator) / input.denominator);
  const stepTicks = PPQ / 4;
  const steps = Math.max(1, Math.round(barTicks / stepTicks));
  const out: DrummerNote[] = [];
  if (input.end <= input.start) return out;

  const firstBar = Math.floor(input.start / barTicks);
  const lastBar = Math.ceil(input.end / barTicks);
  const regionLastBar = Math.floor((input.end - 1) / barTicks);
  // Fills: every 8, 4 or 2 bars as the amount rises, and at the end of the region.
  const every = s.fill >= 0.8 ? 2 : s.fill >= 0.5 ? 4 : s.fill >= 0.2 ? 8 : 0;
  const fillSteps = Math.min(steps, 4 + Math.round(s.fill * 8));
  const vel = (w: number, r: () => number) => Math.max(1, Math.min(127, Math.round((34 + s.loudness * 88) * w + (r() - 0.5) * (st.humanize > 0 ? 10 : 2))));
  const cymbal = s.cymbalPiece === 'auto' ? (s.loudness > 0.82 && st.kit === 'acoustic' ? 'ride' : st.hatPiece) : s.cymbalPiece;
  const percPiece = s.percPiece === 'auto' ? st.percPiece : s.percPiece;
  const swing = Math.min(1, s.swing + st.swing);
  const followSet = input.follow && s.follow ? new Set(input.follow.map((t) => Math.round(t / stepTicks))) : null;

  // Complexity nudges which pattern plays: simpler or busier than the slider's choice.
  const shift = Math.round((s.complexity - 0.5) * 3);
  const pick = (bank: readonly string[], slider: number) => bank[Math.max(0, Math.min(bank.length - 1, slider + shift))] ?? '';

  const place = (step: number, bar: number, offset = 0) => {
    // Swing delays the off-beats: every other eighth, or every other sixteenth.
    let t = bar * barTicks + step * stepTicks;
    if (swing > 0) {
      if (s.swingGrid === '8' && step % 4 === 2) t += Math.round(swing * stepTicks * 0.66);
      if (s.swingGrid === '16' && step % 2 === 1) t += Math.round(swing * stepTicks * 0.5);
    }
    return t + offset;
  };
  const add = (tick: number, pitch: number, velocity: number, length = stepTicks / 2, nominal = tick) => {
    // Whether a hit belongs to the region goes by where it sits on the grid; feel and looseness only nudge it.
    if (nominal < input.start || nominal >= input.end) return;
    out.push({ tick: Math.max(input.start, Math.min(input.end - 1, tick)), length, pitch, velocity });
  };
  const hit = (step: number, bar: number, offset: number, pitch: number, velocity: number, length = stepTicks / 2) => {
    const nominal = place(step, bar);
    add(nominal + offset, pitch, velocity, length, nominal);
  };

  for (let bar = firstBar; bar < lastBar; bar++) {
    const r = rng((input.seed * 7919 + bar * 104729) ^ 0x5bd1e995);
    const isFill = (every > 0 && (bar + 1) % every === 0) || (s.fill > 0.05 && bar === regionLastBar);
    const fillFrom = isFill ? steps - fillSteps : steps;
    const jitter = () => (st.humanize > 0 ? Math.round((r() - 0.5) * 2 * st.humanize) : 0);
    // Push plays ahead of the beat, pull behind it; the snare leans most.
    const feelTicks = Math.round(-s.feel * 28);
    const kickPat = pick(st.kick, s.kickPattern);
    const snarePat = pick(st.snare, s.kickPattern);
    const hatPat = pick(st.hat, s.cymbalPattern);
    const percPat = pick(st.perc, s.percPattern);
    const kickNote = st.notes?.kick ?? GM.kick;
    const snareNote = st.notes?.snare ?? (st.sidestick && s.loudness < 0.25 ? GM.sidestick : st.kit === 'machine' && s.complexity < 0.3 ? GM.clap : GM.snare);
    const hatNote = st.notes?.hat ?? (cymbal === 'ride' ? GM.ride : GM.hat);
    const openNote = st.notes?.open ?? (cymbal === 'ride' ? GM.rideBell : GM.openHat);

    // Crash on the downbeat after a fill, and at the start of a section.
    const prevFill = (every > 0 && bar % every === 0 && bar > firstBar) || (bar === firstBar && input.crashAtStart && s.fill > 0.3 && input.start === bar * barTicks);
    if (prevFill && s.cymbals && st.kit !== 'percussion') hit(0, bar, 0, GM.crash, vel(1, r), PPQ);

    for (let step = 0; step < steps; step++) {
      // Half time reads the kick and snare at half speed across two bars; double time at twice the speed.
      const ksStep = s.tempoFeel === 'half' ? (((bar % 2) * steps + step) >> 1) % 16 : s.tempoFeel === 'double' ? (step * 2) % 16 : step % 16;
      const inFill = step >= fillFrom;
      // Half time reads each pattern step once, on the even sixteenths.
      if (s.kickSnare && !inFill && !(s.tempoFeel === 'half' && step % 2 === 1)) {
        let k = kickPat[ksStep] ?? '-';
        if (followSet) k = followSet.has(bar * steps + step) && (s.complexity >= 0.5 || step % 2 === 0) ? 'x' : step === 0 ? 'x' : '-';
        // Complexity adds the odd extra kick; simplicity drops soft ones.
        if (k === '-' && !followSet && r() < s.complexity * s.complexity * 0.06) k = 'o';
        if (k === 'o' && r() < (0.5 - s.complexity) * 0.8) k = '-';
        if (k !== '-' && k !== 'g') hit(step, bar, jitter(), kickNote, vel(WEIGHT[k] ?? 0.8, r));
        let n = snarePat[ksStep] ?? '-';
        const ghostChance = s.ghost * st.ghost;
        if (n === 'g' && r() > ghostChance * 1.4) n = '-';
        if (n === '-' && step % 2 === 1 && st.kit === 'acoustic' && r() < ghostChance * s.complexity * 0.18) n = 'g';
        if (n !== '-') hit(step, bar, feelTicks + jitter(), n === 'g' ? (st.notes?.snare ?? GM.snare) : snareNote, vel(WEIGHT[n] ?? 0.8, r));
      }
      if (s.cymbals && !inFill) {
        let h = hatPat[step % 16] ?? '-';
        if (s.complexity < 0.3 && step % 4 === 2 && h === 'o') h = '-';
        if (h === '-' && s.complexity > 0.75 && step % 2 === 1 && r() < (s.complexity - 0.75) * 1.6) h = 'o';
        if (h !== '-') {
          const open = h === 'O' || (step % 4 === 2 && r() < s.hatOpen * s.hatOpen * 0.7);
          hit(step, bar, Math.round(feelTicks / 2) + jitter(), open ? openNote : hatNote, vel(WEIGHT[h] ?? 0.8, r) - (open ? 0 : step % 2 === 1 ? 6 : 0));
          // Trap rolls: a burst of thirty-seconds or triplets on the odd step.
          if (st.rolls && s.complexity > 0.45 && step % 4 === 3 && r() < s.complexity * 0.35) {
            const n = r() < 0.5 ? 2 : 3;
            for (let i = 1; i < n; i++) add(place(step, bar) + Math.round((stepTicks * i) / n), hatNote, vel(0.55, r), stepTicks / 4);
          }
        }
      }
      if (s.perc && !inFill) {
        const p = percPat[step % 16] ?? '-';
        if (p !== '-') {
          const note = st.notes?.perc ?? (p === 'O' && percPiece === 'conga' ? GM.congaOpen : PERC_NOTE[percPiece]);
          hit(step, bar, jitter(), p === 'O' && st.notes?.perc2 ? st.notes.perc2 : note, vel(WEIGHT[p] ?? 0.8, r));
        }
      }
    }
    if (isFill) fill(st, s, bar, fillFrom, steps, r, (step, pitch, w, off = 0) => hit(step, bar, off + jitter(), pitch, vel(w, r)));
  }
  out.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
  return out;
}

/** A fill from `from` to the end of the bar, rising in loudness. */
function fill(st: DrummerStyle, s: DrummerSettings, _bar: number, from: number, steps: number, r: () => number, hit: (step: number, pitch: number, weight: number, offset?: number) => void): void {
  const len = steps - from;
  const toms = [GM.tomHigh, GM.tomHigh, GM.tomHighMid, GM.tomHighMid, GM.tomLowMid, GM.tomLow, GM.tomFloor, GM.tomFloor];
  for (let i = 0; i < len; i++) {
    const step = from + i;
    const progress = len > 1 ? i / (len - 1) : 1;
    const w = 0.6 + 0.4 * progress;
    // Simple fills leave gaps; complex ones fill every sixteenth.
    if (i % 2 === 1 && r() > 0.35 + s.complexity * 0.65) continue;
    if (st.fill === 'hands') {
      hit(step, [GM.bongoHigh, GM.bongoLow, GM.congaHigh, GM.congaOpen, GM.congaLow][Math.min(4, Math.floor(progress * 5))]!, w);
    } else if (st.fill === 'machine' || st.fill === 'snare' || !s.toms) {
      hit(step, GM.snare, w);
      // Machines roll into thirty-seconds at the end.
      if (st.fill === 'machine' && progress > 0.5 && s.complexity > 0.4) hit(step, GM.snare, w * 0.8, PPQ / 8);
    } else {
      const piece = r() < 0.25 ? GM.snare : toms[Math.min(toms.length - 1, Math.floor(progress * toms.length))]!;
      hit(step, piece, w);
    }
    if (i === len - 1 && s.kickSnare && st.kit !== 'percussion') hit(step, GM.kick, 0.9);
  }
}

/** The drummer's notes as plain MIDI notes relative to the region start (for Convert to MIDI Region). */
export function drummerToRegionNotes(notes: readonly DrummerNote[], regionStart: number): { start: number; length: number; pitch: number; velocity: number }[] {
  return notes.map((n) => ({ start: n.tick - regionStart, length: n.length, pitch: n.pitch, velocity: n.velocity }));
}

import { MACROS, MAX_PEDALS, PEDAL_KNOBS, PEDALS, type PedalDef } from '@gbr/engine';

/** One pedal on the board, in signal order. `slot` is where it sits in the stored settings. */
export interface BoardPedal {
  slot: number;
  type: number;
  on: boolean;
  bus: 0 | 1;
  knobs: number[];
}
export interface Macro {
  slot: number;
  knob: number;
  cc: number;
  value: number;
}

const num = (state: Record<string, number>, id: string, fallback: number) => {
  const v = state[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};

export const pedalDef = (type: number): PedalDef | undefined => PEDALS[type - 1];

/** The pedals in signal order (empty slots skipped). */
export function readBoard(state: Record<string, number>): BoardPedal[] {
  const out: BoardPedal[] = [];
  for (let s = 0; s < MAX_PEDALS; s++) {
    const type = Math.round(num(state, `s${s}type`, 0));
    if (type <= 0 || type > PEDALS.length) continue;
    out.push({
      slot: s,
      type,
      on: num(state, `s${s}on`, 1) >= 0.5,
      bus: num(state, `s${s}bus`, 0) >= 0.5 ? 1 : 0,
      knobs: Array.from({ length: PEDAL_KNOBS }, (_, j) => num(state, `s${s}k${j}`, 0.5)),
    });
  }
  return out;
}

export function readMacros(state: Record<string, number>): Macro[] {
  return Array.from({ length: MACROS }, (_, m) => ({
    slot: Math.round(num(state, `m${m}slot`, 0)),
    knob: Math.round(num(state, `m${m}knob`, 0)),
    cc: Math.round(num(state, `m${m}cc`, m === 0 ? 11 : 20 + m)),
    value: num(state, `m${m}value`, 0.5),
  }));
}

/**
 * Writes the board back in order (slots 0..n-1) and points the macros at the
 * pedals' new slots; macros on removed pedals are cleared.
 */
export function writeBoard(state: Record<string, number>, pedals: BoardPedal[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(state)) if (!/^s\d+(type|on|bus|k\d)$/.test(k)) out[k] = v;
  const moved = new Map<number, number>();
  pedals.slice(0, MAX_PEDALS).forEach((p, i) => {
    if (p.slot >= 0) moved.set(p.slot, i);
    out[`s${i}type`] = p.type;
    out[`s${i}on`] = p.on ? 1 : 0;
    out[`s${i}bus`] = p.bus;
    p.knobs.forEach((x, j) => (out[`s${i}k${j}`] = x));
  });
  for (let i = pedals.length; i < MAX_PEDALS; i++) out[`s${i}type`] = 0;
  readMacros(state).forEach((m, i) => {
    if (m.slot <= 0) return;
    const to = moved.get(m.slot - 1);
    out[`m${i}slot`] = to === undefined ? 0 : to + 1;
  });
  return out;
}

/** A fresh pedal with its controls at their defaults. */
export function newPedal(type: number): BoardPedal {
  const def = pedalDef(type)!;
  const knobs = Array.from({ length: PEDAL_KNOBS }, (_, j) => def.controls[j]?.default ?? 0.5);
  return { slot: -1, type, on: true, bus: 0, knobs };
}

/** Which pedals sit between a Splitter and a Mixer (the only ones that can move to Bus B). */
export function parallelSection(pedals: BoardPedal[]): boolean[] {
  let inside = false;
  return pedals.map((p) => {
    const name = pedalDef(p.type)?.name;
    if (name === 'Splitter') {
      inside = true;
      return false;
    }
    if (name === 'Mixer') {
      inside = false;
      return false;
    }
    return inside;
  });
}

export function insertPedal(pedals: BoardPedal[], type: number, at: number): BoardPedal[] {
  if (pedals.length >= MAX_PEDALS) return pedals;
  const out = pedals.slice();
  out.splice(Math.max(0, Math.min(at, out.length)), 0, newPedal(type));
  return out;
}

export function replacePedal(pedals: BoardPedal[], index: number, type: number): BoardPedal[] {
  return pedals.map((p, i) => (i === index ? { ...newPedal(type), slot: p.slot } : p));
}

export function movePedal(pedals: BoardPedal[], from: number, to: number): BoardPedal[] {
  const out = pedals.slice();
  const [p] = out.splice(from, 1);
  if (!p) return pedals;
  out.splice(to > from ? to - 1 : to, 0, p);
  return out;
}

export function removePedal(pedals: BoardPedal[], index: number): BoardPedal[] {
  return pedals.filter((_, i) => i !== index);
}

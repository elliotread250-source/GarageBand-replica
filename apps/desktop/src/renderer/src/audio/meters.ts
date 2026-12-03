import { METER_SLOTS } from '@gbr/engine';
import { audio } from './engine-client';

/**
 * One reader for the engine's meter memory. The engine keeps a running maximum
 * per slot; this hub collects it once per frame, applies display ballistics
 * (fast attack, smooth fall, 1.5 s peak hold) and lets any number of on-screen
 * meters draw from the result.
 */
const FALL_DB_PER_SECOND = 26;
const HOLD_MS = 1500;

const level = new Float32Array(METER_SLOTS * 2); // displayed peak, linear
const hold = new Float32Array(METER_SLOTS * 2);
const holdUntil = new Float64Array(METER_SLOTS * 2);
const watched = new Map<number, number>(); // slot -> number of meters showing it
const subscribers = new Set<() => void>();
const scratch = [0, 0, 0, 0];
let running = false;
let last = 0;

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const fall = Math.pow(10, (-FALL_DB_PER_SECOND * dt) / 20);
  for (const slot of watched.keys()) {
    audio.shared.readMeter(slot, scratch);
    for (let c = 0; c < 2; c++) {
      const i = slot * 2 + c;
      const peak = scratch[c]!;
      const fallen = level[i]! * fall;
      level[i] = peak > fallen ? peak : fallen < 1e-5 ? 0 : fallen;
      if (peak >= hold[i]!) {
        hold[i] = peak;
        holdUntil[i] = now + HOLD_MS;
      } else if (now > holdUntil[i]!) {
        hold[i] = hold[i]! * fall;
      }
    }
  }
  for (const fn of subscribers) fn();
  if (watched.size > 0) requestAnimationFrame(frame);
  else running = false;
}

/** Registers a meter for a slot. `draw` runs every frame. Returns the unsubscribe function. */
export function watchMeter(slot: number, draw: () => void): () => void {
  watched.set(slot, (watched.get(slot) ?? 0) + 1);
  subscribers.add(draw);
  if (!running) {
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  return () => {
    subscribers.delete(draw);
    const count = (watched.get(slot) ?? 1) - 1;
    if (count <= 0) watched.delete(slot);
    else watched.set(slot, count);
  };
}

export function meterValue(slot: number, channel: 0 | 1): number {
  return level[slot * 2 + channel]!;
}

export function meterHold(slot: number, channel: 0 | 1): number {
  return hold[slot * 2 + channel]!;
}

/** Linear gain to meter position 0..1 on a dB scale from -60 dB to +6 dB. */
export function meterPosition(gain: number): number {
  if (gain <= 0.001) return 0;
  const db = 20 * Math.log10(gain);
  return Math.max(0, Math.min(1, (db + 60) / 66));
}

/** Meter positions where the colour changes: green below -12 dB, yellow to -3 dB, red above. */
export const METER_YELLOW_AT = (60 - 12) / 66;
export const METER_RED_AT = (60 - 3) / 66;

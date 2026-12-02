/**
 * Automation (spec 18): breakpoint envelopes that drive a track's volume, pan, sends or any processor parameter
 * while the song plays. Points are [tick, value, curve] triples; `curve` (-1..1) bends the segment that starts
 * at the point (0 is a straight line, positive rises early, negative late).
 */

export type AutomationTarget =
  | { kind: 'strip'; field: 'gainDb' | 'pan' | 'echo' | 'reverb' }
  | { kind: 'param'; target: number; index: number };

export interface AutomationLaneConfig {
  target: AutomationTarget;
  /** Sorted [tick, value, curve] triples in the target's own units (dB, -1..1 pan, 0..1 sends, parameter values). */
  points: Float64Array;
  /** The value last applied (engine-side), so a parameter is only touched when it changes. */
  last?: number;
}

/** Shapes 0..1 progress through a segment by its curve. */
export function curveShape(x: number, curve: number): number {
  if (curve === 0) return x;
  return curve > 0 ? 1 - Math.pow(1 - x, 1 + curve * 3) : Math.pow(x, 1 - curve * 3);
}

/** The value of an envelope at `tick`: held before the first point and after the last. */
export function evaluateAutomation(points: ArrayLike<number>, tick: number): number {
  const n = Math.floor(points.length / 3);
  if (n === 0) return NaN;
  if (tick <= points[0]!) return points[1]!;
  if (tick >= points[(n - 1) * 3]!) return points[(n - 1) * 3 + 1]!;
  // Binary search for the segment that contains the tick.
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid * 3]! <= tick) lo = mid;
    else hi = mid;
  }
  const t0 = points[lo * 3]!;
  const t1 = points[hi * 3]!;
  const v0 = points[lo * 3 + 1]!;
  const v1 = points[hi * 3 + 1]!;
  if (t1 <= t0) return v1;
  return v0 + (v1 - v0) * curveShape((tick - t0) / (t1 - t0), points[lo * 3 + 2]!);
}

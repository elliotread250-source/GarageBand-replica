import { PPQ } from '@gbr/shared';
import type { Quantize, QuantizeValue } from './schema';

interface Grid {
  step: number;
  /** Fraction of a step that every second grid point is delayed by (swing). */
  swing: number;
}

const SWING = { light: 0.12, medium: 0.2, heavy: 0.3 } as const;

export function quantizeGrid(value: QuantizeValue): Grid | null {
  switch (value) {
    case 'off': return null;
    case '1/1': return { step: PPQ * 4, swing: 0 };
    case '1/2': return { step: PPQ * 2, swing: 0 };
    case '1/4': return { step: PPQ, swing: 0 };
    case '1/8': return { step: PPQ / 2, swing: 0 };
    case '1/16': return { step: PPQ / 4, swing: 0 };
    case '1/32': return { step: PPQ / 8, swing: 0 };
    case '1/64': return { step: PPQ / 16, swing: 0 };
    case '1/4T': return { step: (PPQ * 2) / 3, swing: 0 };
    case '1/8T': return { step: PPQ / 3, swing: 0 };
    case '1/16T': return { step: PPQ / 6, swing: 0 };
    default: {
      const [division, , amount] = value.split(' ') as [string, string, keyof typeof SWING];
      return { step: division === '1/8' ? PPQ / 2 : PPQ / 4, swing: SWING[amount] };
    }
  }
}

/** Nearest grid position for `tick`. `origin` is the region start so grids line up with the bar. */
export function snapToGrid(tick: number, grid: Grid, origin = 0): number {
  const rel = tick - origin;
  const pair = grid.step * 2;
  const base = Math.floor(rel / pair) * pair;
  const candidates = [base, base + grid.step * (1 + grid.swing), base + pair, base - pair + grid.step * (1 + grid.swing)];
  let best = candidates[0]!;
  for (const c of candidates) if (Math.abs(c - rel) < Math.abs(best - rel)) best = c;
  return Math.round(origin + best);
}

/** Moves a note start toward the grid by `strength` percent. Non-destructive: used at playback and display. */
export function quantizeTick(tick: number, q: Quantize, origin = 0): number {
  const grid = quantizeGrid(q.grid);
  if (!grid || q.strength <= 0) return tick;
  const target = snapToGrid(tick, grid, origin);
  return Math.max(0, Math.round(tick + (target - tick) * (q.strength / 100)));
}

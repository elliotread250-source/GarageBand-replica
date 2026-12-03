import { describe, expect, it } from 'vitest';
import { velocityColor } from './notes-util';

const hue = (c: string) => Number(/hsl\(([\d.]+)/.exec(c)![1]);

describe('velocity colours', () => {
  it('runs from blue-violet for soft notes to red for loud ones', () => {
    expect(hue(velocityColor(1))).toBeGreaterThan(240);
    expect(hue(velocityColor(45))).toBeGreaterThan(100);
    expect(hue(velocityColor(45))).toBeLessThan(140);
    expect(hue(velocityColor(127))).toBeLessThan(10);
    // Hue falls as velocity rises.
    let last = 360;
    for (let v = 1; v <= 127; v += 7) {
      const h = hue(velocityColor(v));
      expect(h).toBeLessThanOrEqual(last + 0.001);
      last = h;
    }
  });
});

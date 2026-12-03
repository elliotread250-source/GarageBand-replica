import { describe, expect, it } from 'vitest';

describe('groove matching', () => {
  it('moves note starts to the nearest groove hit within a sixteenth and keeps lengths', async () => {
    const { matchGroove } = await import('./events');
    const { EV } = await import('@gbr/shared');
    const events = [
      { tick: 0, kind: EV.noteOn, d1: 60 },
      { tick: 400, kind: EV.noteOff, d1: 60 },
      { tick: 960, kind: EV.noteOn, d1: 62 },
      { tick: 1400, kind: EV.noteOff, d1: 62 },
      { tick: 1920, kind: EV.noteOn, d1: 64 },
      { tick: 2300, kind: EV.noteOff, d1: 64 },
    ];
    // Groove hits slightly late on beat 2 (+60) and far from beat 3 (outside the window).
    matchGroove(events, [30, 1020, 2400]);
    expect(events.map((e) => e.tick)).toEqual([30, 430, 1020, 1460, 1920, 2300]);
  });
});

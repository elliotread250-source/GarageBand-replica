import { describe, expect, it } from 'vitest';
import { TempoMap } from './tempo-map';

describe('TempoMap', () => {
  it('converts at a constant tempo', () => {
    const map = new TempoMap([{ tick: 0, bpm: 120 }]);
    expect(map.ticksToSeconds(960)).toBeCloseTo(0.5, 12);
    expect(map.ticksToSeconds(3840 * 4)).toBeCloseTo(8, 12);
    expect(map.secondsToTicks(2)).toBeCloseTo(3840, 9);
    expect(map.bpmAtTick(5000)).toBe(120);
  });

  it('handles step changes', () => {
    const map = new TempoMap([{ tick: 0, bpm: 120 }, { tick: 3840, bpm: 60 }]);
    expect(map.ticksToSeconds(3840)).toBeCloseTo(2, 12);
    expect(map.ticksToSeconds(3840 + 960)).toBeCloseTo(3, 12);
    expect(map.secondsToTicks(3)).toBeCloseTo(4800, 9);
    expect(map.bpmAtTick(3839)).toBe(120);
    expect(map.bpmAtTick(3840)).toBe(60);
  });

  it('integrates linear ramps exactly and inverts them', () => {
    const map = new TempoMap([{ tick: 0, bpm: 60, ramp: true }, { tick: 3840, bpm: 120 }, { tick: 7680, bpm: 120 }]);
    // Numerical integration of 60 / (PPQ * bpm(t)) over the ramp.
    let sec = 0;
    const steps = 200000;
    for (let i = 0; i < steps; i++) {
      const tick = ((i + 0.5) / steps) * 3840;
      sec += (3840 / steps) * (60 / (960 * (60 + (60 * tick) / 3840)));
    }
    expect(map.ticksToSeconds(3840)).toBeCloseTo(sec, 7);
    expect(map.bpmAtTick(1920)).toBeCloseTo(90, 9);
    for (const tick of [0, 1, 500, 1919.5, 3840, 5000, 9000]) {
      expect(map.secondsToTicks(map.ticksToSeconds(tick))).toBeCloseTo(tick, 6);
    }
  });

  it('survives unsorted and invalid points', () => {
    const map = new TempoMap([{ tick: 1920, bpm: 90 }, { tick: -5, bpm: 30 }, { tick: 960, bpm: 0 }]);
    expect(map.bpmAtTick(0)).toBe(90);
    expect(map.ticksToSeconds(960)).toBeCloseTo(60 / 90, 12);
  });
});

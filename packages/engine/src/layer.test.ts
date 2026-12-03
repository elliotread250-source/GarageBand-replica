import { describe, expect, it } from 'vitest';
import { toneLevel } from './analysis';
import { CMD } from './queue';
import { notesToEvents, renderOffline } from './offline';

describe('instrument layer', () => {
  it('plays the same notes on both instruments and mixes them', () => {
    const sine = (octave: number) => ({ typeId: 'analog', state: { osc1Wave: 3, osc1Octave: octave, ampSustain: 1, velAmp: 0, drift: 0, level: -6 } });
    const out = renderOffline({
      seconds: 0.5,
      setup: (e) => {
        e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: sine(0), layer: sine(1), events: notesToEvents([{ tick: 0, length: 1920, note: 57, velocity: 100 }]) } });
        e.queue.push(CMD.play);
      },
    });
    expect(toneLevel(out.left, 44100, 220, 4410, 17640)).toBeGreaterThan(0.02);
    expect(toneLevel(out.left, 44100, 440, 4410, 17640)).toBeGreaterThan(0.02);
  });
});

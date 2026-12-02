import { CMD, notesToEvents, peak, renderOffline, rms, toDb } from '@gbr/engine';
import { describe, expect, it } from 'vitest';
import { DEFAULT_INSTRUMENT_PATCH } from './defaults';

/** Single note at velocity 100, held for one bar at 120 BPM, measured over the held part. */
function measure(state: Record<string, number>) {
  const out = renderOffline({
    seconds: 2.2,
    setup: (e) => {
      e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'analog', state }, events: notesToEvents([{ tick: 0, length: 3840, note: 60, velocity: 100 }]) } });
      e.queue.push(CMD.play);
    },
  });
  return { rmsDb: toDb(rms(out.left, 4410, 88200)), peakDb: toDb(peak(out.left)) };
}

describe('default patch level', () => {
  // Calibration (DECISIONS.md): one note at velocity 100 near -16 dBFS RMS puts a typical chord near -12.
  it('sits near -16 dBFS RMS for one note at velocity 100, with headroom', () => {
    const m = measure(DEFAULT_INSTRUMENT_PATCH.instrument!.state);
    expect(m.rmsDb).toBeGreaterThan(-19);
    expect(m.rmsDb).toBeLessThan(-13);
    expect(m.peakDb).toBeLessThan(-4);
  });
});

import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { CMD } from './queue';
import { notesToEvents, renderOffline } from './offline';

/** A short sine blip, so each note shows as a burst of energy. */
const BLIP = { typeId: 'analog', state: { osc1Wave: 3, osc1Level: 1, filter1Type: 6, ampAttack: 0.001, ampDecay: 0.05, ampSustain: 0, ampRelease: 0.01, level: 0 } };
const onsets = (x: Float32Array, sr: number): number[] => {
  const out: number[] = [];
  let quietFor = 1e9;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]!) > 0.05) {
      if (quietFor > sr * 0.1) out.push(i / sr);
      quietFor = 0;
    } else quietFor++;
  }
  return out;
};

describe('loop preview', () => {
  it('loops on its own clock while the song is stopped', () => {
    const out = renderOffline({
      seconds: 2.1,
      setup: (e) => e.handleMessage({ type: 'setPreview', preview: { instrument: BLIP, events: notesToEvents([{ tick: 0, length: PPQ / 4, note: 69, velocity: 110 }]), lengthTicks: PPQ * 2, sync: true } }),
    });
    // 120 bpm: two beats is 1 s, so the note repeats at 0, 1 and 2 s.
    const t = onsets(out.left, out.sampleRate);
    expect(t).toHaveLength(3);
    t.forEach((x, i) => expect(x).toBeCloseTo(i, 1));
  });

  it('follows the song position while it plays, and stops when cleared', () => {
    const out = renderOffline({
      seconds: 3,
      setup: (e) => {
        e.handleMessage({ type: 'setTempoMap', points: [{ tick: 0, bpm: 120 }] });
        e.queue.push(CMD.locate, 0, PPQ * 3);
        e.queue.push(CMD.play);
      },
      onBlock: (e, time) => {
        // Start previewing 0.3 s in: a one-bar loop with a note on beat 1 lines up with the song's bar.
        if (Math.abs(time - 0.3) < 0.002) e.handleMessage({ type: 'setPreview', preview: { instrument: BLIP, events: notesToEvents([{ tick: 0, length: PPQ / 4, note: 69, velocity: 110 }]), lengthTicks: PPQ * 4, sync: true } });
        if (Math.abs(time - 2.6) < 0.002) e.handleMessage({ type: 'setPreview', preview: null });
      },
    });
    // The song started at beat 4 (1.5 s into bar 1), so bar 2 begins 0.5 s in, bar 3 at 2.5 s.
    const t = onsets(out.left, out.sampleRate);
    expect(t.length).toBeGreaterThanOrEqual(1);
    expect(t[0]).toBeCloseTo(0.5, 1);
    expect(t).toContainEqual(expect.closeTo(2.5, 1));
    expect(Math.max(...out.left.subarray(Math.round(2.75 * out.sampleRate)).map(Math.abs))).toBeLessThan(0.01);
  });
});

describe('seamless loop rendering', () => {
  it('keeps the second of two passes, so tails wrap into the start and the seam is smooth', async () => {
    const { Engine } = await import('./engine');
    const { renderLoop } = await import('./offline');
    const engine = new Engine({ sampleRate: 44100 });
    // An FM tone restarts its phase with every note, so repeated passes are sample-identical.
    const pad = { typeId: 'fm', state: { algorithm: 7, op1Ratio: 1, op1Attack: 0.001, op1Sustain: 1, op1Release: 0.4, op2Level: 0, op3Level: 0, op4Level: 0, vibrato: 0, tremolo: 0, level: 0 } };
    const len = PPQ * 4;
    // A note held to just before the end, in both passes.
    const events = notesToEvents([0, len].map((tick) => ({ tick, length: len - 240, note: 57, velocity: 100 })));
    engine.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: pad, events } });
    const out = renderLoop(engine, len);
    expect(out.left.length).toBe(Math.round(2 * 44100));
    // The release of the previous pass is already sounding at the start.
    expect(Math.max(...out.left.subarray(0, 200).map(Math.abs))).toBeGreaterThan(0.01);
    // Played back to back, the loop is exactly what three continuous passes sound like from the second on.
    const three = notesToEvents([0, len, 2 * len].map((tick) => ({ tick, length: len - 240, note: 57, velocity: 100 })));
    const cont = renderOffline({ seconds: 6, setup: (e) => { e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: pad, events: three } }); e.queue.push(CMD.play); } });
    const n = out.left.length;
    let worst = 0;
    for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(cont.left[n + i]! - out.left[i]!), Math.abs(cont.left[2 * n + i]! - out.left[i]!));
    expect(worst).toBeLessThan(1e-4);
  });
});

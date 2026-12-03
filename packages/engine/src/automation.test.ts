import { PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import { curveShape, evaluateAutomation } from './automation';
import { CMD } from './queue';
import { notesToEvents, renderOffline } from './offline';
import { MASTER_SLOT } from './shared-state';
import { processorSpecs } from './registry';

describe('automation envelopes', () => {
  it('holds before and after, interpolates between, and bends with the curve', () => {
    const pts = new Float64Array([PPQ, 0, 0, 2 * PPQ, 10, 0.8, 3 * PPQ, 0, 0]);
    expect(evaluateAutomation(pts, 0)).toBe(0);
    expect(evaluateAutomation(pts, 4 * PPQ)).toBe(0);
    expect(evaluateAutomation(pts, 1.5 * PPQ)).toBeCloseTo(5, 6);
    // A positive curve rises early: past the halfway value at the midpoint.
    expect(evaluateAutomation(pts, 2.5 * PPQ)).toBeLessThan(5);
    expect(curveShape(0.5, 0)).toBe(0.5);
    expect(curveShape(0.5, 1)).toBeGreaterThan(0.9);
    expect(curveShape(0.5, -1)).toBeLessThan(0.1);
    expect(Number.isNaN(evaluateAutomation(new Float64Array(0), 0))).toBe(true);
  });

  it('drives a track volume and the master volume while playing', () => {
    const tone = { typeId: 'analog', state: { osc1Wave: 3, osc1Level: 1, filter1Type: 6, ampAttack: 0.001, ampSustain: 1, ampRelease: 0.05, level: 0, drift: 0 } };
    const render = (lanes: boolean, master: boolean) =>
      renderOffline({
        seconds: 2,
        setup: (e) => {
          e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: tone, events: notesToEvents([{ tick: 0, length: 8 * PPQ, note: 69, velocity: 100 }]) } });
          // Volume: full for the first second (2 beats at 120), then down to -40 dB.
          if (lanes) e.handleMessage({ type: 'setAutomation', slot: 0, lanes: [{ target: { kind: 'strip', field: 'gainDb' }, points: new Float64Array([0, 0, 0, 2 * PPQ - 1, 0, 0, 2 * PPQ, -40, 0]) }] });
          if (master) e.handleMessage({ type: 'setAutomation', slot: MASTER_SLOT, lanes: [{ target: { kind: 'strip', field: 'gainDb' }, points: new Float64Array([0, -96, 0]) }] });
          e.queue.push(CMD.play);
        },
      });
    const peak = (x: Float32Array, from: number, to: number) => Math.max(...x.subarray(Math.round(from * 44100), Math.round(to * 44100)).map(Math.abs));
    const plain = render(false, false);
    const auto = render(true, false);
    expect(peak(auto.left, 0.3, 0.9)).toBeCloseTo(peak(plain.left, 0.3, 0.9), 2);
    expect(peak(auto.left, 1.2, 1.9)).toBeLessThan(peak(plain.left, 1.2, 1.9) * 0.02);
    expect(peak(render(false, true).left, 0.3, 1.9)).toBeLessThan(1e-4);
  });

  it('drives a plug-in parameter', () => {
    const tone = { typeId: 'analog', state: { osc1Wave: 0, osc1Level: 1, filter1Type: 2, filter1Cutoff: 18000, ampAttack: 0.001, ampSustain: 1, level: 0, drift: 0 } };
    const out = renderOffline({
      seconds: 2,
      setup: (e) => {
        e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: tone, events: notesToEvents([{ tick: 0, length: 8 * PPQ, note: 45, velocity: 100 }]) } });
        // The analog synth's level parameter falls to -60 dB in the second half.
        const index = processorSpecs('analog').findIndex((p) => p.id === 'level');
        e.handleMessage({ type: 'setAutomation', slot: 0, lanes: [{ target: { kind: 'param', target: 0, index }, points: new Float64Array([0, 0, 0, 2 * PPQ, -60, 0]) }] });
        e.queue.push(CMD.play);
      },
    });
    const peak = (from: number, to: number) => Math.max(...out.left.subarray(Math.round(from * 44100), Math.round(to * 44100)).map(Math.abs));
    expect(peak(1.5, 1.9)).toBeLessThan(peak(0.2, 0.5) * 0.05);
  });
});

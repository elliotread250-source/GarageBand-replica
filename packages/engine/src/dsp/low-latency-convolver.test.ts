import { describe, expect, it } from 'vitest';
import { LowLatencyConvolver } from './low-latency-convolver';

describe('LowLatencyConvolver', () => {
  it('matches a direct FIR sample for sample, with no latency', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
    const ir = new Float32Array(512).map((_, i) => rand() * Math.exp(-i / 120));
    const input = new Float32Array(3000).map(() => rand());
    const conv = new LowLatencyConvolver(512, 64);
    conv.setIr(ir);
    let worst = 0;
    for (let n = 0; n < input.length; n++) {
      let ref = 0;
      for (let i = 0; i < 512 && i <= n; i++) ref += ir[i]! * input[n - i]!;
      worst = Math.max(worst, Math.abs(conv.tick(input[n]!) - ref));
    }
    expect(worst).toBeLessThan(1e-5);
  });
  it('switches impulse responses while running', () => {
    const conv = new LowLatencyConvolver(512, 64);
    const a = new Float32Array(512);
    a[0] = 1;
    const b = new Float32Array(512);
    b[300] = 0.5;
    conv.setIr(a);
    for (let n = 0; n < 1000; n++) conv.tick(n === 500 ? 1 : 0);
    conv.setIr(b);
    const out: number[] = [];
    for (let n = 0; n < 1000; n++) out.push(conv.tick(n === 100 ? 1 : 0));
    expect(out[400]).toBeCloseTo(0.5, 5);
    expect(out[100]).toBeCloseTo(0, 5);
  });
});

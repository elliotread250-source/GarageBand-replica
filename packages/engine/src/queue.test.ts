import { describe, expect, it } from 'vitest';
import { CMD, CommandQueue, RECORD_SIZE } from './queue';
import { MASTER_SLOT, SharedState } from './shared-state';

describe('CommandQueue', () => {
  it('delivers commands in order', () => {
    const q = new CommandQueue(8);
    const out = new Float64Array(RECORD_SIZE);
    expect(q.pop(out)).toBe(false);
    q.push(CMD.noteOn, 3, 60, 0.8);
    q.push(CMD.noteOff, 3, 60);
    expect(q.pop(out)).toBe(true);
    expect(Array.from(out.subarray(0, 4))).toEqual([CMD.noteOn, 3, 60, 0.8]);
    expect(q.pop(out)).toBe(true);
    expect(out[0]).toBe(CMD.noteOff);
    expect(q.pop(out)).toBe(false);
  });

  it('refuses writes when full and recovers after reads', () => {
    const q = new CommandQueue(4);
    const out = new Float64Array(RECORD_SIZE);
    expect(q.push(1)).toBe(true);
    expect(q.push(2)).toBe(true);
    expect(q.push(3)).toBe(true);
    expect(q.push(4)).toBe(false);
    q.pop(out);
    expect(q.push(5)).toBe(true);
    const seen: number[] = [];
    while (q.pop(out)) seen.push(out[0]!);
    expect(seen).toEqual([2, 3, 5]);
  });

  it('shares state between two views of one buffer', () => {
    const producer = new CommandQueue(16);
    const consumer = new CommandQueue(producer.buffer);
    producer.push(CMD.setTempo, 0, 97.5);
    const out = new Float64Array(RECORD_SIZE);
    expect(consumer.pop(out)).toBe(true);
    expect(out[2]).toBe(97.5);
  });
});

describe('SharedState meters', () => {
  it('keeps the maximum until read, then clears', () => {
    const s = new SharedState();
    s.writeMeter(MASTER_SLOT, 0.2, 0.1, 0.05, 0.05);
    s.writeMeter(MASTER_SLOT, 0.9, 0.05, 0.3, 0.01);
    const out = [0, 0, 0, 0];
    s.readMeter(MASTER_SLOT, out);
    expect(out[0]).toBeCloseTo(0.9, 6);
    expect(out[1]).toBeCloseTo(0.1, 6);
    s.readMeter(MASTER_SLOT, out);
    expect(out).toEqual([0, 0, 0, 0]);
  });
});

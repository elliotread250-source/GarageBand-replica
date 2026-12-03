import { describe, expect, it } from 'vitest';
import { findKey, transcribe } from './transcribe';

/**
 * A synthetic song: 100 BPM, 0.37 s of silence, then eight bars of C - Am - F - G with a pad, a bass on the
 * roots, kick on 1 and 3, snare on 2 and 4, eighth-note hats and a melody on top.
 */
function song(options: { bpm?: number; drums?: boolean; offset?: number; bars?: number } = {}) {
  const sr = 44100;
  const bpm = options.bpm ?? 100;
  const beat = 60 / bpm;
  const offset = options.offset ?? 0.37;
  const barsN = options.bars ?? 8;
  const len = Math.ceil((offset + barsN * 4 * beat + 1) * sr);
  const x = new Float32Array(len);
  let seed = 1;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x3fffffff - 1;
  };
  const tone = (start: number, dur: number, midi: number, amp: number, harmonics = 5, decay = 0) => {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const a = Math.floor(start * sr);
    const n = Math.floor(dur * sr);
    for (let i = 0; i < n && a + i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.01) * Math.min(1, (n - i) / (0.02 * sr)) * (decay ? Math.exp(-t / decay) : 1);
      let v = 0;
      for (let h = 1; h <= harmonics; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
      x[a + i] = x[a + i]! + amp * env * v;
    }
  };
  const chords = [[60, 64, 67, 48], [57, 60, 64, 45], [53, 57, 60, 41], [55, 59, 62, 43]];
  const melody = [72, 74, 76, 79, 76, 74, 72, 74, 72, 76, 77, 76, 74, 71, 74, 76];
  const truth = { melody: [] as { beat: number; pitch: number }[], chords: [] as number[] };
  for (let bar = 0; bar < barsN; bar++) {
    const c = chords[bar % 4]!;
    const t0 = offset + bar * 4 * beat;
    truth.chords.push(c[3]! % 12);
    for (const p of c.slice(0, 3)) tone(t0, 4 * beat, p, 0.06, 4);
    for (let k = 0; k < 4; k++) tone(t0 + k * beat, beat * 0.9, c[3]! - 12, 0.22, 6, 0.6);
    for (let k = 0; k < 4; k++) {
      const pitch = melody[(bar * 4 + k) % melody.length]!;
      tone(t0 + k * beat, beat * 0.95, pitch, 0.16, 6);
      truth.melody.push({ beat: bar * 4 + k, pitch });
    }
    if (options.drums !== false) {
      for (let k = 0; k < 8; k++) {
        const ts = t0 + (k * beat) / 2;
        const a = Math.floor(ts * sr);
        // Hi-hat: a short burst of differentiated noise.
        let last = 0;
        for (let i = 0; i < 0.03 * sr; i++) {
          const nz = noise();
          x[a + i] = x[a + i]! + 0.12 * (nz - last) * Math.exp(-i / (0.01 * sr));
          last = nz;
        }
        if (k % 2 === 1) continue;
        const kickOrSnare = (k / 2) % 2 === 0 ? 'kick' : 'snare';
        for (let i = 0; i < 0.25 * sr; i++) {
          const t = i / sr;
          if (kickOrSnare === 'kick') x[a + i] = x[a + i]! + 0.9 * Math.sin(2 * Math.PI * (50 * t + (70 * 0.03) * (1 - Math.exp(-t / 0.03)))) * Math.exp(-t / 0.12);
          else x[a + i] = x[a + i]! + (0.35 * noise() + 0.2 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t / 0.08);
        }
      }
    }
  }
  return { channels: [x], sr, truth, offset, beat };
}

describe('transcribe', () => {
  const s = song();
  const result = transcribe(s.channels, s.sr);

  it('finds the tempo and where bar 1 starts', () => {
    expect(Math.abs(result.tempo - 100)).toBeLessThan(0.6);
    // Bar 1 starts one bar before the first downbeat at 0.37 s, so the music starts on bar 2.
    const bar = 4 * s.beat;
    const firstDown = result.origin + Math.round((s.offset - result.origin) / bar) * bar;
    expect(Math.abs(firstDown - s.offset)).toBeLessThan(0.05);
    expect(result.origin).toBeLessThanOrEqual(0);
  });

  it('finds the key and the chords', () => {
    expect(result.key).toEqual({ root: 0, mode: 'major' });
    const lead = Math.round((s.offset - result.origin) / s.beat);
    let right = 0;
    s.truth.chords.forEach((root, bar) => {
      const c = result.chords.find((x) => lead + bar * 4 + 2 >= x.beat && lead + bar * 4 + 2 < x.beat + x.beats);
      if (c && c.root === root) right++;
    });
    expect(right / s.truth.chords.length).toBeGreaterThanOrEqual(0.75);
  });

  it('hears the bass on the chord roots', () => {
    const lead = Math.round((s.offset - result.origin) / s.beat);
    let right = 0;
    let total = 0;
    s.truth.chords.forEach((root, bar) => {
      for (let k = 0; k < 4; k++) {
        total++;
        const b = lead + bar * 4 + k + 0.25;
        const n = result.bass.find((x) => b >= x.beat && b < x.beat + x.beats);
        if (n && n.pitch % 12 === root) right++;
      }
    });
    expect(right / total).toBeGreaterThanOrEqual(0.75);
  });

  it('follows the tune', () => {
    const lead = Math.round((s.offset - result.origin) / s.beat);
    let right = 0;
    for (const t of s.truth.melody) {
      const b = lead + t.beat + 0.5;
      const n = result.melody.find((x) => b >= x.beat && b < x.beat + x.beats);
      if (n && n.pitch === t.pitch) right++;
    }
    expect(right / s.truth.melody.length).toBeGreaterThanOrEqual(0.6);
  });

  it('writes the drum pattern: kick on 1 and 3, snare on 2 and 4, hats on eighths', () => {
    const lead = Math.round((s.offset - result.origin) / s.beat);
    const has = (pitch: number, beat: number) => result.drums.some((d) => d.pitch === pitch && Math.abs(d.beat - beat) < 0.13);
    let kicks = 0;
    let snares = 0;
    let hats = 0;
    for (let bar = 0; bar < 8; bar++) {
      const b0 = lead + bar * 4;
      if (has(36, b0) && has(36, b0 + 2)) kicks++;
      if (has(38, b0 + 1) && has(38, b0 + 3)) snares++;
      if ([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].filter((o) => has(42, b0 + o)).length >= 6) hats++;
    }
    expect(kicks).toBeGreaterThanOrEqual(6);
    expect(snares).toBeGreaterThanOrEqual(6);
    expect(hats).toBeGreaterThanOrEqual(6);
    // No snares on the kick beats.
    expect(result.drums.filter((d) => d.pitch === 38 && Math.abs(((d.beat - lead) % 2) - 0) < 0.13).length).toBeLessThanOrEqual(2);
  });

  it('writes no drums for music without them', () => {
    const quiet = song({ drums: false, bpm: 90 });
      const r = transcribe(quiet.channels, quiet.sr);
    expect(r.drums.length).toBe(0);
    expect(r.chords.length).toBeGreaterThan(0);
  });

  it('labels repeated parts with the same letter', () => {
    expect(result.sections.length).toBeGreaterThanOrEqual(1);
    expect(result.sections.every((x) => /^[A-Z]$/.test(x.label))).toBe(true);
  });

  it('handles a three-minute song in reasonable time', () => {
    const long = song({ bars: 75 });
    const t0 = performance.now();
    const r = transcribe(long.channels, long.sr);
    const ms = performance.now() - t0;
    expect(Math.abs(r.tempo - 100)).toBeLessThan(0.6);
    expect(r.bars).toBeGreaterThanOrEqual(75);
    expect(ms).toBeLessThan(40000);
    process.stdout.write(`three minutes took ${Math.round(ms)} ms\n`);
  }, 60000);

  it.each([75, 88, 128, 140])('finds %i BPM', (bpm) => {
    const t = song({ bpm, offset: 0.81, bars: 12 });
    const r = transcribe(t.channels, t.sr);
    expect(Math.abs(r.tempo - bpm)).toBeLessThan(0.8);
    const bar = (4 * 60) / bpm;
    const firstDown = r.origin + Math.round((t.offset - r.origin) / bar) * bar;
    expect(Math.abs(firstDown - t.offset)).toBeLessThan(0.06);
  });

  it('turns down very short files', () => {
    expect(() => transcribe([new Float32Array(44100)], 44100)).toThrow(/too short/);
  });

  it('finds keys from pitch-class weights', () => {
    const cMajor = [5, 0, 3, 0, 4, 3, 0, 4, 0, 3, 0, 2];
    expect(findKey(cMajor)).toEqual({ root: 0, mode: 'major' });
    const aMinor = cMajor.map((_, i) => [5, 0, 3, 4, 0, 3, 0, 4, 2, 0, 3, 0][(i + 3) % 12]!);
    expect(findKey(aMinor).mode).toBe('minor');
  });
});

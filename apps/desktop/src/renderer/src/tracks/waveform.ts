import { type AudioRegion, visibleLength } from '@gbr/model';
import { type ClipData, TempoMap } from '@gbr/engine';
import type { Project } from '@gbr/model';

/** Samples per peak bucket. */
export const PEAK_BLOCK = 256;
const peakCache = new WeakMap<ClipData, Float32Array>();

/** Max absolute level per 256-sample block across channels; built once per clip. */
export function clipPeaks(clip: ClipData): Float32Array {
  let peaks = peakCache.get(clip);
  if (peaks) return peaks;
  const len = clip.channels[0]?.length ?? 0;
  peaks = new Float32Array(Math.ceil(len / PEAK_BLOCK));
  for (const ch of clip.channels) {
    for (let b = 0; b < peaks.length; b++) {
      let m = peaks[b]!;
      const end = Math.min(len, (b + 1) * PEAK_BLOCK);
      for (let i = b * PEAK_BLOCK; i < end; i++) {
        const a = Math.abs(ch[i]!);
        if (a > m) m = a;
      }
      peaks[b] = m;
    }
  }
  peakCache.set(clip, peaks);
  return peaks;
}

let tempoFor: Project['tempo'] | null = null;
const tempoMap = new TempoMap();
/** A tempo map for the document, rebuilt only when its tempo points change. */
export function docTempoMap(doc: Project): TempoMap {
  if (tempoFor !== doc.tempo) {
    tempoMap.set(doc.tempo.map((p) => ({ tick: p.tick, bpm: p.bpm, ramp: p.ramp })));
    tempoFor = doc.tempo;
  }
  return tempoMap;
}

/**
 * Draws an audio region's waveform between `top` and `bottom`, one vertical line per
 * pixel, mapped through the tempo map exactly as the engine plays it.
 */
export function drawWaveform(
  ctx: CanvasRenderingContext2D,
  r: AudioRegion,
  clip: ClipData,
  tempo: TempoMap,
  x: number,
  w: number,
  top: number,
  bottom: number,
  clipLeft: number,
  clipRight: number,
  color: string,
): void {
  const peaks = clipPeaks(clip);
  const visible = visibleLength(r);
  const ppt = w / visible;
  const mid = (top + bottom) / 2;
  const half = (bottom - top) / 2;
  const gain = 10 ** (r.gainDb / 20);
  const sr = clip.sampleRate;
  ctx.fillStyle = color;
  const x0 = Math.max(Math.floor(x), Math.floor(clipLeft));
  const x1 = Math.min(Math.ceil(x + w), Math.ceil(clipRight));
  for (let px = x0; px < x1; px++) {
    const t0 = r.start + (px - x) / ppt;
    const t1 = r.start + (px + 1 - x) / ppt;
    const rel0 = t0 - r.start;
    const pass = Math.floor(rel0 / r.length);
    const passStart = r.start + pass * r.length;
    const origin = tempo.ticksToSeconds(passStart - r.offset);
    let s0 = (tempo.ticksToSeconds(t0) - origin) * sr;
    let s1 = (tempo.ticksToSeconds(Math.min(t1, passStart + r.length)) - origin) * sr;
    if (r.reverse) {
      const a = (tempo.ticksToSeconds(passStart) - origin) * sr;
      const b = (tempo.ticksToSeconds(passStart + r.length) - origin) * sr;
      [s0, s1] = [a + b - s1, a + b - s0];
    }
    const b0 = Math.max(0, Math.floor(s0 / PEAK_BLOCK));
    const b1 = Math.min(peaks.length, Math.max(b0 + 1, Math.ceil(s1 / PEAK_BLOCK)));
    let m = 0;
    for (let b = b0; b < b1; b++) if (peaks[b]! > m) m = peaks[b]!;
    const amp = Math.min(1, m * gain) * half;
    if (amp > 0.25) ctx.fillRect(px, mid - amp, 1, amp * 2);
  }
}

import { detectOnsets } from '@gbr/engine';
import type { AudioRegion } from '@gbr/model';
import type { TempoMap } from '@gbr/engine';
import { clipData } from '../audio/clips';

/**
 * The content-tick <-> source-seconds map a region's flex markers define (the same
 * one the stretch engine renders): anchors at the start, at each marker and at the
 * file's natural end, linear in between.
 */
export function flexMap(r: AudioRegion, tempo: TempoMap, duration: number) {
  const origin = r.start - r.offset;
  const t0 = tempo.ticksToSeconds(origin);
  const natural = (c: number) => tempo.ticksToSeconds(origin + c) - t0;
  const naturalInv = (s: number) => tempo.secondsToTicks(t0 + s) - origin;
  const anchors = [{ c: 0, s: 0 }, ...(r.flex ?? []).map((m) => ({ c: m.dst, s: m.src })), { c: naturalInv(duration), s: duration }].sort((a, b) => a.c - b.c);
  const srcAt = (c: number): number => {
    for (let i = 1; i < anchors.length; i++) {
      const b = anchors[i]!;
      if (c <= b.c) {
        const a = anchors[i - 1]!;
        return b.c === a.c ? a.s : a.s + ((c - a.c) / (b.c - a.c)) * (b.s - a.s);
      }
    }
    return natural(c);
  };
  const tickAt = (s: number): number => {
    const bySource = [...anchors].sort((a, b) => a.s - b.s);
    for (let i = 1; i < bySource.length; i++) {
      const b = bySource[i]!;
      if (s <= b.s) {
        const a = bySource[i - 1]!;
        return b.s === a.s ? a.c : a.c + ((s - a.s) / (b.s - a.s)) * (b.c - a.c);
      }
    }
    return naturalInv(s);
  };
  return { origin, srcAt, tickAt };
}

const transientCache = new Map<string, number[]>();

/** Transients of an audio file, in seconds (computed once per file). */
export function transientsOf(fileId: string): number[] {
  const cached = transientCache.get(fileId);
  if (cached) return cached;
  const clip = clipData(fileId);
  if (!clip) return [];
  const ch = clip.channels;
  const n = ch[0]!.length;
  const mono = new Float32Array(n);
  for (const c of ch) for (let i = 0; i < n; i++) mono[i] = mono[i]! + c[i]! / ch.length;
  const found = detectOnsets(mono, clip.sampleRate).map((o) => o / clip.sampleRate);
  transientCache.set(fileId, found);
  return found;
}

import { type AudioSegment, BLOCK_SIZE } from '@gbr/shared';
import type { TempoMap } from './tempo-map';

/** Decoded audio shared with the audio thread (Float32Arrays, usually on SharedArrayBuffers). */
export interface ClipData {
  id: string;
  sampleRate: number;
  /** One (mono) or two (stereo) channels of equal length. */
  channels: Float32Array[];
}

const FADE_SECONDS = 0.005;

/**
 * Plays a track's audio segments. Stateless with respect to the transport: each
 * output sample is mapped to a clip position from the segment's origin, so locate,
 * cycle wraps and count-ins need no bookkeeping. Allocation-free while rendering.
 */
export class AudioPlayer {
  segments: AudioSegment[] = [];
  private clips: (ClipData | null)[] = [];
  private startS = new Float64Array(0);
  private endS = new Float64Array(0);
  private originS = new Float64Array(0);
  private fadeLen = 1;
  readonly srcL = new Float32Array(BLOCK_SIZE);
  readonly srcR = new Float32Array(BLOCK_SIZE);
  /** True when the current block received any audio. */
  wrote = false;
  private engineRate = 44100;

  set(segments: AudioSegment[], lookup: (id: string) => ClipData | undefined, tempo: TempoMap, sampleRate: number): void {
    this.segments = segments.slice().sort((a, b) => a.start - b.start);
    this.resolve(lookup);
    this.retime(tempo, sampleRate);
  }

  /** Re-binds clip ids to loaded clips (after a clip loads or unloads). */
  resolve(lookup: (id: string) => ClipData | undefined): void {
    this.clips = this.segments.map((s) => lookup(s.clip) ?? null);
  }

  /** Converts segment ticks to samples; call after the tempo map changes. */
  retime(tempo: TempoMap, sampleRate: number): void {
    const n = this.segments.length;
    this.engineRate = sampleRate;
    this.fadeLen = Math.max(1, Math.round(FADE_SECONDS * sampleRate));
    this.startS = new Float64Array(n);
    this.endS = new Float64Array(n);
    this.originS = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const s = this.segments[i]!;
      this.startS[i] = Math.round(tempo.ticksToSeconds(s.start) * sampleRate);
      this.endS[i] = Math.round(tempo.ticksToSeconds(s.end) * sampleRate);
      this.originS[i] = Math.round(tempo.ticksToSeconds(s.origin) * sampleRate);
    }
  }

  /** Clears the source buffers at the start of a block. */
  begin(frames: number): void {
    if (!this.wrote) return;
    this.srcL.fill(0, 0, frames);
    this.srcR.fill(0, 0, frames);
    this.wrote = false;
  }

  /**
   * Adds the audio for project samples [from, from + n) into the source buffers at
   * `offset`. With `fadeOut` the span is faded to silence (used for the block after Stop).
   */
  render(from: number, n: number, offset: number, fadeOut = false): void {
    const count = this.segments.length;
    if (count === 0 || n <= 0) return;
    const to = from + n;
    const startS = this.startS;
    const endS = this.endS;
    // Regions on a track never overlap, so ends are sorted too: binary search the first segment ending after `from`.
    let lo = 0;
    let hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (endS[mid]! <= from) lo = mid + 1;
      else hi = mid;
    }
    const fadeLen = this.fadeLen;
    for (let k = lo; k < count && startS[k]! < to; k++) {
      const clip = this.clips[k];
      if (!clip) continue;
      const seg = this.segments[k]!;
      const s0 = Math.max(from, startS[k]!);
      const s1 = Math.min(to, endS[k]!);
      if (s1 <= s0) continue;
      const ratio = clip.sampleRate / this.engineRate;
      const origin = this.originS[k]!;
      const left = clip.channels[0]!;
      const right = clip.channels[1] ?? left;
      const len = left.length;
      // Reverse plays the visible span [a, b) of the clip backwards.
      const a = (startS[k]! - origin) * ratio;
      const b = (endS[k]! - origin) * ratio;
      const fadeIn = seg.fadeIn;
      const fadeOutEdge = seg.fadeOut;
      const gain = seg.gain;
      const outL = this.srcL;
      const outR = this.srcR;
      for (let p = s0; p < s1; p++) {
        let pos = (p - origin) * ratio;
        if (seg.reverse) pos = a + b - pos - ratio;
        let g = gain;
        if (fadeIn) {
          const d = p - startS[k]!;
          if (d < fadeLen) g *= d / fadeLen;
        }
        if (fadeOutEdge) {
          const d = endS[k]! - 1 - p;
          if (d < fadeLen) g *= d / fadeLen;
        }
        if (fadeOut) g *= 1 - (p - from) / n;
        if (g === 0 || pos < 0 || pos > len - 1) continue;
        const o = offset + p - from;
        const i = pos | 0;
        const frac = pos - i;
        let sl: number;
        let sr: number;
        if (frac === 0) {
          sl = left[i]!;
          sr = right[i]!;
        } else {
          sl = hermite(left, i, frac, len);
          sr = right === left ? sl : hermite(right, i, frac, len);
        }
        outL[o] = outL[o]! + sl * g;
        outR[o] = outR[o]! + sr * g;
      }
      this.wrote = true;
    }
  }
}

/** 4-point Hermite interpolation, clamped at the clip edges. */
function hermite(x: Float32Array, i: number, t: number, len: number): number {
  const xm1 = x[i > 0 ? i - 1 : 0]!;
  const x0 = x[i]!;
  const x1 = x[i + 1 < len ? i + 1 : len - 1]!;
  const x2 = x[i + 2 < len ? i + 2 : len - 1]!;
  const c1 = 0.5 * (x1 - xm1);
  const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
  const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
  return ((c3 * t + c2) * t + c1) * t + x0;
}

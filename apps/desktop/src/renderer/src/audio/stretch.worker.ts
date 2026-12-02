/// <reference lib="webworker" />
import { type VariantRequest, detectOnsets, renderVariant } from '@gbr/engine';
import { type Quantize, quantizeTick } from '@gbr/model';

export interface StretchJob {
  id: string;
  clipId: string;
  channels: Float32Array[];
  request: Omit<VariantRequest, 'channels' | 'quantize'> & { quantize: Quantize | null };
}

export type StretchReply = { id: string; channels: Float32Array[] } | { id: string; error: string };

// Transients per source clip, computed once.
const onsetCache = new Map<string, number[]>();

self.onmessage = (event: MessageEvent<StretchJob>) => {
  const job = event.data;
  try {
    const { quantize, ...rest } = job.request;
    const origin = rest.origin;
    let onsets = onsetCache.get(job.clipId);
    if (!onsets) {
      const n = job.channels[0]!.length;
      const mono = new Float32Array(n);
      for (const ch of job.channels) for (let i = 0; i < n; i++) mono[i] = mono[i]! + ch[i]! / job.channels.length;
      onsets = detectOnsets(mono, rest.sampleRate);
      onsetCache.set(job.clipId, onsets);
    }
    const channels = renderVariant(
      { ...rest, channels: job.channels, quantize: quantize && quantize.grid !== 'off' ? (c: number) => quantizeTick(origin + c, quantize) - origin : null },
      onsets,
    );
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id: job.id, channels } satisfies StretchReply, channels.map((c) => c.buffer as ArrayBuffer));
  } catch (err) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id: job.id, error: err instanceof Error ? err.message : String(err) } satisfies StretchReply);
  }
};

/// <reference lib="webworker" />
import { Mp3Encoder } from '@breezystack/lamejs';
import { type AudioMetadata, CMD, Engine, type EngineMessage, MASTER_SLOT, RenderCancelled, STRIP, type SoundFontMeta, encodeAiff, encodeWav, encodeFlac, normalizeInPlace, renderLoop, renderSong } from '@gbr/engine';
import type { ExportFormat } from '@gbr/shared';
import { encodeM4a, encodeOggOpus } from './webcodecs';
import { id3Tag } from './id3';

export interface ExportRequest {
  type: 'render';
  messages: EngineMessage[];
  soundFont: { meta: SoundFontMeta; data: Int16Array } | null;
  masterGain: number;
  masterPan: number;
  startTick: number;
  endTick: number;
  format: ExportFormat;
  bitDepth: 16 | 24;
  kbps: number;
  normalize: boolean;
  metadata: AudioMetadata;
  /** Int32 flag in shared memory: set to 1 to cancel (the render loop never yields to messages). */
  cancel: Int32Array;
  /** Render a seamless loop of this many ticks instead of a song (the messages carry two passes). */
  loopTicks?: number;
  /** False to stop exactly at the end tick (ringtones), instead of letting tails ring out. */
  tail?: boolean;
}

export type ExportReply =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; bytes: Uint8Array; seconds: number; peakDb: number }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

const post = (msg: ExportReply, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

function encodeMp3(left: Float32Array, right: Float32Array, kbps: number, meta: AudioMetadata, cancel: Int32Array): Uint8Array {
  const encoder = new Mp3Encoder(2, 44100, kbps);
  const chunk = 1152 * 8;
  const l16 = new Int16Array(chunk);
  const r16 = new Int16Array(chunk);
  const parts: Uint8Array[] = [id3Tag(meta)];
  for (let i = 0; i < left.length; i += chunk) {
    if (Atomics.load(cancel, 0)) throw new RenderCancelled();
    const n = Math.min(chunk, left.length - i);
    for (let k = 0; k < n; k++) {
      l16[k] = Math.max(-32768, Math.min(32767, Math.round(left[i + k]! * 32767)));
      r16[k] = Math.max(-32768, Math.min(32767, Math.round(right[i + k]! * 32767)));
    }
    const out = encoder.encodeBuffer(l16.subarray(0, n), r16.subarray(0, n));
    if (out.length) parts.push(new Uint8Array(out));
    if ((i / chunk) % 16 === 0) post({ type: 'progress', fraction: 0.8 + 0.2 * (i / left.length) });
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  const total = parts.reduce((a, p) => a + p.length, 0);
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.length;
  }
  return bytes;
}

self.onmessage = async (event: MessageEvent<ExportRequest>) => {
  const req = event.data;
  if (req.type !== 'render') return;
  try {
    const engine = new Engine({ sampleRate: 44100 });
    if (req.soundFont) engine.handleMessage({ type: 'loadSoundFont', id: 'gm', meta: req.soundFont.meta, data: req.soundFont.data });
    for (const m of req.messages) engine.handleMessage(m);
    engine.queue.push(CMD.setStrip, MASTER_SLOT, STRIP.gain, req.masterGain);
    engine.queue.push(CMD.setStrip, MASTER_SLOT, STRIP.pan, req.masterPan);
    const scale = req.format === 'mp3' ? 0.8 : 1;
    const out = req.loopTicks ? renderLoop(engine, req.loopTicks) : renderSong(engine, {
      startTick: req.startTick,
      endTick: req.endTick,
      includeTail: req.tail !== false,
      onProgress: (f) => post({ type: 'progress', fraction: f * scale }),
      isCancelled: () => Atomics.load(req.cancel, 0) === 1,
    });
    if (req.normalize) normalizeInPlace(out.left, out.right);
    let peak = 0;
    for (let i = 0; i < out.left.length; i++) peak = Math.max(peak, Math.abs(out.left[i]!), Math.abs(out.right[i]!));
    let bytes: Uint8Array;
    if (req.format === 'mp3') bytes = encodeMp3(out.left, out.right, req.kbps, req.metadata, req.cancel);
    else if (req.format === 'aiff') bytes = encodeAiff([out.left, out.right], 44100, { bitDepth: req.bitDepth, dither: req.bitDepth === 16, metadata: req.metadata });
    else if (req.format === 'flac') bytes = encodeFlac([out.left, out.right], 44100, { bitDepth: req.bitDepth, metadata: req.metadata });
    else if (req.format === 'ogg') bytes = await encodeOggOpus(out.left, out.right, req.kbps, req.metadata);
    else if (req.format === 'm4a' || req.format === 'm4r') bytes = await encodeM4a(out.left, out.right, req.kbps, req.metadata);
    else bytes = encodeWav([out.left, out.right], 44100, { bitDepth: req.bitDepth, dither: req.bitDepth === 16, metadata: req.metadata });
    post({ type: 'done', bytes, seconds: out.left.length / 44100, peakDb: peak > 0 ? 20 * Math.log10(peak) : -180 }, [bytes.buffer]);
  } catch (err) {
    if (err instanceof RenderCancelled) post({ type: 'cancelled' });
    else post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

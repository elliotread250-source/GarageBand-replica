/// <reference lib="webworker" />
import { type Transcription, transcribe } from '@gbr/engine';

export interface TranscribeJob {
  channels: Float32Array[];
  sampleRate: number;
}
export type TranscribeReply =
  | { type: 'progress'; stage: string; fraction: number }
  | { type: 'done'; result: Transcription }
  | { type: 'error'; message: string };

const post = (m: TranscribeReply) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = (event: MessageEvent<TranscribeJob>) => {
  try {
    const result = transcribe(event.data.channels, event.data.sampleRate, (stage, fraction) => post({ type: 'progress', stage, fraction }));
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

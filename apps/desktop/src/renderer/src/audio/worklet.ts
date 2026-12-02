import { CaptureRing, CommandQueue, Engine, type EngineMessage, SharedState } from '@gbr/engine';

interface Options {
  queueBuffer: SharedArrayBuffer;
  sharedBuffer: SharedArrayBuffer;
  captureBuffer: SharedArrayBuffer;
}

/**
 * Real-time host: one AudioWorkletProcessor that owns the whole mixer.
 * Web Audio is used only as the device I/O layer.
 */
class GbrEngineProcessor extends AudioWorkletProcessor {
  private readonly engine: Engine;
  private failed = false;

  constructor(options: { processorOptions?: unknown }) {
    super();
    const { queueBuffer, sharedBuffer, captureBuffer } = options.processorOptions as Options;
    const perf = (globalThis as { performance?: { now(): number } }).performance;
    this.engine = new Engine({
      sampleRate,
      queue: new CommandQueue(queueBuffer),
      shared: new SharedState(sharedBuffer),
      capture: new CaptureRing(captureBuffer),
      realtime: true,
      now: perf ? () => perf.now() : () => Date.now(),
    });
    this.port.onmessage = (event: MessageEvent<EngineMessage>) => {
      try {
        this.engine.handleMessage(event.data);
      } catch (err) {
        this.port.postMessage({ type: 'error', message: String(err) });
      }
    };
    this.port.postMessage({ type: 'ready' });
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const left = out?.[0];
    if (!left) return true;
    const right = out[1] ?? left;
    if (this.failed) return true; // output stays silent until the host restarts the engine
    try {
      this.engine.process(left, right, 0, left.length, inputs[0] ?? null);
    } catch (err) {
      // An exception on the audio thread: mute, tell the UI, and wait to be replaced.
      this.failed = true;
      left.fill(0);
      right.fill(0);
      this.port.postMessage({ type: 'error', message: String(err) });
    }
    return true;
  }
}

registerProcessor('gbr-engine', GbrEngineProcessor);

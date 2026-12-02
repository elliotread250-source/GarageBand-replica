import { CMD, CaptureRing, CommandQueue, type EngineMessage, MASTER_SLOT, METRO, STRIP, SharedState, TARGET, TRANSPORT } from '@gbr/engine';
import { SAMPLE_RATE, type Settings } from '@gbr/shared';
import workletUrl from './worklet?worker&url';

export type EngineStatus = 'stopped' | 'starting' | 'running' | 'failed';

export interface LatencyInfo {
  baseMs: number;
  outputMs: number;
  totalMs: number;
  sampleRate: number;
}

type Listener = (status: EngineStatus, detail?: string) => void;

const LATENCY_HINT: Record<Settings['audio']['latencyMode'], AudioContextLatencyCategory | number> = {
  lowest: 'interactive',
  balanced: 0.02,
  safe: 'playback',
};

/**
 * The UI's handle on the audio engine. Real-time changes (notes, parameters,
 * transport) go through the lock-free command queue; structural changes are
 * posted as messages; levels and position are read from shared memory.
 */
export class AudioEngineClient {
  readonly queue = new CommandQueue(4096);
  readonly shared = new SharedState();
  /** Recorded input from the audio thread (about 47 s of stereo at 44.1 kHz). */
  readonly capture = new CaptureRing(undefined, 1 << 22);
  private context: AudioContext | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputStream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private status: EngineStatus = 'stopped';
  private listeners = new Set<Listener>();
  /** Messages posted since the engine was created, replayed if it has to be rebuilt. */
  private pendingBeforeReady: EngineMessage[] = [];
  private restoreState: (() => void) | null = null;
  private sinkId = 'default';

  getStatus(): EngineStatus {
    return this.status;
  }

  onStatus(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called after a restart so the owner can re-send the whole project state. */
  setRestoreHandler(fn: () => void): void {
    this.restoreState = fn;
  }

  private setStatus(status: EngineStatus, detail?: string): void {
    this.status = status;
    for (const l of this.listeners) l(status, detail);
  }

  async start(audio: Settings['audio']): Promise<void> {
    if (this.status === 'starting' || this.status === 'running') return;
    this.setStatus('starting');
    try {
      const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: LATENCY_HINT[audio.latencyMode] });
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, 'gbr-engine', {
        // One input carrying the interface's channels unmixed (Input 1, Input 2, ...).
        numberOfInputs: 1,
        channelCount: 8,
        channelCountMode: 'explicit',
        channelInterpretation: 'discrete',
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { queueBuffer: this.queue.buffer, sharedBuffer: this.shared.buffer, captureBuffer: this.capture.buffer },
      });
      node.port.onmessage = (event: MessageEvent<{ type: string; message?: string }>) => {
        if (event.data.type === 'error') void this.recover(event.data.message ?? 'Unknown audio error');
      };
      node.onprocessorerror = () => void this.recover('The audio processor stopped unexpectedly');
      node.connect(context.destination);
      this.context = context;
      this.node = node;
      await this.setOutputDevice(audio.outputDeviceId).catch(() => undefined);
      if (context.state !== 'running') await context.resume();
      for (const msg of this.pendingBeforeReady) node.port.postMessage(msg);
      this.pendingBeforeReady = [];
      if (this.inputStream) this.connectInput(this.inputStream);
      this.setStatus('running');
    } catch (err) {
      this.setStatus('failed', err instanceof Error ? err.message : String(err));
    }
  }

  /** Connects (or, with null, disconnects) the audio interface input. Survives engine rebuilds. */
  connectInput(stream: MediaStream | null): void {
    this.inputSource?.disconnect();
    this.inputSource = null;
    this.inputStream = stream;
    if (!stream || !this.context || !this.node) return;
    this.inputSource = this.context.createMediaStreamSource(stream);
    this.inputSource.connect(this.node);
  }

  private outputAnalyser: AnalyserNode | null = null;
  /** An analyser on the engine output (the EQ view's spectrum), created on first use. */
  outputAnalyser_(): AnalyserNode | null {
    if (!this.context || !this.node) return null;
    if (!this.outputAnalyser) {
      this.outputAnalyser = this.context.createAnalyser();
      this.outputAnalyser.fftSize = 4096;
      this.outputAnalyser.smoothingTimeConstant = 0.75;
      this.node.connect(this.outputAnalyser);
    }
    return this.outputAnalyser;
  }

  /** An analyser on the interface input (for the tuner), or null when no input is connected. */
  tapInput(fftSize = 4096): AnalyserNode | null {
    if (!this.context || !this.inputSource) return null;
    const analyser = this.context.createAnalyser();
    analyser.fftSize = fftSize;
    analyser.smoothingTimeConstant = 0;
    this.inputSource.connect(analyser);
    return analyser;
  }

  /** Input latency reported by the device, in milliseconds (0 when unknown). */
  getInputLatencyMs(): number {
    const track = this.inputStream?.getAudioTracks()[0];
    const latency = (track?.getSettings() as MediaTrackSettings & { latency?: number } | undefined)?.latency;
    return typeof latency === 'number' && latency > 0 ? latency * 1000 : 0;
  }

  getContext(): AudioContext | null {
    return this.context;
  }

  async shutdown(): Promise<void> {
    this.outputAnalyser?.disconnect();
    this.outputAnalyser = null;
    this.inputSource?.disconnect();
    this.inputSource = null;
    this.node?.disconnect();
    this.node = null;
    await this.context?.close().catch(() => undefined);
    this.context = null;
    this.setStatus('stopped');
  }

  /** Audio-thread failure: rebuild the engine and restore the project state. */
  private async recover(message: string): Promise<void> {
    if (this.status !== 'running') return;
    const audio = this.lastAudioSettings;
    await this.shutdown();
    this.setStatus('failed', message);
    if (audio) {
      await this.start(audio);
      this.restoreState?.();
    }
  }

  private lastAudioSettings: Settings['audio'] | null = null;
  rememberSettings(audio: Settings['audio']): void {
    this.lastAudioSettings = audio;
  }

  post(msg: EngineMessage): void {
    if (this.node) this.node.port.postMessage(msg);
    else this.pendingBeforeReady.push(msg);
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    this.sinkId = deviceId;
    const ctx = this.context as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!ctx?.setSinkId) return;
    await ctx.setSinkId(deviceId === 'default' ? '' : deviceId);
  }

  getOutputDevice(): string {
    return this.sinkId;
  }

  getLatency(): LatencyInfo | null {
    const ctx = this.context;
    if (!ctx) return null;
    const baseMs = (ctx.baseLatency ?? 0) * 1000;
    const outputMs = ((ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) * 1000;
    return { baseMs, outputMs, totalMs: baseMs + outputMs, sampleRate: ctx.sampleRate };
  }

  // ---- live MIDI (slot -1 = every track with live input on) ----
  noteOn(note: number, velocity: number, slot = -1): void {
    this.queue.push(CMD.noteOn, slot, note, velocity);
  }
  noteOff(note: number, slot = -1): void {
    this.queue.push(CMD.noteOff, slot, note);
  }
  controlChange(controller: number, value: number, slot = -1): void {
    this.queue.push(CMD.controlChange, slot, controller, value);
  }
  pitchBend(value: number, slot = -1): void {
    this.queue.push(CMD.pitchBend, slot, value);
  }
  aftertouch(value: number, slot = -1): void {
    this.queue.push(CMD.aftertouch, slot, value);
  }
  allNotesOff(slot = -1): void {
    this.queue.push(CMD.allNotesOff, slot);
  }

  // ---- parameters ----
  setInstrumentParam(slot: number, index: number, value: number): void {
    this.queue.push(CMD.setParam, slot, TARGET.instrument, index, value);
  }
  setEffectParam(slot: number, effectIndex: number, index: number, value: number): void {
    this.queue.push(CMD.setParam, slot, TARGET.effect + effectIndex, index, value);
  }
  setStrip(slot: number, field: keyof typeof STRIP, value: number): void {
    this.queue.push(CMD.setStrip, slot, STRIP[field], value);
  }
  setMasterGain(gain: number): void {
    this.queue.push(CMD.setStrip, MASTER_SLOT, STRIP.gain, gain);
  }
  setOutputGain(gain: number): void {
    this.queue.push(CMD.setOutputGain, 0, gain);
  }

  // ---- transport ----
  play(record = false): void {
    this.queue.push(CMD.play, 0, record ? 1 : 0);
  }
  playWithCountIn(bars: number, record: boolean): void {
    this.queue.push(CMD.playWithCountIn, 0, bars, record ? 1 : 0);
  }
  setRecording(on: boolean): void {
    this.queue.push(CMD.setRecording, 0, on ? 1 : 0);
  }
  stopTransport(): void {
    this.queue.push(CMD.stop);
  }
  locate(tick: number): void {
    this.queue.push(CMD.locate, 0, Math.max(0, tick));
  }
  setTempo(bpm: number): void {
    this.queue.push(CMD.setTempo, 0, bpm);
  }
  setCycle(on: boolean, startTick: number, endTick: number): void {
    this.queue.push(CMD.setCycle, 0, on ? 1 : 0, startTick, endTick);
  }
  setMetronome(enabled: boolean, m: Settings['metronome']): void {
    const flags = (enabled ? METRO.enabled : 0) | (m.whilePlaying ? METRO.whilePlaying : 0) | (m.whileRecording ? METRO.whileRecording : 0) | (m.accentBar ? METRO.accentBar : 0);
    const sound = ['classic', 'woodblock', 'cowbell', 'beep'].indexOf(m.sound);
    this.queue.push(CMD.setMetronome, 0, flags, m.volume, Math.max(0, sound));
  }

  // ---- state published by the engine ----
  transport(field: keyof typeof TRANSPORT): number {
    return this.shared.transport[TRANSPORT[field]] ?? 0;
  }
  clearClip(): void {
    this.shared.transport[TRANSPORT.clipped] = 0;
  }
}

export const audio = new AudioEngineClient();

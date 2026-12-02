import { type AudioSegment, BLOCK_SIZE, MAX_TRACKS, PPQ } from '@gbr/shared';
import { Echo } from './effects/echo';
import { Reverb } from './effects/reverb';
import { SafetyLimiter } from './effects/safety-limiter';
import { Metronome } from './metronome';
import { type ClipData, AudioPlayer } from './audio-player';
import { Arpeggiator } from './arp';
import { type AutomationLaneConfig, evaluateAutomation } from './automation';
import { DelayLine } from './dsp/delay-line';
import type { CaptureRing } from './capture';
import { type InputConfig, InputStage } from './input';
import { CMD, CommandQueue, METRO, RECORD_SIZE, STRIP, TARGET } from './queue';
import { createEffect, createInstrument } from './registry';
import { CALIBRATION_SLOT, MASTER_SLOT, SharedState, TRANSPORT } from './shared-state';
import { EV, type EffectSlot, TrackStrip } from './strip';
import { TempoMap, type TempoPoint } from './tempo-map';
import { registerSoundFont } from './soundfont/bank';
import type { SoundFontMeta } from './soundfont/sf2';
import { type ParamValues, type ProcessContext, type Processor, setState } from './types';

const MAX_CLICKS = 16;

export interface ProcessorConfig {
  typeId: string;
  state?: ParamValues;
  bypass?: boolean;
}

export interface TrackConfig {
  instrument?: ProcessorConfig | null;
  effects?: ProcessorConfig[];
  gain?: number;
  pan?: number;
  mute?: boolean;
  solo?: boolean;
  echoSend?: number;
  reverbSend?: number;
  liveInput?: boolean;
  /** Sorted [tick, kind, d1, d2] quadruples (see EV in strip.ts). */
  events?: Int32Array;
  /** Audio regions as timeline segments. */
  audio?: AudioSegment[];
  /** Live audio input, or null for none. */
  input?: InputConfig | null;
  /** Arpeggiator settings (E14), or null for none. */
  arp?: ProcessorConfig | null;
  /** A second instrument layered with the first, or null. */
  layer?: ProcessorConfig | null;
}

export interface PreviewConfig {
  instrument: ProcessorConfig | null;
  effects?: ProcessorConfig[];
  arp?: ProcessorConfig | null;
  layer?: ProcessorConfig | null;
  /** Sorted [tick, kind, d1, d2] events from tick 0 of the loop. */
  events: Int32Array;
  lengthTicks: number;
  gain?: number;
  echoSend?: number;
  reverbSend?: number;
  /** Start in step with the song when it is playing (the loop's bar lines meet the song's). */
  sync?: boolean;
}

/** Structural changes. These allocate, so they are applied between blocks, never inside the render loop. */
export type EngineMessage =
  | { type: 'setTrack'; slot: number; config: TrackConfig | null }
  | { type: 'setInstrument'; slot: number; instrument: ProcessorConfig | null }
  | { type: 'setEffects'; slot: number; effects: ProcessorConfig[] }
  | { type: 'setEvents'; slot: number; events: Int32Array }
  | { type: 'setArp'; slot: number; arp: ProcessorConfig | null }
  | { type: 'setLayer'; slot: number; layer: ProcessorConfig | null }
  /** Automation lanes for a track (or the master with MASTER_SLOT); an empty list turns automation off. */
  | { type: 'setAutomation'; slot: number; lanes: AutomationLaneConfig[] }
  /** Loop Browser preview: a strip of its own that loops `lengthTicks`, in time with the song while it plays. */
  | { type: 'setPreview'; preview: PreviewConfig | null }
  | { type: 'setTempoMap'; points: TempoPoint[] }
  | { type: 'setTimeSignature'; numerator: number; denominator: number }
  | { type: 'setMasterEffects'; effects: ProcessorConfig[] }
  | { type: 'setMasterSends'; echo?: ParamValues; reverb?: ParamValues }
  | { type: 'loadSoundFont'; id: string; meta: SoundFontMeta; data: Int16Array }
  | { type: 'setAudio'; slot: number; segments: AudioSegment[] }
  | { type: 'setInput'; slot: number; input: InputConfig | null }
  | { type: 'loadClip'; clip: ClipData }
  | { type: 'unloadClip'; id: string }
  | { type: 'reset' };

export interface EngineOptions {
  sampleRate?: number;
  queue?: CommandQueue;
  shared?: SharedState;
  /** Where recorded input goes (real-time host only). */
  capture?: CaptureRing;
  /** Real-time hosts enable the device-stage safety limiter. Offline renders leave it off. */
  realtime?: boolean;
  /** High-resolution clock in milliseconds, used only for the CPU meter. */
  now?: () => number;
}

/**
 * The mixer and transport. Renders 128-frame blocks, allocation-free. The same
 * class runs inside the AudioWorklet, in the offline exporter and in tests.
 */
export class Engine {
  readonly sampleRate: number;
  readonly queue: CommandQueue;
  readonly shared: SharedState;
  readonly tempoMap = new TempoMap();
  readonly metronome: Metronome;
  private readonly realtime: boolean;
  private readonly now: (() => number) | null;
  private readonly tracks: (TrackStrip | null)[] = new Array<TrackStrip | null>(MAX_TRACKS).fill(null);
  private readonly clips = new Map<string, ClipData>();
  private readonly capture: CaptureRing | null;
  /** This block's interface input channels (null when no input is connected). */
  private inputs: readonly Float32Array[] | null = null;
  private calibrateAt = -1;
  private calibrateEnd = -1;
  private readonly clipLookup = (id: string): ClipData | undefined => this.clips.get(id);
  /** Project sample where playback stopped, faded out over the next block; -1 when none. */
  private stopFadeFrom = -1;
  /** Slots in use, ascending, so the render loop never scans 255 empty entries. */
  private slots: number[] = [];
  /** Automation lanes per track slot, and the master's. */
  private readonly automation: (AutomationLaneConfig[] | null)[] = new Array(MAX_TRACKS).fill(null);
  private masterAutomation: AutomationLaneConfig[] = [];
  /** Loop Browser preview (see setPreview). */
  private preview: TrackStrip | null = null;
  private previewLength = 0;
  private previewTick = 0;
  private previewSync = true;

  // Transport
  private playing = false;
  private recording = false;
  private pos = 0; // samples; negative during a count-in before bar 1
  private cycleOn = false;
  private cycleStartTick = 0;
  private cycleEndTick = PPQ * 4 * 4;
  private cycleStart = 0;
  private cycleEnd = 0;
  private cyclePass = 0;
  private recordStartTick = 0;
  /** Delay of the slowest track's insert chain plus the master inserts (plug-in delay compensation). */
  private totalLatency = 0;
  private readonly clickL = new Float32Array(BLOCK_SIZE);
  private readonly clickR = new Float32Array(BLOCK_SIZE);
  private readonly clickDelayL = new DelayLine(16384);
  private readonly clickDelayR = new DelayLine(16384);
  private countInEndTick = -1;
  private numerator = 4;
  private denominator = 4;
  private metroFlags: number = METRO.whilePlaying | METRO.whileRecording | METRO.accentBar;

  // Master
  private readonly masterL = new Float32Array(BLOCK_SIZE);
  private readonly masterR = new Float32Array(BLOCK_SIZE);
  private readonly echoL = new Float32Array(BLOCK_SIZE);
  private readonly echoR = new Float32Array(BLOCK_SIZE);
  private readonly reverbL = new Float32Array(BLOCK_SIZE);
  private readonly reverbR = new Float32Array(BLOCK_SIZE);
  readonly masterEcho: Echo;
  readonly masterReverb: Reverb;
  private masterEffects: EffectSlot[] = [];
  private masterGain = 1;
  private masterGainCur = 1;
  private masterPan = 0;
  private outputGain = 1;
  private outputGainCur = 1;
  private echoTail = 0;
  private reverbTail = 0;
  private readonly limiter: SafetyLimiter;

  private readonly record = new Float64Array(RECORD_SIZE);
  private readonly ctx: ProcessContext;
  private engineSamples = 0;
  private cpu = 0;
  private midiActivity = 0;
  /** Bound once so scheduling does not create closures in the audio thread. */
  private segmentStart = 0;
  private segmentOffset = 0;
  private readonly clickQueue = new Int32Array(MAX_CLICKS * 2);
  private clickCount = 0;
  private readonly offsetOf = (tick: number): number =>
    Math.round(this.tempoMap.ticksToSeconds(tick) * this.sampleRate) - this.segmentStart + this.segmentOffset;

  constructor(options: EngineOptions = {}) {
    this.sampleRate = options.sampleRate ?? 44100;
    this.queue = options.queue ?? new CommandQueue();
    this.shared = options.shared ?? new SharedState();
    this.realtime = options.realtime ?? false;
    this.capture = options.capture ?? null;
    this.now = options.now ?? null;
    this.metronome = new Metronome(this.sampleRate);
    this.masterEcho = new Echo(this.sampleRate);
    this.masterReverb = new Reverb(this.sampleRate);
    // Send effects return wet signal only.
    setParamById(this.masterEcho, 'mix', 1);
    setParamById(this.masterReverb, 'mix', 1);
    this.limiter = new SafetyLimiter(this.sampleRate);
    this.ctx = { sampleRate: this.sampleRate, tempo: 120, playing: false, beat: 0 };
    this.updateCycleSamples();
  }

  // ---------------------------------------------------------------- structure

  handleMessage(msg: EngineMessage): void {
    this.applyMessage(msg);
    this.updateLatency();
  }

  /** Delays every track to match the slowest insert chain, so all tracks stay in time. */
  private updateLatency(): void {
    let max = 0;
    for (const slot of this.slots) max = Math.max(max, this.tracks[slot]!.latency());
    for (const slot of this.slots) {
      const strip = this.tracks[slot]!;
      strip.compDelay = max - strip.latency();
    }
    let master = 0;
    for (const slot of this.masterEffects) if (!slot.bypass) master += slot.effect.latency;
    this.totalLatency = max + master;
    this.shared.transport[TRANSPORT.pdcLatency] = this.totalLatency;
  }

  /** Samples between the timeline and what leaves the master (for exports and recording placement). */
  outputLatency(): number {
    return this.totalLatency;
  }

  private applyMessage(msg: EngineMessage): void {
    switch (msg.type) {
      case 'setTrack': {
        if (msg.slot < 0 || msg.slot >= MAX_TRACKS) return;
        if (!msg.config) {
          this.tracks[msg.slot] = null;
        } else {
          const strip = this.tracks[msg.slot] ?? new TrackStrip();
          const c = msg.config;
          if (c.instrument !== undefined) strip.instrument = this.buildInstrument(c.instrument, strip.instrument);
          if (c.effects) strip.effects = this.buildEffects(c.effects, strip.effects);
          if (c.gain !== undefined) strip.gain = c.gain;
          if (c.pan !== undefined) strip.pan = c.pan;
          if (c.mute !== undefined) strip.mute = c.mute;
          if (c.solo !== undefined) strip.solo = c.solo;
          if (c.echoSend !== undefined) strip.echoSend = c.echoSend;
          if (c.reverbSend !== undefined) strip.reverbSend = c.reverbSend;
          if (c.liveInput !== undefined) strip.liveInput = c.liveInput;
          if (c.events) this.assignEvents(strip, c.events);
          if (c.audio) this.assignAudio(strip, c.audio);
          if (c.input !== undefined) this.assignInput(strip, c.input);
          if (c.arp !== undefined) this.assignArp(strip, c.arp);
          if (c.layer !== undefined) strip.layer = this.buildInstrument(c.layer, strip.layer);
          this.tracks[msg.slot] = strip;
        }
        this.rebuildSlots();
        break;
      }
      case 'setInstrument': {
        const strip = this.tracks[msg.slot];
        if (strip) strip.instrument = this.buildInstrument(msg.instrument, strip.instrument);
        break;
      }
      case 'setEffects': {
        const strip = this.tracks[msg.slot];
        if (strip) strip.effects = this.buildEffects(msg.effects, strip.effects);
        break;
      }
      case 'setEvents': {
        const strip = this.tracks[msg.slot];
        if (strip) this.assignEvents(strip, msg.events);
        break;
      }
      case 'setArp': {
        const strip = this.tracks[msg.slot];
        if (strip) this.assignArp(strip, msg.arp);
        break;
      }
      case 'setLayer': {
        const strip = this.tracks[msg.slot];
        if (strip) strip.layer = this.buildInstrument(msg.layer, strip.layer);
        break;
      }
      case 'setAutomation': {
        if (msg.slot === MASTER_SLOT) this.masterAutomation = msg.lanes;
        else if (msg.slot >= 0 && msg.slot < MAX_TRACKS) this.automation[msg.slot] = msg.lanes.length > 0 ? msg.lanes : null;
        break;
      }
      case 'setPreview': {
        const p = msg.preview;
        if (!p || p.lengthTicks <= 0) {
          this.preview = null;
          break;
        }
        const strip = new TrackStrip();
        strip.instrument = this.buildInstrument(p.instrument, null);
        strip.effects = this.buildEffects(p.effects ?? [], []);
        this.assignArp(strip, p.arp ?? null);
        strip.layer = this.buildInstrument(p.layer ?? null, null);
        strip.events = p.events;
        strip.gain = p.gain ?? 1;
        strip.echoSend = p.echoSend ?? 0;
        strip.reverbSend = p.reverbSend ?? 0;
        this.preview = strip;
        this.previewLength = p.lengthTicks;
        this.previewSync = p.sync ?? true;
        // In step with the song: start where the song is within the loop's length.
        this.previewTick = this.previewSync && this.playing ? this.currentTick() % p.lengthTicks : 0;
        strip.seek(this.previewTick);
        break;
      }
      case 'setTempoMap': {
        const tick = this.currentTick();
        this.tempoMap.set(msg.points);
        this.pos = Math.round(this.tempoMap.ticksToSeconds(tick) * this.sampleRate);
        this.updateCycleSamples();
        this.retimeAudio();
        break;
      }
      case 'setInput': {
        const strip = this.tracks[msg.slot];
        if (strip) this.assignInput(strip, msg.input);
        break;
      }
      case 'setAudio': {
        const strip = this.tracks[msg.slot];
        if (strip) this.assignAudio(strip, msg.segments);
        break;
      }
      case 'loadClip':
        this.clips.set(msg.clip.id, msg.clip);
        for (const slot of this.slots) this.tracks[slot]!.audio?.resolve(this.clipLookup);
        break;
      case 'unloadClip':
        this.clips.delete(msg.id);
        for (const slot of this.slots) this.tracks[slot]!.audio?.resolve(this.clipLookup);
        break;
      case 'setTimeSignature':
        this.numerator = Math.max(1, msg.numerator | 0);
        this.denominator = Math.max(1, msg.denominator | 0);
        break;
      case 'setMasterEffects':
        this.masterEffects = this.buildEffects(msg.effects, this.masterEffects);
        break;
      case 'setMasterSends':
        if (msg.echo) setState(this.masterEcho, { ...msg.echo, mix: 1 });
        if (msg.reverb) setState(this.masterReverb, { ...msg.reverb, mix: 1 });
        break;
      case 'loadSoundFont':
        registerSoundFont(msg.id, msg.meta, msg.data);
        break;
      case 'reset':
        this.tracks.fill(null);
        this.rebuildSlots();
        this.masterEffects = [];
        this.masterEcho.reset();
        this.masterReverb.reset();
        this.playing = false;
        this.recording = false;
        this.pos = 0;
        break;
    }
  }

  private buildInstrument(config: ProcessorConfig | null, existing: TrackStrip['instrument']): TrackStrip['instrument'] {
    if (!config) return null;
    // Same engine type: keep the instance (and any held notes) and just load the new state.
    const inst = existing && existing.typeId === config.typeId ? existing : createInstrument(config.typeId, this.sampleRate);
    if (inst) setState(inst, config.state);
    return inst;
  }

  private buildEffects(configs: ProcessorConfig[], existing: EffectSlot[]): EffectSlot[] {
    return configs.flatMap((config, i): EffectSlot[] => {
      const prev = existing[i];
      const effect = prev && prev.effect.typeId === config.typeId ? prev.effect : createEffect(config.typeId, this.sampleRate);
      if (!effect) return [];
      setState(effect, config.state);
      return [{ effect, bypass: Boolean(config.bypass) }];
    });
  }

  private assignEvents(strip: TrackStrip, events: Int32Array): void {
    strip.events = events;
    strip.seek(this.currentTick());
  }

  private assignAudio(strip: TrackStrip, segments: AudioSegment[]): void {
    if (segments.length === 0 && !strip.audio) return;
    strip.audio ??= new AudioPlayer();
    strip.audio.set(segments, this.clipLookup, this.tempoMap, this.sampleRate);
  }

  private assignInput(strip: TrackStrip, config: InputConfig | null): void {
    if (!config) {
      strip.input = null;
      return;
    }
    strip.input ??= new InputStage(this.sampleRate);
    strip.input.config = { ...config, channels: [config.channels[0], config.channels[1]] };
  }

  private retimeAudio(): void {
    for (const slot of this.slots) this.tracks[slot]!.audio?.retime(this.tempoMap, this.sampleRate);
  }

  private rebuildSlots(): void {
    this.slots = [];
    for (let i = 0; i < MAX_TRACKS; i++) if (this.tracks[i]) this.slots.push(i);
  }

  track(slot: number): TrackStrip | null {
    return this.tracks[slot] ?? null;
  }

  // ---------------------------------------------------------------- transport

  currentTick(): number {
    return this.tempoMap.secondsToTicks(this.pos / this.sampleRate);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  private ticksPerBar(): number {
    return ((PPQ * 4) / this.denominator) * this.numerator;
  }

  private updateCycleSamples(): void {
    this.cycleStart = Math.round(this.tempoMap.ticksToSeconds(this.cycleStartTick) * this.sampleRate);
    this.cycleEnd = Math.round(this.tempoMap.ticksToSeconds(this.cycleEndTick) * this.sampleRate);
  }

  private locate(tick: number): void {
    for (const slot of this.slots) this.tracks[slot]!.releaseScheduled(0);
    this.pos = Math.round(this.tempoMap.ticksToSeconds(tick) * this.sampleRate);
    for (const slot of this.slots) {
      const strip = this.tracks[slot]!;
      strip.seek(tick);
      if (this.playing) strip.chase(tick, 0);
    }
  }

  private startPlayback(countInBars: number, record: boolean): void {
    let startTick = this.currentTick();
    if (this.cycleOn && (record || startTick >= this.cycleEndTick || countInBars > 0)) startTick = this.cycleStartTick;
    this.recordStartTick = startTick;
    this.recording = record;
    this.countInEndTick = -1;
    let from = startTick;
    if (countInBars > 0) {
      from = startTick - countInBars * this.ticksPerBar();
      this.countInEndTick = startTick;
    }
    this.playing = true;
    this.stopFadeFrom = -1;
    this.locate(from);
  }

  private stopPlayback(): void {
    if (this.pos >= 0) this.stopFadeFrom = this.pos;
    this.playing = false;
    this.recording = false;
    this.countInEndTick = -1;
    for (const slot of this.slots) this.tracks[slot]!.releaseScheduled(0);
    if (this.pos < 0) this.pos = 0;
  }

  // ---------------------------------------------------------------- commands

  private drainCommands(): void {
    const rec = this.record;
    const queue = this.queue;
    while (queue.pop(rec)) {
      const type = rec[0]!;
      const slot = rec[1]!;
      const a = rec[2]!;
      const b = rec[3]!;
      const c = rec[4]!;
      const d = rec[5]!;
      switch (type) {
        case CMD.noteOn: this.liveEvent(slot, EV.noteOn, a, Math.max(1, Math.round(b * 127))); break;
        case CMD.noteOff: this.liveEvent(slot, EV.noteOff, a, 0); break;
        case CMD.controlChange: this.liveEvent(slot, EV.controlChange, a, b); break;
        case CMD.pitchBend: this.liveEvent(slot, EV.pitchBend, Math.round(a * 8191) + 8192, 0); break;
        case CMD.aftertouch: this.liveEvent(slot, EV.aftertouch, Math.round(a * 127), 0); break;
        case CMD.allNotesOff:
          for (const s of this.slots) {
            if (slot >= 0 && s !== slot) continue;
            this.tracks[s]!.instrument?.allNotesOff();
            this.tracks[s]!.layer?.allNotesOff();
          }
          break;
        case CMD.setParam: this.setParam(slot, a, b, c); break;
        case CMD.setStrip: this.setStrip(slot, a, b); break;
        case CMD.play: if (!this.playing) this.startPlayback(0, a > 0.5); break;
        case CMD.playWithCountIn: if (!this.playing) this.startPlayback(a, b > 0.5); break;
        case CMD.stop: if (this.playing) this.stopPlayback(); break;
        case CMD.calibrate:
          this.calibrateAt = this.engineSamples + Math.round(0.15 * this.sampleRate);
          this.calibrateEnd = this.calibrateAt + this.sampleRate;
          this.shared.transport[TRANSPORT.calibrateAt] = this.calibrateAt;
          break;
        case CMD.setRecording:
          if (a > 0.5 && this.playing && !this.recording) {
            this.recording = true;
            this.recordStartTick = this.currentTick();
          } else if (a <= 0.5) this.recording = false;
          break;
        case CMD.locate: this.locate(a); break;
        case CMD.setTempo: {
          const tick = this.currentTick();
          this.tempoMap.setConstant(a);
          this.pos = Math.round(this.tempoMap.ticksToSeconds(tick) * this.sampleRate);
          this.updateCycleSamples();
          this.retimeAudio();
          break;
        }
        case CMD.setCycle:
          this.cycleOn = a > 0.5;
          if (c > b) {
            this.cycleStartTick = b;
            this.cycleEndTick = c;
          }
          this.updateCycleSamples();
          break;
        case CMD.setMetronome:
          this.metroFlags = a;
          this.metronome.volume = b;
          this.metronome.sound = c;
          break;
        case CMD.setOutputGain: this.outputGain = a; break;
        default:
      }
      void d;
    }
  }

  /** Live MIDI: slot >= 0 addresses one track; -1 goes to every track with live input on. */
  private liveEvent(slot: number, kind: number, d1: number, d2: number): void {
    this.midiActivity++;
    // Stamp what is played with the playhead position, for recording and Capture Last Performance.
    this.shared.pushLive(this.currentTick(), this.engineSamples, this.playing, kind, d1, d2);
    if (slot >= 0) {
      this.tracks[slot]?.pushEvent(0, kind, d1, d2);
      return;
    }
    for (const s of this.slots) {
      const strip = this.tracks[s]!;
      if (strip.liveInput) strip.pushEvent(0, kind, d1, d2);
    }
  }

  private assignArp(strip: TrackStrip, config: ProcessorConfig | null): void {
    if (!config) {
      strip.arp = null;
      return;
    }
    strip.arp ??= new Arpeggiator();
    setState(strip.arp, config.state);
  }

  private setParam(slot: number, target: number, index: number, value: number): void {
    let proc: Processor | null | undefined;
    if (target === TARGET.masterEcho) proc = this.masterEcho;
    else if (target === TARGET.masterReverb) proc = this.masterReverb;
    else if (target >= TARGET.masterEffect) proc = this.masterEffects[target - TARGET.masterEffect]?.effect;
    else {
      const strip = this.tracks[slot];
      if (!strip) return;
      proc = target === TARGET.instrument ? strip.instrument : strip.effects[target - TARGET.effect]?.effect;
    }
    proc?.setParam(index, value);
  }

  private setStrip(slot: number, field: number, value: number): void {
    if (slot === MASTER_SLOT) {
      if (field === STRIP.gain) this.masterGain = value;
      else if (field === STRIP.pan) this.masterPan = value;
      return;
    }
    const strip = this.tracks[slot];
    if (!strip) return;
    switch (field) {
      case STRIP.gain: strip.gain = value; break;
      case STRIP.pan: strip.pan = value < -1 ? -1 : value > 1 ? 1 : value; break;
      case STRIP.mute: strip.mute = value > 0.5; break;
      case STRIP.solo: strip.solo = value > 0.5; break;
      case STRIP.echoSend: strip.echoSend = value; break;
      case STRIP.reverbSend: strip.reverbSend = value; break;
      case STRIP.liveInput: strip.liveInput = value > 0.5; break;
      default:
    }
  }

  // ---------------------------------------------------------------- render

  /** Renders `frames` samples into outL/outR starting at `offset`. Any length; processed in 128-frame blocks. */
  process(outL: Float32Array, outR: Float32Array, offset = 0, frames = outL.length - offset, inputs: readonly Float32Array[] | null = null): void {
    const t0 = this.now ? this.now() : 0;
    let done = 0;
    while (done < frames) {
      const n = Math.min(BLOCK_SIZE, frames - done);
      // Inputs are only passed by the real-time host, one 128-frame block at a time.
      this.inputs = inputs && inputs.length > 0 && done === 0 ? inputs : null;
      this.processBlock(outL, outR, offset + done, n);
      done += n;
    }
    this.inputs = null;
    if (this.now && frames > 0) {
      const load = (this.now() - t0) / ((frames / this.sampleRate) * 1000);
      this.cpu += (load - this.cpu) * (load > this.cpu ? 0.5 : 0.05);
      this.shared.transport[TRANSPORT.cpuLoad] = this.cpu;
      if (load > 1) this.shared.transport[TRANSPORT.dropouts] = this.shared.transport[TRANSPORT.dropouts]! + 1;
    }
  }

  private processBlock(outL: Float32Array, outR: Float32Array, outOffset: number, frames: number): void {
    this.drainCommands();
    const ctx = this.ctx;
    const startTick = this.currentTick();
    this.applyAutomation(startTick);
    ctx.tempo = this.tempoMap.bpmAtTick(startTick);
    ctx.playing = this.playing;
    ctx.beat = startTick / PPQ;

    for (const slot of this.slots) this.tracks[slot]!.audio?.begin(frames);
    this.processInputs(frames);
    if (this.playing) this.advanceTransport(frames);
    else if (this.stopFadeFrom >= 0) {
      // Audio regions fade out over one block after Stop instead of cutting off with a click.
      for (const slot of this.slots) this.tracks[slot]!.audio?.render(this.stopFadeFrom, frames, 0, true);
      this.stopFadeFrom = -1;
    }

    const mL = this.masterL, mR = this.masterR;
    const eL = this.echoL, eR = this.echoR;
    const vL = this.reverbL, vR = this.reverbR;
    for (let i = 0; i < frames; i++) {
      mL[i] = 0; mR[i] = 0; eL[i] = 0; eR[i] = 0; vL[i] = 0; vR[i] = 0;
    }

    let anySolo = false;
    for (const slot of this.slots) if (this.tracks[slot]!.solo) anySolo = true;
    let echoFed = false;
    let reverbFed = false;
    const shared = this.shared;
    for (const slot of this.slots) {
      const strip = this.tracks[slot]!;
      if (!strip.render(frames, ctx)) continue;
      const audible = !strip.mute && (!anySolo || strip.solo);
      if (!audible && !strip.fading()) {
        // Still rendered above so instruments keep their state while muted.
        strip.mix(frames, false, mL, mR, eL, eR, vL, vR);
        continue;
      }
      strip.mix(frames, audible, mL, mR, eL, eR, vL, vR);
      if (strip.echoSend > 0.0001) echoFed = true;
      if (strip.reverbSend > 0.0001) reverbFed = true;
      shared.writeMeter(slot, strip.peakL, strip.peakR, strip.rmsL, strip.rmsR);
    }

    if (this.preview) {
      this.runPreview(frames, ctx);
      const p = this.preview;
      if (p.render(frames, ctx)) {
        p.mix(frames, true, mL, mR, eL, eR, vL, vR);
        if (p.echoSend > 0.0001) echoFed = true;
        if (p.reverbSend > 0.0001) reverbFed = true;
      }
    }

    // Shared send effects: run while fed, and afterwards until their tails have rung out.
    if (echoFed) this.echoTail = this.masterEcho.tailSeconds() * this.sampleRate;
    if (echoFed || this.echoTail > 0) {
      this.masterEcho.process(eL, eR, frames, ctx);
      for (let i = 0; i < frames; i++) {
        mL[i] = mL[i]! + eL[i]!;
        mR[i] = mR[i]! + eR[i]!;
      }
      this.echoTail -= frames;
    }
    if (reverbFed) this.reverbTail = this.masterReverb.tailSeconds() * this.sampleRate;
    if (reverbFed || this.reverbTail > 0) {
      this.masterReverb.process(vL, vR, frames, ctx);
      for (let i = 0; i < frames; i++) {
        mL[i] = mL[i]! + vL[i]!;
        mR[i] = mR[i]! + vR[i]!;
      }
      this.reverbTail -= frames;
    }

    for (const slot of this.masterEffects) if (!slot.bypass) slot.effect.process(mL, mR, frames, ctx);

    // Master fader and balance, then metering.
    const balL = this.masterPan > 0 ? 1 - this.masterPan : 1;
    const balR = this.masterPan < 0 ? 1 + this.masterPan : 1;
    let g = this.masterGainCur;
    const gStep = (this.masterGain - g) / frames;
    let pL = 0, pR = 0, qL = 0, qR = 0;
    for (let i = 0; i < frames; i++) {
      g += gStep;
      const xL = mL[i]! * g * balL;
      const xR = mR[i]! * g * balR;
      mL[i] = xL;
      mR[i] = xR;
      const aL = xL < 0 ? -xL : xL;
      const aR = xR < 0 ? -xR : xR;
      if (aL > pL) pL = aL;
      if (aR > pR) pR = aR;
      qL += xL * xL;
      qR += xR * xR;
    }
    this.masterGainCur = this.masterGain;
    shared.writeMeter(MASTER_SLOT, pL, pR, Math.sqrt(qL / frames), Math.sqrt(qR / frames));

    // The click joins after the master so it is never part of the mix itself, delayed like the music.
    const cl = this.clickL;
    const cr = this.clickR;
    cl.fill(0, 0, frames);
    cr.fill(0, 0, frames);
    this.renderClicks(cl, cr, frames);
    const lat = this.totalLatency;
    for (let i = 0; i < frames; i++) {
      let a = cl[i]!;
      let b = cr[i]!;
      if (lat > 0) {
        this.clickDelayL.write(a);
        this.clickDelayR.write(b);
        a = this.clickDelayL.tap(Math.min(lat, 16380) + 1);
        b = this.clickDelayR.tap(Math.min(lat, 16380) + 1);
      }
      mL[i] = mL[i]! + a;
      mR[i] = mR[i]! + b;
    }

    let og = this.outputGainCur;
    const ogStep = (this.outputGain - og) / frames;
    for (let i = 0; i < frames; i++) {
      og += ogStep;
      mL[i] = mL[i]! * og;
      mR[i] = mR[i]! * og;
    }
    this.outputGainCur = this.outputGain;
    if (this.realtime) {
      if (this.limiter.process(mL, mR, frames)) shared.transport[TRANSPORT.clipped] = 1;
    } else if (pL > 1 || pR > 1) {
      shared.transport[TRANSPORT.clipped] = 1;
    }
    if (this.calibrateAt >= 0) this.calibrationBlock(mL, mR, frames);
    for (let i = 0; i < frames; i++) {
      outL[outOffset + i] = mL[i]!;
      outR[outOffset + i] = mR[i]!;
    }

    this.engineSamples += frames;
    const tr = shared.transport;
    const tick = this.currentTick();
    tr[TRANSPORT.positionSamples] = this.pos;
    tr[TRANSPORT.positionTicks] = tick;
    tr[TRANSPORT.playing] = this.playing ? 1 : 0;
    tr[TRANSPORT.recording] = this.recording && (this.countInEndTick < 0 || tick >= this.countInEndTick) ? 1 : 0;
    tr[TRANSPORT.tempo] = ctx.tempo;
    tr[TRANSPORT.countIn] = this.playing && this.countInEndTick >= 0 && tick < this.countInEndTick ? Math.ceil((this.countInEndTick - tick) / this.ticksPerBar()) : 0;
    tr[TRANSPORT.cyclePass] = this.cyclePass;
    tr[TRANSPORT.engineSamples] = this.engineSamples;
    tr[TRANSPORT.midiActivity] = this.midiActivity;
    tr[TRANSPORT.recordStartTick] = this.recordStartTick;
    tr[TRANSPORT.cycleStartTick] = this.cycleStartTick;
    tr[TRANSPORT.cycleEndTick] = this.cycleEndTick;
    tr[TRANSPORT.cycleOn] = this.cycleOn ? 1 : 0;
  }

  /** Moves every automated value to where its envelope is at the playhead (once per 128-sample block). */
  private applyAutomation(tick: number): void {
    for (const slot of this.slots) {
      const lanes = this.automation[slot];
      if (!lanes) continue;
      const strip = this.tracks[slot]!;
      for (const lane of lanes) {
        const v = evaluateAutomation(lane.points, tick);
        if (Number.isNaN(v)) continue;
        const t = lane.target;
        // Strip values are plain fields: set every block, so automation always wins over the fader's own level.
        // Parameters are only touched when they change (setting one can mean recomputing coefficients).
        if (t.kind !== 'strip') {
          if (v === lane.last) continue;
          lane.last = v;
        }
        if (t.kind === 'strip') {
          if (t.field === 'gainDb') strip.gain = v <= -96 ? 0 : Math.pow(10, v / 20);
          else if (t.field === 'pan') strip.pan = v < -1 ? -1 : v > 1 ? 1 : v;
          else if (t.field === 'echo') strip.echoSend = v < 0 ? 0 : v;
          else strip.reverbSend = v < 0 ? 0 : v;
        } else {
          const proc = t.target === TARGET.instrument ? strip.instrument : strip.effects[t.target - TARGET.effect]?.effect;
          proc?.setParam(t.index, v);
        }
      }
    }
    for (const lane of this.masterAutomation) {
      const v = evaluateAutomation(lane.points, tick);
      if (Number.isNaN(v) || lane.target.kind !== 'strip') continue;
      if (lane.target.field === 'gainDb') this.masterGain = v <= -96 ? 0 : Math.pow(10, v / 20);
      else if (lane.target.field === 'pan') this.masterPan = v < -1 ? -1 : v > 1 ? 1 : v;
    }
  }

  /** Schedules one block of the preview loop on its own clock, wrapping at the loop end. */
  private runPreview(frames: number, ctx: ProcessContext): void {
    const p = this.preview!;
    const len = this.previewLength;
    const ticksPerSample = (ctx.tempo * PPQ) / 60 / this.sampleRate;
    if (this.previewSync && this.playing) {
      // Follow the song (locates and cycle jumps included).
      const want = this.currentTick() % len;
      if (Math.abs(want - this.previewTick) > ticksPerSample * frames * 2) {
        p.releaseScheduled(0);
        p.seek(want);
      }
      this.previewTick = want;
    }
    let tick = this.previewTick;
    let offset = 0;
    while (offset < frames) {
      const left = frames - offset;
      const end = Math.min(len, tick + left * ticksPerSample);
      const start = tick;
      const base = offset;
      p.scheduleUntil(end, base, frames - 1, (t) => base + Math.round((t - start) / ticksPerSample));
      const used = Math.max(1, Math.ceil((end - tick) / ticksPerSample));
      offset += used;
      tick = end;
      if (tick >= len - 1e-6) {
        p.releaseScheduled(Math.min(frames - 1, offset));
        p.seek(0);
        tick = 0;
      }
    }
    this.previewTick = tick;
  }

  /** Moves the playhead through one block, scheduling track events and clicks, wrapping at the cycle end. */
  private advanceTransport(frames: number): void {
    let remaining = frames;
    let offset = 0;
    const sr = this.sampleRate;
    while (remaining > 0) {
      let n = remaining;
      const cycling = this.cycleOn && this.cycleEnd > this.cycleStart;
      if (cycling && this.pos < this.cycleEnd && this.pos + n > this.cycleEnd) n = this.cycleEnd - this.pos;
      if (n > 0) {
        const endTick = this.tempoMap.secondsToTicks((this.pos + n) / sr);
        this.segmentStart = this.pos;
        this.segmentOffset = offset;
        const maxOffset = offset + n - 1;
        if (endTick > 0) {
          for (const slot of this.slots) this.tracks[slot]!.scheduleUntil(endTick, offset, maxOffset, this.offsetOf);
        }
        for (const slot of this.slots) this.tracks[slot]!.audio?.render(this.pos, n, offset);
        if (this.recording && this.capture) this.captureInputs(n, offset);
        this.scheduleClicks(this.tempoMap.secondsToTicks(this.pos / sr), endTick, offset, maxOffset);
        this.pos += n;
        offset += n;
        remaining -= n;
      }
      if (cycling && this.pos === this.cycleEnd) {
        const at = offset < frames ? offset : frames - 1;
        for (const slot of this.slots) {
          const strip = this.tracks[slot]!;
          strip.releaseScheduled(at);
          strip.seek(this.cycleStartTick);
        }
        this.pos = this.cycleStart;
        this.cyclePass++;
      }
    }
  }

  /**
   * Latency calibration: a 5 ms, 1 kHz burst at -6 dBFS goes to the output at
   * `calibrateAt`, and the raw first input channel is captured around it (on the same
   * engine-sample clock), so the UI can measure the exact round trip.
   */
  private calibrationBlock(mL: Float32Array, mR: Float32Array, frames: number): void {
    const start = this.engineSamples;
    const burst = Math.round(0.005 * this.sampleRate);
    for (let i = 0; i < frames; i++) {
      const k = start + i - this.calibrateAt;
      if (k < 0 || k >= burst) continue;
      const v = 0.5 * Math.sin((2 * Math.PI * 1000 * k) / this.sampleRate);
      mL[i] = mL[i]! + v;
      mR[i] = mR[i]! + v;
    }
    const input = this.inputs?.[0];
    if (input && this.capture && start + frames > this.calibrateAt - this.sampleRate * 0.1) {
      this.capture.write(CALIBRATION_SLOT, start, input, null, 0, frames);
    }
    if (start + frames >= this.calibrateEnd) {
      this.calibrateAt = -1;
      this.shared.transport[TRANSPORT.calibrateAt] = -1;
    }
  }

  /** Runs every listening track's input stage; meters it and handles feedback protection. */
  private processInputs(frames: number): void {
    const inputs = this.inputs;
    for (const slot of this.slots) {
      const strip = this.tracks[slot]!;
      const input = strip.input;
      if (!input) continue;
      if (input.process(inputs, frames)) this.shared.transport[TRANSPORT.feedback] = slot + 1;
      if (input.hasSignal) this.shared.writeMeter(slot, input.peakL, input.peakR, 0, 0);
    }
  }

  /** Sends armed tracks' input to the recorder, tagged with the playhead position (in samples). */
  private captureInputs(n: number, offset: number): void {
    const capture = this.capture!;
    if (this.countInEndTick >= 0 && this.pos < Math.round(this.tempoMap.ticksToSeconds(this.countInEndTick) * this.sampleRate)) return;
    // Punch in by cycle: with Cycle on, only the cycle range is recorded.
    if (this.cycleOn && this.cycleEnd > this.cycleStart && (this.pos < this.cycleStart || this.pos >= this.cycleEnd)) return;
    for (const slot of this.slots) {
      const input = this.tracks[slot]!.input;
      if (!input || !input.config.record || !input.hasSignal) continue;
      const stereo = input.config.channels[1] >= 0;
      if (!capture.write(slot, this.pos, input.l, stereo ? input.r : null, offset, n)) {
        this.shared.transport[TRANSPORT.captureOverruns] = capture.overruns();
      }
    }
  }

  private scheduleClicks(fromTick: number, toTick: number, blockOffset: number, maxOffset: number): void {
    const countingIn = this.countInEndTick >= 0 && fromTick < this.countInEndTick;
    const flags = this.metroFlags;
    const enabled = (flags & METRO.enabled) !== 0 && (this.recording ? (flags & METRO.whileRecording) !== 0 : (flags & METRO.whilePlaying) !== 0);
    if (!countingIn && !enabled) return;
    const compound = this.denominator === 8 && this.numerator > 3 && this.numerator % 3 === 0;
    const grid = (PPQ * 4) / this.denominator;
    const bar = grid * this.numerator;
    let k = Math.ceil(fromTick / grid - 1e-9);
    for (let tick = k * grid; tick < toTick; k++, tick = k * grid) {
      if (!countingIn && this.countInEndTick >= 0 && tick < this.countInEndTick) continue;
      const inBar = ((tick % bar) + bar) % bar;
      const beatIndex = Math.round(inBar / grid);
      let strength = 1;
      if (beatIndex === 0) strength = (flags & METRO.accentBar) !== 0 ? 2 : 1;
      else if (compound && beatIndex % 3 !== 0) strength = 0;
      let off = this.offsetOf(tick);
      off = off < blockOffset ? blockOffset : off > maxOffset ? maxOffset : off;
      if (this.clickCount < MAX_CLICKS) {
        this.clickQueue[this.clickCount * 2] = off;
        this.clickQueue[this.clickCount * 2 + 1] = strength;
        this.clickCount++;
      }
    }
  }

  /** Renders the click into the block, starting each queued click on its exact sample. */
  private renderClicks(l: Float32Array, r: Float32Array, frames: number): void {
    let pos = 0;
    for (let i = 0; i < this.clickCount; i++) {
      const at = this.clickQueue[i * 2]!;
      if (at > pos) {
        this.metronome.process(l, r, pos, at - pos);
        pos = at;
      }
      this.metronome.trigger(this.clickQueue[i * 2 + 1]!);
    }
    this.clickCount = 0;
    if (pos < frames) this.metronome.process(l, r, pos, frames - pos);
  }
}

function setParamById(p: Processor, id: string, value: number): void {
  const i = p.params.findIndex((s) => s.id === id);
  if (i >= 0) p.setParam(i, value);
}

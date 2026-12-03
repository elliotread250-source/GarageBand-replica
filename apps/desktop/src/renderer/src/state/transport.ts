import { TRANSPORT } from '@gbr/engine';
import { PPQ, ticksPerBar } from '@gbr/shared';
import { create } from 'zustand';
import { audio } from '../audio/engine-client';
import { pollRecorder } from '../audio/recorder';
import { useProject } from './project';
import { useUi } from './ui';

interface TransportState {
  playing: boolean;
  recording: boolean;
  /** Playhead in ticks (rounded). */
  tick: number;
  /** Playhead in seconds. */
  seconds: number;
  countIn: number;
  cycle: boolean;
  cycleStart: number;
  cycleEnd: number;
  metronome: boolean;
  countInOn: boolean;
  cpu: number;
  clipped: boolean;
  midiActive: boolean;
  /** Output volume slider position 0..1 (0.8 = 0 dB). */
  outputVolume: number;

  toggleCycle(): void;
  setCycleRange(start: number, end: number): void;
  toggleMetronome(): void;
  toggleCountIn(): void;
  setOutputVolume(position: number): void;
}

/** Slider position to linear gain: 0 = silence, 0.8 = unity, 1.0 = about +6 dB. */
export function volumePositionToGain(position: number): number {
  const p = Math.max(0, Math.min(1, position));
  return Math.pow(p / 0.8, 3);
}

export const useTransport = create<TransportState>((set, get) => ({
  playing: false,
  recording: false,
  tick: 0,
  seconds: 0,
  countIn: 0,
  cycle: false,
  cycleStart: 0,
  cycleEnd: PPQ * 4 * 4,
  metronome: false,
  countInOn: false,
  cpu: 0,
  clipped: false,
  midiActive: false,
  outputVolume: 0.8,

  toggleCycle: () => {
    const s = get();
    set({ cycle: !s.cycle });
    audio.setCycle(!s.cycle, s.cycleStart, s.cycleEnd);
  },
  setCycleRange: (start, end) => {
    if (end <= start) return;
    set({ cycleStart: start, cycleEnd: end });
    audio.setCycle(get().cycle, start, end);
  },
  toggleMetronome: () => {
    const on = !get().metronome;
    set({ metronome: on });
    const settings = useUi.getState().settings;
    if (settings) audio.setMetronome(on, settings.metronome);
  },
  toggleCountIn: () => set((s) => ({ countInOn: !s.countInOn })),
  setOutputVolume: (position) => {
    set({ outputVolume: position });
    audio.setOutputGain(volumePositionToGain(position));
  },
}));

let lastMidi = 0;
let midiUntil = 0;
let overloadSince = 0;
let overloadToast = false;
let polling = false;

/** Mirrors the engine's shared state into the store once per animation frame. Only changed fields cause renders. */
export function startTransportPolling(): void {
  if (polling) return;
  polling = true;
  const frame = () => {
    pollRecorder();
    const feedback = audio.transport('feedback');
    if (feedback > 0) {
      audio.shared.transport[TRANSPORT.feedback] = 0;
      void import('../audio/inputs').then((m) => m.handleFeedback(feedback - 1));
    }
    const now = performance.now();
    const tick = Math.round(audio.transport('positionTicks'));
    const seconds = Math.max(0, audio.transport('positionSamples')) / 44100;
    const playing = audio.transport('playing') > 0.5;
    const recording = audio.transport('recording') > 0.5;
    const countIn = audio.transport('countIn');
    const cpu = Math.round(audio.transport('cpuLoad') * 100);
    const clipped = audio.transport('clipped') > 0.5;
    const midi = audio.transport('midiActivity');
    if (midi !== lastMidi) {
      lastMidi = midi;
      midiUntil = now + 120;
    }
    const midiActive = now < midiUntil;
    const s = useTransport.getState();
    if (s.tick !== tick || s.playing !== playing || s.recording !== recording || s.countIn !== countIn || s.cpu !== cpu || s.clipped !== clipped || s.midiActive !== midiActive) {
      useTransport.setState({ tick, seconds, playing, recording, countIn, cpu, clipped, midiActive });
    }
    // Sustained overload: suggest the standard remedies once.
    if (cpu > 90) {
      if (!overloadSince) overloadSince = now;
      else if (now - overloadSince > 2000 && !overloadToast) {
        overloadToast = true;
        useUi.getState().toast('System overload — try freezing tracks or increasing the buffer size', 'warning');
      }
    } else {
      overloadSince = 0;
      if (cpu < 60) overloadToast = false;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/**
 * The engine applies a locate at its next block, a few milliseconds later. Until
 * then the published position is stale, so rapid key presses (forward, forward)
 * work from the position we just asked for instead.
 */
let pendingTick: number | null = null;
let pendingAt = 0;

export function currentTick(): number {
  if (pendingTick !== null && performance.now() - pendingAt < 150) return pendingTick;
  return Math.max(0, audio.transport('positionTicks'));
}

function locate(tick: number): void {
  const target = Math.max(0, tick);
  pendingTick = target;
  pendingAt = performance.now();
  audio.locate(target);
}

/** Transport actions shared by buttons, menus and shortcuts. */
export const transportActions = {
  locate,
  play(): void {
    const t = useTransport.getState();
    if (t.playing) return;
    if (t.cycle) locate(t.cycleStart);
    audio.play(false);
  },
  stop(): void {
    const t = useTransport.getState();
    if (t.playing) {
      audio.stopTransport();
      return;
    }
    // Stop while stopped: back to the start of the cycle area or the project.
    locate(t.cycle ? t.cycleStart : 0);
  },
  playStop(): void {
    if (useTransport.getState().playing) audio.stopTransport();
    else transportActions.play();
  },
  moveBars(delta: number): void {
    const bar = ticksPerBar(useProject.getState().doc.timeSignature);
    const tick = currentTick();
    const current = Math.floor(tick / bar + 1e-6);
    // Going back from the middle of a bar lands on that bar's start first.
    const target = delta < 0 && tick - current * bar > bar * 0.05 ? current : current + delta;
    locate(Math.max(0, target) * bar);
  },
  toStart(): void {
    locate(0);
  },
};

import { type ControllerEvent, type RecordedPass, commitRecording } from '@gbr/model';
import { EV, PPQ, ticksPerBar } from '@gbr/shared';
import { create } from 'zustand';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { audio } from './engine-client';
import { audioRecordTargets, beginAudioTake, finishAudioTake, pollAudioRecorder } from './audio-recorder';

interface LiveEvent {
  tick: number;
  samples: number;
  playing: boolean;
  kind: number;
  d1: number;
  d2: number;
}

interface OpenNote {
  tick: number;
  velocity: number;
}

interface RecorderState {
  /** True from the moment the engine starts recording (after count-in) until the take is committed. */
  active: boolean;
  trackIds: readonly string[];
  /** Timeline range drawn for the growing red region. */
  start: number;
  end: number;
  /** Notes recorded so far in the current pass, for drawing (absolute ticks). */
  liveNotes: readonly { tick: number; length: number; pitch: number }[];
}

export const useRecorder = create<RecorderState>(() => ({ active: false, trackIds: [], start: 0, end: 0, liveNotes: [] }));

const RETRO_SECONDS = 60;
const SAMPLE_RATE = 44100;
const retro: LiveEvent[] = [];

let targets: string[] = [];
let audioTargets: ReturnType<typeof audioRecordTargets> = [];
let wasRecording = false;
let recordStart = 0;
let lastTick = 0;
let lastPass = 0;
let passes: RecordedPass[] = [];
let current: RecordedPass = { notes: [], controllers: [] };
let open = new Map<number, OpenNote>();
let cycle = { on: false, start: 0, end: 0 };

function closeOpenNotes(atTick: number): void {
  for (const [pitch, n] of open) current.notes.push({ tick: n.tick, length: Math.max(1, atTick - n.tick), pitch, velocity: n.velocity });
  open = new Map();
}

function controllerFor(e: LiveEvent): ControllerEvent | null {
  const tick = Math.round(e.tick);
  if (e.kind === EV.controlChange) return { tick, controller: e.d1, value: e.d2 };
  if (e.kind === EV.pitchBend) return { tick, controller: -1, value: e.d1 };
  if (e.kind === EV.aftertouch) return { tick, controller: -2, value: e.d1 };
  return null;
}

function addToPass(e: LiveEvent): void {
  if (e.kind === EV.noteOn && e.d2 > 0) {
    open.set(e.d1, { tick: Math.round(e.tick), velocity: e.d2 });
    return;
  }
  if (e.kind === EV.noteOn || e.kind === EV.noteOff) {
    const n = open.get(e.d1);
    if (!n) return;
    open.delete(e.d1);
    current.notes.push({ tick: n.tick, length: Math.max(1, Math.round(e.tick) - n.tick), pitch: e.d1, velocity: n.velocity });
    return;
  }
  const c = controllerFor(e);
  if (c) current.controllers.push(c);
}

function liveNotesForDisplay(now: number): RecorderState['liveNotes'] {
  const done = current.notes.map((n) => ({ tick: n.tick, length: n.length, pitch: n.pitch }));
  for (const [pitch, n] of open) done.push({ tick: n.tick, length: Math.max(1, now - n.tick), pitch });
  return done;
}

/** Called once per frame by the transport poller. */
export function pollRecorder(): void {
  const recordingNow = audio.transport('recording') > 0.5;
  const tick = Math.round(audio.transport('positionTicks'));
  const pass = audio.transport('cyclePass');
  if (recordingNow && !wasRecording) beginTake();
  pollAudioRecorder();
  audio.shared.drainLive((evTick, samples, playing, kind, d1, d2) => {
    const e = { tick: evTick, samples, playing, kind, d1, d2 };
    retro.push(e);
    if (recordingNow && evTick >= recordStart - 1) addToPass(e);
  });
  // Keep only the last minute for Capture Last Performance.
  const newest = retro[retro.length - 1]?.samples ?? 0;
  while (retro.length && newest - retro[0]!.samples > RETRO_SECONDS * SAMPLE_RATE) retro.shift();

  if (recordingNow) {
    if (cycle.on && pass !== lastPass) {
      // The cycle wrapped: notes still held end at the cycle end and a new pass begins.
      closeOpenNotes(cycle.end);
      passes.push(current);
      current = { notes: [], controllers: [] };
      lastPass = pass;
    }
    lastTick = Math.max(lastTick, tick);
    const end = cycle.on ? cycle.end : Math.max(tick, recordStart + 1);
    const start = cycle.on ? cycle.start : Math.floor(recordStart / bar()) * bar();
    useRecorder.setState({ end, start, liveNotes: liveNotesForDisplay(tick) });
  }
  if (!recordingNow && wasRecording) finishTake();
  wasRecording = recordingNow;
}

function bar(): number {
  return ticksPerBar(useProject.getState().doc.timeSignature);
}

function beginTake(): void {
  recordStart = audio.transport('recordStartTick');
  lastTick = recordStart;
  lastPass = audio.transport('cyclePass');
  cycle = { on: audio.transport('cycleOn') > 0.5, start: audio.transport('cycleStartTick'), end: audio.transport('cycleEndTick') };
  passes = [];
  current = { notes: [], controllers: [] };
  open = new Map();
  beginAudioTake(audioTargets, recordStart);
  useRecorder.setState({ active: true, trackIds: [...targets, ...audioTargets.map((a) => a.trackId)], start: recordStart, end: recordStart, liveNotes: [] });
}

function finishTake(): void {
  const stopTick = cycle.on ? cycle.end : Math.max(lastTick, recordStart + 1);
  closeOpenNotes(cycle.on ? Math.min(stopTick, lastTick || stopTick) : stopTick);
  passes.push(current);
  const b = bar();
  const start = cycle.on ? cycle.start : Math.floor(recordStart / b) * b;
  const end = cycle.on ? cycle.end : Math.max(start + b, Math.ceil(stopTick / b) * b);
  const takes = useUi.getState().settings?.general.cycleRecordingMode !== 'merge' && cycle.on;
  const midiTargets = targets.filter((id) => useProject.getState().doc.tracks.some((tr) => tr.id === id && tr.type === 'instrument'));
  const ids = midiTargets.length
    ? edit(t('undo.record'), (d) => midiTargets.map((id) => commitRecording(d, id, start, end, passes, { takes })).filter((x): x is string => x !== null))
    : [];
  if (ids.length) useSelection.getState().set(ids);
  useRecorder.setState({ active: false, trackIds: [], liveNotes: [] });
  passes = [];
  void finishAudioTake().then((audioIds) => {
    if (audioIds.length) useSelection.getState().set([...ids, ...audioIds]);
  });
}

/** Instrument tracks that will receive the recording: armed ones (when any track is armed), otherwise the selected one. */
export function recordTargets(): string[] {
  const doc = useProject.getState().doc;
  if (doc.tracks.some((tr) => tr.armed)) return doc.tracks.filter((tr) => tr.type === 'instrument' && tr.armed && !tr.locked).map((tr) => tr.id);
  const selected = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
  return selected && selected.type === 'instrument' && !selected.locked ? [selected.id] : [];
}

/** The Record button: start with count-in when stopped, punch in when playing, stop when recording. */
export function toggleRecord(): void {
  const tr = useTransport.getState();
  if (tr.recording || useRecorder.getState().active) {
    audio.stopTransport();
    return;
  }
  targets = recordTargets();
  audioTargets = audioRecordTargets();
  if (targets.length === 0 && audioTargets.length === 0) {
    useUi.getState().toast(t('record.noTrack'), 'info');
    return;
  }
  if (tr.playing) {
    audio.setRecording(true);
    return;
  }
  const settings = useUi.getState().settings;
  const bars = tr.countInOn ? Math.max(1, settings?.metronome.countInBars ?? 1) : 0;
  if (tr.cycle) audio.locate(tr.cycleStart);
  audio.playWithCountIn(bars, true);
}

/** Record > Capture Last Performance: turns what was just played (up to a minute) into a region. */
export function captureLastPerformance(): boolean {
  const doc = useProject.getState().doc;
  const trackId = recordTargets()[0];
  if (!trackId || retro.length === 0) return false;
  const b = bar();
  // Use the newest phrase: events that came while the transport was running, or else the free playing at rest.
  const lastPlaying = retro[retro.length - 1]!.playing;
  const events = retro.filter((e) => e.playing === lastPlaying);
  let toTick: (e: LiveEvent) => number;
  if (lastPlaying) toTick = (e) => e.tick;
  else {
    const bpm = doc.tempo[0]?.bpm ?? 120;
    const origin = Math.floor(Math.max(0, useTransport.getState().tick) / b) * b;
    const first = events[0]!.samples;
    toTick = (e) => origin + ((e.samples - first) / SAMPLE_RATE) * (bpm / 60) * PPQ;
  }
  const saved = { current, open };
  current = { notes: [], controllers: [] };
  open = new Map();
  for (const e of events) addToPass({ ...e, tick: toTick(e) });
  const lastEventTick = toTick(events[events.length - 1]!);
  closeOpenNotes(lastEventTick + PPQ / 4);
  const pass = current;
  current = saved.current;
  open = saved.open;
  if (pass.notes.length === 0) return false;
  const firstTick = Math.min(...pass.notes.map((n) => n.tick));
  const lastEnd = Math.max(...pass.notes.map((n) => n.tick + n.length));
  const start = Math.floor(firstTick / b) * b;
  const end = Math.max(start + b, Math.ceil(lastEnd / b) * b);
  const id = edit(t('undo.captureLast'), (d) => commitRecording(d, trackId, start, end, [pass]));
  if (id) useSelection.getState().set([id]);
  return id !== null;
}

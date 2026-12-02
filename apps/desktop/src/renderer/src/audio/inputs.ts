import { create } from 'zustand';
import { t } from '../i18n';
import { ask } from '../state/dialogs';
import { recordingSettings } from '@gbr/model';
import { edit, useProject } from '../state/project';
import { useUi } from '../state/ui';
import { audio } from './engine-client';
import { trackIdForSlot } from './engine-sync';

type InputState = 'closed' | 'opening' | 'open' | 'denied' | 'unavailable';

interface InputStore {
  state: InputState;
  /** Channels the interface delivers (1 or 2 for most devices). */
  channels: number;
  label: string;
}

export const useAudioInput = create<InputStore>(() => ({ state: 'closed', channels: 0, label: '' }));

let stream: MediaStream | null = null;
/** Tools that need the input open without an audio track (latency calibration). */
let holds = 0;
let refresh: () => void = () => undefined;

/** The open input stream, for analysis outside the engine (lesson scoring). */
export function inputStream(): MediaStream | null {
  return stream;
}

export function holdInput(on: boolean): void {
  holds = Math.max(0, holds + (on ? 1 : -1));
  refresh();
}
let openedFor = '';
let explained = false;

/** Opens the chosen input device without browser processing (no echo cancellation, AGC or noise suppression). */
async function open(deviceId: string): Promise<void> {
  useAudioInput.setState({ state: 'opening' });
  try {
    const next = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId && deviceId !== 'default' ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
        sampleRate: { ideal: 44100 },
      },
    });
    close();
    stream = next;
    openedFor = deviceId;
    audio.connectInput(stream);
    const settings = stream.getAudioTracks()[0]?.getSettings();
    useAudioInput.setState({ state: 'open', channels: settings?.channelCount ?? 1, label: stream.getAudioTracks()[0]?.label ?? '' });
  } catch (err) {
    const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    useAudioInput.setState({ state: denied ? 'denied' : 'unavailable', channels: 0 });
    if (denied && !explained) {
      explained = true;
      const choice = await ask(t('input.deniedTitle'), t('input.deniedMessage'), [
        { id: 'close', label: t('common.close'), cancel: true },
        { id: 'settings', label: t('input.openSettings'), primary: true },
      ]);
      if (choice === 'settings') void window.gbr.app.openExternal('microphone-privacy');
    }
  }
}

function close(): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
  stream = null;
  openedFor = '';
  audio.connectInput(null);
  useAudioInput.setState({ state: 'closed', channels: 0, label: '' });
}

/** Keeps the interface open while the project has audio tracks, on the device chosen in Settings. */
export function startInputManager(): void {
  const update = () => {
    const hasAudioTracks = holds > 0 || useProject.getState().doc.tracks.some((tr) => tr.type === 'audio');
    const deviceId = useUi.getState().settings?.audio.inputDeviceId ?? 'default';
    const state = useAudioInput.getState().state;
    if (!hasAudioTracks) {
      if (stream) close();
      return;
    }
    if (state === 'opening' || state === 'denied') return;
    if (!stream || openedFor !== deviceId) void open(deviceId);
  };
  refresh = update;
  useProject.subscribe((s, prev) => {
    if (s.doc.tracks !== prev.doc.tracks) update();
  });
  useUi.subscribe((s, prev) => {
    if (s.settings?.audio.inputDeviceId !== prev.settings?.audio.inputDeviceId) update();
  });
  update();
}

/** The engine switched a track's monitoring off because of feedback: say so, and offer it back. */
export async function handleFeedback(slot: number): Promise<void> {
  const id = trackIdForSlot(slot);
  if (!id) return;
  const set = (monitor: boolean, protect: boolean) =>
    edit(t('input.monitoring'), (d) => {
      const tr = d.tracks.find((x) => x.id === id);
      if (!tr) return;
      tr.monitor = monitor;
      if (!protect) tr.recording = { ...recordingSettings(tr), feedbackProtection: false };
    });
  set(false, true);
  const choice = await ask(t('input.feedbackTitle'), t('input.feedbackMessage'), [
    { id: 'on', label: t('input.monitoringOn') },
    { id: 'off', label: t('input.monitoringOff'), primary: true, cancel: true },
  ]);
  // Turning it back on means the user accepts the risk: protection stays off for this track.
  if (choice === 'on') set(true, false);
}

/** Resolves once the input is open (or has failed). */
export function inputReady(timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      unsubscribe();
      clearTimeout(timer);
      resolve(ok);
    };
    const check = (state: InputState) => {
      if (state === 'open') done(true);
      else if (state === 'denied' || state === 'unavailable') done(false);
    };
    const unsubscribe = useAudioInput.subscribe((s) => check(s.state));
    const timer = setTimeout(() => done(useAudioInput.getState().state === 'open'), timeoutMs);
    check(useAudioInput.getState().state);
  });
}

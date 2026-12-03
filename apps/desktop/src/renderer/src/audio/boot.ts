import { startFreezeWatcher } from './freeze';
import type { Settings } from '@gbr/shared';
import { startInputManager } from './inputs';
import { startMissingMediaWatch } from './relink';
import { t } from '../i18n';
import { startTransportPolling, useTransport, volumePositionToGain } from '../state/transport';
import { useUi } from '../state/ui';
import { audio } from './engine-client';
import { resyncEngine, startEngineSync } from './engine-sync';
import { setKeyboardSensitivity } from './live-notes';
import { startMidi } from './midi';
import { reloadGeneralMidi, useSoundLibrary } from './soundfonts';

let lastOutputs: string[] | null = null;
let booted = false;

/** Sends the session-level state the document does not cover. Track state comes from engine-sync. */
export function pushSessionToEngine(): void {
  const transport = useTransport.getState();
  const settings = useUi.getState().settings;
  audio.setCycle(transport.cycle, transport.cycleStart, transport.cycleEnd);
  audio.setOutputGain(volumePositionToGain(transport.outputVolume));
  if (settings) audio.setMetronome(transport.metronome, settings.metronome);
  resyncEngine();
}

async function outputIds(): Promise<{ id: string; label: string }[]> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications').map((d) => ({ id: d.deviceId, label: d.label || 'Audio device' }));
  } catch {
    return [];
  }
}

/** Reacts to audio devices being plugged in or removed. */
async function onDeviceChange(): Promise<void> {
  const ui = useUi.getState();
  const outputs = await outputIds();
  const ids = outputs.map((o) => o.id);
  const selected = ui.settings?.audio.outputDeviceId ?? 'default';
  if (selected !== 'default' && !ids.includes(selected)) {
    // The active device vanished: fall back to the system default and say so.
    await audio.setOutputDevice('default').catch(() => undefined);
    void window.gbr.settings.set({ audio: { outputDeviceId: 'default' } });
    ui.toast(t('engine.deviceLost'), 'warning');
  }
  if (lastOutputs) {
    for (const device of outputs) {
      if (lastOutputs.includes(device.id)) continue;
      ui.toast(t('engine.deviceConnected', { name: device.label }), 'info', [
        {
          label: t('engine.useForOutput'),
          run: () => {
            void audio.setOutputDevice(device.id);
            void window.gbr.settings.set({ audio: { outputDeviceId: device.id } });
          },
        },
        { label: t('engine.ignore'), run: () => undefined },
      ]);
    }
  }
  lastOutputs = ids;
}

let applied: Settings | null = null;

/** Applies settings that affect the running engine, comparing against what was last applied. */
export function applySettingsToEngine(next: Settings): void {
  const prev = applied;
  applied = next;
  setKeyboardSensitivity(next.audio.keyboardSensitivity);
  audio.rememberSettings(next.audio);
  if (!prev) return;
  if (next.audio.outputDeviceId !== prev.audio.outputDeviceId) void audio.setOutputDevice(next.audio.outputDeviceId).catch(() => undefined);
  if (JSON.stringify(next.metronome) !== JSON.stringify(prev.metronome)) audio.setMetronome(useTransport.getState().metronome, next.metronome);
  if (next.audio.latencyMode !== prev.audio.latencyMode && audio.getStatus() === 'running') {
    // The buffer size is fixed when the audio context is created, so this needs a restart.
    void audio.shutdown().then(() => audio.start(next.audio)).then(pushSessionToEngine);
  }
}

/** Starts audio, MIDI and state polling once. Safe to call again (for Retry). */
export async function bootAudio(settings: Settings): Promise<void> {
  if (!booted) {
    booted = true;
    applySettingsToEngine(settings);
    useUi.subscribe((state) => {
      if (state.settings && state.settings !== applied) applySettingsToEngine(state.settings);
    });
    audio.setRestoreHandler(() => {
      if (useSoundLibrary.getState().gm === 'ready') void reloadGeneralMidi();
      pushSessionToEngine();
      useUi.getState().toast(t('engine.restarted'), 'warning');
    });
    audio.onStatus((status, detail) => {
      if (status !== 'failed') return;
      useUi.getState().toast(t('engine.failed', { detail: detail ?? '' }), 'error', [
        { label: t('engine.retry'), run: () => void bootAudio(useUi.getState().settings ?? settings) },
      ]);
    });
    startEngineSync();
    startFreezeWatcher();
    startInputManager();
    startMissingMediaWatch();
    navigator.mediaDevices?.addEventListener?.('devicechange', () => void onDeviceChange());
    lastOutputs = (await outputIds()).map((o) => o.id);
    startTransportPolling();
    void startMidi();
  }
  await audio.start(settings.audio);
  if (audio.getStatus() === 'running') {
    pushSessionToEngine();
  }
}

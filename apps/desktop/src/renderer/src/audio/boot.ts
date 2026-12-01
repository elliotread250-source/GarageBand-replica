import type { Settings } from '@gbr/shared';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { startTransportPolling, useTransport, volumePositionToGain } from '../state/transport';
import { useUi } from '../state/ui';
import { audio } from './engine-client';
import { setKeyboardSensitivity } from './live-notes';
import { startMidi } from './midi';

/**
 * The sound heard when nothing else is loaded: a warm two-oscillator poly synth.
 * Phase 3 replaces this with the Library's default patch on the selected track.
 */
export const AUDITION_PATCH: Record<string, number> = {
  osc1Wave: 0, osc1Level: 0.7,
  osc2Wave: 1, osc2Level: 0.55, osc2Fine: 9, osc2Pw: 0.42,
  subLevel: 0.25,
  unisonVoices: 1,
  filter1Type: 2, filter1Cutoff: 1900, filter1Res: 0.18, filter1Env: 0.32, filter1Key: 0.35,
  fenvAttack: 0.004, fenvDecay: 0.45, fenvSustain: 0.25, fenvRelease: 0.35,
  ampAttack: 0.004, ampDecay: 0.6, ampSustain: 0.75, ampRelease: 0.28,
  velAmp: 0.65, velFilter: 0.35,
  chorusMix: 0.3, drift: 0.15, polyphony: 16, level: -9,
};
export const AUDITION_SLOT = 0;

let lastOutputs: string[] | null = null;
let booted = false;

/** Sends everything the engine needs to know about the current session. Also used after an engine restart. */
export function pushSessionToEngine(): void {
  const project = useProject.getState();
  const transport = useTransport.getState();
  const settings = useUi.getState().settings;
  audio.post({ type: 'setTimeSignature', numerator: project.timeSignature.numerator, denominator: project.timeSignature.denominator });
  audio.setTempo(project.tempo);
  audio.post({
    type: 'setTrack',
    slot: AUDITION_SLOT,
    config: { instrument: { typeId: 'analog', state: AUDITION_PATCH }, liveInput: true, reverbSend: 0.12, gain: 1, pan: 0 },
  });
  audio.setCycle(transport.cycle, transport.cycleStart, transport.cycleEnd);
  audio.setOutputGain(volumePositionToGain(transport.outputVolume));
  if (settings) audio.setMetronome(transport.metronome, settings.metronome);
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
      pushSessionToEngine();
      useUi.getState().toast(t('engine.restarted'), 'warning');
    });
    audio.onStatus((status, detail) => {
      if (status !== 'failed') return;
      useUi.getState().toast(t('engine.failed', { detail: detail ?? '' }), 'error', [
        { label: t('engine.retry'), run: () => void bootAudio(useUi.getState().settings ?? settings) },
      ]);
    });
    useProject.subscribe((p, prev) => {
      if (p.tempo !== prev.tempo) audio.setTempo(p.tempo);
      if (p.timeSignature !== prev.timeSignature) audio.post({ type: 'setTimeSignature', numerator: p.timeSignature.numerator, denominator: p.timeSignature.denominator });
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', () => void onDeviceChange());
    lastOutputs = (await outputIds()).map((o) => o.id);
    startTransportPolling();
    void startMidi();
  }
  await audio.start(settings.audio);
  if (audio.getStatus() === 'running') pushSessionToEngine();
}

import { CMD } from '@gbr/engine';
import { useUi } from '../state/ui';
import { setCalibrationSink } from './audio-recorder';
import { audio } from './engine-client';
import { holdInput, inputReady } from './inputs';

export type CalibrationResult = { ok: true; ms: number } | { ok: false; reason: 'noInput' | 'notHeard' };

/** Finds the burst in the captured input: the first sample well above the noise before it. */
export function findOnset(chunks: readonly { pos: number; samples: Float32Array }[], clickAt: number): number {
  let noise = 0;
  for (const c of chunks) for (let i = 0; i < c.samples.length; i++) if (c.pos + i < clickAt) noise = Math.max(noise, Math.abs(c.samples[i]!));
  const threshold = Math.max(0.02, noise * 4);
  for (const c of chunks) {
    for (let i = 0; i < c.samples.length; i++) {
      if (c.pos + i >= clickAt && Math.abs(c.samples[i]!) > threshold) return c.pos + i;
    }
  }
  return -1;
}

/**
 * Record > Calibrate Latency: plays a short burst and listens for it on input 1
 * (a cable from output to input, or the mic near the speaker). The round trip is
 * stored for this input and output pair and used to place recordings.
 */
export async function calibrateLatency(): Promise<CalibrationResult> {
  holdInput(true);
  try {
    if (!(await inputReady())) return { ok: false, reason: 'noInput' };
    const chunks: { pos: number; samples: Float32Array }[] = [];
    setCalibrationSink((pos, samples) => chunks.push({ pos, samples }));
    audio.queue.push(CMD.calibrate);
    // The engine publishes when the burst plays, then -1 once it has finished listening.
    const clickAt = await waitFor(() => {
      const v = audio.transport('calibrateAt');
      return v > 0 ? v : null;
    }, 1000);
    await waitFor(() => (audio.transport('calibrateAt') < 0 ? true : null), 3000);
    await new Promise((r) => setTimeout(r, 100)); // the last captured blocks
    setCalibrationSink(null);
    const onset = clickAt === null ? -1 : findOnset(chunks, clickAt);
    if (clickAt === null || onset < 0) return { ok: false, reason: 'notHeard' };
    const sampleRate = audio.getLatency()?.sampleRate ?? 44100;
    const ms = Math.round(((onset - clickAt!) / sampleRate) * 10000) / 10;
    const settings = useUi.getState().settings;
    if (settings) {
      const key = `${settings.audio.inputDeviceId}|${settings.audio.outputDeviceId}`;
      const next = await window.gbr.settings.set({ audio: { calibration: { ...settings.audio.calibration, [key]: ms } } });
      useUi.getState().setSettings(next);
    }
    return { ok: true, ms };
  } finally {
    setCalibrationSink(null);
    holdInput(false);
  }
}

function waitFor<T>(probe: () => T | null, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const end = performance.now() + timeoutMs;
    const tick = () => {
      const v = probe();
      if (v !== null) resolve(v);
      else if (performance.now() > end) resolve(null);
      else setTimeout(tick, 20);
    };
    tick();
  });
}

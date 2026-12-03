import { PitchDetector, noteOf } from '@gbr/engine';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { audio } from '../audio/engine-client';
import { holdInput, useAudioInput } from '../audio/inputs';
import { t } from '../i18n';
import { useTransport } from '../state/transport';
import { FloatingWindow } from './FloatingWindow';
import styles from './Floating.module.css';

interface TunerState {
  open: boolean;
  reference: number;
  muteOutput: boolean;
}

export const useTuner = create<TunerState>(() => ({ open: false, reference: 440, muteOutput: false }));

const REFERENCES = Array.from({ length: 466 - 415 + 1 }, (_, i) => 415 + i);

interface Reading {
  name: string;
  octave: number;
  cents: number;
  hz: number;
}

/** Window > Tuner: monophonic pitch of the selected audio track's input, ±50 cents, green within ±3. */
export function TunerWindow() {
  const { open, reference, muteOutput } = useTuner();
  const inputState = useAudioInput((s) => s.state);
  const [reading, setReading] = useState<Reading | null>(null);
  const history = useRef<number[]>([]);

  // Keeps the input open while the tuner shows.
  useEffect(() => {
    if (!open) return;
    holdInput(true);
    return () => holdInput(false);
  }, [open]);

  // Optional: silence the speakers while tuning.
  useEffect(() => {
    if (!open || !muteOutput) return;
    audio.setOutputGain(0);
    return () => useTransport.getState().setOutputVolume(useTransport.getState().outputVolume);
  }, [open, muteOutput]);

  useEffect(() => {
    if (!open || inputState !== 'open') return;
    const analyser = audio.tapInput(4096);
    if (!analyser) return;
    const sampleRate = audio.getLatency()?.sampleRate ?? 44100;
    const detector = new PitchDetector(sampleRate, 4096);
    const buf = new Float32Array(4096);
    let silentFrames = 0;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      const r = detector.detect(buf, 0.004);
      if (!r || r.clarity < 0.8) {
        if (++silentFrames > 8) {
          history.current = [];
          setReading(null);
        }
        return;
      }
      silentFrames = 0;
      // A short median keeps the needle steady without lagging behind a new note.
      const h = history.current;
      h.push(r.hz);
      if (h.length > 5) h.shift();
      const sorted = [...h].sort((a, b) => a - b);
      const hz = sorted[Math.floor(sorted.length / 2)]!;
      const n = noteOf(hz, reference);
      setReading({ name: n.name, octave: n.octave, cents: n.cents, hz });
    }, 50);
    return () => {
      clearInterval(timer);
      analyser.disconnect();
    };
  }, [open, inputState, reference]);

  if (!open) return null;
  const cents = reading ? Math.max(-50, Math.min(50, reading.cents)) : 0;
  const inTune = reading !== null && Math.abs(reading.cents) <= 3;
  const angle = (cents / 50) * 60; // degrees either side of vertical
  const colour = inTune ? 'var(--tuner-in-tune, #3ccf6e)' : 'var(--text-primary)';
  return (
    <FloatingWindow title={t('tuner.title')} onClose={() => useTuner.setState({ open: false })} initial={{ x: 120, y: 120 }} testId="tuner" style={{ width: 320 }}>
      <div className={styles.tuner}>
        <svg viewBox="-110 -110 220 120" width="280" height="150" aria-hidden="true">
          <path d="M -95 -5 A 100 100 0 0 1 95 -5" fill="none" stroke="var(--separator)" strokeWidth="2" />
          {[-50, -25, 0, 25, 50].map((c) => {
            const a = ((c / 50) * 60 * Math.PI) / 180;
            return <line key={c} x1={Math.sin(a) * 88} y1={-Math.cos(a) * 88} x2={Math.sin(a) * 100} y2={-Math.cos(a) * 100} stroke="var(--text-secondary)" strokeWidth={c === 0 ? 3 : 1.5} />;
          })}
          <line x1="0" y1="0" x2={Math.sin((angle * Math.PI) / 180) * 92} y2={-Math.cos((angle * Math.PI) / 180) * 92} stroke={reading ? colour : 'var(--text-disabled)'} strokeWidth="3" strokeLinecap="round" />
          <circle r="5" fill={reading ? colour : 'var(--text-disabled)'} />
        </svg>
        <div className={styles.tunerNote} style={{ color: colour }} data-testid="tuner-note" data-in-tune={inTune}>
          <span className={reading && reading.cents < -3 ? styles.tunerArrowOn : styles.tunerArrow}>◀ ♭</span>
          <span>
            {reading ? reading.name : '–'}
            <sub>{reading ? reading.octave : ''}</sub>
          </span>
          <span className={reading && reading.cents > 3 ? styles.tunerArrowOn : styles.tunerArrow}>♯ ▶</span>
        </div>
        <div className={styles.tunerDetail} data-testid="tuner-detail">
          {inputState !== 'open' ? t('tuner.noInput') : reading ? t('tuner.reading', { cents: `${reading.cents >= 0 ? '+' : ''}${reading.cents.toFixed(0)}`, hz: reading.hz.toFixed(1) }) : t('tuner.play')}
        </div>
        <div className={styles.tunerOptions}>
          <label>
            {t('tuner.reference')}
            <select value={reference} onChange={(e) => useTuner.setState({ reference: Number(e.target.value) })} data-testid="tuner-reference">
              {REFERENCES.map((r) => (
                <option key={r} value={r}>A = {r} Hz</option>
              ))}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={muteOutput} onChange={(e) => useTuner.setState({ muteOutput: e.target.checked })} />
            {t('tuner.mute')}
          </label>
        </div>
      </div>
    </FloatingWindow>
  );
}

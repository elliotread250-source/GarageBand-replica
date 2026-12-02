import type { Transcription } from '@gbr/engine';
import { useState } from 'react';
import { Dialog } from '../components/Dialog';
import dialogs from '../components/Dialogs.module.css';
import styles from '../compose/Compose.module.css';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { type BandStyle, analyseFile, openTranscription } from './build';

const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const STYLES: BandStyle[] = ['band', 'electronic', 'orchestra', 'piano'];

type Status = { kind: 'idle' } | { kind: 'working'; stage: string; fraction: number } | { kind: 'ready'; result: Transcription } | { kind: 'error'; message: string };

/** File > Turn a Recording into Instruments… */
export function TranscribeDialog() {
  const close = () => useUi.getState().closeDialog();
  const [path, setPath] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [style, setStyle] = useState<BandStyle>('band');
  const [keep, setKeep] = useState(true);

  const choose = async () => {
    const [chosen] = await window.gbr.media.chooseImport('audio');
    if (!chosen) return;
    setPath(chosen);
    setStatus({ kind: 'working', stage: 'decoding', fraction: 0 });
    try {
      const result = await analyseFile(chosen, (stage, fraction) => setStatus({ kind: 'working', stage, fraction }));
      setStatus({ kind: 'ready', result });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const make = async () => {
    if (status.kind !== 'ready' || !path) return;
    if (await openTranscription(status.result, path, style, keep)) close();
  };

  const name = path?.replace(/^.*[\\/]/, '');
  const r = status.kind === 'ready' ? status.result : null;
  return (
    <Dialog
      title={t('transcribe.title')}
      onClose={close}
      testId="transcribe-dialog"
      footer={
        <>
          <button className={dialogs.button} onClick={close}>{t('common.cancel')}</button>
          <button className={`${dialogs.button} ${dialogs.primary}`} disabled={!r} onClick={() => void make()} data-testid="transcribe-make">
            {t('transcribe.make')}
          </button>
        </>
      }
    >
      <div className={dialogs.content}>
        <div className={styles.compose}>
          <p className={styles.intro}>{t('transcribe.intro')}</p>
          <div className={styles.option}>
            <button className={dialogs.button} onClick={() => void choose()} disabled={status.kind === 'working'} data-testid="transcribe-choose" data-autofocus="">
              {t('transcribe.choose')}
            </button>
            {name ? <span data-testid="transcribe-file">{name}</span> : null}
          </div>
          {status.kind === 'working' ? (
            <div className={styles.option} aria-live="polite">
              <progress max={1} value={status.fraction} aria-label={t('transcribe.progress')} />
              <span>{t(`transcribe.stage.${status.stage}`)}</span>
            </div>
          ) : null}
          {status.kind === 'error' ? (
            <p className={styles.note} role="alert" data-testid="transcribe-error">
              {t('transcribe.failed', { detail: status.message })}
            </p>
          ) : null}
          {r ? (
            <>
              <div className={styles.understood} data-testid="transcribe-heard">
                <span className={styles.label}>{t('transcribe.heard')}</span>
                <span className={styles.chip}>{Math.round(r.tempo * 10) / 10} BPM</span>
                <span className={styles.chip}>{KEYS[r.key.root]} {r.key.mode}</span>
                <span className={styles.chip}>{t('transcribe.bars', { n: r.bars })}</span>
                <span className={styles.chip}>{t('transcribe.notes', { n: r.melody.length })}</span>
                <span className={styles.chip}>{r.drums.length ? t('transcribe.drums') : t('transcribe.noDrums')}</span>
              </div>
              <div className={styles.band} data-testid="transcribe-chords">
                {t('transcribe.chords', { chords: r.chords.slice(0, 12).map((c) => c.symbol).join(' · ') + (r.chords.length > 12 ? ' …' : '') })}
              </div>
              <div className={styles.option} role="radiogroup" aria-label={t('transcribe.style')}>
                <span className={styles.label}>{t('transcribe.style')}</span>
                {STYLES.map((s) => (
                  <label key={s} className={styles.option}>
                    <input type="radio" name="transcribe-style" checked={style === s} onChange={() => setStyle(s)} data-style={s} />
                    {t(`transcribe.styles.${s}`)}
                  </label>
                ))}
              </div>
              <label className={styles.option}>
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} data-testid="transcribe-keep" />
                {t('transcribe.keep')}
              </label>
            </>
          ) : null}
          <p className={styles.note}>{t('transcribe.local')}</p>
        </div>
      </div>
    </Dialog>
  );
}

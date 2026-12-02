import type { ExportFormat } from '@gbr/shared';
import { useState } from 'react';
import { type ExportOptions, type Mp3Quality, cancelExport, exportSong, kbpsFor, useExport } from '../audio/export';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

type FormatChoice = ExportFormat;
const FORMATS: { id: FormatChoice; available: boolean }[] = [
  { id: 'm4a', available: true },
  { id: 'mp3', available: true },
  { id: 'aiff', available: true },
  { id: 'wav', available: true },
  { id: 'flac', available: true },
  { id: 'ogg', available: true },
];
/** Formats chosen by bit rate (the others by bit depth). */
const LOSSY = new Set<ExportFormat>(['mp3', 'm4a', 'ogg']);
const MP3_QUALITIES: Mp3Quality[] = ['low', 'medium', 'high', 'highest'];

/** Share > Export Song to Disk: name, format, quality and range, then a save dialog. */
export function ExportDialog() {
  const close = useUi((s) => s.closeDialog);
  const projectName = useProject((s) => s.doc.meta.name);
  const last = useExport((s) => s.last);
  const [name, setName] = useState(projectName);
  const [format, setFormat] = useState<ExportFormat>(last.format);
  const [mp3Quality, setMp3Quality] = useState<Mp3Quality>(last.mp3Quality);
  const [bitDepth, setBitDepth] = useState<16 | 24>(last.bitDepth);
  const [rangeOnly, setRangeOnly] = useState(last.rangeOnly);

  const run = () => {
    const options: ExportOptions = { name: name.trim() || projectName, format, mp3Quality, bitDepth, rangeOnly };
    close();
    void exportSong(options);
  };

  return (
    <Dialog
      title={t('export.title')}
      onClose={close}
      testId="export-dialog"
      footer={
        <>
          <button className={styles.button} onClick={close}>{t('common.cancel')}</button>
          <button className={`${styles.button} ${styles.primary}`} onClick={run} data-testid="export-run">{t('export.export')}</button>
        </>
      }
    >
      <form
        className={styles.exportForm}
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <label className={styles.detailsLabel} htmlFor="export-name">{t('export.saveAs')}</label>
        <input id="export-name" type="text" value={name} maxLength={200} data-autofocus="" onChange={(e) => setName(e.target.value)} data-testid="export-name" />

        <span className={styles.detailsLabel}>{t('export.format')}</span>
        <div className={styles.segment} role="radiogroup" aria-label={t('export.format')}>
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={format === f.id}
              aria-pressed={format === f.id}
              disabled={!f.available}
              title={f.available ? undefined : t('common.notAvailable')}
              data-format={f.id}
              onClick={() => f.available && setFormat(f.id as ExportFormat)}
            >
              {t(`export.formats.${f.id}`)}
            </button>
          ))}
        </div>

        <label className={styles.detailsLabel} htmlFor="export-quality">{t('export.quality')}</label>
        {LOSSY.has(format) ? (
          <select id="export-quality" value={mp3Quality} onChange={(e) => setMp3Quality(e.target.value as Mp3Quality)} data-testid="export-quality">
            {MP3_QUALITIES.map((q) => (
              <option key={q} value={q}>{t(`export.mp3.${q}`, { kbps: kbpsFor(format, q) })}</option>
            ))}
          </select>
        ) : (
          <select id="export-quality" value={bitDepth} onChange={(e) => setBitDepth(Number(e.target.value) === 24 ? 24 : 16)} data-testid="export-quality">
            <option value={16}>{t('export.bits16')}</option>
            <option value={24}>{t('export.bits24')}</option>
          </select>
        )}

        <span />
        <label className={styles.detailsControl}>
          <input type="checkbox" checked={rangeOnly} onChange={(e) => setRangeOnly(e.target.checked)} data-testid="export-range" />
          {t('export.rangeOnly')}
        </label>
      </form>
    </Dialog>
  );
}

/** Progress sheet shown while a song renders; Cancel stops it between blocks. */
export function ExportProgress() {
  const running = useExport((s) => s.running);
  const fraction = useExport((s) => s.fraction);
  if (!running) return null;
  return (
    <Dialog
      title={t('export.title')}
      onClose={cancelExport}
      testId="export-progress"
      footer={<button className={styles.button} onClick={cancelExport} data-testid="export-cancel">{t('common.cancel')}</button>}
    >
      <div className={styles.content} style={{ width: 360 }}>
        <p style={{ margin: '0 0 10px' }}>{t('export.rendering')}</p>
        <progress value={fraction} max={1} style={{ width: '100%' }} aria-label={t('export.rendering')} />
      </div>
    </Dialog>
  );
}

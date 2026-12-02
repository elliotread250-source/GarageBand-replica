import { useRef, useState } from 'react';
import { type CalibrationResult, calibrateLatency } from '../audio/calibrate';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

/** Record > Calibrate Latency: measures the output-to-input round trip and stores it for this device pair. */
export function CalibrateDialog() {
  const close = useUi((s) => s.closeDialog);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const settings = useUi((s) => s.settings);
  const key = settings ? `${settings.audio.inputDeviceId}|${settings.audio.outputDeviceId}` : '';
  const stored = settings?.audio.calibration[key];
  const start = async () => {
    setBusy(true);
    setResult(null);
    setResult(await calibrateLatency());
    setBusy(false);
    // The button was disabled while listening, which moved focus out of the dialog.
    setTimeout(() => startButton.current?.focus(), 0);
  };
  return (
    <Dialog
      title={t('calibrate.title')}
      onClose={busy ? undefined : close}
      testId="calibrate-dialog"
      footer={
        <>
          <button className={styles.button} onClick={close} disabled={busy}>{t('common.close')}</button>
          <button ref={startButton} className={`${styles.button} ${styles.primary}`} onClick={() => void start()} disabled={busy} data-testid="calibrate-start" data-autofocus="">
            {busy ? t('calibrate.listening') : t('calibrate.start')}
          </button>
        </>
      }
    >
      <div className={styles.content} style={{ width: 440 }}>
        <p style={{ marginTop: 0 }}>{t('calibrate.intro')}</p>
        <p style={{ color: 'var(--text-secondary)' }} data-testid="calibrate-stored">
          {stored === undefined ? t('calibrate.none') : t('calibrate.stored', { ms: stored })}
        </p>
        {result ? (
          <p role="status" data-testid="calibrate-result">
            {result.ok ? t('calibrate.measured', { ms: result.ms }) : result.reason === 'noInput' ? t('calibrate.noInput') : t('calibrate.notHeard')}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

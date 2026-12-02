import { Icon, type IconName } from '@gbr/ui-kit';
import { useState } from 'react';
import { newTracks } from '../commands/install-edit';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

type Kind = 'instrument' | 'mic' | 'guitar' | 'drummer';
const KINDS: { id: Kind; icon: IconName; color: string; available: boolean }[] = [
  { id: 'instrument', icon: 'keys', color: 'var(--region-midi)', available: true },
  { id: 'mic', icon: 'mic', color: 'var(--region-audio)', available: true },
  { id: 'guitar', icon: 'guitar', color: 'var(--region-audio)', available: true },
  { id: 'drummer', icon: 'drum', color: 'var(--region-drummer)', available: true },
];

export function NewTrackDialog() {
  const close = useUi((s) => s.closeDialog);
  const [kind, setKind] = useState<Kind>('instrument');
  const [count, setCount] = useState(1);
  const [monitor, setMonitor] = useState(false);
  const [input, setInput] = useState('1');
  const [openLibrary, setOpenLibrary] = useState(true);

  const create = () => {
    if (kind === 'instrument') newTracks('instrument', count);
    else if (kind === 'mic') newTracks('audio', count, { monitor, input });
    else if (kind === 'guitar') newTracks('audio', count, { monitor: true, input, guitar: true });
    else newTracks('drummer', count);
    close();
    if (kind === 'instrument' && openLibrary && !useUi.getState().library) useUi.getState().toggleLibrary();
    // The Drummer Editor opens with a new drummer, as the place to shape the part.
    if (kind === 'drummer' && useUi.getState().bottom !== 'editor') useUi.getState().toggleBottom('editor');
  };

  return (
    <Dialog
      title={t('newTrack.title')}
      onClose={close}
      testId="new-track-dialog"
      footer={
        <>
          <button className={styles.button} onClick={close}>{t('common.cancel')}</button>
          <button className={`${styles.button} ${styles.primary}`} onClick={create} data-testid="new-track-create" disabled={!KINDS.find((k) => k.id === kind)?.available}>
            {t('common.create')}
          </button>
        </>
      }
    >
      <div className={styles.newTrack} onKeyDown={(e) => e.key === 'Enter' && !(e.target instanceof HTMLSelectElement) && create()}>
        <div className={styles.newTrackTiles} role="listbox" aria-label={t('newTrack.title')}>
          {KINDS.map((k, i) => (
            <button
              key={k.id}
              role="option"
              aria-selected={kind === k.id}
              className={styles.tile}
              disabled={!k.available}
              title={k.available ? undefined : t('common.notAvailable')}
              data-kind={k.id}
              data-autofocus={i === 0 ? '' : undefined}
              onClick={() => setKind(k.id)}
              onDoubleClick={() => {
                setKind(k.id);
                setTimeout(create, 0);
              }}
            >
              <span className={styles.kindIcon} style={{ background: k.color }}>
                <Icon name={k.icon} size={34} />
              </span>
              <span className={styles.tileName}>{t(`newTrack.${k.id}.name`)}</span>
              <span className={styles.tileDesc}>{t(`newTrack.${k.id}.desc`)}</span>
            </button>
          ))}
        </div>
        <div className={styles.details}>
          {kind === 'drummer' ? (
            <div className={styles.detailsNote}>{t('newTrack.drummerNote')}</div>
          ) : kind === 'instrument' ? (
            <>
              <span className={styles.detailsLabel} />
              <label className={styles.detailsControl}>
                <input type="checkbox" checked={openLibrary} onChange={(e) => setOpenLibrary(e.target.checked)} />
                {t('newTrack.openLibrary')}
              </label>
            </>
          ) : (
            <>
              <span className={styles.detailsLabel}>{t('newTrack.input')}</span>
              <div className={styles.detailsControl}>
                <select value={input} onChange={(e) => setInput(e.target.value)} aria-label={t('newTrack.input')}>
                  <option value="1">{t('newTrack.inputN', { n: 1 })}</option>
                  <option value="2">{t('newTrack.inputN', { n: 2 })}</option>
                  <option value="1+2">{t('newTrack.inputPair')}</option>
                </select>
              </div>
              <span className={styles.detailsLabel} />
              <label className={styles.detailsControl}>
                <input type="checkbox" checked={kind === 'guitar' ? true : monitor} disabled={kind === 'guitar'} onChange={(e) => setMonitor(e.target.checked)} />
                {t('newTrack.monitor')}
              </label>
            </>
          )}
          <span className={styles.detailsLabel}>{t('newTrack.count')}</span>
          <div className={styles.detailsControl}>
            <input type="number" min={1} max={8} value={count} onChange={(e) => setCount(Math.max(1, Math.min(8, Math.round(Number(e.target.value) || 1))))} aria-label={t('newTrack.count')} data-testid="new-track-count" style={{ width: 64 }} />
          </div>
        </div>
      </div>
    </Dialog>
  );
}

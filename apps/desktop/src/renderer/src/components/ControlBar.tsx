import { Icon } from '@gbr/ui-kit';
import { useEffect, useState } from 'react';
import { onCommandsChanged } from '../commands/registry';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { CommandButton } from './CommandButton';
import { Lcd } from './Lcd';
import { showContextMenu } from './Menu';
import styles from './Shell.module.css';

export function ControlBar() {
  const [, force] = useState(0);
  useEffect(() => onCommandsChanged(() => force((n) => n + 1)), []);
  const library = useUi((s) => s.library);
  const quickHelp = useUi((s) => s.quickHelp);
  const bottom = useUi((s) => s.bottom);
  const right = useUi((s) => s.right);

  return (
    <div className={styles.controlBar} role="toolbar" aria-label="Control bar">
      <div className={styles.cbGroup}>
        <CommandButton command="view.library" qh="library" icon="library" pressed={library} />
        <CommandButton command="view.quickHelp" qh="quickHelp" icon="help" pressed={quickHelp} />
        <CommandButton command="view.smartControls" qh="smartControls" icon="knob" pressed={bottom === 'smartControls'} />
        <CommandButton command="view.editor" qh="editors" icon="scissors" pressed={bottom === 'editor'} />
      </div>
      <div className={styles.cbSpacer} />
      <div className={styles.cbGroup}>
        <CommandButton command="transport.rewind" qh="rewind" icon="rewind" className={styles.transportButton} />
        <CommandButton command="transport.forward" qh="forward" icon="forward" className={styles.transportButton} />
        <CommandButton command="transport.stop" qh="stop" icon="stop" className={styles.transportButton} />
        <CommandButton command="transport.play" qh="play" icon="play" lit="var(--play)" className={styles.transportButton} />
        <CommandButton command="transport.record" qh="record" icon="record" lit="var(--record)" className={styles.transportButton} />
        <CommandButton command="transport.cycle" qh="cycle" icon="cycle" lit="var(--cycle)" litFg="#1c1c1e" className={styles.transportButton} />
      </div>
      <Lcd />
      <div className={styles.cbGroup}>
        <CommandButton command="window.tuner" qh="tuner" icon="tuner" lit="var(--tuner)" />
        <CommandButton command="record.countIn" qh="countIn" lit="var(--metronome)">1234</CommandButton>
        <CommandButton command="record.metronome" qh="metronome" icon="metronome" lit="var(--metronome)" />
      </div>
      <MasterVolume />
      <div className={styles.cbSpacer} />
      <div className={styles.cbGroup}>
        <CommandButton command="view.notePad" qh="notePad" icon="notepad" pressed={right === 'notepad'} className={styles.overflowHide} />
        <CommandButton command="view.loopBrowser" qh="loopBrowser" icon="loop" pressed={right === 'loops'} />
        <CommandButton command="view.mediaBrowser" qh="mediaBrowser" icon="media" pressed={right === 'media'} className={styles.overflowHide} />
        <button
          type="button"
          className={`${styles.cbButton} ${styles.overflowOnly}`}
          aria-label="More"
          title="More"
          onClick={(e) => showContextMenu(e, [{ kind: 'command', id: 'view.notePad' }, { kind: 'command', id: 'view.mediaBrowser' }])}
        >
          <Icon name="overflow" />
        </button>
      </div>
    </div>
  );
}

/** Output level slider. The engine connects to it in Phase 1; until then it is shown disabled. */
function MasterVolume() {
  return (
    <div className={styles.masterVolume} data-qh="masterVolume" title={`${t('qh.masterVolume.title')}: ${t('common.notAvailable')}`}>
      <Icon name="speaker" />
      <div className={styles.masterSlider}>
        <div className={styles.masterTrack} />
        <div className={styles.masterHandle} style={{ left: '80%', opacity: 0.45 }} />
        <input type="range" min={0} max={1} step={0.001} defaultValue={0.8} disabled aria-label={t('qh.masterVolume.title')} />
      </div>
      <button className={styles.clipLed} aria-label="Clip indicator" disabled />
    </div>
  );
}

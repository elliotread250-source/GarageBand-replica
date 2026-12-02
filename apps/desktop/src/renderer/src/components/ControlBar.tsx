import { MASTER_SLOT } from '@gbr/engine';
import { useTuner } from './Tuner';
import { useProject } from '../state/project';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useState } from 'react';
import { audio } from '../audio/engine-client';
import { useMusicalTyping } from '../audio/musical-typing';
import { onCommandsChanged } from '../commands/registry';
import { t } from '../i18n';
import { useTransport, volumePositionToGain } from '../state/transport';
import { useUi } from '../state/ui';
import { CommandButton } from './CommandButton';
import { Lcd } from './Lcd';
import { LevelMeter } from './LevelMeter';
import { showContextMenu } from './Menu';
import styles from './Shell.module.css';

export function ControlBar() {
  const tunerOpen = useTuner((st) => st.open);
  // Re-render when the selected track changes, so the tuner button enables for audio tracks.
  useProject((st) => st.doc.ui.selectedTrackId);
  const [, force] = useState(0);
  useEffect(() => onCommandsChanged(() => force((n) => n + 1)), []);
  const library = useUi((s) => s.library);
  const quickHelp = useUi((s) => s.quickHelp);
  const bottom = useUi((s) => s.bottom);
  const right = useUi((s) => s.right);
  // Subscribing re-renders the bar so lit states follow the transport.
  useTransport((s) => s.playing);
  useTransport((s) => s.cycle);
  useTransport((s) => s.metronome);
  useTransport((s) => s.countInOn);
  const recording = useTransport((s) => s.recording);
  const countIn = useTransport((s) => s.countIn);
  useMusicalTyping((s) => s.open);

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
        <CommandButton command="transport.record" qh="record" icon="record" lit="var(--record-soft)" litFg="var(--record-text)" className={`${styles.transportButton} ${countIn > 0 ? styles.pulse : ''}`} pressed={recording || countIn > 0} />
        <CommandButton command="transport.cycle" qh="cycle" icon="cycle" lit="var(--cycle)" litFg="#1c1c1e" className={styles.transportButton} />
      </div>
      <Lcd />
      <div className={styles.cbGroup}>
        <CommandButton command="window.tuner" qh="tuner" icon="tuner" lit="var(--tuner)" pressed={tunerOpen} />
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

/** App output level (post master track) with the stereo output meter behind the handle and a clip light. */
function MasterVolume() {
  const position = useTransport((s) => s.outputVolume);
  const clipped = useTransport((s) => s.clipped);
  const setVolume = useTransport((s) => s.setOutputVolume);
  const gain = volumePositionToGain(position);
  const db = gain <= 0.0001 ? '−∞' : (20 * Math.log10(gain)).toFixed(1);
  const title = `${t('qh.masterVolume.title')}: ${db} dB`;
  return (
    <div className={styles.masterVolume} data-qh="masterVolume" title={title}>
      <Icon name="speaker" />
      <div className={styles.masterSlider}>
        <div className={styles.masterTrack}>
          <LevelMeter slot={MASTER_SLOT} />
        </div>
        <div className={styles.masterHandle} style={{ left: `${position * 100}%` }} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={position}
          aria-label={t('qh.masterVolume.title')}
          aria-valuetext={`${db} dB`}
          data-testid="master-volume"
          onChange={(e) => setVolume(Number(e.target.value))}
          onClick={(e) => (e.ctrlKey ? setVolume(0.8) : undefined)}
          onDoubleClick={() => setVolume(0.8)}
        />
      </div>
      <button
        className={styles.clipLed}
        style={clipped ? { background: 'var(--record)', boxShadow: '0 0 5px var(--record)' } : undefined}
        aria-label={clipped ? 'Output clipped. Click to clear.' : 'Clip indicator'}
        aria-pressed={clipped}
        data-testid="clip-led"
        onClick={() => audio.clearClip()}
      />
    </div>
  );
}

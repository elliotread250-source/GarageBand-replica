import { formatBarPosition, formatTimecode, keyLabel, secondsToTimecode, ticksToBarPosition } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { type LcdMode, useUi } from '../state/ui';
import { showContextMenu } from './Menu';
import styles from './Shell.module.css';

const MODES: LcdMode[] = ['beatsProject', 'beatsTime', 'beats', 'time'];

export function Lcd() {
  const mode = useUi((s) => s.lcdMode);
  const setMode = useUi((s) => s.setLcdMode);
  const tempo = useProject((s) => s.tempo);
  const key = useProject((s) => s.key);
  const ts = useProject((s) => s.timeSignature);

  const position = formatBarPosition(ticksToBarPosition(0, ts));
  const time = formatTimecode(secondsToTimecode(0));
  const showBeats = mode !== 'time';
  const showTime = mode === 'time' || mode === 'beatsTime';
  const showProject = mode === 'beatsProject';

  const openModeMenu = (e: React.MouseEvent) =>
    showContextMenu(e, MODES.map((m) => ({ kind: 'action', label: t(`cmd.lcd.${m}`), checked: m === mode, run: () => setMode(m) })));

  return (
    <div className={styles.lcd} data-qh="lcd" role="group" aria-label="LCD" onContextMenu={openModeMenu} data-testid="lcd" data-mode={mode}>
      <button className={styles.lcdMode} aria-label={t('menu.lcdMode')} title={t('menu.lcdMode')} onClick={openModeMenu}>
        <Icon name={mode === 'time' ? 'clock' : 'note'} size={14} />
      </button>
      {showBeats ? (
        <div className={styles.lcdField}>
          <div className={styles.lcdDigits} data-testid="lcd-position">{position}</div>
          <div className={styles.lcdLabels}><span>bar</span><span>beat</span><span>div</span><span>tick</span></div>
        </div>
      ) : null}
      {showTime ? (
        <div className={styles.lcdField}>
          <div className={mode === 'time' ? styles.lcdDigits : styles.lcdSmall} data-testid="lcd-time">{time}</div>
          <div className={styles.lcdLabels}><span>hr</span><span>min</span><span>sec</span><span>fr</span></div>
        </div>
      ) : null}
      {showProject ? (
        <>
          <div className={styles.lcdField}>
            <div className={styles.lcdSmall} data-testid="lcd-tempo">{Math.round(tempo)}</div>
            <div className={styles.lcdLabels}><span>tempo</span></div>
          </div>
          <div className={styles.lcdField}>
            <div className={styles.lcdSmall} data-testid="lcd-signature">{ts.numerator}/{ts.denominator}</div>
            <div className={styles.lcdLabels}><span>time</span></div>
          </div>
          <div className={styles.lcdField}>
            <div className={styles.lcdSmall} data-testid="lcd-key">{keyLabel(key)}</div>
            <div className={styles.lcdLabels}><span>key</span></div>
          </div>
        </>
      ) : null}
    </div>
  );
}

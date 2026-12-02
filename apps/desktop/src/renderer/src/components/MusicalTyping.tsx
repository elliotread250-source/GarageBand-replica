import { midiNoteName, pitchClassName } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useRef, useState } from 'react';
import { BLACK_KEYS, MAX_BASE, MIN_BASE, WHITE_KEYS, setBase, typingKeyDown, typingKeyUp, typingReleaseAll, useMusicalTyping } from '../audio/musical-typing';
import { isTextTarget } from '../commands/shortcuts';
import { t } from '../i18n';
import styles from './Floating.module.css';
import { FloatingWindow } from './FloatingWindow';
import { PianoKeyboard } from './PianoKeyboard';

const close = () => {
  typingReleaseAll();
  useMusicalTyping.setState({ open: false, focused: false });
};

/** Musical Typing and the on-screen piano share one floating window, switched by the corner button. */
export function MusicalTypingWindow() {
  const open = useMusicalTyping((s) => s.open);
  const focused = useMusicalTyping((s) => s.focused);
  const view = useMusicalTyping((s) => s.view);

  // While this window has focus it owns the note keys. Space, R and Ctrl shortcuts still reach the app.
  useEffect(() => {
    if (!open || !focused || view !== 'typing') return;
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTextTarget(e.target)) return;
      // Held note keys report true without retriggering, so auto-repeat never falls through to app shortcuts.
      if (typingKeyDown(e.code)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (typingKeyUp(e.code)) e.preventDefault();
    };
    const blur = () => typingReleaseAll();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
      typingReleaseAll();
    };
  }, [open, focused, view]);

  // Clicking anywhere outside the window hands the keys back to the app.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const inside = (e.target as HTMLElement | null)?.closest?.('[data-testid="musical-typing"], [data-keep-typing]');
      if (!inside && useMusicalTyping.getState().focused) useMusicalTyping.setState({ focused: false });
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  if (!open) return null;
  const isTyping = view === 'typing';
  return (
    <FloatingWindow
      title={t(isTyping ? 'typing.title' : 'typing.keyboardTitle')}
      onClose={close}
      initial={{ x: Math.max(20, window.innerWidth / 2 - 380), y: Math.max(120, window.innerHeight - 330) }}
      focused={focused}
      onFocus={() => !useMusicalTyping.getState().focused && useMusicalTyping.setState({ focused: true })}
      resizable={!isTyping}
      style={isTyping ? undefined : { width: 760, height: 190 }}
      testId="musical-typing"
      tools={
        <button
          className={styles.iconButton}
          aria-label={t(isTyping ? 'typing.showKeyboard' : 'typing.showTyping')}
          title={t(isTyping ? 'typing.showKeyboard' : 'typing.showTyping')}
          data-testid="typing-switch"
          onClick={() => {
            typingReleaseAll();
            useMusicalTyping.setState({ view: isTyping ? 'piano' : 'typing' });
          }}
        >
          <Icon name={isTyping ? 'keys' : 'note'} size={14} />
        </button>
      }
    >
      {isTyping ? <TypingView /> : <PianoView />}
    </FloatingWindow>
  );
}

function Overview() {
  const base = useMusicalTyping((s) => s.base);
  const ref = useRef<HTMLDivElement>(null);
  const total = MAX_BASE + 12 - MIN_BASE;
  const move = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    setBase(MIN_BASE + ((clientX - rect.left) / rect.width) * total - 9);
  };
  return (
    <div
      ref={ref}
      className={styles.overview}
      data-testid="typing-overview"
      title={t('typing.overview')}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e.clientX);
      }}
      onPointerMove={(e) => e.buttons === 1 && move(e.clientX)}
    >
      <PianoKeyboard from={MIN_BASE} octaves={11} playable={false} labels={false} />
      <div className={styles.overviewWindow} style={{ left: `${((base - MIN_BASE) / total) * 100}%`, width: `${(18 / total) * 100}%` }} />
    </div>
  );
}

function TypingView() {
  const { base, velocity, bend, modulation, sustain, pressed } = useMusicalTyping();
  const isDown = (code: string) => pressed.includes(code);
  const noteLabel = (offset: number) => (base + offset > 127 ? '' : pitchClassName(base + offset));
  const tap = (code: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      typingKeyDown(code);
    },
    onPointerUp: () => typingKeyUp(code),
    onPointerLeave: () => isDown(code) && typingKeyUp(code),
  });
  // Black keys sit between white keys on the row above, as on the computer keyboard.
  const blackSlots: ((typeof BLACK_KEYS)[number] | null)[] = [BLACK_KEYS[0]!, BLACK_KEYS[1]!, null, BLACK_KEYS[2]!, BLACK_KEYS[3]!, BLACK_KEYS[4]!, null, BLACK_KEYS[5]!, BLACK_KEYS[6]!];

  return (
    <div className={styles.typing}>
      <Overview />
      <div className={styles.statusRow}>
        <span>{t('typing.octave')}<b data-testid="typing-octave">{midiNoteName(base)}</b></span>
        <span>{t('typing.velocity')}<b data-testid="typing-velocity">{velocity}</b></span>
        <span className={bend !== 0 ? styles.statusOn : ''}>{t('typing.bend')}<b>{bend > 0 ? '+' : bend < 0 ? '−' : '0'}</b></span>
        <span className={modulation > 0 ? styles.statusOn : ''}>{t('typing.modulation')}<b data-testid="typing-mod">{modulation}</b></span>
        <span className={sustain ? styles.statusOn : ''}>{t('typing.sustain')}<b>{sustain ? t('common.on') : t('common.off')}</b></span>
      </div>
      <div className={styles.keyRows}>
        <div className={styles.keyRow}>
          <button className={`${styles.keyCap} ${styles.keyCtl} ${isDown('Digit1') ? styles.keyDown : ''}`} {...tap('Digit1')}>1<small>{t('typing.bendDown')}</small></button>
          <button className={`${styles.keyCap} ${styles.keyCtl} ${isDown('Digit2') ? styles.keyDown : ''}`} {...tap('Digit2')}>2<small>{t('typing.bendUp')}</small></button>
          {['Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8'].map((code, i) => (
            <button
              key={code}
              className={`${styles.keyCap} ${styles.keyCtl} ${modulation === [0, 25, 50, 75, 100, 127][i] && i > 0 ? styles.keyDown : ''}`}
              onPointerDown={() => typingKeyDown(code)}
            >
              {i + 3}
              <small>{i === 0 ? t('typing.modOff') : `${t('typing.mod')} ${[0, 25, 50, 75, 100, 127][i]}`}</small>
            </button>
          ))}
        </div>
        <div className={styles.keyRow}>
          <button className={`${styles.keyCap} ${styles.keyCtl} ${styles.keyWide} ${sustain ? styles.keyDown : ''}`} {...tap('Tab')}>Tab<small>{t('typing.sustain')}</small></button>
          {blackSlots.map((slot, i) =>
            slot ? (
              <button key={slot[0]} className={`${styles.keyCap} ${styles.keyBlack} ${isDown(slot[0]) ? styles.keyDown : ''}`} data-key={slot[0]} {...tap(slot[0])}>
                {slot[1]}
                <small>{noteLabel(slot[2])}</small>
              </button>
            ) : (
              <div key={`gap-${i}`} className={styles.keyGap} />
            ),
          )}
        </div>
        <div className={styles.keyRow}>
          <div className={styles.keyHalf} />
          {WHITE_KEYS.map(([code, label, offset]) => (
            <button key={code} className={`${styles.keyCap} ${styles.keyWhite} ${isDown(code) ? styles.keyDown : ''}`} data-key={code} {...tap(code)}>
              {label}
              <small>{noteLabel(offset)}</small>
            </button>
          ))}
        </div>
        <div className={styles.keyRow}>
          <div className={styles.keyGap} />
          <button className={`${styles.keyCap} ${styles.keyCtl}`} onPointerDown={() => typingKeyDown('KeyZ')} data-key="KeyZ">Z<small>{t('typing.octaveDown')}</small></button>
          <button className={`${styles.keyCap} ${styles.keyCtl}`} onPointerDown={() => typingKeyDown('KeyX')} data-key="KeyX">X<small>{t('typing.octaveUp')}</small></button>
          <button className={`${styles.keyCap} ${styles.keyCtl}`} onPointerDown={() => typingKeyDown('KeyC')} data-key="KeyC">C<small>{t('typing.velocityDown')}</small></button>
          <button className={`${styles.keyCap} ${styles.keyCtl}`} onPointerDown={() => typingKeyDown('KeyV')} data-key="KeyV">V<small>{t('typing.velocityUp')}</small></button>
        </div>
      </div>
    </div>
  );
}

function PianoView() {
  const [from, setFrom] = useState(36);
  return (
    <>
      <div
        style={{ flex: 1, minHeight: 0, display: 'flex' }}
        onWheel={(e) => setFrom((f) => Math.max(0, Math.min(84, f + (e.deltaY > 0 ? 12 : -12))))}
      >
        <PianoKeyboard from={from} octaves={4} />
      </div>
      <div className={styles.pianoBar}>
        <button className={styles.iconButton} aria-label={t('typing.octaveDown')} onClick={() => setFrom((f) => Math.max(0, f - 12))}>
          <Icon name="chevronLeft" size={12} />
        </button>
        <span data-testid="piano-range">{midiNoteName(from)} – {midiNoteName(Math.min(127, from + 48))}</span>
        <button className={styles.iconButton} aria-label={t('typing.octaveUp')} onClick={() => setFrom((f) => Math.min(84, f + 12))}>
          <Icon name="chevronRight" size={12} />
        </button>
        <span style={{ flex: 'none' }}>{t('typing.pianoHint')}</span>
      </div>
    </>
  );
}

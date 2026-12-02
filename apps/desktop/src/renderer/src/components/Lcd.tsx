import { setKey, setTempo, setTimeSignature } from '@gbr/model';
import {
  NOTE_NAMES_FLAT, NOTE_NAMES_SHARP, TEMPO_MAX, TEMPO_MIN, TIME_SIGNATURES, barPositionToTicks, formatBarPosition, formatTimecode,
  keyLabel, secondsToTimecode, ticksPerBar, ticksToBarPosition,
} from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { type ReactNode, useRef, useState } from 'react';
import { t } from '../i18n';
import { edit, endGesture, useProject } from '../state/project';
import { transportActions, useTransport } from '../state/transport';
import { type LcdMode, useUi } from '../state/ui';
import { type MenuEntry, showContextMenu } from './Menu';
import styles from './Shell.module.css';

const MODES: LcdMode[] = ['beatsProject', 'beatsTime', 'beats', 'time'];

/** Parses "5 3 2 120", "5.3.2.120" or "5" into a bar position (missing parts = 1). */
export function parsePosition(text: string): { bar: number; beat: number; division: number; tick: number } | null {
  const parts = text.trim().split(/[\s.:,]+/).filter(Boolean).map(Number);
  if (parts.length === 0 || parts.some((n) => !Number.isFinite(n) || n < 1)) return null;
  const [bar, beat = 1, division = 1, tick = 1] = parts;
  return { bar: Math.floor(bar!), beat: Math.floor(beat), division: Math.floor(division), tick: Math.min(240, Math.floor(tick)) };
}

const taps: number[] = [];
/** Tap Tempo: the average of the last few taps, reset after a 2.5 s pause. */
export function tapTempo(): number | null {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1]! > 2500) taps.length = 0;
  taps.push(now);
  if (taps.length > 6) taps.shift();
  if (taps.length < 2) return null;
  const bpm = 60000 / ((now - taps[0]!) / (taps.length - 1));
  return Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, Math.round(bpm)));
}

function applyTempo(bpm: number, coalesce?: string): void {
  edit(t('undo.tempo'), (d) => setTempo(d, bpm), { coalesce });
}

interface FieldProps {
  children: ReactNode;
  label: ReactNode;
  testId: string;
  /** Vertical drag: called with the number of steps moved since the drag began. */
  onDrag?: (steps: number, fine: boolean) => void;
  onDragEnd?: () => void;
  /** Double-click to type. Returns the current text; onCommit receives the typed text. */
  editText?: () => string;
  onCommit?: (text: string) => void;
  onClick?: (e: React.MouseEvent) => void;
  big?: boolean;
  className?: string;
  title?: string;
}

/** One LCD readout: drag vertically to change it, double-click to type a value. */
function Field({ children, label, testId, onDrag, onDragEnd, editText, onCommit, onClick, big, className, title }: FieldProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  return (
    <div
      className={`${styles.lcdField} ${onDrag ? styles.lcdDraggable : ''}`}
      title={title}
      onPointerDown={(e) => {
        if (!onDrag || editing !== null || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        if (!drag.current || !onDrag) return;
        const steps = Math.trunc((drag.current.y - e.clientY) / 4);
        if (steps !== 0 || drag.current.moved) {
          drag.current.moved = true;
          onDrag(steps, e.shiftKey);
        }
      }}
      onPointerUp={(e) => {
        const moved = drag.current?.moved;
        drag.current = null;
        if (moved) onDragEnd?.();
        else onClick?.(e);
      }}
      onDoubleClick={() => editText && setEditing(editText())}
    >
      {editing !== null ? (
        <input
          className={styles.lcdInput}
          autoFocus
          value={editing}
          aria-label={typeof label === 'string' ? label : testId}
          data-testid={`${testId}-input`}
          onChange={(e) => setEditing(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => setEditing(null)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              onCommit?.(editing);
              setEditing(null);
            } else if (e.key === 'Escape') setEditing(null);
          }}
        />
      ) : (
        <div className={`${big ? styles.lcdDigits : styles.lcdSmall} ${className ?? ''}`} data-testid={testId}>{children}</div>
      )}
      <div className={styles.lcdLabels}>{label}</div>
    </div>
  );
}

export function Lcd() {
  const mode = useUi((s) => s.lcdMode);
  const setMode = useUi((s) => s.setLcdMode);
  const tempo = useProject((s) => s.doc.tempo[0]?.bpm ?? 120);
  const key = useProject((s) => s.doc.key);
  const ts = useProject((s) => s.doc.timeSignature);
  const tick = useTransport((s) => s.tick);
  const seconds = useTransport((s) => s.seconds);
  const countIn = useTransport((s) => s.countIn);
  const midiActive = useTransport((s) => s.midiActive);
  const cpu = useTransport((s) => s.cpu);
  const [showCpu, setShowCpu] = useState(false);
  const dragStart = useRef<{ tempo: number; tick: number } | null>(null);

  const pos = ticksToBarPosition(Math.max(0, tick), ts);
  const position = formatBarPosition(pos);
  const time = formatTimecode(secondsToTimecode(seconds));
  const showBeats = mode !== 'time';
  const showTime = mode === 'time' || mode === 'beatsTime';
  const showProject = mode === 'beatsProject';

  const tap = () => {
    const bpm = tapTempo();
    if (bpm !== null) applyTempo(bpm, 'tap-tempo');
  };

  const menu = (): MenuEntry[] => [
    ...MODES.map((m) => ({ kind: 'action' as const, label: t(`cmd.lcd.${m}`), checked: m === mode, run: () => setMode(m) })),
    { kind: 'separator' as const },
    { kind: 'action' as const, label: t('lcd.showCpu'), checked: showCpu, run: () => setShowCpu((v) => !v) },
    { kind: 'action' as const, label: t('lcd.tapTempo'), run: tap },
  ];

  const keyMenu = (e: React.MouseEvent) => {
    const flats = new Set([1, 3, 6, 8, 10]);
    const items: MenuEntry[] = [];
    for (const m of ['major', 'minor'] as const) {
      items.push({ kind: 'label', label: t(m === 'major' ? 'chooser.major' : 'chooser.minor') });
      for (let root = 0; root < 12; root++) {
        const name = flats.has(root) ? `${NOTE_NAMES_SHARP[root]} / ${NOTE_NAMES_FLAT[root]}` : NOTE_NAMES_SHARP[root]!;
        items.push({
          kind: 'action',
          label: `${name} ${m === 'major' ? 'maj' : 'min'}`,
          checked: key.root === root && key.mode === m,
          run: () => edit(t('undo.key'), (d) => setKey(d, root, m)),
        });
      }
    }
    showContextMenu(e, items);
  };

  const signatureMenu = (e: React.MouseEvent) =>
    showContextMenu(
      e,
      TIME_SIGNATURES.map(([n, dd]) => ({
        kind: 'action' as const,
        label: `${n}/${dd}`,
        checked: ts.numerator === n && ts.denominator === dd,
        run: () => edit(t('undo.timeSignature'), (d) => setTimeSignature(d, n, dd)),
      })),
    );

  return (
    <div className={styles.lcd} data-qh="lcd" role="group" aria-label="LCD" onContextMenu={(e) => showContextMenu(e, menu())} data-testid="lcd" data-mode={mode}>
      <button className={styles.lcdMode} aria-label={t('menu.lcdMode')} title={t('menu.lcdMode')} onClick={(e) => showContextMenu(e, menu())}>
        <Icon name={mode === 'time' ? 'clock' : 'note'} size={14} />
      </button>
      {showBeats ? (
        <Field
          big
          testId="lcd-position"
          className={countIn > 0 ? styles.lcdCountIn : ''}
          label={<><span>bar</span><span>beat</span><span>div</span><span>tick</span></>}
          onDrag={(steps) => {
            if (!dragStart.current) dragStart.current = { tempo, tick: Math.max(0, tick) };
            const bar = ticksPerBar(ts);
            transportActions.locate(Math.max(0, Math.floor(dragStart.current.tick / bar) + steps) * bar);
          }}
          onDragEnd={() => {
            dragStart.current = null;
          }}
          editText={() => `${pos.bar} ${pos.beat} ${pos.division} ${pos.tick}`}
          onCommit={(text) => {
            const parsed = parsePosition(text);
            if (parsed) transportActions.locate(barPositionToTicks(parsed, ts));
          }}
        >
          {position}
        </Field>
      ) : null}
      {showTime ? (
        <Field big={mode === 'time'} testId="lcd-time" label={<><span>hr</span><span>min</span><span>sec</span><span>fr</span></>}>
          {time}
        </Field>
      ) : null}
      {showProject ? (
        <>
          <Field
            testId="lcd-tempo"
            title={t('lcd.tempoHelp')}
            label={<button className={styles.lcdTap} onClick={tap} data-testid="lcd-tap" title={t('lcd.tapTempo')}>tempo</button>}
            onDrag={(steps, fine) => {
              if (!dragStart.current) dragStart.current = { tempo, tick };
              const next = dragStart.current.tempo + steps * (fine ? 0.1 : 1);
              applyTempo(Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, Math.round(next * 10) / 10)), 'lcd-tempo');
            }}
            onDragEnd={() => {
              dragStart.current = null;
              endGesture();
            }}
            editText={() => String(Math.round(tempo * 100) / 100)}
            onCommit={(text) => {
              const bpm = Number(text.replace(',', '.'));
              if (Number.isFinite(bpm) && bpm >= TEMPO_MIN && bpm <= TEMPO_MAX) applyTempo(bpm);
            }}
          >
            {Math.round(tempo)}
          </Field>
          <Field
            testId="lcd-signature"
            label={<span>time</span>}
            onClick={signatureMenu}
            editText={() => `${ts.numerator}/${ts.denominator}`}
            onCommit={(text) => {
              const m = /^\s*(\d{1,2})\s*\/\s*(2|4|8|16)\s*$/.exec(text);
              if (m) edit(t('undo.timeSignature'), (d) => setTimeSignature(d, Number(m[1]), Number(m[2]) as 2 | 4 | 8 | 16));
            }}
          >
            {ts.numerator}/{ts.denominator}
          </Field>
          <Field testId="lcd-key" label={<span>key</span>} onClick={keyMenu}>
            {keyLabel(key)}
          </Field>
        </>
      ) : null}
      {showCpu ? (
        <div className={styles.lcdField} data-qh="cpu">
          <div className={styles.lcdSmall} data-testid="lcd-cpu">{cpu}%</div>
          <div className={styles.lcdLabels}><span>cpu</span></div>
        </div>
      ) : null}
      <div className={`${styles.lcdDot} ${midiActive ? styles.lcdDotOn : ''}`} data-qh="midiDot" data-testid="midi-dot" data-active={midiActive} />
    </div>
  );
}

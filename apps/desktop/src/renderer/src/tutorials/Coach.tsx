import { midiNoteName } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import dialogStyles from '../components/Dialogs.module.css';
import { currentWatch, finishTutorial, nextStep, previousStep, useCoach } from './engine';
import styles from './Tutorials.module.css';

/** A coach button: a mouse click hands the keyboard back to the app so notes and Space keep working. */
function act(run: () => void) {
  return (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    run();
  };
}

function findTarget(target: string | string[] | undefined): Element | null {
  if (!target) return null;
  for (const selector of Array.isArray(target) ? target : [target]) {
    for (const el of document.querySelectorAll(selector)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MARGIN = 24;
/** Below the menu bar and control bar. */
const TOP = 96;

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
};

/**
 * Where the coach goes: the corner that covers least of what the user has to click. The spotlit control
 * counts most, then notifications (which would cover the coach's own buttons), then the buttons and fields
 * of an open dialog (Compose, Export...).
 */
function place(size: { w: number; h: number }, target: Box | null): { x: number; y: number } {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const right = W - MARGIN - size.w;
  const bottom = H - MARGIN - size.h;
  const corners = [
    { x: right, y: bottom },
    { x: right, y: TOP },
    { x: MARGIN, y: bottom },
    { x: MARGIN, y: TOP },
  ];
  const controls: Box[] = [];
  const modal = document.querySelector('[aria-modal="true"]');
  if (modal) for (const el of modal.querySelectorAll('button, input, textarea, select, [role="option"]')) controls.push(boxOf(el));
  const toasts = [...document.querySelectorAll('[data-testid="toasts"] > *')].map(boxOf);
  let best = corners[0]!;
  let bestScore = Infinity;
  for (const c of corners) {
    const box = { ...c, ...size };
    let score = target ? overlap(box, target) * 20 : 0;
    for (const b of toasts) score += overlap(box, b) * 5;
    for (const b of controls) score += overlap(box, b);
    if (score < bestScore - 1) {
      best = c;
      bestScore = score;
    }
  }
  return { x: Math.max(0, best.x), y: Math.max(0, best.y) };
}

/** The floating coach that walks through a tutorial, ringing the control each step is about. */
export function Coach() {
  const tutorial = useCoach((s) => s.tutorial);
  const step = useCoach((s) => s.step);
  const passed = useCoach((s) => s.passed);
  useCoach((s) => s.tick);
  const viewName = useUi((s) => s.view);
  const panel = useRef<HTMLDivElement>(null);
  const [ring, setRing] = useState<Box | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [small, setSmall] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = tutorial?.steps[step];

  // Follow the target as panes open, windows move and the page scrolls.
  useEffect(() => {
    if (!current) return;
    let raf = 0;
    let last = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const el = findTarget(current.target);
      const box = el ? boxOf(el) : null;
      const p = panel.current;
      const at = p ? place({ w: p.offsetWidth, h: p.offsetHeight }, box) : null;
      const key = `${box ? `${box.x},${box.y},${box.w},${box.h}` : '-'}|${at ? `${at.x},${at.y}` : '-'}`;
      if (key === last) return;
      last = key;
      setRing(box);
      setPos(at);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [current, small]);

  if (!tutorial || !current || viewName === 'lesson') return null;
  const total = tutorial.steps.length;
  const base = `tutorials.${tutorial.id}`;
  const isLast = step + 1 >= total;
  const notes = current.done ? (currentWatch()?.notes ?? []) : [];
  const showMe = current.showMe;

  return (
    <>
      {ring && !passed ? <div className={styles.ring} style={{ left: ring.x - 5, top: ring.y - 5, width: ring.w + 10, height: ring.h + 10 }} data-testid="coach-ring" aria-hidden="true" /> : null}
      <div
        ref={panel}
        className={`${styles.coach} ${small ? styles.coachSmall : ''}`}
        style={pos ? { left: pos.x, top: pos.y } : { right: MARGIN, bottom: MARGIN }}
        role="dialog"
        aria-label={t('tutorials.coachLabel', { name: t(`${base}.title`) })}
        data-testid="coach"
        data-tutorial={tutorial.id}
        data-step={current.key}
        data-passed={passed}
        data-keep-typing=""
      >
        <div className={styles.coachHead}>
          <Icon name={tutorial.icon} size={14} />
          <span className={styles.coachName}>{t(`${base}.title`)}</span>
          <span className={styles.coachCount}>{t('tutorials.stepOf', { n: step + 1, total })}</span>
          <button
            className={styles.coachClose}
            onClick={act(() => setSmall((v) => !v))}
            aria-label={t(small ? 'tutorials.expand' : 'tutorials.minimise')}
            aria-expanded={!small}
            title={t(small ? 'tutorials.expand' : 'tutorials.minimise')}
            data-testid="coach-minimise"
          >
            <Icon name={small ? 'maximize' : 'minimize'} size={12} />
          </button>
          <button className={styles.coachClose} onClick={act(() => finishTutorial(false))} aria-label={t('tutorials.close')} title={t('tutorials.close')} data-testid="coach-close">
            <Icon name="close" size={12} />
          </button>
        </div>
        <div className={styles.progress} aria-hidden="true">
          <div style={{ width: `${((step + (passed ? 1 : 0)) / total) * 100}%` }} />
        </div>
        {small ? (
          <div className={styles.smallTitle} aria-live="polite">
            {passed ? <Icon name="check" size={12} /> : null} {t(`${base}.steps.${current.key}.title`)}
          </div>
        ) : null}
        <div aria-live="polite" hidden={small}>
          <h3 className={styles.coachTitle}>{t(`${base}.steps.${current.key}.title`)}</h3>
          <p className={styles.coachBody}>{t(`${base}.steps.${current.key}.body`)}</p>
        </div>
        {!small && current.keys ? (
          <div className={styles.keys} aria-label={t('tutorials.keys')}>
            {current.keys.map((k, i) =>
              k === '+' || k === '·' || k === '…' ? (
                <span key={i} className={styles.joiner}>{k}</span>
              ) : (
                <kbd key={i} className={styles.kbd}>{k}</kbd>
              ),
            )}
          </div>
        ) : null}
        {!small && notes.length > 0 && !passed ? (
          <div className={styles.heard} data-testid="coach-heard">
            {t('tutorials.heard')} {notes.slice(-10).map((n) => midiNoteName(n)).join(' ')}
          </div>
        ) : null}
        {!small && passed ? (
          <div className={styles.passed} role="status" data-testid="coach-passed">
            <Icon name="check" size={14} /> {t('tutorials.nice')}
          </div>
        ) : null}
        <div className={styles.coachButtons} hidden={small}>
          <span>
            {step > 0 ? <button className={dialogStyles.button} onClick={act(previousStep)} data-testid="coach-back">{t('tour.back')}</button> : null}
          </span>
          <span className={styles.coachRight}>
            {showMe && !passed ? (
              <button
                className={dialogStyles.button}
                disabled={busy}
                onClick={act(() => {
                  setBusy(true);
                  void Promise.resolve(showMe())
                    .catch(() => undefined)
                    .finally(() => setBusy(false));
                })}
                data-testid="coach-show"
              >
                {t('tutorials.showMe')}
              </button>
            ) : null}
            {current.done ? (
              <button className={dialogStyles.button} onClick={act(nextStep)} disabled={passed} data-testid="coach-skip">{t('tutorials.skip')}</button>
            ) : (
              <button className={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={act(nextStep)} data-testid="coach-next">
                {isLast ? t('tutorials.finish') : t('tour.next')}
              </button>
            )}
          </span>
        </div>
      </div>
    </>
  );
}

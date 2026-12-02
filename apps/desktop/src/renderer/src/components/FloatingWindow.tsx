import { Icon } from '@gbr/ui-kit';
import { type CSSProperties, type ReactNode, useRef, useState } from 'react';
import { t } from '../i18n';
import styles from './Floating.module.css';

interface FloatingWindowProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  initial: { x: number; y: number };
  focused?: boolean;
  onFocus?: () => void;
  /** Extra buttons shown at the left of the title bar. */
  tools?: ReactNode;
  resizable?: boolean;
  /** Drag the window by its content as well as its title bar. */
  dragAnywhere?: boolean;
  style?: CSSProperties;
  testId?: string;
}

/** A draggable in-app window (Musical Typing, keyboard, tuner, plug-in editors). */
export function FloatingWindow({ title, onClose, children, initial, focused, onFocus, tools, resizable, dragAnywhere, style, testId }: FloatingWindowProps) {
  const [pos, setPos] = useState(initial);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  return (
    <div
      className={`${styles.window} ${focused ? styles.focused : ''} ${resizable ? styles.resizable : ''}`}
      style={{ left: pos.x, top: pos.y, ...style }}
      role="dialog"
      aria-label={title}
      data-testid={testId}
      data-floating="true"
      onPointerDownCapture={onFocus}
    >
      <div
        className={styles.titleBar}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setPos({
            x: Math.max(-200, Math.min(window.innerWidth - 80, e.clientX - drag.current.dx)),
            y: Math.max(0, Math.min(window.innerHeight - 30, e.clientY - drag.current.dy)),
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        {tools}
        <span className={styles.titleText}>{title}</span>
        <button className={styles.iconButton} aria-label={t('common.close')} onClick={onClose}>
          <Icon name="close" size={12} />
        </button>
      </div>
      <div
        className={styles.body}
        style={dragAnywhere ? { cursor: 'grab' } : undefined}
        onPointerDown={(e) => {
          // Windows like the movie can be dragged by their content too (but not near the resize corner).
          if (!dragAnywhere || (e.target as HTMLElement).closest('button, input, select, textarea')) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (resizable && e.clientX > r.right - 18 && e.clientY > r.bottom - 18) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
        }}
        onPointerMove={(e) => {
          if (!dragAnywhere || !drag.current) return;
          setPos({
            x: Math.max(-200, Math.min(window.innerWidth - 80, e.clientX - drag.current.dx)),
            y: Math.max(0, Math.min(window.innerHeight - 30, e.clientY - drag.current.dy)),
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        {children}
      </div>
    </div>
  );
}

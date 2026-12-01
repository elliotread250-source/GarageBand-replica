import { useRef, useState } from 'react';
import styles from './Shell.module.css';

interface SplitterProps {
  /** 'v' = vertical line dragged horizontally; 'h' = horizontal line dragged vertically. */
  axis: 'v' | 'h';
  /** Current size of the pane being resized, in px. */
  size: number;
  /** +1 if dragging right/down grows the pane, -1 if it shrinks it. */
  direction: 1 | -1;
  min: number;
  max: number;
  onResize: (px: number) => void;
  label: string;
}

export function Splitter({ axis, size, direction, min, max, onResize, label }: SplitterProps) {
  const start = useRef<{ pos: number; size: number } | null>(null);
  const [active, setActive] = useState(false);
  const clampSize = (v: number) => Math.max(min, Math.min(max, v));

  return (
    <div
      role="separator"
      aria-orientation={axis === 'v' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={Math.round(size)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={`${axis === 'v' ? styles.splitterV : styles.splitterH} ${active ? styles.splitterActive : ''}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { pos: axis === 'v' ? e.clientX : e.clientY, size };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const delta = (axis === 'v' ? e.clientX : e.clientY) - start.current.pos;
        onResize(clampSize(start.current.size + delta * direction));
      }}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId);
        start.current = null;
        setActive(false);
      }}
      onKeyDown={(e) => {
        const grow = axis === 'v' ? 'ArrowRight' : 'ArrowDown';
        const shrink = axis === 'v' ? 'ArrowLeft' : 'ArrowUp';
        if (e.key === grow) onResize(clampSize(size + 16 * direction));
        else if (e.key === shrink) onResize(clampSize(size - 16 * direction));
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}

import { useRef, useState } from 'react';

export interface KnobProps {
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  onChange: (value: number) => void;
  /** Called when a drag or wheel gesture ends (for undo grouping). */
  onCommit?: () => void;
  label: string;
  format?: (value: number) => string;
  size?: number;
  /** Integer steps (e.g. pan -64..63). */
  step?: number;
  /** Draw the value arc from the centre (pan) instead of from the minimum. */
  bipolar?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Rotary control. Drag vertically (Shift = fine), mouse wheel, arrow keys,
 * double-click or Ctrl+click to reset. 270 degree sweep.
 */
export function Knob({ value, min, max, defaultValue, onChange, onCommit, label, format, size = 22, step, bipolar, className, testId }: KnobProps) {
  const start = useRef<{ y: number; value: number } | null>(null);
  const [active, setActive] = useState(false);
  const range = max - min;
  const clampValue = (v: number) => {
    const c = Math.max(min, Math.min(max, v));
    return step ? Math.round(c / step) * step : c;
  };
  const norm = (value - min) / range;
  const angle = -135 + norm * 270;
  const r = size / 2 - 2;
  const cx = size / 2;
  const cy = size / 2;
  const polar = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)] as const;
  };
  const arcFrom = bipolar ? 0 : -135;
  const [ax, ay] = polar(arcFrom);
  const [bx, by] = polar(angle);
  const large = Math.abs(angle - arcFrom) > 180 ? 1 : 0;
  const sweep = angle > arcFrom ? 1 : 0;
  const text = format ? format(value) : String(Math.round(value * 100) / 100);

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={text}
      title={`${label}: ${text}`}
      className={className}
      data-testid={testId}
      style={{ width: size, height: size, flex: 'none', touchAction: 'none', cursor: active ? 'ns-resize' : 'default' }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (e.ctrlKey) {
          onChange(defaultValue);
          onCommit?.();
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, value };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const fine = e.shiftKey ? 0.1 : 1;
        const delta = ((start.current.y - e.clientY) / 150) * range * fine;
        onChange(clampValue(start.current.value + delta));
      }}
      onPointerUp={() => {
        if (!start.current) return;
        start.current = null;
        setActive(false);
        onCommit?.();
      }}
      onDoubleClick={() => {
        onChange(defaultValue);
        onCommit?.();
      }}
      onWheel={(e) => {
        onChange(clampValue(value + (e.deltaY < 0 ? 1 : -1) * (step ?? range / 100) * (e.shiftKey ? 1 : 2)));
      }}
      onKeyDown={(e) => {
        const inc = step ?? range / 100;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(clampValue(value + inc));
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(clampValue(value - inc));
        else if (e.key === 'Home') onChange(min);
        else if (e.key === 'End') onChange(max);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyUp={() => onCommit?.()}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={cx} cy={cy} r={r} fill="#2a2a2d" stroke="#151517" strokeWidth="1" />
        {Math.abs(angle - arcFrom) > 0.5 ? (
          <path d={`M ${ax} ${ay} A ${r} ${r} 0 ${large} ${sweep} ${bx} ${by}`} fill="none" stroke="var(--accent)" strokeWidth="2" />
        ) : null}
        <circle cx={cx} cy={cy} r={r - 3.5} fill="url(#gbr-knob-face)" />
        <line x1={cx} y1={cy} x2={cx + (r - 4) * Math.sin((angle * Math.PI) / 180)} y2={cy - (r - 4) * Math.cos((angle * Math.PI) / 180)} stroke="#f2f2f7" strokeWidth="1.6" strokeLinecap="round" />
        <defs>
          <radialGradient id="gbr-knob-face" cx="40%" cy="35%" r="70%">
            <stop offset="0" stopColor="#6a6a70" />
            <stop offset="1" stopColor="#3a3a3e" />
          </radialGradient>
        </defs>
      </svg>
    </div>
  );
}

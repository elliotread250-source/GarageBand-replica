import { CHORD_SHAPES } from '@gbr/content';

/** A chord diagram: strings run up and down (low E on the left), dots carry finger numbers. */
export function ChordGrid({ symbol, scale = 1, active = false, leftHanded = false }: { symbol: string; scale?: number; active?: boolean; leftHanded?: boolean }) {
  const shape = CHORD_SHAPES[symbol];
  const w = 96;
  const h = 124;
  if (!shape) {
    return (
      <svg width={w * scale} height={h * scale} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={symbol}>
        <text x={w / 2} y={h / 2} textAnchor="middle" fontSize={20} fill="currentColor">{symbol}</text>
      </svg>
    );
  }
  const fretted = shape.frets.filter((f): f is number => f !== null && f > 0);
  const base = shape.barre ?? (Math.max(0, ...fretted) > 4 ? Math.min(...fretted) : 1);
  const left = 18;
  const step = 13;
  const top = 34;
  const row = 17;
  const xOf = (i: number) => left + (leftHanded ? 5 - i : i) * step;
  const ink = active ? '#0a84ff' : 'currentColor';
  const dot = active ? '#0a84ff' : '#8e8e93';
  return (
    <svg width={w * scale} height={h * scale} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${symbol} chord`} data-chord={symbol} data-active={active ? '' : undefined}>
      <text x={w / 2} y={14} textAnchor="middle" fontSize={14} fontWeight={700} fill={ink}>{symbol}</text>
      {base > 1 ? <text x={left - 6} y={top + row * 0.7} textAnchor="end" fontSize={10} fill="currentColor">{base}fr</text> : <rect x={left} y={top - 3} width={step * 5} height={3} fill="currentColor" />}
      {[0, 1, 2, 3, 4, 5].map((i) => <line key={i} x1={xOf(i)} x2={xOf(i)} y1={top} y2={top + row * 5} stroke="currentColor" strokeWidth={1} />)}
      {[0, 1, 2, 3, 4, 5].map((r) => <line key={r} x1={left} x2={left + step * 5} y1={top + r * row} y2={top + r * row} stroke="currentColor" strokeWidth={1} />)}
      {shape.barre ? (() => {
        const strings = shape.fingers.map((f, i) => (f === 1 && shape.frets[i] === shape.barre ? i : -1)).filter((i) => i >= 0);
        const a = xOf(Math.min(...strings));
        const b = xOf(Math.max(...strings));
        return <rect x={Math.min(a, b) - 5} y={top + row * (shape.barre - base) + 3} width={Math.abs(b - a) + 10} height={row - 6} rx={5} fill={dot} />;
      })() : null}
      {shape.frets.map((f, i) => {
        const x = xOf(i);
        if (f === null) return <text key={i} x={x} y={top - 7} textAnchor="middle" fontSize={10} fill="currentColor">×</text>;
        if (f === 0) return <circle key={i} cx={x} cy={top - 10} r={3.5} fill="none" stroke="currentColor" />;
        const y = top + row * (f - base) + row / 2;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={6} fill={dot} />
            <text x={x} y={y + 3.5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#fff">{shape.fingers[i] ?? ''}</text>
          </g>
        );
      })}
    </svg>
  );
}

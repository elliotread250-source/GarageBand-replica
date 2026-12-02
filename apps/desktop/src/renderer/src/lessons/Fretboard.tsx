export interface FretDot {
  string: number;
  fret: number;
  finger?: number;
  colour: string;
}

const MARKERS = [3, 5, 7, 9, 15, 17];

/**
 * An on-screen fretboard. Top-down view puts string 1 (high E) at the top, like tab; player's view flips it,
 * as you see the neck while playing. Left-handed mode mirrors the neck.
 */
export function Fretboard({ dots, frets = 15, leftHanded = false, playerView = false, height = 150, testId }: { dots: readonly FretDot[]; frets?: number; leftHanded?: boolean; playerView?: boolean; height?: number; testId?: string }) {
  const nut = 46;
  const W = nut + 10 + frets * 56;
  const pad = 16;
  const gap = (height - 2 * pad) / 5;
  const fretW = 56;
  const X = (x: number) => (leftHanded ? W - x : x);
  const yOf = (s: number) => pad + (playerView ? 6 - s : s - 1) * gap;
  const fretX = (f: number) => nut + f * fretW;
  const dotX = (f: number) => (f === 0 ? nut - 18 : fretX(f) - fretW / 2);
  return (
    <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} preserveAspectRatio="xMidYMid meet" data-testid={testId} data-left-handed={leftHanded ? '' : undefined} data-player-view={playerView ? '' : undefined} role="img" aria-label="Fretboard">
      <rect x={Math.min(X(nut), X(W - 8))} y={pad - 6} width={W - nut - 8} height={height - 2 * pad + 12} fill="#3a2a1c" rx={3} />
      {MARKERS.filter((m) => m <= frets).map((m) => <circle key={m} cx={X(fretX(m) - fretW / 2)} cy={height / 2} r={5} fill="#cdbb9a" opacity={0.6} />)}
      {frets >= 12 ? (
        <>
          <circle cx={X(fretX(12) - fretW / 2)} cy={pad + gap * 1.5} r={5} fill="#cdbb9a" opacity={0.6} />
          <circle cx={X(fretX(12) - fretW / 2)} cy={pad + gap * 3.5} r={5} fill="#cdbb9a" opacity={0.6} />
        </>
      ) : null}
      <rect x={X(nut) - (leftHanded ? 0 : 5)} y={pad - 6} width={5} height={height - 2 * pad + 12} fill="#eee" />
      {Array.from({ length: frets }, (_, i) => i + 1).map((f) => (
        <g key={f}>
          <line x1={X(fretX(f))} x2={X(fretX(f))} y1={pad - 6} y2={height - pad + 6} stroke="#aaa" strokeWidth={2} />
          {[3, 5, 7, 9, 12, 15].includes(f) ? <text x={X(fretX(f) - fretW / 2)} y={height - 1} textAnchor="middle" fontSize={10} fill="#999">{f}</text> : null}
        </g>
      ))}
      {[1, 2, 3, 4, 5, 6].map((s) => (
        <line key={s} x1={X(nut - 30)} x2={X(W - 10)} y1={yOf(s)} y2={yOf(s)} stroke="#ddd" strokeWidth={0.8 + s * 0.35} />
      ))}
      {dots.map((d, i) => (
        <g key={i} data-dot={`${d.string}:${d.fret}`}>
          {d.fret === 0 ? (
            <circle cx={X(dotX(0))} cy={yOf(d.string)} r={9} fill="none" stroke={d.colour} strokeWidth={3} />
          ) : (
            <circle cx={X(dotX(d.fret))} cy={yOf(d.string)} r={11} fill={d.colour} />
          )}
          {d.finger !== undefined && d.fret > 0 ? <text x={X(dotX(d.fret))} y={yOf(d.string) + 4.5} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">{d.finger}</text> : null}
        </g>
      ))}
    </svg>
  );
}

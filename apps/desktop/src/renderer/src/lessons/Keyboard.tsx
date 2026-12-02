import { liveNoteOff, liveNoteOn } from '../audio/live-notes';

const BLACK = new Set([1, 3, 6, 8, 10]);
const WHITE_W = 22;

export interface LitKey {
  colour: string;
  finger?: number;
}

/** An on-screen piano: lit keys show the colour and finger number; clicking a key plays it. */
export function Keyboard({ lo, hi, lit, height = 120, playable = true, testId }: { lo: number; hi: number; lit: ReadonlyMap<number, LitKey>; height?: number; playable?: boolean; testId?: string }) {
  const whites: number[] = [];
  for (let p = lo; p <= hi; p++) if (!BLACK.has(p % 12)) whites.push(p);
  const width = whites.length * WHITE_W;
  const blackH = height * 0.62;
  const xOfWhite = new Map(whites.map((p, i) => [p, i * WHITE_W]));
  const down = (p: number) => (e: React.PointerEvent) => {
    if (!playable) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    liveNoteOn(p, 0.8);
  };
  const up = (p: number) => () => playable && liveNoteOff(p);
  const label = (p: number, x: number, w: number, y: number, key: LitKey, black: boolean) =>
    key.finger !== undefined ? (
      <g>
        <circle cx={x + w / 2} cy={y} r={7.5} fill={black ? '#fff' : key.colour} />
        <text x={x + w / 2} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill={black ? key.colour : '#fff'}>{key.finger}</text>
      </g>
    ) : null;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="xMidYMid meet" data-testid={testId} role="img" aria-label="Keyboard">
      {whites.map((p) => {
        const x = xOfWhite.get(p)!;
        const key = lit.get(p);
        return (
          <g key={p} onPointerDown={down(p)} onPointerUp={up(p)} onPointerCancel={up(p)} data-key={p} data-lit={key ? key.colour : undefined}>
            <rect x={x + 0.5} y={0} width={WHITE_W - 1} height={height} rx={3} fill={key ? key.colour : '#f4f4f4'} stroke="#222" strokeWidth={1} />
            {p % 12 === 0 ? <text x={x + WHITE_W / 2} y={height - 6} textAnchor="middle" fontSize={8} fill={key ? '#fff' : '#888'}>C{Math.floor(p / 12) - 1}</text> : null}
            {key ? label(p, x, WHITE_W, height - 26, key, false) : null}
          </g>
        );
      })}
      {Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
        .filter((p) => BLACK.has(p % 12))
        .map((p) => {
          const left = xOfWhite.get(p - 1);
          if (left === undefined) return null;
          const x = left + WHITE_W - 7;
          const key = lit.get(p);
          return (
            <g key={p} onPointerDown={down(p)} onPointerUp={up(p)} onPointerCancel={up(p)} data-key={p} data-lit={key ? key.colour : undefined}>
              <rect x={x} y={0} width={14} height={blackH} rx={2} fill={key ? key.colour : '#1c1c1e'} stroke="#000" />
              {key ? label(p, x, 14, blackH - 14, key, true) : null}
            </g>
          );
        })}
    </svg>
  );
}

/** A range of whole octaves around some notes, at least `minOctaves` wide. */
export function keyRange(pitches: readonly number[], minOctaves = 2): [number, number] {
  if (pitches.length === 0) return [48, 83];
  let lo = Math.floor((Math.min(...pitches) - 1) / 12) * 12;
  let hi = Math.ceil((Math.max(...pitches) + 2) / 12) * 12 - 1;
  while ((hi - lo + 1) / 12 < minOctaves) {
    if (lo > 21) lo -= 12;
    else hi += 12;
  }
  return [Math.max(21, lo), Math.min(108, hi)];
}

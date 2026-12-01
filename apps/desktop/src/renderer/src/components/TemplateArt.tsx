import type { TemplateId } from '../state/ui';

/** Original flat illustrations for the New Project tiles. */
export function TemplateArt({ id, className }: { id: TemplateId; className?: string }) {
  const bg: Record<TemplateId, [string, string]> = {
    empty: ['#3d3d41', '#2a2a2d'],
    keyboard: ['#2f7d4a', '#1d4d30'],
    amp: ['#2d6fc4', '#1b4379'],
    voice: ['#7a4cc2', '#472a78'],
    hiphop: ['#c2572d', '#7a3219'],
    electronic: ['#1fa3a3', '#0f5e63'],
    songwriter: ['#c49a2d', '#7a5d17'],
  };
  const [c1, c2] = bg[id];
  return (
    <svg className={className} viewBox="0 0 124 84" aria-hidden="true">
      <defs>
        <linearGradient id={`g-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="1" stopColor={c2} />
        </linearGradient>
      </defs>
      <rect width="124" height="84" rx="7" fill={`url(#g-${id})`} />
      {id === 'empty' ? (
        <g stroke="#f2f2f7" strokeWidth="5" strokeLinecap="round" opacity=".85">
          <path d="M62 26v32M46 42h32" />
        </g>
      ) : null}
      {id === 'keyboard' ? (
        <g>
          <rect x="18" y="26" width="88" height="36" rx="4" fill="#f4f4f6" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={30.2 + i * 12.6} y="26" width="1" height="36" fill="#9a9aa0" />)}
          {[0, 1, 3, 4, 5].map((i) => <rect key={i} x={26.5 + i * 12.6} y="26" width="8" height="22" rx="1.5" fill="#1c1c1e" />)}
        </g>
      ) : null}
      {id === 'amp' ? (
        <g>
          <rect x="30" y="16" width="64" height="54" rx="6" fill="#1c1c1e" />
          <rect x="36" y="34" width="52" height="30" rx="3" fill="#5a4a36" />
          {[0, 1, 2, 3, 4].map((i) => <circle key={i} cx={42 + i * 10} cy="25" r="3" fill="#e9e3d2" />)}
          <circle cx="62" cy="49" r="11" fill="none" stroke="#2a2118" strokeWidth="3" />
        </g>
      ) : null}
      {id === 'voice' ? (
        <g>
          <rect x="52" y="12" width="20" height="38" rx="10" fill="#f2f2f7" />
          <path d="M42 40a20 20 0 0 0 40 0M62 60v12M50 72h24" fill="none" stroke="#f2f2f7" strokeWidth="4" strokeLinecap="round" />
          <path d="M56 22h12M56 29h12M56 36h12" stroke="#7a4cc2" strokeWidth="2" />
        </g>
      ) : null}
      {id === 'hiphop' ? (
        <g>
          {[0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => (
            <rect key={`${r}-${c}`} x={36 + c * 14} y={15 + r * 14} width="11" height="11" rx="2.5" fill={(r + c) % 3 === 0 ? '#ffd60a' : '#f2f2f7'} opacity={(r * 4 + c) % 5 === 0 ? 1 : 0.7} />
          )))}
        </g>
      ) : null}
      {id === 'electronic' ? (
        <g fill="none" stroke="#f2f2f7" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 42h14l6-20 10 40 10-48 10 56 8-36 6 8h32" />
        </g>
      ) : null}
      {id === 'songwriter' ? (
        <g>
          <path d="M70 34 100 10" stroke="#3b2a12" strokeWidth="6" strokeLinecap="round" />
          <path d="M74 30c7 7 2 16-6 17-3 15-13 27-27 27-10 0-17-7-17-17 0-14 12-24 27-27 1-8 10-13 17-6z" fill="#f0d9a6" stroke="#3b2a12" strokeWidth="3" />
          <circle cx="48" cy="52" r="7" fill="#3b2a12" />
        </g>
      ) : null}
    </svg>
  );
}

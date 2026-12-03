import type { ReactNode } from 'react';

/**
 * Original glyph set, drawn on a 16 px grid. Stroke glyphs use currentColor so
 * lit and unlit button states only change CSS colour.
 */
const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const f = { fill: 'currentColor', stroke: 'none' } as const;

const GLYPHS = {
  library: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" {...s} />
      <path d="M2 7.5h12M6.5 10h3" {...s} />
    </>
  ),
  help: (
    <>
      <circle cx="8" cy="8" r="6" {...s} />
      <path d="M6.2 6.3a1.9 1.9 0 1 1 2.7 1.8c-.6.3-.9.7-.9 1.3" {...s} />
      <circle cx="8" cy="11.4" r=".8" {...f} />
    </>
  ),
  knob: (
    <>
      <circle cx="8" cy="8" r="5.5" {...s} />
      <path d="M8 8 5.4 5.2" {...s} />
    </>
  ),
  scissors: (
    <>
      <circle cx="4.2" cy="4.5" r="1.8" {...s} />
      <circle cx="4.2" cy="11.5" r="1.8" {...s} />
      <path d="M5.8 5.5 14 11M5.8 10.5 14 5" {...s} />
    </>
  ),
  rewind: <path d="M8 3.5v9L2 8zM14 3.5v9L8 8z" {...f} />,
  forward: <path d="M8 3.5v9L14 8zM2 3.5v9L8 8z" {...f} />,
  stop: <rect x="3.5" y="3.5" width="9" height="9" rx="1" {...f} />,
  play: <path d="M4.5 2.8v10.4L13.5 8z" {...f} />,
  record: <circle cx="8" cy="8" r="5" {...f} />,
  cycle: (
    <>
      <path d="M3 9.5V7a2.5 2.5 0 0 1 2.5-2.5H12" {...s} />
      <path d="m10 2.5 2 2-2 2" {...s} />
      <path d="M13 6.5V9a2.5 2.5 0 0 1-2.5 2.5H4" {...s} />
      <path d="m6 13.5-2-2 2-2" {...s} />
    </>
  ),
  tuner: (
    <>
      <path d="M5.5 2v5a2.5 2.5 0 0 0 5 0V2" {...s} />
      <path d="M8 9.5V14" {...s} />
    </>
  ),
  metronome: (
    <>
      <path d="M5.5 2.5h5L13 13.5H3z" {...s} />
      <path d="M8 11 11.5 4" {...s} />
    </>
  ),
  notepad: (
    <>
      <path d="M3 2.5h7.5L13 5v8.5H3z" {...s} />
      <path d="M5.5 7h5M5.5 9.5h5" {...s} />
    </>
  ),
  loop: (
    <>
      <path d="M11.8 5.2A4.6 4.6 0 1 0 12.6 8" {...s} />
      <path d="M12.6 2.6v3h-3" {...s} />
    </>
  ),
  media: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" {...s} />
      <path d="M6.8 6v4l3.4-2z" {...f} />
    </>
  ),
  plus: <path d="M8 3v10M3 8h10" {...s} />,
  sparkle: <path d="M8 1.5l1.5 4.2 4.2 1.5-4.2 1.5L8 12.9l-1.5-4.2-4.2-1.5 4.2-1.5zM13 11l.6 1.6 1.6.6-1.6.6L13 15.4l-.6-1.6-1.6-.6 1.6-.6z" {...s} />,
  automation: (
    <>
      <path d="M2.5 11.5 6 5.5l4 4 3.5-5" {...s} />
      <circle cx="6" cy="5.5" r="1.3" {...f} />
      <circle cx="10" cy="9.5" r="1.3" {...f} />
    </>
  ),
  catch: (
    <>
      <path d="M8 2v12" {...s} />
      <path d="M4.5 2h7L8 6z" {...f} />
      <path d="m2.5 9 2 2-2 2M13.5 9l-2 2 2 2" {...s} />
    </>
  ),
  speaker: (
    <>
      <path d="M2.5 6.2h2.3L8 3.5v9L4.8 9.8H2.5z" {...f} />
      <path d="M10.3 5.8a3 3 0 0 1 0 4.4M12 4a5.4 5.4 0 0 1 0 8" {...s} />
    </>
  ),
  headphones: (
    <>
      <path d="M3 10V8a5 5 0 0 1 10 0v2" {...s} />
      <rect x="2.2" y="9" width="2.8" height="4.2" rx="1" {...f} />
      <rect x="11" y="9" width="2.8" height="4.2" rx="1" {...f} />
    </>
  ),
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" {...f} />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" {...s} />
    </>
  ),
  monitor: (
    <>
      <path d="M2 8c1.2-3 2.3-3 3.5 0s2.3 3 3.5 0" {...s} />
      <path d="M11 5a3.4 3.4 0 0 1 2.6 3.2c0 2.2-1.6 2.4-1.6 4.3" {...s} />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.2" {...s} />
      <path d="m10.2 10.2 3.3 3.3" {...s} />
    </>
  ),
  close: <path d="m4 4 8 8M12 4l-8 8" {...s} />,
  chevronDown: <path d="m4 6 4 4 4-4" {...s} />,
  chevronRight: <path d="m6 4 4 4-4 4" {...s} />,
  chevronLeft: <path d="m10 4-4 4 4 4" {...s} />,
  chevronUpDown: <path d="m5 6.5 3-3 3 3M5 9.5l3 3 3-3" {...s} />,
  gear: (
    <>
      <circle cx="8" cy="8" r="2.2" {...s} />
      <path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M12.4 3.6l-1.2 1.2M4.8 11.2l-1.2 1.2" {...s} />
    </>
  ),
  heart: <path d="M8 13.3S2.5 10 2.5 6.3A2.8 2.8 0 0 1 8 5a2.8 2.8 0 0 1 5.5 1.3C13.5 10 8 13.3 8 13.3z" {...f} />,
  note: (
    <>
      <ellipse cx="5.5" cy="11.5" rx="2.3" ry="1.8" {...f} />
      <path d="M7.8 11.5V3l4.7-1v3.2l-4.7 1" {...s} />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="5.8" {...s} />
      <path d="M8 4.8V8l2.2 1.5" {...s} />
    </>
  ),
  wave: <path d="M1.5 8h1.6M4.6 5v6M6.9 3v10M9.2 5.5v5M11.5 4v8M13.6 7v2" {...s} />,
  drum: (
    <>
      <ellipse cx="8" cy="5.5" rx="5.5" ry="2.3" {...s} />
      <path d="M2.5 5.5v5c0 1.3 2.5 2.3 5.5 2.3s5.5-1 5.5-2.3v-5" {...s} />
    </>
  ),
  mic: (
    <>
      <rect x="6" y="2" width="4" height="7.5" rx="2" {...f} />
      <path d="M3.8 7.8a4.2 4.2 0 0 0 8.4 0M8 12v2.2" {...s} />
    </>
  ),
  guitar: (
    <>
      <path d="M9.4 6.6 13.5 2.5" {...s} />
      <path d="M9.9 6.1c1 1 .3 2.3-.9 2.5-.4 2-1.800 4.400-4 4.400-1.500 0-2.500-1-2.500-2.500 0-2.200 2.400-3.600 4.400-4 .2-1.200 1.500-1.900 2.500-.9z" {...s} />
    </>
  ),
  keys: (
    <>
      <rect x="2" y="3.5" width="12" height="9" rx="1" {...s} />
      <path d="M6 3.500v9M10 3.500v9M4.800 3.500v5M8 3.500v5M11.200 3.500v5" {...s} />
    </>
  ),
  minimize: <path d="M3.5 8h9" {...s} strokeWidth={1.2} />,
  maximize: <rect x="3.5" y="3.5" width="9" height="9" {...s} strokeWidth={1.2} />,
  restore: (
    <>
      <rect x="3.500" y="5.500" width="7" height="7" {...s} strokeWidth={1.2} />
      <path d="M5.500 5.500v-2h7v7h-2" {...s} strokeWidth={1.2} />
    </>
  ),
  power: (
    <>
      <path d="M8 2.500v5" {...s} />
      <path d="M4.700 4.800a5 5 0 1 0 6.600 0" {...s} />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6" {...s} />
      <path d="M8 7.300v4" {...s} />
      <circle cx="8" cy="4.900" r=".85" {...f} />
    </>
  ),
  overflow: <path d="m4 4 3.500 4L4 12M8.500 4l3.500 4-3.500 4" {...s} />,
  check: <path d="m3.500 8.500 3 3 6-7" {...s} />,
  folder: <path d="M2 4.500h4l1.500 1.500H14v6.500H2z" {...s} />,
  star: <path d="m8 2 1.800 3.800 4.200.5-3.100 2.900.8 4.100L8 11.300l-3.700 2 .8-4.100L2 6.300l4.200-.5z" {...f} />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof GLYPHS;
export const ICON_NAMES = Object.keys(GLYPHS) as IconName[];

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" className={className}>
      {GLYPHS[name]}
    </svg>
  );
}

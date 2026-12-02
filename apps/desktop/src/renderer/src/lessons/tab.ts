import type { LessonChord } from '@gbr/content';
import type { TeacherNote } from './store';

export interface TabRender {
  svg: string;
  height: number;
  /** Where a tick falls: x, and the system's top and bottom. */
  at(tick: number): { x: number; top: number; bottom: number } | null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Tablature: six lines (string 1 at the top), fret numbers where notes start, chord names above. */
export function renderTab(notes: readonly TeacherNote[], o: { bars: number; barTicks: number; width: number; ink: string; colours: ReadonlyMap<string, string>; chords?: readonly LessonChord[] }): TabRender {
  const left = 34;
  const barsPerLine = Math.max(1, Math.floor((o.width - left - 8) / 200));
  const barW = (o.width - left - 8) / barsPerLine;
  const lineGap = 11;
  const systemH = lineGap * 5 + 52;
  const parts: string[] = [];
  const lines = Math.ceil(o.bars / barsPerLine);
  const xOf = (tick: number) => {
    const bar = Math.floor(tick / o.barTicks);
    const within = (tick - bar * o.barTicks) / o.barTicks;
    return { line: Math.floor(bar / barsPerLine), x: left + (bar % barsPerLine) * barW + 10 + within * (barW - 20) };
  };
  for (let l = 0; l < lines; l++) {
    const top = 26 + l * systemH;
    const count = Math.min(barsPerLine, o.bars - l * barsPerLine);
    for (let s = 0; s < 6; s++) parts.push(`<line x1="${left}" x2="${left + count * barW}" y1="${top + s * lineGap}" y2="${top + s * lineGap}" stroke="${o.ink}" stroke-opacity="0.55" stroke-width="1"/>`);
    parts.push(`<text x="${left - 22}" y="${top + 2 * lineGap - 2}" font-size="10" font-weight="700" fill="${o.ink}">T</text><text x="${left - 22}" y="${top + 3 * lineGap - 1}" font-size="10" font-weight="700" fill="${o.ink}">A</text><text x="${left - 22}" y="${top + 4 * lineGap}" font-size="10" font-weight="700" fill="${o.ink}">B</text>`);
    for (let b = 0; b <= count; b++) parts.push(`<line x1="${left + b * barW}" x2="${left + b * barW}" y1="${top}" y2="${top + 5 * lineGap}" stroke="${o.ink}" stroke-width="1"/>`);
  }
  // Notes struck within a few ticks of each other (a strum) share a column.
  let column = -Infinity;
  for (const n of [...notes].sort((a, b) => a.tick - b.tick)) {
    if (n.string === undefined || n.fret === undefined) continue;
    if (n.tick - column > 90) column = n.tick;
    const { line, x } = xOf(column);
    const y = 26 + line * systemH + (n.string - 1) * lineGap;
    const colour = o.colours.get(n.id) ?? o.ink;
    const label = String(n.fret);
    parts.push(`<rect x="${x - 4 - (label.length - 1) * 3}" y="${y - 6}" width="${8 + (label.length - 1) * 6}" height="12" fill="var(--panel-bg, #1e1e1e)"/>`);
    parts.push(`<text data-tab="${n.id}" x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="${colour}">${label}</text>`);
  }
  for (const c of o.chords ?? []) {
    const { line, x } = xOf(c.tick);
    parts.push(`<text x="${x}" y="${26 + line * systemH - 10}" font-size="12" font-weight="700" fill="${o.ink}">${esc(c.symbol)}</text>`);
  }
  const height = 26 + lines * systemH;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${height}" viewBox="0 0 ${o.width} ${height}">${parts.join('')}</svg>`,
    height,
    at(tick: number) {
      if (tick < 0 || tick >= o.bars * o.barTicks) return null;
      const { line, x } = xOf(tick);
      const top = 26 + line * systemH;
      return { x, top: top - 18, bottom: top + 5 * lineGap + 8 };
    },
  };
}

import { BOTTOM_LINE, type ChordEvent, type Clef, type ScoreLayout, type StaffEvent } from './layout';

/** Distance between staff lines in px. */
export const LS = 8;
const STAFF_H = LS * 4;
const GRAND_GAP = 56;
const SYSTEM_GAP = 52;
export const SIXTEENTH_PX = 13;

export interface NoteHit {
  id: string;
  x: number;
  y: number;
}
export interface StaffHit {
  staff: number;
  clef: Clef;
  /** y of the bottom line. */
  bottom: number;
  top: number;
  /** Bars on this system: their x extents and indices. */
  bars: { index: number; x0: number; x1: number }[];
  /** x where the first note of a bar may sit (after the bar's left padding). */
  pad: number;
}
export interface ScoreRender {
  svg: string;
  width: number;
  height: number;
  notes: NoteHit[];
  staves: StaffHit[];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const SHARP_STEPS_TREBLE = [38, 35, 39, 36, 33, 37, 34];
const FLAT_STEPS_TREBLE = [34, 37, 33, 36, 32, 35, 31];

/** Draws a layout as SVG, wrapping bars into systems that fit `width`. */
export function renderScore(layout: ScoreLayout, opts: { width: number; title?: string; selected?: ReadonlySet<string>; ink?: string; highlight?: string; colours?: ReadonlyMap<string, string> }): ScoreRender {
  const ink = opts.ink ?? '#111';
  const hi = opts.highlight ?? '#0a84ff';
  const grand = layout.clefs.length === 2;
  const barW = Math.max(150, layout.sixteenthsPerBar * SIXTEENTH_PX + 24);
  const headerFirst = 16 + 36 + Math.abs(layout.fifths) * 9 + 26;
  const headerNext = 16 + 36 + Math.abs(layout.fifths) * 9 + 6;
  const parts: string[] = [];
  const notes: NoteHit[] = [];
  const staves: StaffHit[] = [];
  const top0 = opts.title ? 56 : 18;
  if (opts.title) parts.push(`<text x="${opts.width / 2}" y="34" text-anchor="middle" font-family="Georgia, serif" font-size="20" fill="${ink}">${esc(opts.title)}</text>`);
  const systemH = grand ? STAFF_H * 2 + GRAND_GAP : STAFF_H;
  let y = top0;
  let barIndex = 0;
  let firstSystem = true;
  while (barIndex < layout.bars.length) {
    const header = firstSystem ? headerFirst : headerNext;
    const perSystem = Math.max(1, Math.floor((opts.width - header - 12) / barW));
    const systemBars = layout.bars.slice(barIndex, barIndex + perSystem);
    const x1 = header + systemBars.length * barW;
    layout.clefs.forEach((clef, s) => {
      const top = y + (grand && s === 1 ? STAFF_H + GRAND_GAP : 0);
      const bottom = top + STAFF_H;
      for (let l = 0; l < 5; l++) parts.push(`<line x1="12" x2="${x1}" y1="${top + l * LS}" y2="${top + l * LS}" stroke="${ink}" stroke-width="1"/>`);
      // Clef, key signature, and (on the first system) the time signature.
      parts.push(clef === 'treble'
        ? `<text x="14" y="${bottom + 6}" font-size="44" font-family="'Segoe UI Symbol', 'Noto Music', serif" fill="${ink}">\u{1D11E}</text>`
        : `<text x="16" y="${top + 24}" font-size="34" font-family="'Segoe UI Symbol', 'Noto Music', serif" fill="${ink}">\u{1D122}</text>`);
      const steps = layout.fifths > 0 ? SHARP_STEPS_TREBLE.slice(0, layout.fifths) : FLAT_STEPS_TREBLE.slice(0, -layout.fifths);
      steps.forEach((st, i) => {
        const step = clef === 'bass' ? st - 14 : st;
        const yy = bottom - (step - BOTTOM_LINE[clef]) * (LS / 2);
        parts.push(`<text x="${52 + i * 9}" y="${yy + 4}" font-size="15" fill="${ink}">${layout.fifths > 0 ? '♯' : '♭'}</text>`);
      });
      if (firstSystem) {
        const tx = 52 + Math.abs(layout.fifths) * 9 + 6;
        parts.push(`<text x="${tx}" y="${top + 15}" font-size="17" font-weight="bold" font-family="Georgia, serif" fill="${ink}">${layout.numerator}</text>`);
        parts.push(`<text x="${tx}" y="${top + 31}" font-size="17" font-weight="bold" font-family="Georgia, serif" fill="${ink}">${layout.denominator}</text>`);
      }
      staves.push({ staff: s, clef, bottom, top, bars: systemBars.map((b, i) => ({ index: b.index, x0: header + i * barW, x1: header + (i + 1) * barW })), pad: 14 });
    });
    // Bar lines (through both staves of a grand staff).
    const yTop = y;
    const yBottom = y + systemH;
    parts.push(`<line x1="12" x2="12" y1="${yTop}" y2="${yBottom}" stroke="${ink}" stroke-width="1.2"/>`);
    systemBars.forEach((_, i) => {
      const bx = header + (i + 1) * barW;
      parts.push(`<line x1="${bx}" x2="${bx}" y1="${yTop}" y2="${yBottom}" stroke="${ink}" stroke-width="1"/>`);
    });
    if (barIndex + systemBars.length >= layout.bars.length) {
      // Final double bar.
      parts.push(`<line x1="${x1 - 4}" x2="${x1 - 4}" y1="${yTop}" y2="${yBottom}" stroke="${ink}" stroke-width="1"/>`, `<line x1="${x1}" x2="${x1}" y1="${yTop}" y2="${yBottom}" stroke="${ink}" stroke-width="3"/>`);
    }
    // Events.
    systemBars.forEach((bar, i) => {
      const bx = header + i * barW + 14;
      layout.clefs.forEach((clef, s) => {
        const top = y + (grand && s === 1 ? STAFF_H + GRAND_GAP : 0);
        const bottom = top + STAFF_H;
        const yOf = (step: number) => bottom - (step - BOTTOM_LINE[clef]) * (LS / 2);
        const events = bar.staves[s] ?? [];
        events.forEach((ev, k) => {
          const x = bx + ev.at * SIXTEENTH_PX;
          if (ev.kind === 'rest') parts.push(rest(ev, x, top, ink));
          else drawChord(ev, x, yOf, clef, bottom, parts, notes, opts.selected, ink, hi, opts.colours);
          // Ties: to the next chord on this staff (in this bar or the next).
          if (ev.kind === 'chord' && ev.tie) {
            const next = events.slice(k + 1).find((e) => e.kind === 'chord');
            const nx = next ? bx + next.at * SIXTEENTH_PX : header + (i + 1) * barW + 14;
            for (const n of ev.notes) {
              const ny = yOf(n.step) + 6;
              parts.push(`<path d="M${x + 4} ${ny} Q${(x + nx) / 2 + 2} ${ny + 7} ${nx} ${ny}" fill="none" stroke="${ink}" stroke-width="1.2"/>`);
            }
          }
        });
      });
    });
    barIndex += systemBars.length;
    y += systemH + SYSTEM_GAP;
    firstSystem = false;
  }
  const height = y - SYSTEM_GAP + 30;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${opts.width}" height="${height}" viewBox="0 0 ${opts.width} ${height}">${parts.join('')}</svg>`;
  return { svg, width: opts.width, height, notes, staves };
}

function drawChord(ev: ChordEvent, x: number, yOf: (s: number) => number, clef: Clef, bottom: number, parts: string[], hits: NoteHit[], selected: ReadonlySet<string> | undefined, ink: string, hi: string, colours?: ReadonlyMap<string, string>): void {
  const filled = ev.duration.base <= 4;
  const steps = ev.notes.map((n) => n.step);
  const middle = BOTTOM_LINE[clef] + 4;
  const avg = steps.reduce((a, b) => a + b, 0) / Math.max(1, steps.length);
  const up = avg < middle;
  // Ledger lines above and below the staff.
  const lo = Math.min(...steps);
  const highStep = Math.max(...steps);
  for (let st = BOTTOM_LINE[clef] - 2; st >= lo; st -= 2) parts.push(`<line x1="${x - 7}" x2="${x + 7}" y1="${yOf(st)}" y2="${yOf(st)}" stroke="${ink}" stroke-width="1"/>`);
  for (let st = BOTTOM_LINE[clef] + 10; st <= highStep; st += 2) parts.push(`<line x1="${x - 7}" x2="${x + 7}" y1="${yOf(st)}" y2="${yOf(st)}" stroke="${ink}" stroke-width="1"/>`);
  void bottom;
  for (const n of ev.notes) {
    const yy = yOf(n.step);
    const colour = colours?.get(n.id) ?? (selected?.has(n.id) ? hi : ink);
    parts.push(`<ellipse data-note="${n.id}" cx="${x}" cy="${yy}" rx="4.8" ry="3.5" transform="rotate(-20 ${x} ${yy})" fill="${filled ? colour : 'none'}" stroke="${colour}" stroke-width="${filled ? 0 : 1.4}"/>`);
    if (ev.duration.dotted) parts.push(`<circle cx="${x + 9}" cy="${yy - ((n.step - BOTTOM_LINE[clef]) % 2 === 0 ? 2 : 0)}" r="1.5" fill="${colour}"/>`);
    if (n.accidental) parts.push(`<text x="${x - 15}" y="${yy + 4}" font-size="13" fill="${colour}">${n.accidental === '#' ? '♯' : n.accidental === 'b' ? '♭' : '♮'}</text>`);
    hits.push({ id: n.id, x, y: yy });
  }
  if (ev.duration.base < 16) {
    const ys = ev.notes.map((n) => yOf(n.step));
    const stemX = up ? x + 4.4 : x - 4.4;
    const from = up ? Math.max(...ys) : Math.min(...ys);
    const to = up ? Math.min(...ys) - 28 : Math.max(...ys) + 28;
    parts.push(`<line x1="${stemX}" x2="${stemX}" y1="${from}" y2="${to}" stroke="${ink}" stroke-width="1.2"/>`);
    const flags = ev.duration.base === 2 ? 1 : ev.duration.base === 1 ? 2 : 0;
    for (let f = 0; f < flags; f++) {
      const fy = to + (up ? f * 7 : -f * 7);
      parts.push(`<path d="M${stemX} ${fy} q 7 ${up ? 8 : -8} 6 ${up ? 18 : -18}" fill="none" stroke="${ink}" stroke-width="1.8"/>`);
    }
  }
}

function rest(ev: StaffEvent, x: number, top: number, ink: string): string {
  const d = ev.duration.base;
  if (d === 16) return `<rect x="${x - 5}" y="${top + LS}" width="11" height="4" fill="${ink}"/>`;
  if (d === 8) return `<rect x="${x - 5}" y="${top + 2 * LS - 4}" width="11" height="4" fill="${ink}"/>`;
  if (d === 4) return `<path d="M${x - 2} ${top + 6} l5 6 l-5 6 l5 6 q-6 -2 -2 6" fill="none" stroke="${ink}" stroke-width="2"/>`;
  const flags = d === 2 ? 1 : 2;
  let s = `<line x1="${x + 2}" x2="${x - 2}" y1="${top + 10}" y2="${top + 24 + (flags - 1) * 6}" stroke="${ink}" stroke-width="1.3"/>`;
  for (let f = 0; f < flags; f++) s += `<circle cx="${x - 2 + f * -1}" cy="${top + 11 + f * 7}" r="2.2" fill="${ink}"/><path d="M${x - 2} ${top + 12 + f * 7} q3 1 4 -2" fill="none" stroke="${ink}" stroke-width="1.2"/>`;
  return s;
}

/** Where a click falls: the staff, bar and sixteenth, and the staff step (line or space). */
export function locate(render: ScoreRender, x: number, y: number): { staff: StaffHit; bar: number; sixteenth: number; step: number } | null {
  for (const st of render.staves) {
    if (y < st.top - 3 * LS || y > st.bottom + 3 * LS) continue;
    const bar = st.bars.find((b) => x >= b.x0 && x < b.x1);
    if (!bar) continue;
    const sixteenth = Math.max(0, Math.round((x - bar.x0 - st.pad) / SIXTEENTH_PX));
    const step = BOTTOM_LINE[st.clef] + Math.round((st.bottom - y) / (LS / 2));
    return { staff: st, bar: bar.index, sixteenth, step };
  }
  return null;
}

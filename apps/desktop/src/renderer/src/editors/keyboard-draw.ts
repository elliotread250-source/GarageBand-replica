import { midiNoteName } from '@gbr/shared';

const WHITE_OF_PC = [0, -1, 1, -1, 2, 3, -1, 4, -1, 5, -1, 6];
export const isBlack = (pitch: number): boolean => WHITE_OF_PC[((pitch % 12) + 12) % 12] === -1;

export interface LitKey {
  colour: string;
  /** Show the note name beside the key (the note being dragged). */
  label?: boolean;
}

/**
 * Draws the Piano Roll's keyboard like a real piano lying on its side: seven white keys per octave, each a
 * seventh of the octave tall (so they do not line up with the note rows), and shorter black keys on top, each
 * exactly on its note row. Lit keys take their colour; the dragged note's name appears beside its key.
 */
export function drawPianoKeys(ctx: CanvasRenderingContext2D, o: { width: number; height: number; row: number; scrollY: number; lit: ReadonlyMap<number, LitKey> }): void {
  const { width, height, row, scrollY, lit } = o;
  const octaveH = row * 12;
  const whiteH = octaveH / 7;
  const blackW = Math.round(width * 0.6);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#18181a';
  ctx.fillRect(0, 0, width, height);
  // Bottom of a pitch's row in canvas pixels (pitch 127 is at the top).
  const rowTop = (p: number) => (127 - p) * row - scrollY;
  ctx.font = '600 9px "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  for (let c = 0; c <= 127; c += 12) {
    const top = rowTop(Math.min(127, c + 11));
    if (top > height || rowTop(c) + row < 0) continue;
    const bottom = rowTop(c) + row;
    // White keys, C at the bottom.
    for (let k = 0; k < 7; k++) {
      const pitch = c + [0, 2, 4, 5, 7, 9, 11][k]!;
      if (pitch > 127) break;
      const y1 = bottom - k * whiteH;
      const y0 = y1 - whiteH;
      if (y1 < 0 || y0 > height) continue;
      const key = lit.get(pitch);
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      if (key) {
        grad.addColorStop(0, key.colour);
        grad.addColorStop(1, key.colour);
      } else {
        grad.addColorStop(0, '#d6d6db');
        grad.addColorStop(0.15, '#f5f5f7');
        grad.addColorStop(1, '#ffffff');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(0, y0 + 0.5, width - 1, whiteH - 1, [0, 3, 3, 0]);
      ctx.fill();
      // The gap between keys.
      ctx.fillStyle = '#8e8e93';
      ctx.fillRect(0, y1 - 0.5, width - 1, 1);
      if (k === 0) {
        ctx.fillStyle = key ? '#ffffff' : '#6e6e73';
        ctx.textAlign = 'right';
        ctx.fillText(midiNoteName(pitch), width - 5, y1 - whiteH / 2);
      }
    }
    // Black keys over them, each on its own note row.
    for (const pc of [1, 3, 6, 8, 10]) {
      const pitch = c + pc;
      if (pitch > 127) continue;
      const y = rowTop(pitch);
      if (y > height || y + row < 0) continue;
      const key = lit.get(pitch);
      const grad = ctx.createLinearGradient(0, 0, blackW, 0);
      if (key) {
        grad.addColorStop(0, key.colour);
        grad.addColorStop(1, key.colour);
      } else {
        grad.addColorStop(0, '#0e0e10');
        grad.addColorStop(0.85, '#2c2c30');
        grad.addColorStop(1, '#3a3a3f');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(0, y + 1, blackW, row - 2, [0, 2.5, 2.5, 0]);
      ctx.fill();
      if (!key) {
        // A highlight along the key's front edge.
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(blackW - 3, y + 2, 1.5, row - 4);
      }
    }
  }
  // Names of dragged or pressed notes, in a tag beside the key.
  for (const [pitch, key] of lit) {
    if (!key.label) continue;
    const y = rowTop(pitch) + row / 2;
    if (y < -row || y > height + row) continue;
    const text = midiNoteName(pitch);
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    const w = ctx.measureText(text).width + 8;
    const x = (isBlack(pitch) ? blackW : width * 0.55) - w - 2;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.beginPath();
    ctx.roundRect(Math.max(1, x), y - 7, w, 14, 3);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(text, Math.max(1, x) + 4, y + 0.5);
  }
}

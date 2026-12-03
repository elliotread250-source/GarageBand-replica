import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const PPQ = 960;
const ZOOM = 80; // piano roll default: 80 px per quarter note
const ROW = 12;

type Region = TestDoc['tracks'][number]['regions'][number] & {
  notes: { id: string; tick: number; length: number; pitch: number; velocity: number }[];
  transpose: number;
  quantize: { grid: string; strength: number };
  controllers: { tick: number; controller: number; value: number }[];
};
const region = async (page: Page): Promise<Region> =>
  (await page.evaluate(() => window.__gbrTest.useProject.getState().doc)).tracks[0]!.regions[0] as Region;

/** Page coordinates of (absolute tick, pitch) in the piano roll grid. */
async function rollPoint(page: Page, tick: number, pitch: number): Promise<{ x: number; y: number }> {
  const roll = page.getByTestId('piano-roll');
  const box = (await roll.boundingBox())!;
  const scroll = await roll.evaluate((el) => ({ x: el.scrollLeft, y: el.scrollTop }));
  return { x: box.x + (tick * ZOOM) / PPQ - scroll.x, y: box.y + (127 - pitch) * ROW - scroll.y + ROW / 2 };
}

async function openRegionInEditor(page: Page): Promise<void> {
  const lanes = (await page.getByTestId('lanes').boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.dblclick(lanes.x + 48, lanes.y + 40);
  await page.keyboard.up('Control');
  await page.mouse.dblclick(lanes.x + 48, lanes.y + 45);
  await expect(page.getByTestId('piano-roll')).toBeVisible();
}

test('draw, move, transpose, delete and undo notes', async () => {
  const { page } = ctx;
  await openRegionInEditor(page);
  // Ctrl+click draws a note on the grid.
  let p = await rollPoint(page, PPQ + 30, 60);
  await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up('Control');
  let r = await region(page);
  expect(r.notes).toHaveLength(1);
  expect(r.notes[0]!.pitch).toBe(60);
  expect(r.notes[0]!.tick % 120).toBe(0);
  const start = r.notes[0]!.tick;

  // Drag it one beat later and two semitones up.
  p = await rollPoint(page, start + 120, 60);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + ZOOM, p.y - ROW * 2, { steps: 6 });
  await page.mouse.up();
  r = await region(page);
  expect(r.notes[0]!.pitch).toBe(62);
  expect(r.notes[0]!.tick).toBe(start + PPQ);

  // Alt+Up transposes the selection, Alt+Shift+Down an octave.
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  expect((await region(page)).notes[0]!.pitch).toBe(51);

  // Velocity of the selection from the Notes tab.
  await page.getByTestId('inspector-notes-tab').click();
  await page.getByTestId('note-velocity').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '40');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect((await region(page)).notes[0]!.velocity).toBe(40);

  await page.keyboard.press('Delete');
  expect((await region(page)).notes).toHaveLength(0);
  // Delete in the editor removed the note, not the region.
  expect((await page.evaluate(() => window.__gbrTest.useProject.getState().doc)).tracks[0]!.regions).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect((await region(page)).notes).toHaveLength(1);
});

test('rubber-band select and Alt-drag copy', async () => {
  const { page } = ctx;
  await openRegionInEditor(page);
  for (const [tick, pitch] of [[0, 60], [PPQ, 64]] as const) {
    const p = await rollPoint(page, tick + 10, pitch);
    await page.keyboard.down('Control');
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up('Control');
  }
  await page.keyboard.press('Escape');
  const a = await rollPoint(page, 0, 66);
  const b = await rollPoint(page, PPQ * 2, 58);
  await page.mouse.move(a.x + 2, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  const p = await rollPoint(page, 120, 60);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(p.x + ZOOM * 2, p.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const r = await region(page);
  expect(r.notes).toHaveLength(4);
  expect(r.notes.map((n) => n.tick).sort((x, y) => x - y)).toEqual([0, PPQ, PPQ * 2, PPQ * 3]);
});

test('region inspector sets quantize, strength and transpose', async () => {
  const { page } = ctx;
  await openRegionInEditor(page);
  await page.getByTestId('region-quantize').selectOption('1/16');
  await page.getByTestId('region-transpose').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '12');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const r = await region(page);
  expect(r.quantize).toEqual({ grid: '1/16', strength: 100 });
  expect(r.transpose).toBe(12);
});

test('controller lane adds a modulation point with Ctrl+click', async () => {
  const { page } = ctx;
  await openRegionInEditor(page);
  await page.getByTestId('toggle-lane').click();
  const lane = (await page.getByTestId('controller-canvas').boundingBox())!;
  await page.keyboard.down('Control');
  await page.mouse.click(lane.x + 40, lane.y + lane.height / 2);
  await page.keyboard.up('Control');
  const r = await region(page);
  expect(r.controllers).toHaveLength(1);
  expect(r.controllers[0]!.controller).toBe(1);
  expect(r.controllers[0]!.value).toBeGreaterThan(50);
  expect(r.controllers[0]!.value).toBeLessThan(77);
});

test('the keyboard lights up the key a note is dragged to and plays when pressed', async () => {
  const { page } = ctx;
  await page.evaluate(() => window.__gbrTest.addNotes(0, 0, 3840, [{ tick: 0, length: 900, pitch: 60, velocity: 100 }]));
  await page.keyboard.press('e');
  await expect(page.getByTestId('piano-roll')).toBeVisible();
  const keys = page.getByTestId('piano-roll-keys');
  const start = await rollPoint(page, 300, 60);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // Up three rows: C3 to D#3, held mid-drag.
  await page.mouse.move(start.x, start.y - ROW * 3, { steps: 6 });
  await expect(keys).toHaveAttribute('data-lit', /(^|,)63\*/);
  await page.mouse.up();
  expect((await region(page)).notes[0]!.pitch).toBe(63);
  // Selected notes keep their keys lit.
  await expect(keys).toHaveAttribute('data-lit', /(^|,)63(,|$)/);
  // Pressing a key on the keyboard plays it and lights it while held.
  const kb = (await keys.boundingBox())!;
  const roll = page.getByTestId('piano-roll');
  const scrollY = await roll.evaluate((el) => el.scrollTop);
  const y = kb.y + (127 - 67) * ROW - scrollY + ROW / 2;
  await page.mouse.move(kb.x + 10, y);
  await page.mouse.down();
  await expect(keys).toHaveAttribute('data-lit', /(^|,)67\*/);
  await page.mouse.up();
  await expect(keys).not.toHaveAttribute('data-lit', /(^|,)67\*/);
});

test('editor keys work after clicking a button, and Space plays instead of pressing the button again', async () => {
  const { page } = ctx;
  await page.evaluate(() => window.__gbrTest.addNotes(0, 0, 3840, [{ tick: 0, length: 900, pitch: 60, velocity: 100 }]));
  await page.keyboard.press('e');
  const p = await rollPoint(page, 300, 60);
  await page.mouse.click(p.x, p.y);
  // A click on a toolbar button no longer keeps the keyboard.
  await page.getByTestId('toggle-lane').click();
  await page.getByTestId('toggle-lane').click();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await region(page)).notes[0]!.pitch).toBe(61);
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await region(page)).notes[0]!.pitch).toBe(49);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => (window.__gbrTest.useTransport.getState() as { playing: boolean }).playing)).toBe(true);
  await page.keyboard.press('Space');
  // Delete removes the selected note, never the region.
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await region(page)).notes.length).toBe(0);
  expect((await page.evaluate(() => window.__gbrTest.useProject.getState().doc)).tracks[0]!.regions).toHaveLength(1);
});

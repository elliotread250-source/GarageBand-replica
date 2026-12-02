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

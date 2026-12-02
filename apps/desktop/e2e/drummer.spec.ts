import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const BAR_PX = 96; // default zoom: 24 px per beat, 4/4
const TRACK_H = 68;
const PPQ = 960;

interface DrummerRegionDoc {
  id: string;
  kind: string;
  start: number;
  length: number;
  settings: Record<string, number | string | boolean>;
  seed: number;
  notes?: unknown[];
}
type Doc = Omit<TestDoc, 'tracks'> & { tracks: (TestDoc['tracks'][number] & { drummer?: string; regions: DrummerRegionDoc[] })[] };
const docOf = (page: Page): Promise<Doc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc as unknown as Doc);
const region0 = async (page: Page) => (await docOf(page)).tracks[0]!.regions[0]!;

async function masterPeak(page: Page, ms = 1500): Promise<number> {
  return page.evaluate(async (duration) => {
    const { audio } = window.__gbrTest;
    const out = [0, 0, 0, 0];
    let max = 0;
    const end = performance.now() + duration;
    while (performance.now() < end) {
      audio.shared.readMeter(255, out);
      max = Math.max(max, out[0] ?? 0, out[1] ?? 0);
      await new Promise((r) => setTimeout(r, 10));
    }
    return max;
  }, ms);
}

async function newDrummer(page: Page): Promise<void> {
  await openEmptyProject(page, { track: false });
  await page.keyboard.press('Control+Alt+n');
  await page.click('[data-kind="drummer"]');
  await page.getByTestId('new-track-create').click();
  await expect(page.getByTestId('drummer-editor')).toBeVisible();
}

test('a new Drummer track plays a part from bar 1, shaped in the Drummer Editor', async () => {
  const { page } = ctx;
  await newDrummer(page);
  const doc = await docOf(page);
  expect(doc.tracks.map((tr) => [tr.type, tr.name, tr.drummer])).toEqual([['drummer', 'Rowan', 'rowan']]);
  expect(doc.tracks[0]!.patch.patchId).toBe('drum-kit/power-rock-kit');
  const r = await region0(page);
  expect([r.kind, r.start, r.length]).toEqual(['drummer', 0, 8 * 4 * PPQ]);
  await expect(page.getByTestId('drummer-card')).toContainText('Rowan');

  // It plays.
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await page.keyboard.press('Space');
  expect(await masterPeak(page)).toBeGreaterThan(0.02);
  await page.keyboard.press('Space');

  // XY pad: up and to the right is complex and loud; undo puts it back.
  const pad = page.getByTestId('drummer-xy');
  const box = (await pad.boundingBox())!;
  await pad.click({ position: { x: box.width * 0.9, y: box.height * 0.1 } });
  const xy = (await region0(page)).settings;
  expect(Number(xy.complexity)).toBeCloseTo(0.9, 1);
  expect(Number(xy.loudness)).toBeCloseTo(0.9, 1);
  await page.keyboard.press('Control+z');
  expect((await region0(page)).settings.complexity).not.toBe(xy.complexity);

  // Presets, sections, knobs and details.
  await page.click('[data-preset="Heavy Halftime"]');
  expect((await region0(page)).settings).toMatchObject({ preset: 'Heavy Halftime', tempoFeel: 'half' });
  await expect(page.locator('[data-preset="Heavy Halftime"]')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('drummer-perc-on').check();
  expect((await region0(page)).settings.perc).toBe(true);
  await page.getByTestId('drummer-perc-piece').selectOption('shaker');
  expect((await region0(page)).settings.percPiece).toBe('shaker');
  await page.getByTestId('drummer-fills').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  expect(Number((await region0(page)).settings.fill)).toBeGreaterThan(0.5);
  await page.click('[data-testid="drummer-time"] [data-feel="double"]');
  expect((await region0(page)).settings.tempoFeel).toBe('double');
  await page.click('[data-testid="drummer-swing-8"]');
  expect((await region0(page)).settings.swingGrid).toBe('8');
  const seed = (await region0(page)).seed;
  await page.getByTestId('drummer-regenerate').click();
  expect((await region0(page)).seed).not.toBe(seed);
});

test('the Library changes the drummer and kit; lanes create drummer regions; Convert to MIDI', async () => {
  const { page } = ctx;
  await newDrummer(page);
  if (!(await page.getByTestId('pane-library').isVisible())) await page.keyboard.press('y');
  await expect(page.getByTestId('drummer-library')).toBeVisible();
  await page.click('[data-drummer="nova"]');
  let doc = await docOf(page);
  expect([doc.tracks[0]!.name, doc.tracks[0]!.drummer, doc.tracks[0]!.patch.patchId]).toEqual(['Nova', 'nova', 'electronic-drum-kit/punchy-house-kit']);
  expect(doc.tracks[0]!.regions[0]!.settings.drummer).toBe('nova');
  await expect(page.getByTestId('drummer-card')).toContainText('Nova');
  await page.getByTestId('drummer-kit').selectOption('electronic-drum-kit/trap-kit');
  expect((await docOf(page)).tracks[0]!.patch.patchId).toBe('electronic-drum-kit/trap-kit');

  // Double-click in an empty part of the lane adds a drummer region there: clear the lane first, then
  // double-click in bar 2 (this works at any window size).
  await page.evaluate((id) => window.__gbrTest.useSelection.getState().set([id]), doc.tracks[0]!.regions[0]!.id);
  await page.click('[data-menu="edit"]');
  await page.click('[role="menu"] [data-command="edit.delete"]');
  expect((await docOf(page)).tracks[0]!.regions).toHaveLength(0);
  const lanes = (await page.getByTestId('lanes').boundingBox())!;
  await page.mouse.dblclick(lanes.x + 1.5 * BAR_PX, lanes.y + TRACK_H / 2);
  doc = await docOf(page);
  expect(doc.tracks[0]!.regions.map((r) => [r.kind, r.start, r.length])).toEqual([['drummer', 4 * PPQ, 8 * 4 * PPQ]]);

  // Convert the first region: a MIDI region on a new instrument track playing the same kit.
  await page.evaluate((id) => window.__gbrTest.useSelection.getState().set([id]), doc.tracks[0]!.regions[0]!.id);
  await page.getByTestId('drummer-convert').click();
  doc = await docOf(page);
  expect(doc.tracks.map((tr) => [tr.type, tr.name])).toEqual([['drummer', 'Nova'], ['instrument', 'Nova MIDI']]);
  expect(doc.tracks[0]!.regions).toHaveLength(0);
  expect(doc.tracks[1]!.regions[0]!.kind).toBe('midi');
  expect((doc.tracks[1]!.regions[0]!.notes ?? []).length).toBeGreaterThan(50);
  expect(doc.tracks[1]!.patch.patchId).toBe('electronic-drum-kit/trap-kit');
});

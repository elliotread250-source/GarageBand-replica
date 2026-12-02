import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const BAR_PX = 96;
const PPQ = 960;
type Lane = { param: string; points: { tick: number; value: number; curve: number }[] };
type Doc = Omit<TestDoc, 'tracks'> & {
  tracks: (TestDoc['tracks'][number] & { automation: Lane[]; automationOn: boolean })[];
  master: { automation: Lane[] };
  tempo: { tick: number; bpm: number; ramp: boolean }[];
  globals: { arrangement: { id: string; name: string; start: number; length: number }[]; transposition: { tick: number; semitones: number }[]; showMaster: boolean };
};
const docOf = (page: Page): Promise<Doc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc as unknown as Doc);
const lane = async (page: Page, param: string) => (await docOf(page)).tracks[0]!.automation.find((l) => l.param === param)?.points ?? [];

async function masterPeak(page: Page, ms = 800): Promise<number> {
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

async function menu(page: Page, name: string, command: string): Promise<void> {
  await page.click(`[data-menu="${name}"]`);
  await page.click(`[role="menu"] [data-command="${command}"]`);
}

test('automation lanes: add, drag and delete points, choose parameters, and they play', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  // A long note to hear.
  await page.evaluate(() => window.__gbrTest.addNotes(0, 0, 960 * 16, [{ tick: 0, length: 960 * 16, pitch: 60, velocity: 100 }]));
  await page.keyboard.press('a');
  await expect(page.getByTestId('automation-param')).toHaveValue('volume');
  const lanes = (await page.getByTestId('lanes').boundingBox())!;
  // Click in the lane adds a point; a second click adds another.
  await page.mouse.click(lanes.x + 1.5 * BAR_PX, lanes.y + 60);
  await page.mouse.click(lanes.x + 3.5 * BAR_PX, lanes.y + 30);
  let pts = await lane(page, 'volume');
  expect(pts).toHaveLength(2);
  expect(pts[1]!.value).toBeGreaterThan(pts[0]!.value);
  expect((await docOf(page)).tracks[0]!.automationOn).toBe(true);
  // Drag the first point up.
  const before = pts[0]!.value;
  await page.mouse.move(lanes.x + pts[0]!.tick / PPQ / 4 * BAR_PX, lanes.y + 60);
  await page.mouse.down();
  await page.mouse.move(lanes.x + pts[0]!.tick / PPQ / 4 * BAR_PX, lanes.y + 40, { steps: 4 });
  await page.mouse.up();
  pts = await lane(page, 'volume');
  expect(pts[0]!.value).toBeGreaterThan(before);
  // Edit > Delete removes the selected point.
  await menu(page, 'edit', 'edit.delete');
  expect(await lane(page, 'volume')).toHaveLength(1);

  // Another parameter: pan.
  await page.getByTestId('automation-param').selectOption('pan');
  await page.mouse.click(lanes.x + 2.5 * BAR_PX, lanes.y + 40);
  expect(await lane(page, 'pan')).toHaveLength(1);

  // Volume automated to silence keeps the track quiet; turning automation off brings it back.
  await page.getByTestId('automation-param').selectOption('volume');
  await menu(page, 'mix', 'mix.deleteAutomation');
  expect((await docOf(page)).tracks[0]!.automation.every((l) => l.points.length === 0)).toBe(true);
  await page.mouse.click(lanes.x + 0.2 * BAR_PX, lanes.y + 64);
  expect((await lane(page, 'volume'))[0]!.value).toBeLessThan(-60);
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await page.keyboard.press('Space');
  expect(await masterPeak(page)).toBeLessThan(0.005);
  await page.getByTestId('automation-on').click();
  expect(await masterPeak(page)).toBeGreaterThan(0.02);
  await page.keyboard.press('Space');
});

test('touch-write, fade-out and the global tracks: arrangement sections, tempo and transposition', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.evaluate(() => {
    window.__gbrTest.addNotes(0, 0, 960 * 16, [{ tick: 0, length: 960 * 16, pitch: 60, velocity: 100 }]);
    window.__gbrTest.addNotes(0, 960 * 32, 960 * 16, [{ tick: 0, length: 960 * 16, pitch: 64, velocity: 100 }]);
  });
  // Touch-write: with Record Automation on, moving the volume while playing writes points.
  await menu(page, 'mix', 'mix.recordAutomation');
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await page.keyboard.press('Space');
  for (const position of [0.75, 0.7, 0.65, 0.6, 0.55, 0.5]) {
    await page.getByTestId('volume').first().evaluate((el: HTMLInputElement, v) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, position);
    await page.waitForTimeout(120);
  }
  await page.keyboard.press('Space');
  expect((await lane(page, 'volume')).length).toBeGreaterThan(1);

  // Fade-out on the master, with the master track shown.
  await menu(page, 'mix', 'mix.fadeOut');
  const doc = await docOf(page);
  expect(doc.master.automation.find((l) => l.param === 'volume')!.points.map((p) => p.value).at(-1)).toBe(-96);
  expect(doc.globals.showMaster).toBe(true);
  await expect(page.getByTestId('global-master')).toBeVisible();

  // Arrangement: two sections, then move the second to the start.
  await menu(page, 'track', 'track.showArrangement');
  await page.getByTestId('add-marker').click();
  await page.getByTestId('add-marker').click();
  let g = (await docOf(page)).globals;
  expect(g.arrangement.map((m) => [m.name, m.start / (4 * PPQ)])).toEqual([['Intro', 0], ['Verse', 8]]);
  // Zoom all the way out so both sections fit in any window (the Windows CI screen is small), then drag Verse
  // to the start.
  await page.getByTestId('zoom').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, el.min);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const zoom = (await docOf(page)).ui.zoom;
  const px = (bars: number) => bars * 4 * zoom;
  const arr = (await page.getByTestId('global-arrangement').boundingBox())!;
  expect(arr.width).toBeGreaterThan(px(16));
  await page.mouse.move(arr.x + px(12), arr.y + 12);
  await page.mouse.down();
  await page.mouse.move(arr.x + 3, arr.y + 12, { steps: 6 });
  await page.mouse.up();
  g = (await docOf(page)).globals;
  expect(g.arrangement.map((m) => [m.name, m.start / (4 * PPQ)])).toEqual([['Verse', 0], ['Intro', 8]]);
  // The region that was in bars 1-4 moved with Intro to bar 9.
  const starts = (await docOf(page)).tracks[0]!.regions.map((r) => r.start / (4 * PPQ)).sort((a, b) => a - b);
  expect(starts).toContain(8);

  // Tempo: double-click adds a change; transposition likewise.
  await menu(page, 'track', 'track.showTempo');
  const tempo = (await page.getByTestId('global-tempo').boundingBox())!;
  await page.mouse.dblclick(tempo.x + px(4.2), tempo.y + 10);
  const points = (await docOf(page)).tempo;
  expect(points).toHaveLength(2);
  expect(points[1]!.bpm).toBeGreaterThan(120);
  await menu(page, 'track', 'track.showTransposition');
  const tr = (await page.getByTestId('global-transposition').boundingBox())!;
  await page.mouse.dblclick(tr.x + px(2.2), tr.y + 8);
  const transposition = (await docOf(page)).globals.transposition;
  expect(transposition).toHaveLength(1);
  expect(transposition[0]!.semitones).toBeGreaterThan(0);
});

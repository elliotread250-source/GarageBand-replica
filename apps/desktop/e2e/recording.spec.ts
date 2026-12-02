import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const PPQ = 960;
const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const transport = (page: Page, field: string) => page.evaluate((f) => window.__gbrTest.audio.transport(f), field);

async function setTempo(page: Page, bpm: number): Promise<void> {
  await page.getByTestId('lcd-tempo').dblclick();
  await page.getByTestId('lcd-tempo-input').fill(String(bpm));
  await page.keyboard.press('Enter');
}

async function tap(page: Page, key: string, holdMs = 120): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(key);
}

test('records Musical Typing into a new region on the selected track', async () => {
  const { page } = ctx;
  await setTempo(page, 240);
  await page.keyboard.press('Control+k');
  await page.keyboard.press('r');
  await expect.poll(() => transport(page, 'recording')).toBe(1);
  await expect(page.locator('[data-command="transport.record"]')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  await tap(page, 'a');
  await page.waitForTimeout(200);
  await tap(page, 'd');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.regions.length).toBe(1);
  const r = (await docOf(page)).tracks[0]!.regions[0]!;
  expect(r.kind).toBe('midi');
  expect(r.start).toBe(0);
  expect(r.length % (PPQ * 4)).toBe(0);
  expect(r.notes!.map((n) => n.pitch)).toEqual([60, 64]);
  expect(r.notes![0]!.tick).toBeGreaterThan(PPQ / 2);
  expect(r.notes![1]!.tick).toBeGreaterThan(r.notes![0]!.tick);
  // One undo step removes the whole take.
  await page.click('[data-menu="edit"]');
  await expect(page.locator('[role="menu"] [data-command="edit.undo"]')).toContainText('Undo Record');
  await page.keyboard.press('Escape');
});

test('count-in pulses the Record button, then records from bar 1', async () => {
  const { page } = ctx;
  await setTempo(page, 240);
  await page.keyboard.press('Shift+k');
  await page.keyboard.press('r');
  await expect.poll(() => transport(page, 'countIn')).toBe(1);
  await expect(page.locator('[data-command="transport.record"]')).toHaveClass(/pulse/);
  expect(await transport(page, 'recording')).toBe(0);
  await expect.poll(() => transport(page, 'recording'), { timeout: 4000 }).toBe(1);
  await expect(page.locator('[data-command="transport.record"]')).not.toHaveClass(/pulse/);
  await page.keyboard.press('Control+k');
  await tap(page, 'j');
  await page.keyboard.press('r');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.regions.length).toBe(1);
  const r = (await docOf(page)).tracks[0]!.regions[0]!;
  expect(r.start).toBe(0);
  expect(r.notes!.map((n) => n.pitch)).toEqual([71]);
});

test('cycle recording creates takes and the takes menu switches between them', async () => {
  const { page } = ctx;
  await setTempo(page, 480);
  // A one-bar cycle (0.5 s per pass).
  await page.evaluate(() => (window.__gbrTest.useTransport.getState() as unknown as { setCycleRange(a: number, b: number): void }).setCycleRange(0, 3840));
  await page.keyboard.press('c');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('r');
  await expect.poll(() => transport(page, 'recording')).toBe(1);
  for (const key of ['a', 's', 'd']) {
    const pass = await transport(page, 'cyclePass');
    await tap(page, key, 60);
    await expect.poll(() => transport(page, 'cyclePass'), { timeout: 3000 }).toBeGreaterThan(pass);
  }
  await page.keyboard.press('Space');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.regions.length).toBe(1);
  const doc = await docOf(page);
  const r = doc.tracks[0]!.regions[0] as unknown as { takes: unknown[]; activeTake: number; start: number; length: number };
  expect(r.takes.length).toBeGreaterThanOrEqual(3);
  expect([r.start, r.length]).toEqual([0, 3840]);
  // Click the take badge (top-left of the region title strip) to open the Takes menu.
  const lanes = (await page.getByTestId('lanes').boundingBox())!;
  await page.mouse.click(lanes.x + 7, lanes.y + 8);
  await expect(page.locator('[role="menu"]')).toContainText('Take 1');
  await page.click('[role="menu"] >> text=Take 1');
  const after = (await docOf(page)).tracks[0]!.regions[0] as unknown as { activeTake: number };
  expect(after.activeTake).toBe(0);
});

test('merge mode layers cycle passes into one region', async () => {
  const { page } = ctx;
  await page.keyboard.press('Escape');
  await page.click('[data-menu="record"]');
  await page.hover('[role="menu"] >> text=Cycle Recording');
  await page.click('[role="menu"] [data-command="cycleRec.merge"]');
  await setTempo(page, 480);
  await page.evaluate(() => (window.__gbrTest.useTransport.getState() as unknown as { setCycleRange(a: number, b: number): void }).setCycleRange(0, 3840));
  await page.keyboard.press('c');
  await page.keyboard.press('Control+k');
  await page.keyboard.press('r');
  await expect.poll(() => transport(page, 'recording')).toBe(1);
  await tap(page, 'a', 60);
  const pass = await transport(page, 'cyclePass');
  await expect.poll(() => transport(page, 'cyclePass'), { timeout: 3000 }).toBeGreaterThan(pass);
  await tap(page, 'g', 60);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.regions.length).toBe(1);
  const r = (await docOf(page)).tracks[0]!.regions[0] as unknown as { takes?: unknown[]; notes: { pitch: number }[] };
  expect(r.takes).toBeUndefined();
  expect(r.notes.map((n) => n.pitch).sort()).toEqual([60, 67]);
});

test('Capture Last Performance turns notes played while stopped into a region', async () => {
  const { page } = ctx;
  await page.keyboard.press('Control+k');
  await tap(page, 'a');
  await page.waitForTimeout(250);
  await tap(page, 'h');
  await page.keyboard.press('Shift+r');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.regions.length).toBe(1);
  const r = (await docOf(page)).tracks[0]!.regions[0]!;
  expect(r.notes!.map((n) => n.pitch)).toEqual([60, 69]);
  expect(r.notes![1]!.tick - r.notes![0]!.tick).toBeGreaterThan(PPQ * 0.4);
});

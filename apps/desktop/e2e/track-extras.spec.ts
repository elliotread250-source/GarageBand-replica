import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type TrackDoc = { color: number | null; icon: string; locked: boolean; freeze?: { fileId: string }; grooveMaster?: boolean; grooveFollow?: boolean };
const tracks = (page: Page) => page.evaluate(() => window.__gbrTest.useProject.getState().doc.tracks as unknown as TrackDoc[]);

async function headerMenu(page: Page, index: number, submenu: string, item: string): Promise<void> {
  await page.locator('[data-track-id]').nth(index).click({ button: 'right', position: { x: 60, y: 10 } });
  await page.locator('[role="menu"] [aria-haspopup="true"]').filter({ hasText: submenu }).hover();
  await page.locator('[role="menu"]').last().getByText(item, { exact: true }).click();
}

const masterPeak = (page: Page, ms: number) =>
  page.evaluate(async (duration) => {
    const out = [0, 0, 0, 0];
    let max = 0;
    const end = performance.now() + duration;
    while (performance.now() < end) {
      window.__gbrTest.audio.shared.readMeter(255, out);
      max = Math.max(max, out[0] ?? 0, out[1] ?? 0);
      await new Promise((r) => setTimeout(r, 10));
    }
    return max;
  }, ms);

test('Assign Track Colour and Change Icon', async () => {
  const { page } = ctx;
  await headerMenu(page, 0, 'Assign Track Colour', 'Blue');
  expect((await tracks(page))[0]!.color).toBe(6);
  await headerMenu(page, 0, 'Change Icon', 'Guitar');
  expect((await tracks(page))[0]!.icon).toBe('guitar');
  await expect(page.locator('[data-track-id]').first().locator('[data-icon="guitar"]')).toBeVisible();
  await headerMenu(page, 0, 'Assign Track Colour', 'Default (track type)');
  expect((await tracks(page))[0]!.color).toBeNull();
});

test('Freeze renders the track to a file that plays, and Unfreeze plays it live again', async () => {
  const { page } = ctx;
  await page.evaluate(() => window.__gbrTest.addNotes(0, 0, 3840 * 2, [{ tick: 0, length: 3840, pitch: 60, velocity: 110 }, { tick: 0, length: 3840, pitch: 64, velocity: 110 }]));
  await page.click('[data-menu="track"]');
  await page.click('[role="menu"] [data-command="track.freeze"]');
  await expect.poll(async () => (await tracks(page))[0]!.freeze?.fileId ?? '', { timeout: 30_000 }).toMatch(/^Freeze\//);
  expect((await tracks(page))[0]!.locked).toBe(true);
  await expect(page.locator('[data-track-id]').first().locator('[data-frozen]')).toBeVisible();
  // The engine now gets no notes for the track: it plays the render.
  expect(await page.evaluate(() => window.__gbrTest.noteOns(0))).toEqual([]);
  await page.keyboard.press('Space');
  expect(await masterPeak(page, 1200)).toBeGreaterThan(0.02);
  await page.keyboard.press('Space');
  await page.click('[data-menu="track"]');
  await page.click('[role="menu"] [data-command="track.freeze"]');
  await expect.poll(async () => (await tracks(page))[0]!.freeze).toBeUndefined();
  expect(await page.evaluate(() => window.__gbrTest.noteOns(0))).toEqual([0, 0]);
});

test('the Groove Track pulls a following track to its timing', async () => {
  const { page } = ctx;
  await page.keyboard.press('Control+Alt+s');
  // Track 1 plays slightly late; track 2 is on the grid.
  await page.evaluate(() => {
    window.__gbrTest.addNotes(0, 0, 3840, [0, 960, 1920, 2880].map((t) => ({ tick: t + 70, length: 400, pitch: 48, velocity: 100 })));
    window.__gbrTest.addNotes(1, 0, 3840, [0, 960, 1920, 2880].map((t) => ({ tick: t, length: 400, pitch: 60, velocity: 100 })));
  });
  await page.click('[data-menu="track"]');
  await page.click('[role="menu"] [data-command="track.configureHeader"]');
  await page.click('[role="menu"] [data-command="header.groove"]');
  await page.locator('[data-testid="groove-star"]').first().click();
  expect((await tracks(page))[0]!.grooveMaster).toBe(true);
  await page.locator('[data-testid="groove-follow"]').first().check();
  expect((await tracks(page))[1]!.grooveFollow).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__gbrTest.noteOns(1))).toEqual([70, 1030, 1990, 2950]);
  await page.locator('[data-testid="groove-follow"]').first().uncheck();
  await expect.poll(() => page.evaluate(() => window.__gbrTest.noteOns(1))).toEqual([0, 960, 1920, 2880]);
});

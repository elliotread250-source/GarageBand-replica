import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type Doc = { tracks: { patch: { arp?: { state: Record<string, number> } | null }; regions: { id: string; notes: { tick: number; pitch: number }[] }[] }[] };
const docOf = (page: Page) => page.evaluate(() => window.__gbrTest.useProject.getState().doc as unknown as Doc);

test('Arpeggiator: Smart Controls button, presets, settings window and Render Arpeggio to Region', async () => {
  const { page } = ctx;
  await page.keyboard.press('b');
  await page.getByTestId('smart-arp').click();
  await expect(page.getByTestId('smart-arp')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.patch.arp?.state.on).toBe(1);
  await page.getByTestId('smart-arp-preset').selectOption('Down Eighths');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.patch.arp?.state.order).toBe(1);
  await page.getByTestId('smart-arp-edit').click();
  await expect(page.getByTestId('plugin-editor')).toContainText('Arpeggiator');
  // A held C major chord for two beats, rendered as eighths going down.
  const id = await page.evaluate(() => window.__gbrTest.addNotes(0, 0, 1920, [60, 64, 67].map((pitch) => ({ tick: 0, length: 1920, pitch, velocity: 100 }))));
  await page.evaluate((rid) => window.__gbrTest.useSelection.getState().set([rid!]), id);
  await page.click('[data-menu="edit"]');
  await page.click('[role="menu"] [data-command="edit.renderArpeggio"]');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.regions[0]!.notes.map((n) => n.pitch)).toEqual([67, 64, 60, 67]);
  expect((await docOf(page)).tracks[0]!.regions[0]!.notes.map((n) => n.tick)).toEqual([0, 480, 960, 1440]);
  await expect(page.getByTestId('smart-arp')).toHaveAttribute('aria-pressed', 'false');
});

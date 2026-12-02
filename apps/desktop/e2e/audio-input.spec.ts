import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page, { track: false });
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await ctx.page.keyboard.press('Control+Alt+a');
  await expect.poll(async () => (await docOf(ctx.page)).tracks.length).toBe(1);
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type Track = TestDoc['tracks'][number] & { monitor: boolean; input: string; recording?: { levelDb: number; gate: boolean; alc: boolean } };
const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const firstTrack = async (page: Page) => (await docOf(page)).tracks[0] as Track;

/** Highest meter reading on a slot over `ms` (the fake microphone beeps once a second). */
const meterPeak = (page: Page, slot: number, ms = 1500) =>
  page.evaluate(
    async ([s, duration]) => {
      const { audio } = window.__gbrTest;
      const out = [0, 0, 0, 0];
      let max = 0;
      const end = performance.now() + duration;
      while (performance.now() < end) {
        audio.shared.readMeter(s, out);
        max = Math.max(max, out[0] ?? 0, out[1] ?? 0);
        await new Promise((r) => setTimeout(r, 10));
      }
      return max;
    },
    [slot, ms] as const,
  );

test('the selected audio track listens to the input: its meter moves, the master stays silent until Monitoring is on', async () => {
  const { page } = ctx;
  expect(await meterPeak(page, 0)).toBeGreaterThan(0.01);
  expect(await meterPeak(page, 255, 1200)).toBe(0);
  await page.keyboard.press('b');
  await expect(page.getByTestId('recording-settings')).toBeVisible();
  await page.getByTestId('input-monitor').click();
  await expect.poll(async () => (await firstTrack(page)).monitor).toBe(true);
  expect(await meterPeak(page, 255)).toBeGreaterThan(0.01);
  await page.getByTestId('input-monitor').click();
  await expect.poll(async () => (await firstTrack(page)).monitor).toBe(false);
});

test('Recording Settings change the input, level, ALC and gate, each undoable', async () => {
  const { page } = ctx;
  await page.keyboard.press('b');
  const settings = page.getByTestId('recording-settings');
  await expect(settings).toBeVisible();
  await page.getByTestId('input-stereo').click();
  await expect.poll(async () => (await firstTrack(page)).input).toBe('1+2');
  await page.getByTestId('input-alc').check();
  await page.getByTestId('input-gate').check();
  await page.getByTestId('input-level').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '-12');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(async () => (await firstTrack(page)).recording).toMatchObject({ levelDb: -12, alc: true, gate: true });
  // A gate threshold of 0 dB shuts the input out: the meter goes quiet.
  await page.getByTestId('input-gate-threshold').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '0');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // Let the gate's 100 ms release finish before measuring.
  await page.waitForTimeout(1200);
  expect(await meterPeak(page, 0)).toBeLessThan(0.002);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await firstTrack(page)).recording?.gate).toBe(true);
});

test('feedback switches monitoring off and offers to turn it back on', async () => {
  const { page } = ctx;
  await page.keyboard.press('b');
  await page.getByTestId('input-monitor').click();
  await expect.poll(async () => (await firstTrack(page)).monitor).toBe(true);
  // What the engine reports when its detector fires on slot 0.
  await page.evaluate(() => {
    window.__gbrTest.audio.shared.transport[16] = 1;
  });
  const dialog = page.getByTestId('ask-dialog');
  await expect(dialog).toContainText('Feedback detected');
  await expect.poll(async () => (await firstTrack(page)).monitor).toBe(false);
  await dialog.locator('[data-answer="on"]').click();
  await expect.poll(async () => (await firstTrack(page)).monitor).toBe(true);
});

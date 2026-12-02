import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeWav } from '@gbr/engine';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject, stubSaveDialog } from './app';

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

type AudioRegion = TestDoc['tracks'][number]['regions'][number] & { fileId: string; offset: number; takes?: { fileId: string }[]; activeTake?: number };
const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const transport = (page: Page, field: string) => page.evaluate((f) => window.__gbrTest.audio.transport(f), field);
const regions = async (page: Page) => (await docOf(page)).tracks[0]!.regions as AudioRegion[];

const masterPeak = (page: Page, ms: number) =>
  page.evaluate(async (duration) => {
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

test('records the microphone into a new audio file and region, which plays back', async () => {
  const { page, app } = ctx;
  await page.keyboard.press('r');
  await expect.poll(() => transport(page, 'recording')).toBe(1);
  await page.waitForTimeout(2300);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await regions(page)).length, { timeout: 10_000 }).toBe(1);
  const r = (await regions(page))[0]!;
  expect(r.kind).toBe('audio');
  expect(r.fileId).toBe('Audio#1.wav');
  expect(r.start).toBe(0);
  // About 2.3 s at 120 BPM is about 4.6 beats.
  expect(r.length).toBeGreaterThan(3 * 960);
  expect(r.length).toBeLessThan(7 * 960);
  expect(r.offset).toBeGreaterThanOrEqual(0);

  // Saved into the project folder as a 24-bit WAV holding the beeps.
  const dir = mkdtempSync(join(tmpdir(), 'gbr-rec-'));
  await stubSaveDialog(app, join(dir, 'Take.gbrp'));
  await page.keyboard.press('Control+s');
  const file = join(dir, 'Take', 'Audio Files', 'Audio#1.wav');
  await expect.poll(() => existsSync(file)).toBe(true);
  const wav = decodeWav(new Uint8Array(readFileSync(file)));
  expect(wav.bitDepth).toBe(24);
  expect(wav.sampleRate).toBe(44100);
  expect(wav.channels[0]!.length / 44100).toBeGreaterThan(2);
  expect(Math.max(...wav.channels[0]!.map(Math.abs))).toBeGreaterThan(0.01);

  // Back to the start and play: the recording is heard (the input itself is not monitored).
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  expect(await masterPeak(page, 2200)).toBeGreaterThan(0.01);
  await page.keyboard.press('Space');
});

test('cycle recording of audio makes a take folder; the takes menu switches and unpacks takes', async () => {
  const { page } = ctx;
  await page.getByTestId('lcd-tempo').dblclick();
  await page.getByTestId('lcd-tempo-input').fill('240');
  await page.keyboard.press('Enter');
  // A one-bar cycle: one second per pass at 240 BPM.
  await page.evaluate(() => (window.__gbrTest.useTransport.getState() as unknown as { setCycleRange(a: number, b: number): void }).setCycleRange(0, 3840));
  await page.keyboard.press('c');
  await page.keyboard.press('r');
  await expect.poll(() => transport(page, 'recording')).toBe(1);
  await expect.poll(() => transport(page, 'cyclePass'), { timeout: 6000 }).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await regions(page)).length, { timeout: 10_000 }).toBe(1);
  const r = (await regions(page))[0]!;
  expect(r.takes!.length).toBeGreaterThanOrEqual(2);
  expect(r.fileId).toBe(r.takes![r.activeTake!]!.fileId);
  expect([r.start, r.length]).toEqual([0, expect.any(Number)]);
  // Take badge at the top-left of the region.
  const lanes = (await page.getByTestId('lanes').boundingBox())!;
  await page.mouse.click(lanes.x + 7, lanes.y + 8);
  await expect(page.locator('[role="menu"]')).toContainText('Take 1');
  await page.click('[role="menu"] >> text=Take 1');
  await expect.poll(async () => (await regions(page))[0]!.fileId).toBe(r.takes![0]!.fileId);
  await page.mouse.click(lanes.x + 7, lanes.y + 8);
  await page.click('[role="menu"] >> text=Unpack Takes to New Tracks');
  await expect.poll(async () => (await docOf(page)).tracks.length).toBe(r.takes!.length);
});

test('Calibrate Latency plays a beep, listens, and reports (and stores) the result', async () => {
  const { page } = ctx;
  await page.click('[data-menu="record"]');
  await page.click('[role="menu"] [data-command="record.calibrate"]');
  const dialog = page.getByTestId('calibrate-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('calibrate-stored')).toContainText('No measurement stored');
  await page.getByTestId('calibrate-start').click();
  // The test machine's fake microphone does not hear the speaker, so either outcome is a valid report.
  const result = page.getByTestId('calibrate-result');
  await expect(result).toBeVisible({ timeout: 10_000 });
  const text = (await result.textContent()) ?? '';
  expect(text).toMatch(/Round trip measured|not heard/);
  if (text.includes('Round trip measured')) await expect(page.getByTestId('calibrate-stored')).toContainText('Stored round trip');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

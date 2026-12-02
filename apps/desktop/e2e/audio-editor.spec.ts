import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav } from '@gbr/engine';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject, stubOpenDialog } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page, { track: false });
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type AudioRegion = TestDoc['tracks'][number]['regions'][number] & { gainDb: number; reverse: boolean; offset: number };
const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const regions = async (page: Page) => (await docOf(page)).tracks[0]!.regions as AudioRegion[];

async function importTone(page: Page, seconds: number): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'gbr-aed-'));
  const x = new Float32Array(Math.round(seconds * 44100));
  for (let i = 0; i < x.length; i++) x[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / 44100);
  const file = join(dir, 'Tone.wav');
  writeFileSync(file, encodeWav([x], 44100, { bitDepth: 16 }));
  await stubOpenDialog(ctx.app, file);
  await page.keyboard.press('Control+Shift+i');
  await expect.poll(async () => (await docOf(page)).tracks[0]?.regions.length ?? 0).toBe(1);
}

test('the Audio Editor shows the selected audio region and edits gain and reverse', async () => {
  const { page } = ctx;
  await importTone(page, 4);
  await page.keyboard.press('e');
  await expect(page.getByTestId('audio-waveform')).toBeVisible();
  await page.getByTestId('audio-reverse').check();
  await expect.poll(async () => (await regions(page))[0]!.reverse).toBe(true);
  await page.getByTestId('audio-gain').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '-6');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(async () => (await regions(page))[0]!.gainDb).toBe(-6);
  // Track tab: Pitch Correction and Limit to Key belong to the track.
  await page.getByTestId('pane-editor').getByRole('button', { name: 'Track', exact: true }).click();
  await expect(page.getByTestId('audio-pitch-correction')).toBeEnabled();
  await page.getByTestId('audio-limit-key').check();
  await expect.poll(async () => ((await docOf(page)).tracks[0] as unknown as { pitchCorrection?: { limitToKey: boolean } }).pitchCorrection?.limitToKey).toBe(true);
});

test('a marquee in the waveform deletes a range, leaving both sides in place', async () => {
  const { page } = ctx;
  await importTone(page, 4); // 8 beats at 120 BPM
  await page.keyboard.press('e');
  const wave = page.getByTestId('audio-waveform');
  await expect(wave).toBeVisible();
  const box = (await wave.boundingBox())!;
  // Zoom 60 px per beat; the view starts at bar 1, so beat n is at x = 60 n.
  const y = box.y + box.height * 0.8;
  await page.mouse.move(box.x + 60 * 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 60 * 3, y, { steps: 5 });
  await page.mouse.move(box.x + 60 * 4, y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await regions(page)).length).toBe(2);
  const [left, right] = await regions(page);
  expect(left!.start).toBe(0);
  expect(left!.length).toBeGreaterThan(1800);
  expect(left!.length).toBeLessThan(2050);
  expect(right!.start).toBeGreaterThan(3700);
  expect(right!.start).toBeLessThan(3950);
  // The right part still plays the file where it was: offset equals its start.
  expect(right!.offset).toBe(right!.start);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await regions(page)).length).toBe(1);
});

test('the Tuner opens for an audio track, listens, and takes a reference pitch', async () => {
  const { page } = ctx;
  const tuner = page.locator('[data-command="window.tuner"]');
  await expect(tuner).toBeDisabled();
  await page.keyboard.press('Control+Alt+a');
  await expect(tuner).toBeEnabled();
  await tuner.click();
  await expect(page.getByTestId('tuner')).toBeVisible();
  await expect(tuner).toHaveAttribute('aria-pressed', 'true');
  // The fake microphone beeps; between beeps the tuner asks for a note.
  await expect(page.getByTestId('tuner-detail')).toHaveText(/Play a single note|cents/);
  await page.getByTestId('tuner-reference').selectOption('442');
  await tuner.click();
  await expect(page.getByTestId('tuner')).toHaveCount(0);
});

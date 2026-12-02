import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PitchDetector, decodeWav, encodeWav } from '@gbr/engine';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject, stubOpenDialog, stubSaveDialog } from './app';

let ctx: LaunchedApp;
let dir: string;
test.beforeEach(async () => {
  ctx = await launchApp();
  dir = mkdtempSync(join(tmpdir(), 'gbr-stretch-'));
  await openEmptyProject(ctx.page, { track: false });
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type AudioRegion = TestDoc['tracks'][number]['regions'][number] & { transpose: number; followTempo: boolean; flex?: unknown[] };
const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const SR = 44100;

/** A sung-like tone: harmonics shaped like a vowel. */
function voice(hz: number, seconds: number): Float32Array {
  const x = new Float32Array(Math.round(seconds * SR));
  for (let h = 1; h * hz < 4000; h++) {
    const amp = (0.12 / (1 + ((h * hz - 700) / 150) ** 2)) + 0.01;
    for (let i = 0; i < x.length; i++) x[i] = x[i]! + amp * Math.sin((2 * Math.PI * h * hz * i) / SR);
  }
  return x;
}

async function importFile(page: Page, x: Float32Array): Promise<void> {
  const file = join(dir, 'Voice.wav');
  writeFileSync(file, encodeWav([x], SR, { bitDepth: 24 }));
  await stubOpenDialog(ctx.app, file);
  await page.keyboard.press('Control+Shift+i');
  await expect.poll(async () => (await docOf(page)).tracks[0]?.regions.length ?? 0).toBe(1);
  await page.keyboard.press('e');
  await expect(page.getByTestId('audio-waveform')).toBeVisible();
}

async function setRange(page: Page, testId: string, value: string): Promise<void> {
  await page.getByTestId(testId).evaluate((el: HTMLInputElement, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function exportWav(page: Page): Promise<Float32Array> {
  const target = join(dir, 'out.wav');
  await stubSaveDialog(ctx.app, target);
  await page.click('[data-menu="share"]');
  await page.click('[role="menu"] [data-command="share.exportSong"]');
  await page.click('[data-format="wav"]');
  await page.getByTestId('export-run').click();
  await expect(page.getByRole('status').filter({ hasText: 'Exported out.wav' })).toBeVisible({ timeout: 60_000 });
  return decodeWav(new Uint8Array(readFileSync(target))).channels[0]!;
}

const pitchAt = (x: Float32Array, seconds: number) => new PitchDetector(SR, 4096).detect(x.subarray(Math.round(seconds * SR), Math.round(seconds * SR) + 4096))?.hz ?? 0;
const cents = (a: number, b: number) => Math.abs(1200 * Math.log2(a / b));

test('Transpose in the Audio Editor shifts the pitch of what plays and exports', async () => {
  const { page } = ctx;
  await importFile(page, voice(200, 2));
  await setRange(page, 'audio-transpose', '7');
  await expect.poll(async () => ((await docOf(page)).tracks[0]!.regions[0] as AudioRegion).transpose).toBe(7);
  const out = await exportWav(page);
  expect(cents(pitchAt(out, 1), 200 * 2 ** (7 / 12))).toBeLessThan(15);
});

test('Follow Tempo stretches the region when the tempo halves', async () => {
  const { page } = ctx;
  await importFile(page, voice(250, 1));
  await page.getByTestId('audio-follow-tempo').check();
  await page.getByTestId('lcd-tempo').dblclick();
  await page.getByTestId('lcd-tempo-input').fill('60');
  await page.keyboard.press('Enter');
  const out = await exportWav(page);
  // One second of material now fills two seconds, at its own pitch.
  expect(out.length / SR).toBeGreaterThan(1.9);
  expect(cents(pitchAt(out, 1.5), 250)).toBeLessThan(15);
});

test('Pitch Correction at 100 pulls a sharp voice onto the note', async () => {
  const { page } = ctx;
  await importFile(page, voice(220 * 2 ** (40 / 1200), 2));
  await page.getByTestId('pane-editor').getByRole('button', { name: 'Track', exact: true }).click();
  await setRange(page, 'audio-pitch-correction', '100');
  const out = await exportWav(page);
  expect(cents(pitchAt(out, 1.2), 220)).toBeLessThan(10);
});

test('Enable Flex: click adds a flex marker, double-click removes it', async () => {
  const { page } = ctx;
  await importFile(page, voice(300, 2));
  await page.getByTestId('pane-editor').getByRole('button', { name: 'Track', exact: true }).click();
  await page.getByTestId('audio-flex').check();
  const wave = page.getByTestId('audio-waveform');
  const box = (await wave.boundingBox())!;
  const y = box.y + 30;
  await page.mouse.click(box.x + 60 * 1.5, y);
  await expect.poll(async () => ((await docOf(page)).tracks[0]!.regions[0] as AudioRegion).flex?.length ?? 0).toBe(1);
  await page.mouse.dblclick(box.x + 60 * 1.5, y);
  await expect.poll(async () => ((await docOf(page)).tracks[0]!.regions[0] as AudioRegion).flex?.length ?? 0).toBe(0);
});

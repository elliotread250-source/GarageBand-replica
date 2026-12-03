import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject, stubSaveDialog } from './app';

let ctx: LaunchedApp;
let outDir: string;
test.beforeEach(async () => {
  ctx = await launchApp();
  outDir = mkdtempSync(join(tmpdir(), 'gbr-export-'));
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const BAR = 960 * 4;
const CHORD = [60, 64, 67].map((pitch) => ({ tick: 0, length: 960 * 2, pitch, velocity: 100 }));

async function openExport(page: Page): Promise<void> {
  await page.click('[data-menu="share"]');
  await page.click('[role="menu"] [data-command="share.exportSong"]');
  await expect(page.getByTestId('export-dialog')).toBeVisible();
}

async function exportTo(page: Page, file: string, format: 'wav' | 'mp3' | 'aiff', rangeOnly = false): Promise<Buffer> {
  const target = join(outDir, file);
  await stubSaveDialog(ctx.app, target);
  await openExport(page);
  await page.getByTestId('export-name').fill('Export Test');
  await page.click(`[data-format="${format}"]`);
  if (rangeOnly) await page.getByTestId('export-range').check();
  await page.getByTestId('export-run').click();
  await expect(page.getByRole('status').filter({ hasText: `Exported ${file}` })).toBeVisible({ timeout: 60_000 });
  return readFileSync(target);
}

/** Peak of a 16-bit stereo PCM WAV's data chunk, and its length in seconds. */
function readWav(bytes: Buffer): { peak: number; seconds: number; info: string } {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.toString('ascii', 8, 12)).toBe('WAVE');
  let o = 12;
  let peak = 0;
  let seconds = 0;
  let info = '';
  while (o + 8 <= bytes.length) {
    const id = bytes.toString('ascii', o, o + 4);
    const size = bytes.readUInt32LE(o + 4);
    if (id === 'LIST') info = bytes.toString('latin1', o + 8, o + 8 + size);
    if (id === 'data') {
      for (let i = o + 8; i + 1 < o + 8 + size; i += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)) / 32768);
      seconds = size / 4 / 44100;
    }
    o += 8 + size + (size & 1);
  }
  return { peak, seconds, info };
}

test('exports the song as a WAVE file with the notes in it', async () => {
  const { page } = ctx;
  await page.evaluate((notes) => window.__gbrTest.addNotes(0, 0, 960 * 4, notes), CHORD);
  const wav = readWav(await exportTo(page, 'song.wav', 'wav'));
  expect(wav.peak).toBeGreaterThan(0.05);
  expect(wav.peak).toBeLessThanOrEqual(1);
  // One bar at 120 bpm is 2 s, plus the release tail.
  expect(wav.seconds).toBeGreaterThan(1.9);
  expect(wav.seconds).toBeLessThan(12.5);
  expect(wav.info).toContain('Export Test');
  await expect(page.getByTestId('export-progress')).toHaveCount(0);
});

test('exports MP3 with an ID3 tag and MPEG frames', async () => {
  const { page } = ctx;
  await page.evaluate((notes) => window.__gbrTest.addNotes(0, 0, 960 * 4, notes), CHORD);
  const mp3 = await exportTo(page, 'song.mp3', 'mp3');
  expect(mp3.toString('ascii', 0, 3)).toBe('ID3');
  const tagSize = ((mp3[6]! & 0x7f) << 21) | ((mp3[7]! & 0x7f) << 14) | ((mp3[8]! & 0x7f) << 7) | (mp3[9]! & 0x7f);
  const frame = 10 + tagSize;
  expect(mp3[frame]).toBe(0xff);
  expect(mp3[frame + 1]! & 0xe0).toBe(0xe0);
  expect(mp3.subarray(10, frame).indexOf(Buffer.from('Export Test', 'utf16le'))).toBeGreaterThan(0);
  expect(mp3.length).toBeGreaterThan(frame + 8000);
});

test('exports AIFF', async () => {
  const { page } = ctx;
  await page.evaluate((notes) => window.__gbrTest.addNotes(0, 0, 960 * 4, notes), CHORD);
  const aiff = await exportTo(page, 'song.aiff', 'aiff');
  expect(aiff.toString('ascii', 0, 4)).toBe('FORM');
  expect(aiff.toString('ascii', 8, 12)).toBe('AIFF');
});

test('exports only the selected regions when asked', async () => {
  const { page } = ctx;
  const second = await page.evaluate((notes) => {
    window.__gbrTest.addNotes(0, 0, 960 * 4, notes);
    return window.__gbrTest.addNotes(0, 960 * 4 * 8, 960 * 4, notes);
  }, CHORD);
  await page.evaluate((id) => window.__gbrTest.useSelection.getState().set([id!]), second);
  const part = readWav(await exportTo(page, 'part.wav', 'wav', true));
  // The whole song would be 9 bars (18 s) long; the selection is one bar plus its tail.
  expect(part.seconds).toBeLessThan(13);
  expect(part.peak).toBeGreaterThan(0.05);
  expect(part.seconds).toBeGreaterThan(1.9);
});

test('says there is nothing to export in an empty project', async () => {
  const { page } = ctx;
  await stubSaveDialog(ctx.app, join(outDir, 'never.wav'));
  await openExport(page);
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('ask-dialog')).toContainText('nothing to export');
  await page.keyboard.press('Escape');
  expect(existsSync(join(outDir, 'never.wav'))).toBe(false);
});

test('Cancel stops a long export and writes nothing', async () => {
  const { page } = ctx;
  // 400 bars of chords on every beat keeps the sampler busy for many seconds.
  const dense = Array.from({ length: 400 * 4 }, (_, beat) => CHORD.map((n) => ({ ...n, tick: beat * 960, length: 900 }))).flat();
  await page.evaluate(([notes, length]) => window.__gbrTest.addNotes(0, 0, length, notes), [dense, BAR * 400] as const);
  const target = join(outDir, 'long.wav');
  await stubSaveDialog(ctx.app, target);
  await openExport(page);
  await page.click('[data-format="wav"]');
  await page.getByTestId('export-run').click();
  await expect(page.getByTestId('export-progress')).toBeVisible();
  await page.getByTestId('export-cancel').click();
  await expect(page.getByTestId('export-progress')).toHaveCount(0, { timeout: 20_000 });
  expect(existsSync(target)).toBe(false);
  // Shows the menu item enabled again.
  await page.click('[data-menu="share"]');
  await expect(page.locator('[role="menu"] [data-command="share.exportSong"]')).toBeEnabled();
});

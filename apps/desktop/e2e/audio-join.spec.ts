import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav } from '@gbr/engine';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject, stubOpenDialog, stubSaveDialog } from './app';

let ctx: LaunchedApp;
let dir: string;
test.beforeEach(async () => {
  ctx = await launchApp();
  dir = mkdtempSync(join(tmpdir(), 'gbr-join-'));
  await openEmptyProject(ctx.page, { track: false });
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type AudioRegion = TestDoc['tracks'][number]['regions'][number] & { fileId: string; gainDb: number };
const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const regions = async (page: Page) => ((await docOf(page)).tracks[0]?.regions ?? []) as AudioRegion[];

function toneFile(name: string, seconds = 4): string {
  const x = new Float32Array(Math.round(seconds * 44100)).map((_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / 44100));
  const file = join(dir, name);
  writeFileSync(file, encodeWav([x], 44100, { bitDepth: 16 }));
  return file;
}

async function importAndSplit(page: Page): Promise<void> {
  await stubOpenDialog(ctx.app, toneFile('Tone.wav'));
  await page.keyboard.press('Control+Shift+i');
  await expect.poll(async () => (await regions(page)).length).toBe(1);
  await page.keyboard.press('.'); // bar 2
  await expect.poll(() => page.evaluate(() => window.__gbrTest.useTransport.getState().tick)).toBe(3840);
  await page.keyboard.press('Control+t');
  await expect.poll(async () => (await regions(page)).length).toBe(2);
}

test('joining contiguous pieces of one file merges them without a new file', async () => {
  const { page } = ctx;
  await importAndSplit(page);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+j');
  await expect.poll(async () => (await regions(page)).length).toBe(1);
  const r = (await regions(page))[0]!;
  expect(r.fileId).toBe('Tone.wav');
  expect([r.start, r.length]).toEqual([0, 7680]);
});

test('joining pieces that differ bounces them to a new file after confirming', async () => {
  const { page } = ctx;
  await importAndSplit(page);
  // Turn the second piece down so the two no longer match.
  await page.evaluate(() => {
    const doc = window.__gbrTest.useProject.getState().doc;
    window.__gbrTest.useSelection.getState().set([doc.tracks[0]!.regions[1]!.id]);
  });
  await page.keyboard.press('e');
  await page.getByTestId('audio-gain').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '-6');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+j');
  const dialog = page.getByTestId('ask-dialog');
  await expect(dialog).toContainText('A new audio file will be created');
  await dialog.locator('[data-answer="create"]').click();
  await expect.poll(async () => (await regions(page)).length).toBe(1);
  const r = (await regions(page))[0]!;
  expect(r.fileId).toBe('Tone#1.wav');
  expect(r.gainDb).toBe(0);
  expect([r.start, r.length]).toEqual([0, 7680]);
});

test('a missing audio file is reported on open and can be located again', async () => {
  const { page, app } = ctx;
  await stubOpenDialog(app, toneFile('Tone.wav', 2));
  await page.keyboard.press('Control+Shift+i');
  await expect.poll(async () => (await regions(page)).length).toBe(1);
  await stubSaveDialog(app, join(dir, 'Song.gbrp'));
  await page.keyboard.press('Control+s');
  const audioFile = join(dir, 'Song', 'Audio Files', 'Tone.wav');
  await expect.poll(() => existsSync(audioFile)).toBe(true);
  await page.click('[data-menu="file"]');
  await page.click('[role="menu"] [data-command="file.close"]');
  rmSync(audioFile);

  await stubOpenDialog(app, join(dir, 'Song', 'Song.gbrp'));
  await page.keyboard.press('Control+o');
  const toast = page.getByRole('status').filter({ hasText: 'missing' });
  await expect(toast).toBeVisible();
  await stubOpenDialog(app, toneFile('Replacement.wav', 2));
  await toast.getByRole('button', { name: 'Locate…' }).click();
  await expect.poll(() => existsSync(audioFile)).toBe(true);
  await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { __gbrTest: { useClips?: { getState(): { missing: object } } } }).__gbrTest.useClips?.getState().missing ?? {}).length)).toBe(0);
});

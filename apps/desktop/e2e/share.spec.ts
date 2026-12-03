import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject, stubOpenDialog, stubSaveDialog } from './app';

let ctx: LaunchedApp;
let outDir: string;
test.beforeEach(async () => {
  ctx = await launchApp();
  outDir = mkdtempSync(join(tmpdir(), 'gbr-share-'));
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await ctx.page.evaluate(() => window.__gbrTest.addNotes(0, 0, 960 * 4, [60, 64, 67].map((pitch) => ({ tick: 0, length: 960 * 2, pitch, velocity: 100 }))));
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const hasFfprobe = (() => {
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const probe = (file: string) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels:format=duration', '-of', 'default=nw=1', file]).toString();

async function command(page: Page, menu: string, id: string): Promise<void> {
  await page.click(`[data-menu="${menu}"]`);
  await page.click(`[role="menu"] [data-command="${id}"]`);
}

async function exportSong(page: Page, file: string, format: string): Promise<Buffer> {
  const target = join(outDir, file);
  await stubSaveDialog(ctx.app, target);
  await command(page, 'share', 'share.exportSong');
  await page.getByTestId('export-name').fill('Share Test');
  await page.click(`[data-format="${format}"]`);
  await page.getByTestId('export-run').click();
  await expect(page.getByRole('status').filter({ hasText: `Exported ${file}` })).toBeVisible({ timeout: 60_000 });
  return readFileSync(target);
}

test('exports FLAC and Ogg Opus, and AAC where the system can encode it', async () => {
  const { page } = ctx;
  const flac = await exportSong(page, 'song.flac', 'flac');
  expect(flac.toString('ascii', 0, 4)).toBe('fLaC');
  if (hasFfprobe) expect(probe(join(outDir, 'song.flac'))).toContain('codec_name=flac');
  const ogg = await exportSong(page, 'song.ogg', 'ogg');
  expect(ogg.toString('ascii', 0, 4)).toBe('OggS');
  if (hasFfprobe) {
    const o = probe(join(outDir, 'song.ogg'));
    expect(o).toContain('codec_name=opus');
    expect(o).toContain('sample_rate=48000');
  }
  const aac = await page.evaluate(async () => typeof AudioEncoder !== 'undefined' && (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 256000 })).supported === true);
  if (aac) {
    const m4a = await exportSong(page, 'song.m4a', 'm4a');
    expect(m4a.toString('ascii', 4, 8)).toBe('ftyp');
    if (hasFfprobe) expect(probe(join(outDir, 'song.m4a'))).toContain('codec_name=aac');
  } else {
    // Without an AAC encoder the export says so instead of writing a broken file.
    await stubSaveDialog(ctx.app, join(outDir, 'none.m4a'));
    await command(page, 'share', 'share.exportSong');
    await page.click('[data-format="m4a"]');
    await page.getByTestId('export-run').click();
    await expect(page.getByRole('dialog').filter({ hasText: 'AAC encoding is not available' })).toBeVisible({ timeout: 30_000 });
    expect(existsSync(join(outDir, 'none.m4a'))).toBe(false);
  }
});

test('exports MIDI, stems and an archive that opens again', async () => {
  const { page } = ctx;
  // A second track so there are two stems.
  await page.keyboard.press('Control+Alt+s');
  await page.evaluate(() => window.__gbrTest.addNotes(1, 960 * 4, 960 * 4, [{ tick: 0, length: 960, pitch: 48, velocity: 100 }]));

  const mid = join(outDir, 'song.mid');
  await stubSaveDialog(ctx.app, mid);
  await command(page, 'share', 'share.exportMidi');
  await expect.poll(() => existsSync(mid)).toBe(true);
  const smf = readFileSync(mid);
  expect(smf.toString('ascii', 0, 4)).toBe('MThd');
  expect(smf.readUInt16BE(10)).toBeGreaterThanOrEqual(2);

  const stems = mkdtempSync(join(tmpdir(), 'gbr-stems-'));
  await stubOpenDialog(ctx.app, stems);
  await command(page, 'share', 'share.exportStems');
  await expect(page.getByRole('status').filter({ hasText: 'Exported 2 tracks' })).toBeVisible({ timeout: 60_000 });
  expect(readdirSync(stems).filter((f) => f.endsWith('.wav'))).toHaveLength(2);

  const archive = join(outDir, 'Song Archive.gbrz');
  await stubSaveDialog(ctx.app, archive);
  await command(page, 'share', 'share.exportArchive');
  await expect.poll(() => existsSync(archive)).toBe(true);
  expect(readFileSync(archive).readUInt32LE(0)).toBe(0x04034b50);
  // File > Open accepts the archive and opens the project inside.
  await stubOpenDialog(ctx.app, archive);
  await command(page, 'file', 'file.open');
  await page.click('[data-answer="discard"]', { timeout: 3000 }).catch(() => undefined);
  await expect.poll(async () => page.evaluate(() => window.__gbrTest.useProject.getState().path ?? '')).toMatch(/Song Archive( \d+)?\.gbrp$/);
  expect(await page.evaluate(() => window.__gbrTest.useProject.getState().doc.tracks.length)).toBe(2);
});

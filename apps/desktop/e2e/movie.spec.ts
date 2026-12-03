import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject, stubOpenDialog } from './app';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
test.skip(!hasFfmpeg, 'needs ffmpeg to make a test movie');

let ctx: LaunchedApp;
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

test('an imported MP4 shows its frames along the top, plays in a window you can drag, and brings its sound', async () => {
  const movie = join(mkdtempSync(join(tmpdir(), 'gbr-movie-')), 'Clip.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', movie]);
  ctx = await launchApp();
  const { page } = ctx;
  await openEmptyProject(page, { track: false });
  await stubOpenDialog(ctx.app, movie);
  await page.click('[data-menu="file"]');
  await page.click('[role="menu"] [data-command="file.importAudio"]');
  // The frames, along the top above the tracks.
  const strip = page.getByTestId('global-movie');
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => strip.getAttribute('data-frames').then(Number), { timeout: 30_000 }).toBeGreaterThanOrEqual(8);
  const stripBox = (await strip.boundingBox())!;
  const tracksBox = (await page.getByTestId('lanes').boundingBox())!;
  expect(stripBox.y).toBeLessThan(tracksBox.y);
  // The movie window, dragged by the picture itself.
  const win = page.getByTestId('movie-window');
  await expect(win).toBeVisible();
  await expect(page.getByTestId('movie-video')).toHaveAttribute('src', /^blob:/);
  const before = (await win.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 - 150, before.y + before.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  const after = (await win.boundingBox())!;
  expect(after.x).toBeLessThan(before.x - 100);
  expect(after.y).toBeGreaterThan(before.y + 40);
  // Its soundtrack became an audio track.
  const names = await page.evaluate(() => window.__gbrTest.useProject.getState().doc.tracks.map((t) => t.name));
  expect(names).toContain('Movie Audio');
});

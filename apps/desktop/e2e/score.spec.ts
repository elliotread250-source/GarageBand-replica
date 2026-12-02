import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject, stubSaveDialog } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const notesOf = (page: Page) => page.evaluate(() => (window.__gbrTest.useProject.getState().doc.tracks[0]!.regions[0] as unknown as { notes: { id: string; pitch: number; tick: number }[] }).notes);

async function openScore(page: Page): Promise<void> {
  await page.evaluate(() => window.__gbrTest.addNotes(0, 0, 960 * 8, [
    { tick: 0, length: 960, pitch: 60, velocity: 100 },
    { tick: 960, length: 960, pitch: 64, velocity: 100 },
    { tick: 1920, length: 1920, pitch: 67, velocity: 100 },
  ]));
  await page.keyboard.press('e');
  await expect(page.getByTestId('pane-editor')).toBeVisible();
  await page.getByTestId('tab-score').click();
  await expect(page.getByTestId('score-view')).toBeVisible();
}

test('shows the region as notation and edits it', async () => {
  const { page } = ctx;
  await openScore(page);
  const heads = page.locator('[data-testid="score-page"] ellipse[data-note]');
  await expect(heads).toHaveCount(3);
  // Treble clef for a melody above middle C.
  await page.getByTestId('score-clef').selectOption('treble');
  await expect(page.getByTestId('score-page')).toHaveAttribute('data-clef', 'treble');

  // Select the first note and raise it a semitone with the arrow key.
  const first = heads.first();
  const box = (await first.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await notesOf(page)).find((n) => n.tick === 0)?.pitch).toBe(61);

  // Delete removes it.
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await notesOf(page)).length).toBe(2);
  await expect(heads).toHaveCount(2);

  // Clicking the empty first beat, on E's line, enters a quarter-note E there (the same bar, so any width works).
  const e = (await heads.first().boundingBox())!;
  await page.mouse.click(e.x + e.width / 2 - 3 * 13, e.y + e.height / 2);
  await expect.poll(async () => (await notesOf(page)).length).toBe(3);
  const added = (await notesOf(page)).find((n) => n.tick === 0);
  expect(added?.pitch).toBe(64);
  await expect(heads).toHaveCount(3);

  // Undo takes the new note back out.
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await notesOf(page)).length).toBe(2);
});

test('prints the score to a PDF', async () => {
  const { page } = ctx;
  await openScore(page);
  const out = join(mkdtempSync(join(tmpdir(), 'gbr-score-')), 'Score.pdf');
  await stubSaveDialog(ctx.app, out);
  await page.click('[data-menu="share"]');
  await page.click('[role="menu"] [data-command="share.exportScorePdf"]');
  await expect.poll(() => existsSync(out), { timeout: 20_000 }).toBe(true);
  const pdf = readFileSync(out);
  expect(pdf.toString('ascii', 0, 5)).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(1000);
});

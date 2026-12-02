import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from '@playwright/test';
import { launchApp } from './app';

/**
 * Takes the User Guide's pictures from the real app. Run with GUIDE_SHOTS=1 after changing the UI; the
 * pictures are written to src/renderer/public/guide and bundled with the app.
 */
test.skip(process.env.GUIDE_SHOTS !== '1', 'only when refreshing the guide pictures');

const here = dirname(fileURLToPath(import.meta.url));
const out = (name: string) => join(here, '..', 'src', 'renderer', 'public', 'guide', name);

test('guide pictures', async () => {
  test.setTimeout(120_000);
  const ctx = await launchApp();
  const { page } = ctx;
  const shot = (name: string) => page.screenshot({ path: out(name), type: 'jpeg', quality: 78 });
  await page.waitForSelector('[data-testid="project-chooser"]');
  await page.click('[data-template="keyboard"]');
  await page.waitForTimeout(300);
  await shot('chooser.jpg');
  await page.click('[data-testid="chooser-choose"]');
  await page.waitForSelector('[data-testid="tracks-area"]');
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await page.evaluate(() => {
    const chord = (t: number, ps: number[]) => ps.map((pitch) => ({ tick: t, length: 1800, pitch, velocity: 96 }));
    window.__gbrTest.addNotes(0, 0, 3840 * 4, [...chord(0, [60, 64, 67]), ...chord(3840, [57, 60, 64]), ...chord(7680, [53, 57, 60]), ...chord(11520, [55, 59, 62])]);
    window.__gbrTest.addNotes(1, 3840 * 2, 3840 * 2, [0, 960, 1920, 2880, 3840, 4800, 5760, 6720].map((t, i) => ({ tick: t, length: 700, pitch: [36, 43, 45, 41][i % 4]!, velocity: 100 })));
  });
  await page.keyboard.press('b');
  await page.waitForTimeout(300);
  await shot('main.jpg');
  await page.keyboard.press('b');
  await page.locator('[data-track-id]').first().click({ position: { x: 60, y: 10 } });
  await page.keyboard.press('e');
  await page.waitForTimeout(300);
  await shot('editor.jpg');
  await page.keyboard.press('e');
  await page.keyboard.press('o');
  await page.waitForTimeout(400);
  await shot('loops.jpg');
  await page.keyboard.press('o');
  await page.click('[data-menu="share"]');
  await page.click('[role="menu"] [data-command="share.exportSong"]');
  await page.waitForTimeout(300);
  await shot('export.jpg');
  await page.keyboard.press('Escape');
  await page.click('[data-menu="file"]');
  await page.click('[role="menu"] [data-command="file.new"]');
  await page.click('[data-answer="discard"]', { timeout: 3000 }).catch(() => undefined);
  await page.click('[data-section="learn"]');
  await page.click('[data-lesson-tab="piano"]');
  await page.click('[data-open="piano-classical-2"]');
  await page.click('[data-answer="discard"]', { timeout: 3000 }).catch(() => undefined);
  await page.waitForSelector('[data-testid="lesson-view"]');
  await page.click('[data-step="0:1"]');
  await page.getByTestId('lesson-playpause').click();
  await page.waitForTimeout(1500);
  await shot('lesson.jpg');
  await ctx.app.close();
});

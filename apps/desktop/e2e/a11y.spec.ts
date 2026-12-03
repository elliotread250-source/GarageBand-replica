import axe from 'axe-core';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

/** Serious and critical axe-core findings (WCAG 2.1 AA rules, colour contrast included). */
async function problems(page: Page): Promise<string[]> {
  await page.evaluate(axe.source);
  const result = await page.evaluate(() => (window as unknown as { axe: typeof axe }).axe.run(document, { resultTypes: ['violations'] }));
  return result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

async function command(page: Page, menu: string, id: string): Promise<void> {
  await page.click(`[data-menu="${menu}"]`);
  await page.click(`[role="menu"] [data-command="${id}"]`);
}

test('the main views pass the accessibility checks', async () => {
  const { page } = ctx;
  await page.waitForSelector('[data-testid="project-chooser"]');
  expect(await problems(page), 'chooser').toEqual([]);
  await page.click('[data-section="compose"]');
  expect(await problems(page), 'composer').toEqual([]);
  await page.click('[data-section="tutorials"]');
  expect(await problems(page), 'tutorials in the chooser').toEqual([]);
  await page.click('[data-section="new"]');
  await openEmptyProject(page);
  await page.keyboard.press('b');
  await page.keyboard.press('e');
  await page.keyboard.press('o');
  expect(await problems(page), 'studio with Smart Controls, Editor and Loop Browser').toEqual([]);
  for (const [menu, id] of [['help', 'help.userGuide'], ['help', 'help.shortcuts'], ['share', 'share.exportSong'], ['file', 'file.compose'], ['file', 'file.transcribe'], ['help', 'help.tutorials']] as const) {
    await command(page, menu, id);
    expect(await problems(page), id).toEqual([]);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Control+Comma');
  expect(await problems(page), 'settings').toEqual([]);
  await page.keyboard.press('Escape');
  await command(page, 'help', 'help.tutorials');
  await page.getByTestId('tutorial-piano').click();
  await expect(page.getByTestId('coach')).toBeVisible();
  expect(await problems(page), 'tutorial coach').toEqual([]);
  await page.getByTestId('coach-minimise').click();
  expect(await problems(page), 'tutorial coach, small').toEqual([]);
});

test('the lesson window passes the accessibility checks', async () => {
  const { page } = ctx;
  await page.waitForSelector('[data-testid="project-chooser"]');
  await page.click('[data-section="learn"]');
  expect(await problems(page), 'lesson tiles').toEqual([]);
  await page.click('[data-lesson-tab="guitar"]');
  await page.click('[data-open="guitar-open-chords"]');
  await page.waitForSelector('[data-testid="lesson-view"]');
  expect(await problems(page), 'guitar lesson').toEqual([]);
});

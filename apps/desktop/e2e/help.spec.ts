import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

async function command(page: Page, menu: string, id: string): Promise<void> {
  await page.click(`[data-menu="${menu}"]`);
  await page.click(`[role="menu"] [data-command="${id}"]`);
}

test('the User Guide opens with F1, searches and shows pictures', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('F1');
  await expect(page.getByTestId('user-guide')).toBeVisible();
  const picture = page.getByTestId('guide-page').locator('img');
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(500);
  expect(await page.locator('[data-guide]').count()).toBeGreaterThanOrEqual(15);
  await page.getByTestId('guide-search').fill('freeze groove');
  await expect(page.locator('[data-guide]')).toHaveCount(1);
  await expect(page.getByTestId('guide-page')).toContainText('Groove Track');
  await page.getByTestId('guide-search').fill('zzzz');
  await expect(page.locator('[data-guide]')).toHaveCount(0);
});

test('the Getting Started tour walks six steps and is remembered', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await openEmptyProject(page);
  // UI tests never start it on their own; the Help menu does.
  await expect(page.getByTestId('tour')).toHaveCount(0);
  await command(page, 'help', 'help.tour');
  for (let i = 0; i < 5; i++) {
    await expect(page.getByTestId('tour')).toHaveAttribute('data-step', String(i));
    await page.getByTestId('tour-next').click();
  }
  await page.getByTestId('tour-next').click();
  await expect(page.getByTestId('tour')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window.__gbrTest.useUi.getState().settings as unknown as { general: { firstRunTourDone: boolean } }).general.firstRunTourDone)).toBe(true);
});

test('shortcuts can be changed, take keys from other commands and reset', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await openEmptyProject(page);
  const metronome = () => page.evaluate(() => (window.__gbrTest.useTransport.getState() as { metronome: boolean }).metronome);
  const before = await metronome();
  await command(page, 'help', 'help.shortcuts');
  await page.click('[data-change="record.metronome"]');
  await page.keyboard.press('Control+Shift+J');
  await expect(page.locator('[data-command="record.metronome"] kbd')).toHaveText('Ctrl+Shift+J');
  // Give the metronome's new keys to Mute: it moves.
  await page.click('[data-change="track.mute"]');
  await page.keyboard.press('Control+Shift+J');
  await expect(page.locator('[data-command="track.mute"] kbd')).toHaveText('Ctrl+Shift+J');
  await expect(page.locator('[data-command="record.metronome"] kbd')).toHaveCount(0);
  await page.click('[data-change="record.metronome"]');
  await page.keyboard.press('Control+Shift+L');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+L');
  await expect.poll(metronome).toBe(!before);
  await command(page, 'help', 'help.shortcuts');
  await page.getByTestId('shortcuts-reset-all').click();
  await expect(page.locator('[data-command="record.metronome"] kbd')).toHaveText('K');
  await expect(page.locator('[data-command="track.mute"] kbd')).toHaveText('M');
});

test('Check for Updates reports a newer release', async () => {
  ctx = await launchApp(undefined, { GBR_TEST_LATEST: 'v99.0.0' });
  const { page } = ctx;
  await openEmptyProject(page);
  await command(page, 'help', 'help.checkUpdates');
  await expect(page.getByRole('dialog').filter({ hasText: '99.0.0 is available' })).toBeVisible();
});

test('Quick Help explains any labelled control', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await openEmptyProject(page);
  await page.click('[data-qh="quickHelp"]').catch(async () => page.keyboard.press('Shift+/'));
  await page.locator('[data-track-id]').first().getByRole('button', { name: 'Mute' }).hover();
  await expect(page.getByTestId('quick-help')).toContainText('Mute');
});

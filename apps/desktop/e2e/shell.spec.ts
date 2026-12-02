import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;

test.beforeEach(async () => {
  ctx = await launchApp();
});

test.afterEach(async () => {
  await ctx.app.close();
});

test('opens to the Project Chooser with seven templates', async () => {
  const { page } = ctx;
  await expect(page.getByTestId('project-chooser')).toBeVisible();
  await expect(page.locator('[data-template]')).toHaveCount(7);
  await expect(page.locator('[data-template="empty"]')).toBeEnabled();
  expect(await page.title()).toBe('GarageBand Replica');
});

test('runs cross-origin isolated with a locked-down renderer', async () => {
  const { page } = ctx;
  const facts = await page.evaluate(() => ({
    isolated: globalThis.crossOriginIsolated,
    sab: typeof SharedArrayBuffer !== 'undefined',
    node: typeof (globalThis as Record<string, unknown>).require,
    origin: location.origin,
    api: Object.keys(window.gbr).sort(),
  }));
  expect(facts.isolated).toBe(true);
  expect(facts.sab).toBe(true);
  expect(facts.node).toBe('undefined');
  expect(facts.origin).toBe('app://studio');
  expect(facts.api).toEqual(['app', 'exports', 'loops', 'media', 'patches', 'presets', 'project', 'settings', 'window']);
});

test('rejects IPC calls with invalid arguments', async () => {
  const { page } = ctx;
  const result = await page.evaluate(async () => {
    try {
      await (window.gbr.app.openExternal as (t: string) => Promise<void>)('https://example.com');
      return 'accepted';
    } catch (e) {
      return String(e);
    }
  });
  expect(result).toContain('Invalid arguments');
});

test('Details sets tempo, key and time signature for the new project', async () => {
  const { page } = ctx;
  await page.getByTestId('chooser-details-toggle').click();
  await page.getByTestId('chooser-tempo').fill('96');
  await page.getByTestId('chooser-key').selectOption('9');
  await page.getByTestId('chooser-minor').click();
  await page.getByTestId('chooser-signature').selectOption('6/8');
  await page.getByTestId('chooser-choose').click();
  await expect(page.getByTestId('lcd-tempo')).toHaveText('96');
  await expect(page.getByTestId('lcd-key')).toHaveText('Amin');
  await expect(page.getByTestId('lcd-signature')).toHaveText('6/8');
  await expect(page.getByTestId('lcd-position')).toHaveText('0001 . 1 . 1 . 001');
  await expect(page.getByTestId('window-title')).toHaveText('Untitled — Tracks');
});

test('panes toggle by button, shortcut and menu', async () => {
  const { page } = ctx;
  await openEmptyProject(page);

  // Library starts open; Y hides and shows it.
  await expect(page.getByTestId('pane-library')).toBeVisible();
  await page.keyboard.press('y');
  await expect(page.getByTestId('pane-library')).toHaveCount(0);
  await page.click('[data-command="view.library"]');
  await expect(page.getByTestId('pane-library')).toBeVisible();
  await expect(page.locator('[data-command="view.library"]')).toHaveAttribute('aria-pressed', 'true');

  // Smart Controls and Editor share the bottom pane.
  await page.keyboard.press('b');
  await expect(page.getByTestId('pane-smart-controls')).toBeVisible();
  await page.keyboard.press('e');
  await expect(page.getByTestId('pane-editor')).toBeVisible();
  await expect(page.getByTestId('pane-smart-controls')).toHaveCount(0);
  await page.keyboard.press('e');
  await expect(page.getByTestId('pane-editor')).toHaveCount(0);

  // Only one right-side pane at a time.
  await page.keyboard.press('o');
  await expect(page.getByTestId('pane-loops')).toBeVisible();
  await page.keyboard.press('f');
  await expect(page.getByTestId('pane-media')).toBeVisible();
  await expect(page.getByTestId('pane-loops')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+p');
  await expect(page.getByTestId('pane-notepad')).toBeVisible();

  // Typing in the note pad must not trigger single-letter shortcuts.
  await page.getByTestId('pane-notepad').locator('textarea').fill('');
  await page.getByTestId('pane-notepad').locator('textarea').pressSequentially('yob');
  await expect(page.getByTestId('pane-notepad').locator('textarea')).toHaveValue('yob');
  await expect(page.getByTestId('pane-library')).toBeVisible();

  // Menu route.
  await page.click('[data-menu="view"]');
  await page.click('[role="menu"] [data-command="view.notePad"]');
  await expect(page.getByTestId('pane-notepad')).toHaveCount(0);
});

test('Quick Help describes the control under the pointer', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('Shift+Slash');
  await expect(page.getByTestId('quick-help')).toBeVisible();
  await page.hover('[data-command="transport.record"]');
  await expect(page.getByTestId('quick-help')).toContainText('Record');
  await expect(page.getByTestId('quick-help')).toContainText('Starts recording');
});

test('menus list every command and mark unfinished ones as not available', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  for (const menu of ['file', 'edit', 'track', 'record', 'mix', 'share', 'view', 'window', 'help']) {
    await page.click(`[data-menu="${menu}"]`);
    await expect(page.locator('[role="menu"]').first()).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await page.click('[data-menu="share"]');
  await expect(page.locator('[role="menu"] [data-command="share.exportSong"]')).toHaveAttribute('aria-disabled', 'false');
  // The Windows share sheet is the one Share item Electron cannot offer.
  const share = page.locator('[role="menu"] [data-command="share.share"]');
  await expect(share).toHaveAttribute('aria-disabled', 'true');
  await expect(share).toHaveAttribute('title', 'Not available yet');
  await page.keyboard.press('Escape');
});

test('About shows the version and the Apple disclaimer', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.click('[data-menu="help"]');
  await page.click('[role="menu"] [data-command="help.about"]');
  await expect(page.getByTestId('about-disclaimer')).toContainText('not affiliated with, endorsed by or sponsored by Apple Inc.');
  await expect(page.getByTestId('about-version')).toContainText(/Version \d+\.\d+\.\d+/);
});

test('settings persist to disk and survive a restart', async () => {
  const { page, userData } = ctx;
  await page.keyboard.press('Control+Comma');
  await expect(page.getByTestId('dialog-settings')).toBeVisible();
  await page.click('[data-tab="metronome"]');
  await page.getByTestId('setting-click-sound').selectOption('cowbell');
  await page.click('[data-tab="myInfo"]');
  await page.getByTestId('setting-composer').fill('Test Composer');
  await page.getByTestId('setting-composer').blur();
  await expect.poll(() => {
    try {
      return JSON.parse(readFileSync(join(userData, 'settings.json'), 'utf8')).myInfo.composer;
    } catch {
      return null;
    }
  }).toBe('Test Composer');
  await ctx.app.close();

  ctx = await launchApp(userData);
  const saved = await ctx.page.evaluate(() => window.gbr.settings.get());
  expect(saved.metronome.sound).toBe('cowbell');
  expect(saved.myInfo.composer).toBe('Test Composer');
});

test('keyboard shortcut sheet is searchable', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.click('[data-menu="help"]');
  await page.click('[role="menu"] [data-command="help.shortcuts"]');
  const sheet = page.getByTestId('dialog-shortcuts');
  await expect(sheet.locator('[data-command="transport.playStop"]')).toContainText('Space');
  await sheet.locator('input[type="search"]').fill('loop browser');
  await expect(sheet.locator('[data-command]')).toHaveCount(1);
  await expect(sheet.locator('[data-command="view.loopBrowser"]')).toContainText('O');
});

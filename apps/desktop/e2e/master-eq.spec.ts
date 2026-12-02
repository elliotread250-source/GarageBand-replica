import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
  await ctx.page.keyboard.press('b');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type Doc = {
  master: { volumeDb: number; patch: { name: string; effects: { typeId: string; state: Record<string, number> }[] }; echo: { state: Record<string, number> } };
  tracks: { patch: { effects: { typeId: string; state: Record<string, number> }[] } }[];
};
const docOf = (page: Page) => page.evaluate(() => window.__gbrTest.useProject.getState().doc as unknown as Doc);

test('the Master tab loads a master patch, edits master plug-ins, volume and the shared Echo', async () => {
  const { page } = ctx;
  await page.getByTestId('smart-tab-master').click();
  await expect(page.getByTestId('master-controls')).toBeVisible();
  await page.getByTestId('master-patch').selectOption({ label: 'Pop Master' });
  await expect.poll(async () => (await docOf(page)).master.patch.effects.map((e) => e.typeId)).toEqual(['channel-eq', 'compressor', 'limiter', 'direction-mixer']);
  await expect(page.getByTestId('smart-knob-limiter')).toBeVisible();
  await page.getByTestId('master-echo-preset').selectOption('Dotted Eighth');
  await expect.poll(async () => (await docOf(page)).master.echo.state.division).toBe(7);
  await page.getByTestId('master-echo-edit').click();
  await expect(page.getByTestId('plugin-editor')).toContainText('Master Echo');
  await page.getByTestId('master-tab-volume').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '-6');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(async () => (await docOf(page)).master.volumeDb).toBe(-6);
  await page.getByTestId('master-slot-1').click();
  await expect(page.getByTestId('plugin-editor')).toContainText('Compressor');
});

test('the EQ view adds a Channel EQ, drags a band, toggles bands and loads presets', async () => {
  const { page } = ctx;
  await page.getByTestId('smart-view-eq').click();
  const view = page.getByTestId('eq-view');
  await expect(view).toBeVisible();
  await expect(page.getByTestId('eq-analyzer')).toHaveAttribute('aria-pressed', 'true');
  // Drag the second mid band's dot up: the track gains a Channel EQ with a boost there.
  const dot = view.locator('[data-dot="p2"]');
  const box = (await dot.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10, box.y - 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await docOf(page)).tracks[0]!.patch.effects[0]?.typeId).toBe('channel-eq');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.patch.effects[0]!.state.p2Gain ?? 0).toBeGreaterThan(3);
  await view.locator('[data-band="hp"]').click();
  await expect.poll(async () => (await docOf(page)).tracks[0]!.patch.effects[0]!.state.hpOn).toBe(1);
  await page.getByTestId('eq-presets').selectOption('Bass Boost');
  await expect.poll(async () => (await docOf(page)).tracks[0]!.patch.effects[0]!.state.lsGain).toBe(6);
});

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

test('Amp Designer: added from Amps and Pedals, rig presets, gear menus and mic placement', async () => {
  const { page } = ctx;
  await page.getByTestId('add-plugin').click();
  await page.click('[role="menu"] >> text=Amps and Pedals');
  await page.click('[role="menu"] >> text=Amp Designer');
  await expect(page.getByTestId('smart-open-amp-designer')).toBeVisible();
  await page.getByTestId('smart-open-amp-designer').click();
  const amp = page.getByTestId('amp-editor');
  await expect(amp).toBeVisible();
  await amp.getByTestId('amp-model').selectOption('Hot Lead');
  const fx = async () => (await docOf(page)).tracks[0]!.patch.effects[0]!.state;
  await expect.poll(async () => (await fx()).amp).toBe(10);
  await amp.locator('[data-amp-menu="mic"]').selectOption({ label: 'Ribbon' });
  await expect.poll(async () => (await fx()).mic).toBe(6);
  const cab = (await amp.getByTestId('amp-cab').boundingBox())!;
  await page.mouse.click(cab.x + cab.width * 0.9, cab.y + cab.height * 0.8);
  await expect.poll(async () => (await fx()).micX).toBeGreaterThan(0.8);
  await expect.poll(async () => (await fx()).micY).toBeGreaterThan(0.7);
  await amp.locator('[data-amp-switch="fxOn"]').click();
  await expect.poll(async () => (await fx()).fxOn).toBe(1);
});

test('Pedalboard: browser, add, footswitch, router buses, reorder, delete and macros', async () => {
  const { page } = ctx;
  await page.getByTestId('add-plugin').click();
  await page.click('[role="menu"] >> text=Amps and Pedals');
  await page.click('[role="menu"] >> text=Pedalboard');
  await page.getByTestId('smart-open-pedalboard').click();
  const pb = page.getByTestId('pedalboard-editor');
  await expect(pb).toBeVisible();
  const fx = async () => (await docOf(page)).tracks[0]!.patch.effects[0]!.state;
  // Browser filter and double-click to add.
  await pb.getByTestId('pedalboard-view').selectOption('Dynamics');
  await expect(pb.getByTestId('pedal-thumb-Blue Echo')).toHaveCount(0);
  await pb.getByTestId('pedal-thumb-Squash Compressor').dblclick();
  await pb.getByTestId('pedalboard-view').selectOption('all');
  await pb.getByTestId('pedal-thumb-Blue Echo').dblclick();
  await expect(pb.getByTestId('pedal-1')).toHaveAttribute('data-pedal', 'Blue Echo');
  await expect.poll(async () => (await fx()).s1type).toBe(27);
  // Footswitch bypasses.
  await pb.getByTestId('pedal-1-footswitch').click();
  await expect.poll(async () => (await fx()).s1on).toBe(0);
  // A preset with a Splitter and Mixer shows the router; a pedal moves between buses.
  await pb.getByTestId('pedalboard-preset').selectOption('Parallel Clean and Dirt');
  await expect(pb.getByTestId('pedalboard-router')).toBeVisible();
  await expect.poll(async () => (await fx()).s1bus).toBe(1);
  await pb.getByTestId('pedalboard-bus-1').click();
  await expect.poll(async () => (await fx()).s1bus).toBe(0);
  // Reorder by drag: the Mixer onto the first pedal.
  await pb.getByTestId('pedal-2').dragTo(pb.getByTestId('pedal-0'));
  await expect(pb.getByTestId('pedal-0')).toHaveAttribute('data-pedal', 'Mixer');
  // Delete removes the selected pedal.
  await pb.getByTestId('pedal-0').click();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await fx()).s2type).toBe(0);
  // Macros: map macro 1 to the remaining distortion's first control.
  await pb.getByTestId('pedalboard-macros-toggle').click();
  await pb.getByTestId('macro-0-pedal').selectOption({ index: 1 });
  await expect.poll(async () => (await fx()).m0slot).toBeGreaterThan(0);
  await expect(pb.getByTestId('macro-0-cc')).toHaveValue('11');
});

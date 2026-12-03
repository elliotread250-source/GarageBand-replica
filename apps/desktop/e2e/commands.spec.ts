import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const BAR = 3840;
type Transport = { cycle: boolean; cycleStart: number; cycleEnd: number; tick: number; playing: boolean; setCycleRange(a: number, b: number): void; toggleCycle(): void };
const transport = (page: Page) => page.evaluate(() => {
  const t = window.__gbrTest.useTransport.getState() as unknown as Transport;
  return { cycle: t.cycle, start: t.cycleStart, end: t.cycleEnd, tick: t.tick, playing: t.playing };
});
async function menu(page: Page, name: string, id: string, submenu?: string): Promise<void> {
  await page.click(`[data-menu="${name}"]`);
  if (submenu) await page.locator('[role="menu"] [aria-haspopup="true"]').filter({ hasText: submenu }).hover();
  await page.locator(`[role="menu"] [data-command="${id}"]`).click();
}

test('locators, cycle forward and back, and play from selection', async () => {
  const { page } = ctx;
  await page.evaluate((bar) => (window.__gbrTest.useTransport.getState() as unknown as Transport).setCycleRange(bar, bar * 3), BAR);
  await page.keyboard.press('Control+Shift+Period');
  expect(await transport(page)).toMatchObject({ start: BAR * 3, end: BAR * 5 });
  await page.keyboard.press('Control+Shift+Comma');
  expect(await transport(page)).toMatchObject({ start: BAR, end: BAR * 3 });
  await page.keyboard.press('Alt+Shift+Period');
  await expect.poll(async () => (await transport(page)).tick).toBe(BAR * 3);
  await page.keyboard.press('Alt+Shift+Comma');
  await expect.poll(async () => (await transport(page)).tick).toBe(BAR);
  // A region at bar 5, selected: Shift+Space plays from its start.
  const id = await page.evaluate((bar) => window.__gbrTest.addNotes(0, bar * 4, bar, [{ tick: 0, length: 960, pitch: 60, velocity: 100 }]), BAR);
  await page.evaluate((rid) => window.__gbrTest.useSelection.getState().set([rid!]), id);
  await page.keyboard.press('Shift+Space');
  await expect.poll(async () => (await transport(page)).playing).toBe(true);
  expect((await transport(page)).tick).toBeGreaterThanOrEqual(BAR * 4);
  await page.keyboard.press('Space');
});

test('tempo and transposition points, arrangement markers and Cut Section', async () => {
  const { page } = ctx;
  await page.evaluate((bar) => window.__gbrTest.addNotes(0, 0, bar * 8, [{ tick: 0, length: 960, pitch: 60, velocity: 100 }, { tick: bar * 6, length: 960, pitch: 62, velocity: 100 }]), BAR);
  // Tempo point at bar 3.
  await page.evaluate((bar) => {
    const t = window.__gbrTest.useTransport.getState() as unknown as Transport;
    t.setCycleRange(bar * 2, bar * 4);
  }, BAR);
  await page.keyboard.press('Alt+Shift+Comma');
  await menu(page, 'edit', 'tempo.addPoint', 'Tempo');
  const tempo = await page.evaluate(() => window.__gbrTest.useProject.getState().doc.tempo.map((p) => (p as unknown as { tick: number }).tick));
  expect(tempo).toEqual([0, BAR * 2]);
  await menu(page, 'edit', 'transposition.addPoint', 'Transposition');
  // Two arrangement markers: Intro (bars 1-8) and the next one after it.
  await menu(page, 'edit', 'edit.addArrangementMarker');
  await menu(page, 'edit', 'edit.addArrangementMarker');
  const markers = await page.evaluate(() => (window.__gbrTest.useProject.getState().doc as unknown as { globals: { arrangement: { start: number; length: number }[] } }).globals.arrangement.map((m) => [m.start, m.length]));
  expect(markers).toEqual([[0, BAR * 8], [BAR * 8, BAR * 8]]);
  // Cut Section with the cycle on bars 3-4: the region shrinks by two bars and later notes move left.
  await page.evaluate(() => {
    const t = window.__gbrTest.useTransport.getState() as unknown as Transport;
    if (!t.cycle) t.toggleCycle();
  });
  await menu(page, 'edit', 'edit.cutSection');
  const after = await page.evaluate(() => {
    const d = window.__gbrTest.useProject.getState().doc as unknown as { tempo: { tick: number }[]; globals: { arrangement: { start: number; length: number }[]; transposition: { tick: number }[] }; tracks: { regions: { start: number; length: number }[] }[] };
    return { tempo: d.tempo.map((p) => p.tick), markers: d.globals.arrangement.map((m) => [m.start, m.length]), transposition: d.globals.transposition.length, regions: d.tracks[0]!.regions.map((r) => [r.start, r.length]) };
  });
  expect(after.markers).toEqual([[0, BAR * 6], [BAR * 6, BAR * 8]]);
  expect(after.tempo).toEqual([0]);
  expect(after.transposition).toBe(0);
  expect(after.regions.reduce((a, r) => a + r[1]!, 0)).toBe(BAR * 6);
  // Undo brings it all back.
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (window.__gbrTest.useProject.getState().doc as unknown as { globals: { arrangement: unknown[] } }).globals.arrangement.length)).toBe(2);
});

test('Metronome Settings opens Settings on the Metronome tab, Sound Library opens the sound packs', async () => {
  const { page } = ctx;
  await menu(page, 'record', 'record.metronomeSettings');
  await expect(page.locator('[data-tab="metronome"]')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await menu(page, 'window', 'window.soundLibrary');
  await expect(page.getByTestId('sound-packs')).toBeVisible();
});

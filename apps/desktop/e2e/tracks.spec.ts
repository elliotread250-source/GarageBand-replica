import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject, stubOpenDialog, stubSaveDialog } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const BAR_PX = 96; // default zoom: 24 px per beat, 4/4
const TRACK_H = 68;
const PPQ = 960;
const BAR = PPQ * 4;

const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const regions = async (page: Page, track = 0) => (await docOf(page)).tracks[track]!.regions;

/** Absolute page position of a point in the lanes, from bar (1-based fraction) and track index. */
async function lanePoint(page: Page, bar: number, track: number, yInTrack = 40): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('lanes').boundingBox())!;
  return { x: box.x + (bar - 1) * BAR_PX, y: box.y + track * TRACK_H + yInTrack };
}

async function createRegionAt(page: Page, bar: number, track = 0): Promise<void> {
  const p = await lanePoint(page, bar + 0.5, track);
  await page.keyboard.down('Control');
  await page.mouse.dblclick(p.x, p.y);
  await page.keyboard.up('Control');
}

async function menu(page: Page, name: string, command: string): Promise<void> {
  await page.click(`[data-menu="${name}"]`);
  await page.click(`[role="menu"] [data-command="${command}"]`);
}

test('the New Track dialog creates several instrument tracks with numbered names', async () => {
  const { page } = ctx;
  await openEmptyProject(page, { track: false });
  await expect(page.locator('[data-track]')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+n');
  await page.getByTestId('new-track-count').fill('3');
  await page.click('[data-kind="instrument"]');
  await page.getByTestId('new-track-create').click();
  await expect(page.locator('[data-track]')).toHaveCount(3);
  expect((await docOf(page)).tracks.map((tr) => tr.name)).toEqual(['Classic Electric Piano', 'Classic Electric Piano 2', 'Classic Electric Piano 3']);
  // Every track type is available, the Drummer included.
  await page.keyboard.press('Control+Alt+n');
  await expect(page.locator('[data-kind="drummer"]')).toBeEnabled();
  await page.keyboard.press('Escape');
  // Audio tracks are blue-typed and appear below the selection.
  await page.keyboard.press('Control+Alt+a');
  expect((await docOf(page)).tracks.map((tr) => tr.type)).toEqual(['instrument', 'instrument', 'instrument', 'audio']);
  expect((await docOf(page)).tracks[3]!.name).toBe('Audio');
});

test('regions: create, move with snap, copy, trim, loop, split, join, delete, undo and redo', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('Control+Alt+s');
  await createRegionAt(page, 2);
  let rs = await regions(page);
  expect(rs.map((r) => [r.kind, r.start, r.length])).toEqual([['midi', BAR, BAR]]);

  // Move by one bar (snapped).
  let p = await lanePoint(page, 2.5, 0);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + BAR_PX * 1.05, p.y, { steps: 6 });
  await page.mouse.up();
  rs = await regions(page);
  expect(rs[0]!.start).toBe(BAR * 2);

  // Alt-drag copies to the second instrument track.
  p = await lanePoint(page, 3.5, 0);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(p.x, p.y + TRACK_H, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect((await regions(page, 0)).length).toBe(1);
  expect((await regions(page, 1)).map((r) => r.start)).toEqual([BAR * 2]);

  // Trim the right edge back by half a bar (lower-right corner).
  p = await lanePoint(page, 4, 0, 60);
  await page.mouse.move(p.x - 2, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x - BAR_PX / 2, p.y, { steps: 6 });
  await page.mouse.up();
  expect((await regions(page, 0))[0]!.length).toBe(BAR / 2);

  // Loop by the upper-right corner to the end of bar 6.
  p = await lanePoint(page, 3.5, 0, 20);
  await page.mouse.move(p.x - 2, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x - 2 + BAR_PX * 3.5, p.y, { steps: 8 });
  await page.mouse.up();
  rs = await regions(page, 0);
  expect(rs[0]!.loopLength).toBe(BAR * 4);

  // Undo shows the action name and restores the previous state; redo puts it back.
  await page.click('[data-menu="edit"]');
  await expect(page.locator('[role="menu"] [data-command="edit.undo"]')).toContainText('Undo Loop Region');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  expect((await regions(page, 0))[0]!.loopLength).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  expect((await regions(page, 0))[0]!.loopLength).toBe(BAR * 4);

  // Split at the playhead (bar 4), then join back.
  await page.click('[data-testid="lanes"]', { position: { x: BAR_PX * 2.25, y: 40 } });
  await page.click('[data-testid="ruler"]', { position: { x: BAR_PX * 3 + 1, y: 26 } });
  await page.click('[data-testid="lanes"]', { position: { x: BAR_PX * 2.25, y: 40 } });
  await page.keyboard.press('Control+t');
  await expect.poll(async () => (await regions(page, 0)).length).toBe(2);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+j');
  await expect.poll(async () => (await regions(page, 0)).length).toBe(1);
  rs = await regions(page, 0);
  expect([rs[0]!.start, rs[0]!.length]).toEqual([BAR * 2, BAR * 4]);

  // Delete removes selected regions.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  expect(await regions(page, 0)).toEqual([]);
  expect(await regions(page, 1)).toEqual([]);
  await page.keyboard.press('Control+z');
  expect((await regions(page, 0)).length).toBe(1);
});

test('track headers: mute, solo, volume, pan, rename and reorder', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('Control+Alt+s');
  const first = page.locator('[data-track]').first();
  await first.getByTestId('mute').click();
  await expect(first.getByTestId('mute')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-track]').nth(1).getByTestId('solo').click();
  let doc = await docOf(page);
  expect([doc.tracks[0]!.mute, doc.tracks[1]!.solo]).toEqual([true, true]);
  // Alt+S clears solos, Alt+Shift+M unmutes all.
  await page.keyboard.press('Alt+s');
  await page.keyboard.press('Alt+Shift+m');
  doc = await docOf(page);
  expect([doc.tracks[0]!.mute, doc.tracks[1]!.solo]).toEqual([false, false]);

  const volume = first.getByTestId('volume');
  await volume.evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '0.4');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect((await docOf(page)).tracks[0]!.volumeDb).toBeCloseTo(-18.1, 1);
  const pan = first.getByTestId('pan');
  await pan.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  expect((await docOf(page)).tracks[0]!.pan).toBe(-5);

  await first.getByTestId('track-name').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Lead Line');
  await page.keyboard.press('Enter');
  expect((await docOf(page)).tracks[0]!.name).toBe('Lead Line');

  // Drag the first header below the second.
  const box = (await first.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + box.height * 1.6, { steps: 8 });
  await page.mouse.up();
  expect((await docOf(page)).tracks.map((tr) => tr.name)).toEqual(['Classic Electric Piano 2', 'Lead Line']);
});

test('LCD: type tempo, choose key and time signature, tap tempo, type a position', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.getByTestId('lcd-tempo').dblclick();
  await page.getByTestId('lcd-tempo-input').fill('96');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('lcd-tempo')).toHaveText('96');
  expect((await docOf(page)).tempo[0]!.bpm).toBe(96);
  await expect.poll(() => page.evaluate(() => window.__gbrTest.audio.transport('tempo'))).toBe(96);

  await page.getByTestId('lcd-key').click();
  await page.click('[role="menu"] >> text=A min');
  await expect(page.getByTestId('lcd-key')).toHaveText('Amin');

  await page.getByTestId('lcd-signature').click();
  await page.click('[role="menu"] >> text=6/8');
  await expect(page.getByTestId('lcd-signature')).toHaveText('6/8');

  for (let i = 0; i < 4; i++) {
    await page.getByTestId('lcd-tap').click();
    await page.waitForTimeout(500);
  }
  await expect.poll(async () => Number(await page.getByTestId('lcd-tempo').textContent())).toBeGreaterThan(100);
  expect(Number(await page.getByTestId('lcd-tempo').textContent())).toBeLessThan(140);

  await page.getByTestId('lcd-position').dblclick();
  await page.getByTestId('lcd-position-input').fill('5 2');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('lcd-position')).toHaveText('0005 . 2 . 1 . 001');
  // Undo walks back the musical changes, one step each.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('lcd-signature')).toHaveText('4/4');
});

test('ruler: drag in the cycle strip creates the cycle area and click moves the playhead', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  const ruler = (await page.getByTestId('ruler').boundingBox())!;
  await page.mouse.move(ruler.x + BAR_PX * 2 + 2, ruler.y + 5);
  await page.mouse.down();
  await page.mouse.move(ruler.x + BAR_PX * 4 + 2, ruler.y + 5, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-command="transport.cycle"]')).toHaveAttribute('aria-pressed', 'true');
  const cycle = await page.evaluate(() => {
    const s = window.__gbrTest.useTransport.getState();
    return [s.cycleStart, s.cycleEnd];
  });
  expect(cycle).toEqual([BAR * 2, BAR * 4]);
  // Bar 3 fits inside the ruler at the smallest window size the CI runner's screen allows.
  // The playhead goes exactly where you click (no snapping), here just after the start of bar 3.
  await page.mouse.click(ruler.x + BAR_PX * 2 + 1, ruler.y + 26);
  await expect(page.getByTestId('lcd-position')).toHaveText(/^0003 \. 1 \. 1 \. 0[0-9]{2}$/);
});

test('save, edit, revert, reopen from Recent, and close with an unsaved-changes prompt', async () => {
  const { page, app } = ctx;
  const dir = mkdtempSync(join(tmpdir(), 'gbr-save-'));
  await openEmptyProject(page);
  await createRegionAt(page, 1);
  await expect(page.getByTestId('window-title')).toHaveText('Untitled — Edited');

  await stubSaveDialog(app, join(dir, 'My Song.gbrp'));
  await page.keyboard.press('Control+s');
  const manifest = join(dir, 'My Song', 'My Song.gbrp');
  await expect.poll(() => existsSync(manifest)).toBe(true);
  await expect(page.getByTestId('window-title')).toHaveText('My Song — Tracks');
  expect(existsSync(join(dir, 'My Song', 'Audio Files'))).toBe(true);
  const saved = JSON.parse(readFileSync(manifest, 'utf8'));
  expect(saved.schemaVersion).toBe(1);
  expect(saved.tracks[0].regions).toHaveLength(1);

  // Edit; an autosave writes a rolling backup that File > Project Backups lists.
  await page.keyboard.press('Control+Alt+s');
  await expect(page.getByTestId('window-title')).toHaveText('My Song — Edited');
  await page.evaluate(() => (window as unknown as { __gbrAutosave: () => Promise<void> }).__gbrAutosave());
  await expect.poll(() => readdirSync(join(dir, 'My Song', 'Backups')).filter((f) => f.endsWith('.gbrp')).length).toBe(1);
  await page.click('[data-menu="file"]');
  await page.hover('[role="menu"] >> text=Project Backups');
  await expect(page.locator('[role="menu"]').nth(1).locator('[role="menuitem"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await menu(page, 'file', 'file.revert');
  await page.click('[data-answer="revert"]');
  await expect(page.locator('[data-track]')).toHaveCount(1);
  await expect(page.getByTestId('window-title')).toHaveText('My Song — Tracks');

  // Close, then reopen from the Recent list.
  await page.keyboard.press('Control+w');
  await expect(page.getByTestId('project-chooser')).toBeVisible();
  await page.click('[data-section="recent"]');
  await page.locator('[data-recent="My Song"]').dblclick();
  await expect(page.locator('[data-track]')).toHaveCount(1);
  expect((await regions(page, 0)).length).toBe(1);

  // Open the same file through File > Open as well.
  await stubOpenDialog(app, manifest);
  await page.keyboard.press('Control+o');
  await expect(page.getByTestId('window-title')).toHaveText('My Song — Tracks');

  // Unsaved changes: Ctrl+W asks; Cancel keeps the project open.
  await page.keyboard.press('Control+Alt+s');
  await page.keyboard.press('Control+w');
  await expect(page.getByTestId('ask-dialog')).toContainText('Do you want to save the changes you made to "My Song"?');
  await page.click('[data-answer="cancel"]');
  await expect(page.locator('[data-track]')).toHaveCount(2);
});

test('autosave writes a recovery copy that is offered after an unexpected exit', async () => {
  const { page, userData } = ctx;
  await openEmptyProject(page);
  await createRegionAt(page, 3);
  await page.evaluate(() => (window as unknown as { __gbrAutosave?: () => Promise<void> }).__gbrAutosave?.());
  await expect.poll(() => existsSync(join(userData, 'Recovery', 'session.json')), { timeout: 15000 }).toBe(true);
  // Simulate a crash: kill without closing normally.
  ctx.app.process().kill('SIGKILL');
  ctx = await launchApp(userData).catch(async () => launchApp(userData));
  await expect(ctx.page.getByTestId('ask-dialog')).toContainText('Recover');
  await ctx.page.click('[data-answer="recover"]');
  await expect(ctx.page.locator('[data-track]')).toHaveCount(1);
  expect((await regions(ctx.page, 0)).map((r) => r.start)).toEqual([BAR * 2]);
  await expect(ctx.page.getByTestId('window-title')).toHaveText('Untitled — Edited');
});

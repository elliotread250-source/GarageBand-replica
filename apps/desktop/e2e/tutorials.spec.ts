import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, stubSaveDialog } from './app';

let ctx: LaunchedApp;
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const PPQ = 960;
const ZOOM = 80;
const ROW = 12;

const coach = (page: Page) => page.getByTestId('coach');
const atStep = (page: Page, key: string) => expect(coach(page)).toHaveAttribute('data-step', key, { timeout: 15000 });

async function press(page: Page, keys: string): Promise<void> {
  for (const k of keys) await page.keyboard.press(k);
}

async function hold(page: Page, keys: string): Promise<void> {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(150);
  for (const k of keys) await page.keyboard.up(k);
}

/** Show Me for a step, unless the step already passed by itself (its window was open already). */
async function showMe(page: Page, step: string, next: string): Promise<void> {
  await atStep(page, step);
  if ((await coach(page).getAttribute('data-passed')) !== 'true') await page.getByTestId('coach-show').click({ timeout: 5000 }).catch(() => undefined);
  await atStep(page, next);
}

async function openTutorials(page: Page): Promise<void> {
  await page.click('[data-menu="help"]');
  await page.click('[role="menu"] [data-command="help.tutorials"]');
  await expect(page.getByTestId('tutorials-dialog')).toBeVisible();
}

const docOf = (page: Page) =>
  page.evaluate(() => window.__gbrTest.useProject.getState().doc as unknown as {
    tracks: { name: string; type: string; regions: { name: string; start: number; kind: string; notes?: { tick: number; pitch: number; length: number }[] }[] }[];
  });

test('Play the Piano: every step passes from what is actually played on the keys', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await page.click('[data-section="tutorials"]');
  await page.getByTestId('tutorial-piano').click();
  await atStep(page, 'welcome');
  const tracks = (await docOf(page)).tracks;
  expect(tracks.map((tr) => tr.type)).toEqual(['instrument']);
  await page.getByTestId('coach-next').click();

  await atStep(page, 'open');
  await expect(page.getByTestId('coach-ring')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('coach-passed')).toBeVisible();
  await atStep(page, 'middleC');
  // A wrong note does not pass a step that wants C.
  await page.keyboard.press('s');
  await expect(page.getByTestId('coach-heard')).toContainText('D3');
  await expect(coach(page)).toHaveAttribute('data-passed', 'false');
  await page.keyboard.press('a');
  await atStep(page, 'scale');
  await press(page, 'asdfghjk');
  await atStep(page, 'black');
  await page.keyboard.press('w');
  await atStep(page, 'chordC');
  // One note at a time is not a chord.
  await press(page, 'adg');
  await page.waitForTimeout(400);
  await expect(coach(page)).toHaveAttribute('data-step', 'chordC');
  await hold(page, 'adg');
  await atStep(page, 'chordsFG');
  await hold(page, 'fhk');
  await page.waitForTimeout(300);
  await expect(coach(page)).toHaveAttribute('data-step', 'chordsFG');
  await hold(page, 'gjl');
  await atStep(page, 'octave');
  await press(page, 'xz');
  await atStep(page, 'velocity');
  await press(page, 'vc');
  await atStep(page, 'tune');
  await press(page, 'aagghhgffddssa');
  await atStep(page, 'onscreen');
  await page.getByTestId('coach-show').click();
  await expect(page.getByTestId('piano')).toBeVisible();
  await page.locator('[data-testid="piano"] [data-note="60"]').click();
  await page.locator('[data-testid="piano"] [data-note="64"]').click();
  await atStep(page, 'midi');
  await page.getByTestId('coach-next').click();
  await atStep(page, 'finish');
  await page.getByTestId('coach-next').click();
  await expect(coach(page)).toHaveCount(0);

  await openTutorials(page);
  await expect(page.getByTestId('tutorial-piano').getByTestId('tutorial-done')).toBeVisible();
  await expect(page.getByTestId('tutorial-sounds').getByTestId('tutorial-done')).toHaveCount(0);
});

test('Record Your Playing and Edit Notes: record, listen, quantize, then fix notes in the Piano Roll', async () => {
  test.setTimeout(120_000);
  ctx = await launchApp();
  const { page } = ctx;
  await page.click('[data-section="tutorials"]');
  await page.getByTestId('tutorial-record').click();
  await atStep(page, 'welcome');
  await page.getByTestId('lcd-tempo').dblclick();
  await page.getByTestId('lcd-tempo-input').fill('240');
  await page.keyboard.press('Enter');
  await page.getByTestId('coach-next').click();
  await atStep(page, 'countIn');
  await page.evaluate(() => {
    const tr = window.__gbrTest.useTransport.getState() as unknown as { countInOn: boolean; toggleCountIn(): void };
    if (tr.countInOn) tr.toggleCountIn();
  });
  await page.click('[data-command="record.countIn"]');
  await atStep(page, 'start');
  await page.keyboard.press('Enter');
  await atStep(page, 'record');
  await page.keyboard.press('r');
  await page.waitForTimeout(1400);
  await hold(page, 'a');
  await page.waitForTimeout(150);
  await hold(page, 'd');
  await page.waitForTimeout(200);
  await page.keyboard.press('Space');
  await atStep(page, 'listen');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await atStep(page, 'undo');
  await page.getByTestId('coach-next').click();
  await atStep(page, 'quantize');
  await page.getByTestId('coach-show').click();
  await atStep(page, 'finish');
  await page.getByTestId('coach-next').click();
  await expect(coach(page)).toHaveCount(0);

  // Edit Notes: the recording has too few notes, so the tutorial writes a melody after it.
  await openTutorials(page);
  await page.getByTestId('tutorial-pianoRoll').click();
  await atStep(page, 'open');
  await expect(page.getByTestId('musical-typing')).toHaveCount(0);
  const melody = (await docOf(page)).tracks[0]!.regions.find((r) => r.name === 'Twinkle Twinkle')!;
  expect(melody.notes).toHaveLength(14);
  expect(melody.start).toBeGreaterThan(0);
  await page.keyboard.press('e');
  await atStep(page, 'select');
  const roll = page.getByTestId('piano-roll');
  const point = async (tick: number, pitch: number) => {
    const box = (await roll.boundingBox())!;
    const scroll = await roll.evaluate((el) => ({ x: el.scrollLeft, y: el.scrollTop }));
    return { x: box.x + ((melody.start + tick) * ZOOM) / PPQ - scroll.x, y: box.y + (127 - pitch) * ROW - scroll.y + ROW / 2 };
  };
  let p = await point(300, 60);
  await page.mouse.click(p.x, p.y);
  await atStep(page, 'pitch');
  await page.keyboard.press('ArrowUp');
  await atStep(page, 'length');
  p = await point(855, 61);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  const to = await point(1500, 61);
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await atStep(page, 'add');
  p = await point(2 * PPQ + 480, 72);
  await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up('Control');
  await atStep(page, 'delete');
  await page.mouse.click(p.x + 2, p.y);
  await page.keyboard.press('Delete');
  await atStep(page, 'quantize');
  await page.getByTestId('region-quantize').selectOption('1/16');
  await atStep(page, 'score');
  await page.getByTestId('tab-score').click();
  await atStep(page, 'finish');
  await page.getByTestId('coach-next').click();
  await expect(coach(page)).toHaveCount(0);

  await openTutorials(page);
  await expect(page.getByTestId('tutorial-record').getByTestId('tutorial-done')).toBeVisible();
  await expect(page.getByTestId('tutorial-pianoRoll').getByTestId('tutorial-done')).toBeVisible();
});

test('Compose, Drums and Loops, and Mix and Share run through with Show Me and real controls', async () => {
  test.setTimeout(180_000);
  ctx = await launchApp();
  const { page, app } = ctx;
  await page.click('[data-section="tutorials"]');
  await page.getByTestId('tutorial-compose').click();
  await atStep(page, 'open');
  await page.getByTestId('coach-show').click();
  await expect(page.getByTestId('compose-text')).toBeVisible();
  await atStep(page, 'describe');
  await page.getByTestId('compose-text').fill('a dreamy synthwave song, 1 minute');
  await page.getByTestId('compose-go').click();
  await atStep(page, 'listen');
  expect((await docOf(page)).tracks.length).toBeGreaterThanOrEqual(4);
  await page.keyboard.press('Space');
  await atStep(page, 'change');
  await page.keyboard.press('Space');
  await page.keyboard.press(']');
  await atStep(page, 'another');
  await page.getByTestId('coach-next').click();
  await atStep(page, 'finish');
  await page.getByTestId('coach-next').click();

  await openTutorials(page);
  await page.getByTestId('tutorial-beats').click();
  await atStep(page, 'drummer');
  const drummers = (await docOf(page)).tracks.filter((tr) => tr.type === 'drummer').length;
  await page.getByTestId('coach-show').click();
  await atStep(page, 'editor');
  expect((await docOf(page)).tracks.filter((tr) => tr.type === 'drummer').length).toBe(drummers + 1);
  await showMe(page, 'editor', 'style');
  await expect(page.getByTestId('drummer-editor')).toBeVisible();
  await page.locator('[data-testid="drummer-presets"] [role="option"][aria-selected="false"]').first().click();
  await atStep(page, 'listen');
  await page.keyboard.press('Space');
  await atStep(page, 'loops');
  await page.keyboard.press('Space');
  await page.keyboard.press('o');
  await atStep(page, 'addLoop');
  await page.getByTestId('coach-show').click();
  await atStep(page, 'finish');
  await page.getByTestId('coach-next').click();

  await openTutorials(page);
  await page.getByTestId('tutorial-mix').click();
  await atStep(page, 'welcome');
  await page.getByTestId('coach-next').click();
  await atStep(page, 'volume');
  await page.getByTestId('volume').first().focus();
  await page.keyboard.press('ArrowLeft');
  await atStep(page, 'pan');
  await page.getByTestId('pan').first().focus();
  await page.keyboard.press('ArrowRight');
  await atStep(page, 'muteSolo');
  await page.getByTestId('mute').first().click();
  await atStep(page, 'export');
  await page.getByTestId('coach-show').click();
  await atStep(page, 'save');
  const out = join(mkdtempSync(join(tmpdir(), 'gbr-tutorial-')), 'My Mix.mp3');
  await stubSaveDialog(app, out);
  await page.getByTestId('export-run').click();
  await atStep(page, 'finish');
  expect(statSync(out).size).toBeGreaterThan(1000);
  await page.getByTestId('coach-next').click();
  await expect(coach(page)).toHaveCount(0);

  await openTutorials(page);
  for (const id of ['compose', 'beats', 'mix']) await expect(page.getByTestId(`tutorial-${id}`).getByTestId('tutorial-done')).toBeVisible();
});

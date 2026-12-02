import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

type Doc = Omit<TestDoc, 'tracks'> & { tracks: (TestDoc['tracks'][number] & { drummer?: string; regions: (TestDoc['tracks'][number]['regions'][number] & { transpose?: number; fileId?: string; settings?: Record<string, unknown> })[] })[] };
const docOf = (page: Page): Promise<Doc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc as unknown as Doc);
const count = async (page: Page) => Number((await page.getByTestId('loops-count').textContent())!.replace(/\D/g, ''));

async function masterPeak(page: Page, ms = 1200): Promise<number> {
  return page.evaluate(async (duration) => {
    const { audio } = window.__gbrTest;
    const out = [0, 0, 0, 0];
    let max = 0;
    const end = performance.now() + duration;
    while (performance.now() < end) {
      audio.shared.readMeter(255, out);
      max = Math.max(max, out[0] ?? 0, out[1] ?? 0);
      await new Promise((r) => setTimeout(r, 10));
    }
    return max;
  }, ms);
}

async function openBrowser(page: Page): Promise<void> {
  await openEmptyProject(page);
  await page.keyboard.press('o');
  await expect(page.getByTestId('loop-browser')).toBeVisible();
}

test('browse, filter, search, preview and favourite loops', async () => {
  const { page } = ctx;
  await openBrowser(page);
  const total = await count(page);
  expect(total).toBeGreaterThanOrEqual(3000);

  // Keyword buttons narrow the list, and buttons that would find nothing turn off.
  await page.click('[data-testid="loops-buttons"] [data-keyword="Rock/Blues"]');
  await page.click('[data-testid="loops-buttons"] [data-keyword="Bass"]');
  const rockBass = await count(page);
  expect(rockBass).toBeGreaterThan(10);
  expect(rockBass).toBeLessThan(total);
  await expect(page.locator('[data-testid="loops-buttons"] [data-keyword="Hip Hop"]')).toBeDisabled();
  await page.getByTestId('loops-reset').click();
  expect(await count(page)).toBe(total);

  // Search and scale.
  await page.getByTestId('loops-search').fill('walking bass');
  expect(await count(page)).toBeGreaterThan(5);
  await expect(page.locator('[data-loop]').first()).toContainText('Walking Bass');
  await page.getByTestId('loops-scale').selectOption('minor');
  const minor = await count(page);
  expect(minor).toBeGreaterThan(0);

  // Preview plays while the song is stopped; clicking again stops it.
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await page.locator('[data-loop]').first().click();
  await expect(page.locator('[data-loop]').first()).toHaveAttribute('data-previewing', '');
  expect(await masterPeak(page)).toBeGreaterThan(0.01);
  await page.locator('[data-loop]').first().click();
  await page.waitForTimeout(1500);
  expect(await masterPeak(page, 400)).toBeLessThan(0.01);

  // Favourites.
  const first = (await page.locator('[data-loop]').first().getAttribute('data-loop'))!;
  await page.locator('[data-loop]').first().getByRole('button', { name: 'Favourite' }).click();
  await page.getByTestId('loops-reset').click();
  await page.getByTestId('loops-favorites-only').check();
  expect(await count(page)).toBe(1);
  await expect(page.locator('[data-loop]').first()).toHaveAttribute('data-loop', first);

  // Column view: a genre column lists only that genre.
  await page.getByTestId('loops-favorites-only').uncheck();
  await page.getByTestId('loops-view-columns').click();
  await page.click('[data-testid="loops-columns"] [data-column="genre"]');
  await page.click('[data-testid="loops-columns"] [data-keyword="Jazz"]');
  const jazz = await count(page);
  expect(jazz).toBeGreaterThan(100);
  expect(jazz).toBeLessThan(total);
});

test('add green, yellow and blue loops; sound packs; add a region to the loop library', async () => {
  const { page } = ctx;
  await openBrowser(page);
  // A green loop double-clicked lands on the selected instrument track at the playhead, in the project key.
  await page.getByTestId('loops-search').fill('walking bass');
  await page.locator('[data-kind="midi"]').first().dblclick();
  await expect.poll(async () => (await docOf(page)).tracks.flatMap((tr) => tr.regions).length).toBe(1);
  let doc = await docOf(page);
  const midi = doc.tracks[0]!.regions[0]!;
  expect(midi.kind).toBe('midi');
  expect(midi.start).toBe(0);
  expect((midi.notes ?? []).length).toBeGreaterThan(8);

  // A drummer loop dragged below the tracks makes a drummer track.
  await page.getByTestId('loops-search').fill('');
  await page.getByTestId('loops-reset').click();
  await page.click('[data-testid="loops-buttons"] [data-keyword="Kits"]');
  const lanes = page.getByTestId('lanes');
  await page.locator('[data-kind="drummer"]').first().dragTo(lanes, { targetPosition: { x: 4 * 96 + 10, y: 68 * 2 + 20 } });
  await expect.poll(async () => (await docOf(page)).tracks.map((tr) => tr.type)).toEqual(['instrument', 'drummer']);
  doc = await docOf(page);
  expect(doc.tracks[1]!.regions[0]).toMatchObject({ kind: 'drummer', start: 4 * 4 * 960 });

  // A blue loop renders to audio and lands on a new audio track.
  await page.getByTestId('loops-reset').click();
  await page.click('[data-testid="loops-buttons"] [data-keyword="Textures"]');
  await page.locator('[data-kind="audio"]').first().dblclick();
  await expect.poll(async () => (await docOf(page)).tracks.map((tr) => tr.type), { timeout: 60_000 }).toEqual(['instrument', 'drummer', 'audio']);
  doc = await docOf(page);
  expect(doc.tracks[2]!.regions[0]!.kind).toBe('audio');
  expect(doc.tracks[2]!.regions[0]!.fileId).toMatch(/\.wav$/);

  // Sound packs: removing a pack hides its loops until it is installed again.
  await page.getByTestId('loops-reset').click();
  const before = await count(page);
  await page.getByTestId('loops-packs').click();
  await page.locator('[data-pack="Jazz Pack"] [data-testid="pack-toggle"]').click();
  await expect(page.locator('[data-pack="Jazz Pack"] [data-testid="pack-state"]')).toHaveText('Not installed');
  await page.keyboard.press('Escape');
  await expect.poll(() => count(page)).toBeLessThan(before);
  await page.getByTestId('loops-packs').click();
  await page.locator('[data-pack="Jazz Pack"] [data-testid="pack-toggle"]').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => count(page)).toBe(before);

  // Add Region to Loop Library: the green region becomes one of My Loops.
  await page.evaluate((id) => window.__gbrTest.useSelection.getState().set([id]), midi.id);
  await page.click('[data-menu="edit"]');
  await page.click('[role="menu"] [data-command="edit.addToLoopLibrary"]');
  await page.getByTestId('add-loop-name').fill('My Groove');
  await page.getByTestId('add-loop-save').click();
  await page.getByTestId('loops-search').fill('my groove');
  await expect.poll(() => count(page)).toBe(1);
  await expect(page.locator('[data-loop]').first()).toHaveAttribute('data-loop', 'My Groove');
});

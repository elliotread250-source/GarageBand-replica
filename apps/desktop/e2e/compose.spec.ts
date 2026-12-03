import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

/** Highest master peak seen while the song plays. */
const masterPeak = (page: Page, ms: number) =>
  page.evaluate(async (duration) => {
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

interface DocSummary {
  name: string;
  bpm: number;
  key: { root: number; mode: string };
  tracks: { name: string; type: string; regions: number; notes: number; patch: string }[];
  markers: string[];
  showArrangement: boolean;
}
const summary = (page: Page) =>
  page.evaluate(() => {
    const doc = window.__gbrTest.useProject.getState().doc as unknown as {
      meta: { name: string };
      tempo: { bpm: number }[];
      key: { root: number; mode: string };
      tracks: { name: string; type: string; patch: { patchId: string }; regions: { kind: string; notes?: unknown[] }[] }[];
      globals: { arrangement: { name: string }[]; showArrangement: boolean };
    };
    return {
      name: doc.meta.name,
      bpm: doc.tempo[0]!.bpm,
      key: doc.key,
      tracks: doc.tracks.map((t) => ({ name: t.name, type: t.type, regions: t.regions.length, notes: t.regions.reduce((n, r) => n + (r.notes?.length ?? 0), 0), patch: t.patch.patchId })),
      markers: doc.globals.arrangement.map((m) => m.name),
      showArrangement: doc.globals.showArrangement,
    } satisfies DocSummary;
  });

test('a described song is composed into a project with a band, sections and a drummer, and plays', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await page.click('[data-section="compose"]');
  await page.getByTestId('compose-text').fill('a sad piano ballad in A minor at 70 bpm with strings');
  const understood = page.getByTestId('compose-understood');
  await expect(understood).toContainText('70 BPM');
  await expect(understood).toContainText('A minor');
  await expect(page.getByTestId('compose-band')).toContainText('Chorus');
  await page.getByTestId('compose-go').click();
  await page.waitForSelector('[data-testid="tracks-area"]');

  const song = await summary(page);
  expect(song.bpm).toBe(70);
  expect(song.key).toEqual({ root: 9, mode: 'minor' });
  expect(song.showArrangement).toBe(true);
  expect(song.markers).toEqual(expect.arrayContaining(['Intro', 'Verse', 'Chorus']));
  expect(song.tracks[0]!.type).toBe('drummer');
  expect(song.tracks.filter((t) => t.type === 'instrument').length).toBeGreaterThanOrEqual(4);
  expect(song.tracks.some((t) => t.patch === 'orchestral/string-ensemble')).toBe(true);
  expect(song.tracks.some((t) => t.patch.startsWith('piano/'))).toBe(true);
  for (const t of song.tracks.filter((x) => x.type === 'instrument')) expect(t.notes, t.name).toBeGreaterThan(10);
  // Arrangement markers are on screen.
  await expect(page.getByTestId('global-arrangement')).toBeVisible();

  // It plays: the band is heard (from the first chorus, where everyone plays).
  await page.evaluate(() => {
    const doc = window.__gbrTest.useProject.getState().doc as unknown as { globals: { arrangement: { name: string; start: number }[] } };
    const chorus = doc.globals.arrangement.find((m) => m.name === 'Chorus')!;
    (window.__gbrTest.audio as unknown as { locate(tick: number): void }).locate(chorus.start);
  });
  await page.keyboard.press('Space');
  expect(await masterPeak(page, 2500)).toBeGreaterThan(0.02);
  await page.keyboard.press('Space');
});

test('Try Another writes a different song, and a song can be added to an open project', async () => {
  ctx = await launchApp();
  const { page } = ctx;
  await openEmptyProject(page);
  await page.click('[data-menu="file"]');
  await page.click('[role="menu"] [data-command="file.compose"]');
  await expect(page.getByTestId('compose-dialog')).toBeVisible();
  await page.getByTestId('compose-text').fill('upbeat house track, 1 minute');
  await page.getByTestId('compose-go').click();
  // The open project was changed (a track added), so it offers to save it first.
  await page.getByRole('button', { name: "Don't Save" }).click();
  await expect(page.getByTestId('compose-dialog')).toHaveCount(0);
  const first = await summary(page);
  expect(first.tracks.length).toBeGreaterThanOrEqual(4);
  expect(first.bpm).toBeGreaterThanOrEqual(118);

  // Try Another: same words, a different song (a new unsaved project, nothing to save first).
  await page.keyboard.press('Control+Shift+N');
  await expect(page.getByTestId('compose-dialog')).toBeVisible();
  await expect(page.getByTestId('compose-text')).toHaveValue('upbeat house track, 1 minute');
  const notesOf = () => page.evaluate(() => JSON.stringify((window.__gbrTest.useProject.getState().doc as unknown as { tracks: { regions: { notes?: { pitch: number }[] }[] }[] }).tracks.map((t) => t.regions.map((r) => r.notes?.map((n) => n.pitch)))));
  const before = await notesOf();
  await page.getByTestId('compose-another').click();
  await expect(page.getByTestId('compose-dialog')).toHaveCount(0);
  expect(await notesOf()).not.toBe(before);

  // Add a second song after the first, in the project's tempo.
  const tempo = (await summary(page)).bpm;
  const count = (await summary(page)).tracks.length;
  await page.keyboard.press('Control+Shift+N');
  await page.getByTestId('compose-text').fill('chill lofi with a melody C E G A G E');
  await page.getByTestId('compose-add').check();
  await page.getByTestId('compose-go').click();
  const after = await summary(page);
  expect(after.bpm).toBe(tempo);
  expect(after.tracks.length).toBeGreaterThan(count);
  expect(after.markers.filter((m) => m === 'Intro').length).toBe(2);
  // One undo takes the whole added song away.
  await page.keyboard.press('Control+Z');
  expect((await summary(page)).tracks.length).toBe(count);
});

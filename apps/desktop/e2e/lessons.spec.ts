import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
  await ctx.page.waitForSelector('[data-testid="project-chooser"]');
  await ctx.page.click('[data-section="learn"]');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

async function openLesson(page: Page, tab: 'piano' | 'guitar', id: string): Promise<void> {
  await page.click(`[data-lesson-tab="${tab}"]`);
  await page.click(`[data-open="${id}"]`);
  await expect(page.getByTestId('lesson-view')).toHaveAttribute('data-lesson', id);
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
}

const lessonState = (page: Page) =>
  page.evaluate(() => {
    const s = window.__gbrTest.useLesson.getState();
    return { mode: s.mode, chapter: s.chapter, step: s.step, view: s.view, speed: s.speed, scoring: s.scoring, notes: s.notes.length };
  });

test('lists the piano and guitar lessons and opens one as a lesson project', async () => {
  const { page } = ctx;
  await page.click('[data-lesson-tab="piano"]');
  await expect(page.locator('[data-lesson^="piano-"]')).toHaveCount(15);
  await page.click('[data-lesson-tab="guitar"]');
  await expect(page.locator('[data-lesson^="guitar-"]')).toHaveCount(12);
  await openLesson(page, 'piano', 'piano-intro');
  // The lesson is an ordinary project: teacher, band and your track.
  const names = await page.evaluate(() => window.__gbrTest.useProject.getState().doc.tracks.map((t) => t.name));
  expect(names[0]).toBe('Teacher');
  expect(names).toContain('Me');
  expect(names).toContain('Drums');
  await expect(page.getByTestId('lesson-step-title')).toHaveText('Sit at the right height');
});

test('steps loop their bars, play lights the keys and speed slows the song', async () => {
  const { page } = ctx;
  await openLesson(page, 'piano', 'piano-intro');
  await page.click('[data-step="1:2"]');
  await expect(page.getByTestId('lesson-step-title')).toHaveText('Up and down');
  const cycle = await page.evaluate(() => {
    const t = window.__gbrTest.useTransport.getState();
    return [t.cycle, t.cycleStart, t.cycleEnd];
  });
  expect(cycle).toEqual([true, 0, 960 * 16]);
  // The C position picture shows fingers on the keys.
  await page.click('[data-step="1:1"]');
  await expect(page.locator('[data-testid="lesson-demo-keys"] [data-lit]')).toHaveCount(5);

  await page.getByTestId('lesson-speed').fill('70');
  await expect.poll(async () => (await lessonState(page)).speed).toBe(0.7);
  expect(await page.evaluate(() => window.__gbrTest.useProject.getState().doc.tempo[0]!.bpm)).toBeCloseTo(76 * 0.7);

  await page.getByTestId('lesson-playpause').click();
  await expect.poll(() => page.evaluate(() => window.__gbrTest.useTransport.getState().playing)).toBe(true);
  await expect.poll(() => page.locator('[data-testid="lesson-keyboard"] [data-lit]').count(), { timeout: 5000 }).toBeGreaterThan(0);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.__gbrTest.useTransport.getState().playing)).toBe(false);

  // Notation views.
  for (const v of ['rightHand', 'leftHand', 'chords', 'easy', 'bothHands']) {
    await page.getByTestId('lesson-view-select').selectOption(v);
    await expect(page.locator(v === 'chords' ? '[data-testid="lesson-chords"]' : v === 'easy' ? '[data-testid="lesson-easy"]' : `[data-testid="lesson-notation"][data-view="${v}"]`)).toBeVisible();
  }
});

test('How Did I Play scores notes played in time and keeps a history', async () => {
  const { page } = ctx;
  await openLesson(page, 'piano', 'piano-intro');
  await page.getByTestId('lesson-play').click();
  // No count-in, so the notes can be played from the first beat.
  await page.evaluate(() => {
    const t = window.__gbrTest.useTransport.getState() as { countInOn: boolean; toggleCountIn(): void };
    if (t.countInOn) t.toggleCountIn();
  });
  await page.getByTestId('lesson-record').click();
  // Play the first two bars' notes on time, like a pianist reading along.
  await page.evaluate(async () => {
    const { useLesson, useTransport, audio, liveNoteOn, liveNoteOff } = window.__gbrTest;
    const notes = useLesson.getState().notes.filter((n) => n.tick < 960 * 8).sort((a, b) => a.tick - b.tick);
    const start = performance.now();
    while (!useTransport.getState().playing && performance.now() - start < 5000) await new Promise((r) => setTimeout(r, 5));
    for (const n of notes) {
      while (audio.transport('positionTicks') < n.tick - 10) await new Promise((r) => setTimeout(r, 2));
      liveNoteOn(n.pitch, 0.8);
      setTimeout(() => liveNoteOff(n.pitch), 150);
    }
    // One wrong note.
    liveNoteOn(30, 0.8);
    liveNoteOff(30);
  });
  await expect(page.getByTestId('lesson-percent')).toBeVisible();
  const live = (await lessonState(page)).scoring!;
  // On a busy machine a note can land a little late: it still counts, as a timing error.
  expect(live.counts.correct + live.counts.timing).toBeGreaterThanOrEqual(4);
  // The deliberate wrong note; a busy machine can make another note late enough to count as wrong too.
  expect(live.counts.wrong).toBeGreaterThanOrEqual(1);
  // Stop: the remaining notes count as missed, the score goes into History and Review is offered.
  await page.getByTestId('lesson-playpause').click();
  await expect.poll(async () => (await lessonState(page)).scoring?.done).toBe(true);
  const done = (await lessonState(page)).scoring!;
  expect(done.counts.missed).toBeGreaterThan(0);
  expect(done.percent).toBeGreaterThan(0);
  expect(done.percent).toBeLessThan(100);
  await expect(page.getByTestId('lesson-progress').locator('[data-bar-score]').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__gbrTest.useUi.getState().settings?.lessons.history['piano-intro']?.length ?? 0)).toBe(1);
  await page.getByTestId('lesson-history').click();
  await expect(page.locator('[data-testid="lesson-history-panel"] [data-history-point]')).toHaveCount(1);
  await page.getByTestId('lesson-review').click();
  const review = await page.evaluate(() => {
    const t = window.__gbrTest.useTransport.getState() as { cycle: boolean; cycleStart: number };
    return { cycle: t.cycle, start: t.cycleStart, speed: window.__gbrTest.useLesson.getState().speed };
  });
  expect(review.cycle).toBe(true);
  expect(review.start).toBeGreaterThanOrEqual(960 * 4 * 2);
  expect(review.speed).toBe(0.75);
});

test('guitar lessons show chord grids, tab and a fretboard that can be flipped', async () => {
  const { page } = ctx;
  await openLesson(page, 'guitar', 'guitar-open-chords');
  await page.click('[data-step="0:0"]');
  await expect(page.locator('[data-testid="lesson-instructor"] [data-chord="G"]')).toBeVisible();
  await page.getByTestId('lesson-view-select').selectOption('grids');
  await expect(page.locator('[data-testid="lesson-grids"] [data-chord]')).toHaveCount(3);
  await page.getByTestId('lesson-view-select').selectOption('tab');
  await expect(page.locator('[data-testid="lesson-tab"] [data-tab]').first()).toBeVisible();
  await page.getByTestId('lesson-view-select').selectOption('tabStandard');
  await expect(page.getByTestId('lesson-tab')).toBeVisible();
  await expect(page.getByTestId('lesson-notation')).toBeVisible();
  // Playing lights the frets.
  await page.click('[data-step="1:0"]');
  await page.getByTestId('lesson-playpause').click();
  await expect.poll(() => page.locator('[data-testid="lesson-fretboard"] [data-dot]').count(), { timeout: 5000 }).toBeGreaterThan(0);
  await page.getByTestId('lesson-playpause').click();
  await page.getByTestId('lesson-setup').click();
  await page.getByTestId('lesson-left-handed').check();
  await expect(page.getByTestId('lesson-fretboard')).toHaveAttribute('data-left-handed', '');
  await page.getByTestId('lesson-player-view').check();
  await expect(page.getByTestId('lesson-fretboard')).toHaveAttribute('data-player-view', '');
  // The mixer mutes the band.
  await page.getByTestId('lesson-mixer').click();
  await page.click('[data-mute="band"]');
  const muted = await page.evaluate(() => window.__gbrTest.useProject.getState().doc.tracks.filter((t) => ['Bass', 'Drums'].includes(t.name)).map((t) => t.mute));
  expect(muted).toEqual([true, true]);
  // Open as a normal project.
  await page.getByTestId('lesson-open-project').click();
  await expect(page.getByTestId('tracks-area')).toBeVisible();
});

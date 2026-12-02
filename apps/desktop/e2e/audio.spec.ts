import { expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;

test.beforeEach(async () => {
  ctx = await launchApp();
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});

test.afterEach(async () => {
  await ctx.app.close();
});

const transport = (page: LaunchedApp['page'], field: string) => page.evaluate((f) => window.__gbrTest.audio.transport(f), field);
/** Highest master peak seen while polling the engine's shared meter for a short time. */
const masterPeak = (page: LaunchedApp['page'], ms = 400) =>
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

test('the audio engine runs at 44.1 kHz inside the worklet', async () => {
  const { page } = ctx;
  const a = await transport(page, 'engineSamples');
  await page.waitForTimeout(300);
  const b = await transport(page, 'engineSamples');
  expect(b).toBeGreaterThan(a + 4000);
  const latency = await page.evaluate(() => window.__gbrTest.audio.getLatency());
  expect(latency.sampleRate).toBe(44100);
  expect(latency.baseMs).toBeGreaterThan(0);
});

test('Musical Typing plays the synth and lights the keys', async () => {
  const { page } = ctx;
  expect(await masterPeak(page, 200)).toBe(0);
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('musical-typing')).toBeVisible();
  await expect(page.getByTestId('typing-velocity')).toHaveText('98');
  await expect(page.getByTestId('typing-octave')).toHaveText('C3');

  await page.keyboard.down('a');
  await page.keyboard.down('d');
  await page.keyboard.down('g');
  await expect(page.locator('[data-key="KeyA"]')).toHaveClass(/keyDown/);
  const peak = await masterPeak(page);
  expect(peak).toBeGreaterThan(0.02);
  // The meter reads before the device-stage safety limiter: a triad may touch full scale, never far past it.
  expect(peak).toBeLessThan(1.5);
  const held = await page.evaluate(() => Object.keys(window.__gbrTest.useLiveNotes.getState().held).map(Number).sort());
  expect(held).toEqual([60, 64, 67]);
  await expect(page.getByTestId('midi-dot')).toHaveAttribute('data-active', /true|false/);
  await page.keyboard.up('a');
  await page.keyboard.up('d');
  await page.keyboard.up('g');
  await page.waitForTimeout(1500);
  expect(await masterPeak(page, 200)).toBeLessThan(0.01);

  // While Musical Typing has focus, A plays a note instead of toggling automation, and Y does not hide the Library.
  await page.keyboard.press('y');
  await expect(page.getByTestId('pane-library')).toBeVisible();

  // Octave and velocity keys.
  await page.keyboard.press('x');
  await expect(page.getByTestId('typing-octave')).toHaveText('C4');
  await page.keyboard.press('c');
  await expect(page.getByTestId('typing-velocity')).toHaveText('93');
  await page.keyboard.press('5');
  await expect(page.getByTestId('typing-mod')).toHaveText('50');

  // Clicking outside hands single-letter shortcuts back to the app.
  await page.click('[data-testid="tracks-area"]', { position: { x: 600, y: 200 } });
  await page.keyboard.press('y');
  await expect(page.getByTestId('pane-library')).toHaveCount(0);
});

test('the on-screen keyboard plays with the mouse', async () => {
  const { page } = ctx;
  await page.keyboard.press('Control+Shift+k');
  const piano = page.getByTestId('piano').last();
  await expect(piano).toBeVisible();
  const key = piano.locator('[data-note="60"]');
  const box = (await key.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
  await page.mouse.down();
  await expect(key).toHaveClass(/held/);
  expect(await masterPeak(page)).toBeGreaterThan(0.02);
  await page.mouse.up();
  await expect(key).not.toHaveClass(/held/);
  // The corner button flips back to Musical Typing.
  await page.getByTestId('typing-switch').click();
  await expect(page.getByTestId('typing-velocity')).toBeVisible();
});

test('transport plays, moves by bar, cycles and stops', async () => {
  const { page } = ctx;
  await expect(page.getByTestId('lcd-position')).toHaveText('0001 . 1 . 1 . 001');
  await page.keyboard.press('Space');
  await expect(page.locator('[data-command="transport.play"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => transport(page, 'playing')).toBe(1);
  await expect.poll(() => transport(page, 'positionTicks')).toBeGreaterThan(960);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-command="transport.play"]')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => transport(page, 'playing')).toBe(0);
  const stoppedAt = await transport(page, 'positionTicks');
  await page.waitForTimeout(200);
  expect(await transport(page, 'positionTicks')).toBe(stoppedAt);

  // Forward and back by bar, then Enter returns to the beginning.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('lcd-position')).toHaveText('0001 . 1 . 1 . 001');
  await page.keyboard.press('.');
  await page.keyboard.press('.');
  await expect(page.getByTestId('lcd-position')).toHaveText('0003 . 1 . 1 . 001');
  await page.keyboard.press(',');
  await expect(page.getByTestId('lcd-position')).toHaveText('0002 . 1 . 1 . 001');

  // Cycle lights yellow and playback wraps inside the 4-bar cycle area.
  await page.keyboard.press('c');
  await expect(page.locator('[data-command="transport.cycle"]')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__gbrTest.audio.setTempo(480));
  await page.keyboard.press('Space');
  await expect.poll(() => transport(page, 'cyclePass'), { timeout: 8000 }).toBeGreaterThanOrEqual(1);
  expect(await transport(page, 'positionTicks')).toBeLessThan(3840 * 4);
  await page.click('[data-command="transport.stop"]');
  await expect.poll(() => transport(page, 'playing')).toBe(0);
  // Stop while stopped returns to the cycle start.
  await page.click('[data-command="transport.stop"]');
  await expect(page.getByTestId('lcd-position')).toHaveText('0001 . 1 . 1 . 001');
});

test('metronome and count-in buttons light purple and the click stays out of the master meter', async () => {
  const { page } = ctx;
  await page.keyboard.press('k');
  await expect(page.locator('[data-command="record.metronome"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+k');
  await expect(page.locator('[data-command="record.countIn"]')).toHaveAttribute('aria-pressed', 'true');
  // The click joins the output after the master meter, so the mix itself stays silent while it ticks.
  await page.keyboard.press('Space');
  await expect.poll(() => transport(page, 'playing')).toBe(1);
  expect(await masterPeak(page, 700)).toBe(0);
  await page.keyboard.press('Space');
  await page.keyboard.press('k');
  await expect(page.locator('[data-command="record.metronome"]')).toHaveAttribute('aria-pressed', 'false');
});

test('master volume slider sets the output gain and Settings shows latency and MIDI status', async () => {
  const { page } = ctx;
  const slider = page.getByTestId('master-volume');
  // Range inputs are driven through their input event: Playwright's fill() is unreliable for them on Windows.
  await slider.evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '0.4');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(slider).toHaveAttribute('aria-valuetext', /-18\.\d dB/);
  await slider.dispatchEvent('dblclick');
  await expect(slider).toHaveAttribute('aria-valuetext', '0.0 dB');

  await page.keyboard.press('Control+Comma');
  await page.click('[data-tab="audio"]');
  await expect(page.getByTestId('setting-latency')).toContainText('ms');
  await expect(page.getByTestId('setting-midi-status')).toContainText(/MIDI/);
});

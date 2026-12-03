import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject } from './app';

let ctx: LaunchedApp;
test.beforeEach(async () => {
  ctx = await launchApp();
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);
const track0 = async (page: Page) => (await docOf(page)).tracks[0]!;
const gmState = (page: Page) => page.evaluate(() => window.__gbrTest.useSoundLibrary.getState().gm);
const fontPresent = existsSync(join(import.meta.dirname, '..', 'resources', 'content', 'soundfonts', 'FluidR3_GM.sf2'));

async function masterPeak(page: Page, ms = 500): Promise<number> {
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

test('new instrument tracks load Classic Electric Piano (the electric piano engine) and the General MIDI library', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  const tr = await track0(page);
  expect(tr.name).toBe('Classic Electric Piano');
  expect(tr.patch.patchId).toBe('electric-piano/classic-electric-piano');
  expect(tr.patch.instrument?.typeId).toBe('epiano');
  await expect(page.getByTestId('library-patch-name')).toHaveText('Classic Electric Piano');
  await page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
  await page.keyboard.press('Control+k');
  await page.keyboard.down('a');
  expect(await masterPeak(page)).toBeGreaterThan(0.02);
  await page.keyboard.up('a');
  // A sampled patch loads the General MIDI library; either the sample or its synth stand-in sounds.
  await page.click('[data-category="Piano"]');
  await page.click('[data-patch="Concert Grand"]');
  await expect.poll(() => gmState(page), { timeout: 20000 }).toBe(fontPresent ? 'ready' : 'missing');
  // Clicking the Library handed the keys back to the app; clicking Musical Typing takes them again.
  await page.getByTestId('musical-typing').click({ position: { x: 200, y: 12 } });
  await page.keyboard.down('a');
  expect(await masterPeak(page)).toBeGreaterThan(0.02);
  await page.keyboard.up('a');
});

test('audio tracks: Natural Vocal and Clean Combo defaults, the audio Library, guitar gate and Smart Controls', async () => {
  const { page } = ctx;
  await openEmptyProject(page, { track: false });
  // A microphone track starts with Natural Vocal; a guitar track with Clean Combo and the input gate on.
  await page.keyboard.press('Control+Alt+n');
  await page.click('[data-kind="mic"]');
  await page.click('[data-testid="new-track-create"]');
  await page.keyboard.press('Control+Alt+n');
  await page.click('[data-kind="guitar"]');
  await page.click('[data-testid="new-track-create"]');
  const doc = async () => (await docOf(page)) as unknown as { tracks: { patch: { patchId: string; name: string; effects: { typeId: string }[] }; recording?: { gate: boolean; gateDb: number } }[] };
  await expect.poll(async () => (await doc()).tracks.map((tr) => tr.patch.name)).toEqual(['Natural Vocal', 'Clean Combo']);
  expect((await doc()).tracks[1]!.recording).toMatchObject({ gate: true, gateDb: -60 });
  expect((await doc()).tracks[0]!.patch.effects.map((e) => e.typeId)).toEqual(['channel-eq', 'compressor', 'de-esser']);
  // The Library shows the audio categories for the selected audio track.
  if (!(await page.getByTestId('pane-library').isVisible())) await page.keyboard.press('y');
  await expect(page.getByTestId('library-categories')).toContainText('Electric Guitar and Bass');
  await page.click('[data-category="Electric Guitar and Bass"]');
  await page.click('[data-folder="Distorted Guitar"]');
  await page.click('[data-patch="Arena Lead"]');
  await expect.poll(async () => (await doc()).tracks[1]!.patch.effects.map((e) => e.typeId)).toEqual(['pedalboard', 'amp-designer']);
  // Smart Controls: amp knobs and a pedal stomp switch; the header opens the Amp Designer and Pedalboard.
  await page.keyboard.press('b');
  await expect(page.getByTestId('smart-open-amp-designer')).toBeVisible();
  await expect(page.getByTestId('smart-open-pedalboard')).toBeVisible();
  await expect(page.getByTestId('pane-smart-controls')).toContainText('Gain');
  await expect(page.getByTestId('pane-smart-controls')).toContainText('Blue Echo');
  // Window > Show Pedalboard opens the track's Pedalboard.
  await page.click('[data-menu="window"]');
  await page.click('[role="menu"] [data-command="window.pedalboard"]');
  await expect(page.getByTestId('pedalboard-editor')).toBeVisible();
  await expect(page.getByTestId('pedal-0')).toHaveAttribute('data-pedal', 'Blue Echo');
  // Search finds voice patches.
  await page.getByTestId('library-search').fill('telephone');
  await expect(page.getByTestId('library-patches')).toContainText('Telephone Vocal');
});

test('browse, search and step through patches; the track takes the patch name', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.click('[data-category="Piano"]');
  await page.click('[data-patch="Concert Grand"]');
  let tr = await track0(page);
  expect([tr.patch.patchId, tr.name]).toEqual(['piano/concert-grand', 'Concert Grand']);
  await expect(page.getByTestId('library-patch-name')).toHaveText('Concert Grand');

  // Sub-categories drill down.
  await page.click('[data-category="Synthesizer"]');
  await page.click('[data-folder="Pad"]');
  await page.click('[data-patch="Dark Pad"]');
  tr = await track0(page);
  expect([tr.patch.instrument?.typeId, tr.name]).toEqual(['analog', 'Dark Pad']);

  // ] and [ step through the current list.
  await page.click('[data-testid="lanes"]', { position: { x: 300, y: 300 } });
  await page.keyboard.press(']');
  await expect.poll(async () => (await track0(page)).name).not.toBe('Dark Pad');
  await page.keyboard.press('[');
  await expect.poll(async () => (await track0(page)).name).toBe('Dark Pad');

  // Search across every category.
  await page.getByTestId('library-search').fill('harp');
  await expect(page.locator('[data-patch="Harp"]')).toBeVisible();
  await page.click('[data-patch="Harp"]');
  expect((await track0(page)).patch.patchId).toBe('orchestral/harp');

  // The General MIDI bank is under Legacy.
  await page.getByTestId('library-search').fill('');
  await page.click('[data-category="Legacy"]');
  await page.click('[data-folder="General MIDI"]');
  await expect(page.getByTestId('library-patches').locator('[data-patch]')).toHaveCount(128);
  // A renamed track keeps its own name when the patch changes.
  await page.locator('[data-track]').first().getByTestId('track-name').dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('My Part');
  await page.keyboard.press('Enter');
  await page.click('[data-patch="001 Acoustic Grand Piano"]');
  expect((await track0(page)).name).toBe('My Part');
});

test('Smart Controls drive parameters and sends; one undo step per gesture; revert', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('b');
  await expect(page.getByTestId('smart-face')).toHaveAttribute('data-skin', 'cream');
  await expect(page.getByTestId('smart-plate')).toHaveText('Electric Piano');
  const before = await track0(page);
  const treble = before.patch.instrument!.state.eqHigh ?? 0;
  await page.getByTestId('smart-knob-treble').focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
  expect((await track0(page)).patch.instrument!.state.eqHigh).toBeLessThan(treble - 3);
  await page.getByTestId('smart-knob-reverb').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  expect((await track0(page)).reverbSend).toBeGreaterThan(before.reverbSend + 0.05);
  // Undo once reverts the whole Reverb gesture.
  await page.keyboard.press('Control+z');
  expect((await track0(page)).reverbSend).toBeCloseTo(before.reverbSend, 2);
  await page.getByTestId('library-revert').click();
  expect((await track0(page)).patch.instrument!.state.eqHigh ?? 0).toBeCloseTo(treble, 3);
});

test('plug-in slots: add, edit, bypass, reorder and remove effects', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('b');
  await page.getByTestId('add-plugin').click();
  await page.click('[role="menu"] >> text=Delay');
  await page.click('[role="menu"] >> text=Echo');
  await page.getByTestId('add-plugin').click();
  await page.click('[role="menu"] >> text=Reverb');
  await page.click('[role="menu"] >> text=Room Reverb');
  expect((await track0(page)).patch.effects.map((e) => e.typeId)).toEqual(['echo', 'reverb']);
  await page.getByTestId('slot-0').click();
  await expect(page.getByTestId('plugin-editor')).toBeVisible();
  await page.getByTestId('plugin-editor').locator('[data-param="mix"]').evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '0.6');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect((await track0(page)).patch.effects[0]!.state.mix).toBeCloseTo(0.6, 2);
  await page.locator('[data-slot="0"] button[aria-pressed]').click();
  expect((await track0(page)).patch.effects[0]!.bypass).toBe(true);
  await page.locator('[data-slot="0"] button[aria-label="Move Down"]').click();
  expect((await track0(page)).patch.effects.map((e) => e.typeId)).toEqual(['reverb', 'echo']);
  await page.locator('[data-slot="1"] button[aria-label="No Plug-in"]').click();
  expect((await track0(page)).patch.effects.map((e) => e.typeId)).toEqual(['reverb']);
});

test('save a user patch, find it in User Patches, Compare against the saved sound', async () => {
  const { page, userData } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('b');
  await page.getByTestId('smart-knob-treble').focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowDown');
  await page.getByTestId('smart-compare').click();
  await expect(page.getByTestId('smart-compare')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('smart-compare').click();
  await page.getByTestId('library-save').click();
  await page.getByTestId('prompt-dialog').locator('input').fill('Dark Keys');
  await page.click('[data-answer="ok"]');
  await expect.poll(() => (existsSync(join(userData, 'Patches')) ? readdirSync(join(userData, 'Patches')) : [])).toEqual(['dark-keys.json']);
  await expect.poll(async () => (await track0(page)).patch.patchId).toBe('user/dark-keys');
  await page.click('[data-category="User Patches"]');
  await expect(page.locator('[data-patch="Dark Keys"]')).toHaveAttribute('aria-selected', 'true');
});

test('the Amp Collection template creates 14 monitored guitar and bass tracks, each with its own amp', async () => {
  const { page } = ctx;
  await page.click('[data-template="amp"]');
  await page.click('[data-testid="chooser-choose"]');
  await expect(page.locator('[data-track]')).toHaveCount(14);
  const doc = (await docOf(page)) as unknown as { tracks: { type: string; name: string; monitor: boolean; patch: { effects: { typeId: string; state: Record<string, number> }[] } }[] };
  expect(doc.tracks.every((tr) => tr.type === 'audio' && tr.monitor)).toBe(true);
  expect(doc.tracks.map((tr) => tr.name).slice(0, 3)).toEqual(['Clean Combo', 'Jazz Club Clean', 'Surf Reverb Clean']);
  const amps = doc.tracks.map((tr) => tr.patch.effects.find((e) => e.typeId === 'amp-designer')?.state.amp).filter((a) => a !== undefined);
  expect(new Set(amps).size).toBeGreaterThanOrEqual(8);
});

test('the Keyboard Collection template creates its instrument tracks', async () => {
  const { page } = ctx;
  await page.click('[data-template="keyboard"]');
  await page.click('[data-testid="chooser-choose"]');
  await expect(page.locator('[data-track]')).toHaveCount(13);
  const names = (await docOf(page)).tracks.map((tr) => tr.name);
  expect(names.slice(0, 4)).toEqual(['Concert Grand', 'Classic Electric Piano', 'Classic Rock Organ', 'Classic Clav']);
  await expect(page.getByTestId('new-track-dialog')).toHaveCount(0);
});

test('Hip Hop, Electronic, Songwriter and Voice templates: drummers, instruments and voices at their tempo', async () => {
  const { page } = ctx;
  await page.click('[data-template="hiphop"]');
  await page.click('[data-testid="chooser-choose"]');
  await expect(page.locator('[data-track]')).toHaveCount(9);
  let doc = (await docOf(page)) as unknown as { tempo: { bpm: number }[]; tracks: { type: string; name: string; regions: { kind: string }[] }[] };
  expect(doc.tempo[0]!.bpm).toBe(90);
  expect(doc.tracks[0]).toMatchObject({ type: 'drummer', name: 'Tariq' });
  expect(doc.tracks[0]!.regions[0]!.kind).toBe('drummer');
  expect(doc.tracks.slice(1).map((tr) => tr.type)).toEqual(['instrument', 'instrument', 'instrument', 'instrument', 'instrument', 'instrument', 'instrument', 'audio']);
  // The others open from the File menu's New, each with its own tempo and tracks.
  for (const [template, first, count, bpm] of [['electronic', 'Nova', 9, 124], ['songwriter', 'Grace', 7, 96], ['voice', 'Natural Vocal', 8, 120]] as const) {
    await page.keyboard.press('Control+n');
    await page.click('[data-answer="discard"]', { timeout: 1500 }).catch(() => undefined);
    await page.click(`[data-template="${template}"]`);
    await page.click('[data-testid="chooser-choose"]');
    await expect(page.locator('[data-track]')).toHaveCount(count);
    doc = (await docOf(page)) as unknown as typeof doc;
    expect([doc.tracks[0]!.name, doc.tempo[0]!.bpm]).toEqual([first, bpm]);
  }
});

test('effects: every category in the plug-in menu; presets, Save, Compare and typed values in the editor', async () => {
  const { page } = ctx;
  await openEmptyProject(page);
  await page.keyboard.press('b');
  await page.getByTestId('add-plugin').click();
  for (const category of ['Delay', 'Distortion', 'Dynamics', 'EQ', 'Filter', 'Imaging', 'Modulation', 'Pitch', 'Reverb', 'Specialized', 'Utility']) {
    await expect(page.locator('[role="menu"]').first()).toContainText(category);
  }
  await page.click('[role="menu"] >> text=Dynamics');
  await page.click('[role="menu"] >> text=Compressor');
  await expect.poll(async () => (await track0(page)).patch.effects.map((e) => e.typeId)).toEqual(['compressor']);
  await page.getByTestId('slot-0').click();
  const editor = page.getByTestId('plugin-editor');
  await expect(editor).toBeVisible();
  // Factory preset.
  await editor.getByTestId('editor-presets').selectOption('Vocal Firm');
  await expect.poll(async () => (await track0(page)).patch.effects[0]!.state.ratio).toBe(4);
  // Typed value.
  await editor.locator('[data-value="threshold"]').dblclick();
  await editor.locator('[data-value-input="threshold"]').fill('-30');
  await editor.locator('[data-value-input="threshold"]').press('Enter');
  await expect.poll(async () => (await track0(page)).patch.effects[0]!.state.threshold).toBe(-30);
  // Compare flips back to the preset as loaded, and again to the edit.
  await editor.getByTestId('editor-compare').click();
  await expect.poll(async () => (await track0(page)).patch.effects[0]!.state.threshold).toBe(-24);
  await editor.getByTestId('editor-compare').click();
  await expect.poll(async () => (await track0(page)).patch.effects[0]!.state.threshold).toBe(-30);
  // Save a user preset; it is listed under User.
  await editor.getByTestId('editor-save-preset').click();
  await page.getByTestId('prompt-dialog').locator('input').fill('My Squash');
  await page.getByTestId('prompt-dialog').locator('[data-answer="ok"]').click();
  await expect(editor.getByTestId('editor-presets').locator('optgroup[label="User"] option')).toHaveText(['My Squash']);
  // Bypass from the header.
  await editor.getByTestId('editor-bypass').click();
  await expect.poll(async () => (await track0(page)).patch.effects[0]!.bypass).toBe(true);
});

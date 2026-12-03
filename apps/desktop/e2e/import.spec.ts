import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeAiff, encodeWav } from '@gbr/engine';
import { writeSmf } from '@gbr/model';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, type TestDoc, launchApp, openEmptyProject, stubOpenDialog, stubSaveDialog } from './app';

let ctx: LaunchedApp;
let dir: string;
test.beforeEach(async () => {
  ctx = await launchApp();
  dir = mkdtempSync(join(tmpdir(), 'gbr-import-'));
  await openEmptyProject(ctx.page);
  await ctx.page.waitForFunction(() => window.__gbrTest?.audio.getStatus() === 'running');
});
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

const docOf = (page: Page): Promise<TestDoc> => page.evaluate(() => window.__gbrTest.useProject.getState().doc);

/** One second of a 440 Hz tone. */
function tone(seconds = 1, rate = 44100): Float32Array {
  const x = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate);
  return x;
}

const masterPeak = (page: Page, ms = 500) =>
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

async function importAudio(page: Page, file: string): Promise<void> {
  await stubOpenDialog(ctx.app, file);
  await page.keyboard.press('Control+Shift+i');
}

test('imports a WAV file as an orange region on a new audio track, and it plays', async () => {
  const { page } = ctx;
  const file = join(dir, 'Tone.wav');
  writeFileSync(file, encodeWav([tone(1)], 44100, { bitDepth: 16 }));
  await importAudio(page, file);
  await expect.poll(async () => (await docOf(page)).tracks.some((t) => t.type === 'audio' && t.regions.length === 1)).toBe(true);
  const doc = await docOf(page);
  const track = doc.tracks.find((t) => t.type === 'audio')!;
  const region = track.regions[0] as TestDoc['tracks'][number]['regions'][number] & { fileId: string; imported: boolean };
  expect(track.name).toBe('Tone');
  expect(region.kind).toBe('audio');
  expect(region.imported).toBe(true);
  expect(region.fileId).toBe('Tone.wav');
  expect(region.start).toBe(0);
  // One second at 120 BPM is two beats.
  expect(region.length).toBe(1920);
  expect(await page.evaluate(() => window.__gbrTest.useSelection.getState().regions.length)).toBe(1);
  expect(await masterPeak(page, 200)).toBe(0);
  await page.keyboard.press('Space');
  expect(await masterPeak(page)).toBeGreaterThan(0.2);
  await page.keyboard.press('Space');
});

test('imports AIFF too, keeps names unique, and a save copies the audio into the project folder', async () => {
  const { page, app } = ctx;
  const file = join(dir, 'Tone.aiff');
  writeFileSync(file, encodeAiff([tone(0.5), tone(0.5)], 48000, { bitDepth: 24 }));
  await importAudio(page, file);
  await expect.poll(async () => (await docOf(page)).tracks.filter((t) => t.type === 'audio').length).toBe(1);
  // Bar 3, so the second copy does not replace the first (the overlap rule).
  await page.keyboard.press('.');
  await page.keyboard.press('.');
  await expect.poll(() => page.evaluate(() => window.__gbrTest.useTransport.getState().tick)).toBe(3840 * 2);
  await importAudio(page, file);
  await expect.poll(async () => (await docOf(page)).tracks.flatMap((t) => t.regions).length).toBe(2);
  const ids = (await docOf(page)).tracks.flatMap((t) => t.regions.map((r) => (r as unknown as { fileId: string }).fileId)).sort();
  expect(ids).toEqual(['Tone 2.wav', 'Tone.wav']);

  await stubSaveDialog(app, join(dir, 'Imported.gbrp'));
  await page.keyboard.press('Control+s');
  const folder = join(dir, 'Imported');
  await expect.poll(() => existsSync(join(folder, 'Imported.gbrp'))).toBe(true);
  expect(existsSync(join(folder, 'Audio Files', 'Tone.wav'))).toBe(true);
  expect(existsSync(join(folder, 'Audio Files', 'Tone 2.wav'))).toBe(true);

  // Reopened, the project reads its audio from its own folder and plays it.
  await page.click('[data-menu="file"]');
  await page.click('[role="menu"] [data-command="file.close"]');
  await stubOpenDialog(app, join(folder, 'Imported.gbrp'));
  await page.keyboard.press('Control+o');
  await expect.poll(async () => (await docOf(page)).tracks.flatMap((t) => t.regions).length).toBe(2);
  await page.keyboard.press('Space');
  expect(await masterPeak(page)).toBeGreaterThan(0.2);
  await page.keyboard.press('Space');
});

test('imports a MIDI file as instrument tracks with General MIDI patches, tempo and time signature', async () => {
  const { page } = ctx;
  const file = join(dir, 'Song.mid');
  writeFileSync(
    file,
    writeSmf({
      bpm: 96,
      numerator: 3,
      denominator: 4,
      tracks: [
        { name: 'Lead', channel: 0, program: 0, notes: [{ tick: 0, length: 960, pitch: 72, velocity: 100 }, { tick: 2880, length: 960, pitch: 74, velocity: 90 }] },
        { name: '', channel: 9, program: null, notes: [{ tick: 0, length: 120, pitch: 36, velocity: 127 }] },
      ],
    }),
  );
  await stubOpenDialog(ctx.app, file);
  await page.click('[data-menu="file"]');
  await page.click('[role="menu"] [data-command="file.importMidi"]');
  await expect.poll(async () => (await docOf(page)).tracks.length).toBe(3);
  const doc = await docOf(page);
  expect(doc.tempo[0]!.bpm).toBe(96);
  expect(doc.timeSignature).toEqual({ numerator: 3, denominator: 4 });
  const [, lead, drums] = doc.tracks;
  expect(lead!.name).toBe('Lead');
  expect(drums!.name).toBe('Standard Kit');
  expect(lead!.type).toBe('instrument');
  const leadRegion = lead!.regions[0]!;
  expect(leadRegion.notes!.map((n) => n.pitch)).toEqual([72, 74]);
  // Two bars of 3/4 hold the notes.
  expect(leadRegion.length).toBe(960 * 3 * 2);
});

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type LaunchedApp, launchApp, stubOpenDialog } from './app';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
test.skip(!hasFfmpeg, 'needs ffmpeg to make a test MP3');

let ctx: LaunchedApp;
test.afterEach(async () => {
  await ctx.app.close().catch(() => undefined);
});

/** A little band at 110 BPM in G major: G - Em - C - D, drums, bass and a tune, as 16-bit WAV. */
function songWav(path: string): void {
  const sr = 44100;
  const beat = 60 / 110;
  const offset = 0.25;
  const bars = 8;
  const len = Math.ceil((offset + bars * 4 * beat + 1) * sr);
  const x = new Float32Array(len);
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
  const tone = (start: number, dur: number, midi: number, amp: number, decay = 0) => {
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const a = Math.floor(start * sr);
    const n = Math.floor(dur * sr);
    for (let i = 0; i < n && a + i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.01) * Math.min(1, (n - i) / (0.02 * sr)) * (decay ? Math.exp(-t / decay) : 1);
      let v = 0;
      for (let h = 1; h <= 5; h++) v += Math.sin(2 * Math.PI * f * h * t) / h;
      x[a + i] = x[a + i]! + amp * env * v;
    }
  };
  const chords = [[55, 59, 62, 43], [52, 55, 59, 40], [48, 52, 55, 36], [50, 54, 57, 38]];
  const tune = [74, 76, 78, 79, 76, 74, 71, 72, 74, 72, 71, 69, 71, 74, 78, 74];
  for (let bar = 0; bar < bars; bar++) {
    const c = chords[bar % 4]!;
    const t0 = offset + bar * 4 * beat;
    for (const p of c.slice(0, 3)) tone(t0, 4 * beat, p, 0.05);
    for (let k = 0; k < 4; k++) {
      tone(t0 + k * beat, beat * 0.9, c[3]!, 0.2, 0.6);
      tone(t0 + k * beat, beat * 0.95, tune[(bar * 4 + k) % tune.length]!, 0.15);
    }
    for (let k = 0; k < 8; k++) {
      const a = Math.floor((t0 + (k * beat) / 2) * sr);
      let last = 0;
      for (let i = 0; i < 0.03 * sr; i++) {
        const nz = noise();
        x[a + i] = x[a + i]! + 0.12 * (nz - last) * Math.exp(-i / (0.01 * sr));
        last = nz;
      }
      if (k % 2) continue;
      for (let i = 0; i < 0.25 * sr; i++) {
        const t = i / sr;
        x[a + i] = x[a + i]! + ((k / 2) % 2 === 0 ? 0.9 * Math.sin(2 * Math.PI * (50 * t + 2.1 * (1 - Math.exp(-t / 0.03)))) * Math.exp(-t / 0.12) : (0.35 * noise() + 0.2 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t / 0.08));
      }
    }
  }
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const data = Buffer.alloc(44 + len * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + len * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sr, 24);
  data.writeUInt32LE(sr * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(len * 2, 40);
  for (let i = 0; i < len; i++) data.writeInt16LE(Math.round((x[i]! / peak) * 0.8 * 32767), 44 + i * 2);
  writeFileSync(path, data);
}

const doc = (page: Page) =>
  page.evaluate(() => {
    const d = window.__gbrTest.useProject.getState().doc as unknown as {
      tempo: { bpm: number }[];
      key: { root: number; mode: string };
      tracks: { name: string; type: string; mute: boolean; patch: { patchId: string }; regions: { start: number; notes?: { pitch: number }[] }[] }[];
      globals: { arrangement: { name: string }[] };
    };
    return {
      bpm: d.tempo[0]!.bpm,
      key: d.key,
      tracks: d.tracks.map((t) => ({ name: t.name, type: t.type, mute: t.mute, patch: t.patch.patchId, starts: t.regions.map((r) => r.start), notes: t.regions.reduce((n, r) => n + (r.notes?.length ?? 0), 0) })),
      markers: d.globals.arrangement.map((m) => m.name),
    };
  });

test('an MP3 is turned into a band: tempo, key, drums, bass, chords and tune, with the original muted underneath', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gbr-transcribe-'));
  const wav = join(dir, 'Little Band.wav');
  const mp3 = join(dir, 'Little Band.mp3');
  songWav(wav);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '192k', mp3]);

  ctx = await launchApp();
  const { page, app } = ctx;
  // From the Project Chooser's Compose section.
  await page.click('[data-section="compose"]');
  await page.getByTestId('compose-from-recording').click();
  await expect(page.getByTestId('transcribe-dialog')).toBeVisible();
  await stubOpenDialog(app, mp3);
  await page.getByTestId('transcribe-choose').click();
  const heard = page.getByTestId('transcribe-heard');
  await expect(heard).toBeVisible({ timeout: 60000 });
  await expect(heard).toContainText('110 BPM');
  await expect(heard).toContainText('G major');
  await expect(heard).toContainText('drums');
  await expect(page.getByTestId('transcribe-chords')).toContainText('G');
  await page.getByTestId('transcribe-make').click();
  await expect(page.getByTestId('transcribe-dialog')).toHaveCount(0);
  await page.waitForSelector('[data-testid="tracks-area"]');

  await expect.poll(async () => (await doc(page)).tracks.some((t) => t.type === 'audio')).toBe(true);
  const d = await doc(page);
  expect(d.bpm).toBe(110);
  expect(d.key).toEqual({ root: 7, mode: 'major' });
  const names = d.tracks.map((t) => t.name);
  expect(names).toEqual(expect.arrayContaining(['Drums', 'Bass', 'Chords', 'Tune', 'Original Recording']));
  for (const t of d.tracks.filter((x) => x.type === 'instrument')) expect(t.notes, t.name).toBeGreaterThan(8);
  const original = d.tracks.find((t) => t.type === 'audio')!;
  expect(original.mute).toBe(true);
  // The recording starts inside bar 1 so its first downbeat lands on a bar line.
  expect(original.starts[0]).toBeGreaterThanOrEqual(0);
  expect(original.starts[0]).toBeLessThan(4 * 960);
  expect(d.markers.length).toBeGreaterThanOrEqual(1);
});

test('a file that is not music is refused with a message', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gbr-transcribe-'));
  const bad = join(dir, 'Not Audio.mp3');
  writeFileSync(bad, 'this is not an mp3');
  ctx = await launchApp();
  const { page, app } = ctx;
  await page.click('[data-menu="file"]');
  await expect(page.locator('[role="menu"] [data-command="file.transcribe"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__gbrTest.useUi.getState().openDialog('transcribe'));
  await stubOpenDialog(app, bad);
  await page.getByTestId('transcribe-choose').click();
  await expect(page.getByTestId('transcribe-error')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('transcribe-make')).toBeDisabled();
});

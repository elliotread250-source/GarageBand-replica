import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeWav } from '@gbr/engine';
import { describe, expect, it } from 'vitest';
import { RecordingWriter, copyMedia, createUntitledRoot, listMedia, mediaPath, readMedia, writeMedia } from './media';

const temp = () => mkdtempSync(join(tmpdir(), 'gbr-media-'));

describe('project media', () => {
  it('accepts only Folder/file paths inside known media folders', () => {
    const root = temp();
    expect(mediaPath(root, 'Audio Files/Vox#1.wav')).toBe(join(root, 'Audio Files', 'Vox#1.wav'));
    for (const bad of ['Audio Files/../x.wav', 'Secrets/x.wav', 'Audio Files/a/b.wav', 'Audio Files/', '../Audio Files/x.wav', 'Audio Files/c:x.wav']) {
      expect(() => mediaPath(root, bad), bad).toThrow();
    }
    expect(() => mediaPath('relative/root', 'Audio Files/x.wav')).toThrow();
  });

  it('creates untitled roots, writes, lists, reads and copies media', async () => {
    const userData = temp();
    const root = await createUntitledRoot(userData);
    expect(root.startsWith(join(userData, 'Untitled Projects'))).toBe(true);
    await writeMedia(root, 'Audio Files/a.wav', new Uint8Array([1, 2, 3]));
    expect(await listMedia(root, 'Audio Files')).toEqual(['a.wav']);
    expect([...(await readMedia(root, 'Audio Files/a.wav'))]).toEqual([1, 2, 3]);
    const project = temp();
    await copyMedia(root, project, ['Audio Files/a.wav', 'Audio Files/missing.wav']);
    expect([...readFileSync(join(project, 'Audio Files', 'a.wav'))]).toEqual([1, 2, 3]);
    // Existing files in the destination are replaced only by the same content's source; a copy onto itself is a no-op.
    await copyMedia(project, project, ['Audio Files/a.wav']);
    writeFileSync(join(project, 'Audio Files', 'b.wav'), 'x');
    expect((await listMedia(project, 'Audio Files')).sort()).toEqual(['a.wav', 'b.wav']);
  });

  it('streams a 24-bit WAV that decodes, with the header kept current while recording', async () => {
    const root = temp();
    const w = new RecordingWriter();
    const id = await w.start(root, 'Audio Files/Take#1.wav', 2, 44100, 24);
    const block = new Float32Array(44100 * 2); // one second, interleaved stereo
    for (let i = 0; i < 44100; i++) {
      block[i * 2] = 0.5 * Math.sin(i / 10);
      block[i * 2 + 1] = -0.25;
    }
    await w.append(id, block);
    await w.append(id, block);
    await w.append(id, block);
    // After two seconds the header was rewritten: a crash now would keep at least that much.
    const partial = decodeWav(new Uint8Array(readFileSync(join(root, 'Audio Files', 'Take#1.wav'))));
    expect(partial.channels[0]!.length).toBeGreaterThanOrEqual(44100 * 2);
    expect((await w.finish(id)).frames).toBe(44100 * 3);
    const wav = decodeWav(new Uint8Array(readFileSync(join(root, 'Audio Files', 'Take#1.wav'))));
    expect(wav.sampleRate).toBe(44100);
    expect(wav.channels).toHaveLength(2);
    expect(wav.channels[0]!.length).toBe(44100 * 3);
    expect(wav.channels[0]![100]).toBeCloseTo(0.5 * Math.sin(10), 5);
    expect(wav.channels[1]![100]).toBeCloseTo(-0.25, 5);
  });

  it('writes 16-bit recordings with dither', async () => {
    const root = temp();
    const w = new RecordingWriter();
    const id = await w.start(root, 'Audio Files/Mono#1.wav', 1, 48000, 16);
    await w.append(id, new Float32Array(4800).fill(0.25));
    await w.finish(id);
    const wav = decodeWav(new Uint8Array(readFileSync(join(root, 'Audio Files', 'Mono#1.wav'))));
    expect(wav.sampleRate).toBe(48000);
    expect(wav.channels).toHaveLength(1);
    expect(wav.channels[0]![10]).toBeCloseTo(0.25, 3);
  });
});

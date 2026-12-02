import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeFlac } from './flac';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

function signal(seconds: number, sr = 44100): Float32Array[] {
  const n = Math.round(seconds * sr);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const noise = (seed / 2 ** 32 - 0.5) * 0.02;
    l[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr) + noise;
    r[i] = i < n / 3 ? 0 : 0.3 * Math.sin((2 * Math.PI * 660 * i) / sr) * (i % 9000 < 4500 ? 1 : -0.5);
  }
  return [l, r];
}

describe('FLAC encoder', () => {
  it('writes a valid stream header and compresses a tonal signal', () => {
    const ch = signal(2);
    const bytes = encodeFlac(ch, 44100, { bitDepth: 16, metadata: { title: 'Test Song', artist: 'Me' } });
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('fLaC');
    // Smaller than raw 16-bit PCM.
    expect(bytes.length).toBeLessThan(ch[0]!.length * 4 * 0.8);
  });

  it.runIf(hasFfmpeg)('decodes bit-exactly with ffmpeg at 16 and 24 bits', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flac-'));
    for (const bitDepth of [16, 24] as const) {
      const ch = signal(1.3);
      const file = join(dir, `t${bitDepth}.flac`);
      writeFileSync(file, encodeFlac(ch, 44100, { bitDepth, metadata: { title: 'Bit Exact' } }));
      const raw = join(dir, `t${bitDepth}.raw`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-f', bitDepth === 16 ? 's16le' : 's32le', '-acodec', bitDepth === 16 ? 'pcm_s16le' : 'pcm_s32le', raw]);
      const pcm = readFileSync(raw);
      const scale = bitDepth === 16 ? 32767 : 8388607;
      const frames = pcm.length / (bitDepth === 16 ? 4 : 8);
      expect(frames).toBe(ch[0]!.length);
      let worst = 0;
      for (let i = 0; i < frames; i += 7) {
        for (let c = 0; c < 2; c++) {
          const got = bitDepth === 16 ? pcm.readInt16LE((i * 2 + c) * 2) : pcm.readInt32LE((i * 2 + c) * 4) / 256;
          const want = Math.max(-scale - 1, Math.min(scale, Math.round(ch[c]![i]! * scale)));
          worst = Math.max(worst, Math.abs(got - want));
        }
      }
      expect(worst).toBe(0);
      const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags=title', '-of', 'default=nw=1:nk=1', file]).toString().trim();
      expect(probe).toBe('Bit Exact');
    }
  });
});

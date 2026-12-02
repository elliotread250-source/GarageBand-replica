import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crc32, muxM4a, muxOggOpus, resampleSinc as resample, unzipStore, zipStore } from './containers';

const hasFfprobe = (() => {
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('containers', () => {
  it('zips and unzips files bit for bit', () => {
    const files = [{ name: 'Song/Song.gbrp', data: new TextEncoder().encode('{"a":1}') }, { name: 'Song/Audio Files/x.wav', data: new Uint8Array(1000).map((_, i) => i % 251) }];
    const zip = zipStore(files);
    const back = unzipStore(zip);
    expect(back.map((f) => f.name)).toEqual(files.map((f) => f.name));
    expect([...back[1]!.data]).toEqual([...files[1]!.data]);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('resamples 44.1 kHz to 48 kHz keeping level and pitch', () => {
    const n = 44100;
    const x = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 44100));
    const y = resample(x, 44100, 48000);
    expect(y.length).toBe(48000);
    let peak = 0;
    for (let i = 1000; i < 47000; i++) peak = Math.max(peak, Math.abs(y[i]!));
    expect(peak).toBeCloseTo(0.5, 2);
    // Zero crossings: 2000 per second at 1 kHz.
    let crossings = 0;
    for (let i = 1; i < y.length; i++) if ((y[i - 1]! < 0) !== (y[i]! < 0)) crossings++;
    expect(Math.abs(crossings - 2000)).toBeLessThanOrEqual(2);
  });

  it.runIf(hasFfprobe)('writes Ogg and MPEG-4 files that ffprobe reads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mux-'));
    // An Opus "silence" packet (TOC for 20 ms CELT fullband stereo, then a zero-length frame) repeated.
    const packet = new Uint8Array([0xfc, 0xff, 0xfe]);
    const ogg = muxOggOpus(Array.from({ length: 100 }, () => packet), [], { inputSampleRate: 44100, channels: 2, preSkip: 312, totalSamples48k: 96000, tags: { TITLE: 'Ogg Test' } });
    writeFileSync(join(dir, 'a.ogg'), ogg);
    const o = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,channels:stream_tags=title:format=duration', '-of', 'default=nw=1', join(dir, 'a.ogg')]).toString();
    expect(o).toContain('codec_name=opus');
    expect(o.toLowerCase()).toContain('tag:title=ogg test');
    expect(o).toMatch(/duration=2\.0/);
    // AAC: an AudioSpecificConfig for LC 44.1 kHz stereo and empty raw frames, enough for the demuxer.
    const m4a = muxM4a(Array.from({ length: 43 }, () => new Uint8Array([0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c])), { sampleRate: 44100, channels: 2, audioSpecificConfig: new Uint8Array([0x12, 0x10]), priming: 2112, totalSamples: 43 * 1024 - 2112, bitrate: 256000, title: 'M4A Test', artist: 'Me' });
    writeFileSync(join(dir, 'a.m4a'), m4a);
    const m = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,channels,sample_rate:format_tags=title,artist', '-of', 'default=nw=1', join(dir, 'a.m4a')]).toString();
    expect(m).toContain('codec_name=aac');
    expect(m).toContain('sample_rate=44100');
    expect(m).toContain('TAG:title=M4A Test');
    expect(m).toContain('TAG:artist=Me');
  });
});

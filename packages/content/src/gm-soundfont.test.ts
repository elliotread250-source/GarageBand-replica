import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CMD, notesToEvents, parseSf2, peak, renderOffline, rms, toDb, toneLevel } from '@gbr/engine';
import { describe, expect, it } from 'vitest';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'desktop', 'resources', 'content', 'soundfonts', 'FluidR3_GM.sf2');
const present = existsSync(file);

/** Runs only where the General MIDI SoundFont has been fetched (`node tools/fetch-soundfont.mjs`). */
describe.skipIf(!present)('FluidR3 General MIDI SoundFont', () => {
  const bytes = present ? readFileSync(file) : Buffer.alloc(0);
  const started = performance.now();
  const sf = present ? parseSf2(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)) : null;
  const parseMs = performance.now() - started;

  it('parses every General MIDI program and the drum kits quickly', () => {
    expect(parseMs).toBeLessThan(1500);
    const melodic = new Set(sf!.meta.presets.filter((p) => p.bank === 0).map((p) => p.program));
    expect(melodic.size).toBe(128);
    expect(sf!.meta.presets.some((p) => p.bank === 128 && p.program === 0)).toBe(true);
  });

  const render = (bank: number, program: number, note: number, velocity = 100) =>
    renderOffline({
      seconds: 2,
      setup: (e) => {
        e.handleMessage({ type: 'loadSoundFont', id: 'gm', meta: sf!.meta, data: sf!.data });
        e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: 'sampler', state: { bank, program } }, events: notesToEvents([{ tick: 0, length: 3000, note, velocity }]) } });
        e.queue.push(CMD.play);
      },
    });

  it('plays the grand piano in tune at a sensible level', () => {
    const out = render(0, 0, 69);
    expect(toneLevel(out.left, 44100, 440, 2000, 30000)).toBeGreaterThan(toneLevel(out.left, 44100, 415.3, 2000, 30000) * 4);
    // Measured: about -20 dBFS RMS over the first second, peak about -7 dBFS. Patches add their own level offset.
    const level = toDb(rms(out.left, 0, 44100));
    expect(level).toBeGreaterThan(-26);
    expect(level).toBeLessThan(-14);
    expect(peak(out.left)).toBeLessThan(1);
  });

  it('plays a kick drum from the standard kit', () => {
    const out = render(128, 0, 36);
    expect(peak(out.left)).toBeGreaterThan(0.05);
  });
});

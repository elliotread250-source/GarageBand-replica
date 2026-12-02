import { describe, expect, it } from 'vitest';
import { findPatch } from '../patches';
import { LOOPS, LOOP_DESCRIPTORS, LOOP_GENRES, LOOP_INSTRUMENTS, LOOP_PACKS, compose, loopMatches, loopNotes, transposeForKey } from './index';

const PPQ = 960;

describe('loop library', () => {
  it('has more than 3,000 loops with unique ids and names', () => {
    expect(LOOPS.length).toBeGreaterThanOrEqual(3000);
    expect(new Set(LOOPS.map((l) => l.id)).size).toBe(LOOPS.length);
    expect(new Set(LOOPS.map((l) => l.name)).size).toBe(LOOPS.length);
    expect(LOOP_PACKS.length).toBeGreaterThanOrEqual(8);
  });

  it('plays only patches that exist', () => {
    expect([...new Set(LOOPS.map((l) => l.patchId))].filter((id) => !findPatch(id))).toEqual([]);
  });

  it('every keyword button and every scale filter returns loops', () => {
    const keywords = [...LOOP_INSTRUMENTS, ...LOOP_GENRES, ...LOOP_DESCRIPTORS.flat()];
    const empty = keywords.filter((k) => !LOOPS.some((l) => loopMatches(l, { keywords: [k] })));
    expect(empty).toEqual([]);
    for (const scale of ['major', 'minor', 'good-for-both', 'any'] as const) expect(LOOPS.some((l) => loopMatches(l, { scale })), scale).toBe(true);
    // Every genre has drums and something tonal.
    for (const g of LOOP_GENRES) {
      expect(LOOPS.some((l) => loopMatches(l, { keywords: [g, 'All Drums'] })), `${g} drums`).toBe(true);
      expect(LOOPS.some((l) => l.genre === g && l.key !== null), `${g} tonal`).toBe(true);
    }
    expect(LOOPS.filter((l) => l.kind === 'audio').length).toBeGreaterThan(200);
    expect(LOOPS.filter((l) => l.kind === 'drummer').length).toBeGreaterThan(200);
  });

  it('every loop is seamless: notes start and end inside the loop, and it has some', () => {
    const bad: string[] = [];
    for (const l of LOOPS) {
      const notes = loopNotes(l);
      const end = l.beats * PPQ;
      if (notes.length === 0) bad.push(`${l.id}: empty`);
      for (const n of notes) {
        if (n.tick < 0 || n.tick >= end || n.tick + n.length > end || n.length < 1) {
          bad.push(`${l.id}: note ${n.tick}+${n.length} past ${end}`);
          break;
        }
        if (n.pitch < 0 || n.pitch > 127 || n.velocity < 1 || n.velocity > 127) {
          bad.push(`${l.id}: pitch ${n.pitch} velocity ${n.velocity}`);
          break;
        }
      }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  }, 60_000);

  it('is deterministic and keeps tonal loops in their key', () => {
    const l = LOOPS.find((x) => x.recipe?.role === 'melody' && x.scale === 'major')!;
    expect(loopNotes(l)).toEqual(loopNotes(l));
    const major = [0, 2, 4, 5, 7, 9, 11];
    expect(loopNotes(l).every((n) => major.includes((((n.pitch - l.key!) % 12) + 12) % 12))).toBe(true);
    // Bass loops sit low, bells high.
    const bass = compose({ role: 'bass', key: 0, scale: 'minor', progression: 0, rhythm: 0, beats: 16, octave: 2, seed: 1 });
    expect(Math.max(...bass.map((n) => n.pitch))).toBeLessThan(60);
  });

  it('moves loops to the project key the short way, never drums', () => {
    expect(transposeForKey({ key: 0 }, 7)).toBe(-5);
    expect(transposeForKey({ key: 0 }, 5)).toBe(5);
    expect(transposeForKey({ key: 9 }, 0)).toBe(3);
    expect(transposeForKey({ key: null }, 4)).toBe(0);
  });

  it('combines keyword buttons, text search, packs and favourites', () => {
    const rockBass = LOOPS.filter((l) => loopMatches(l, { keywords: ['Rock/Blues', 'Bass'] }));
    expect(rockBass.length).toBeGreaterThan(10);
    expect(rockBass.every((l) => l.genre === 'Rock/Blues' && l.instrument === 'Bass')).toBe(true);
    const one = rockBass[0]!;
    expect(LOOPS.filter((l) => loopMatches(l, { text: one.name.toLowerCase() })).map((l) => l.id)).toContain(one.id);
    expect(LOOPS.filter((l) => loopMatches(l, { packs: new Set(['Jazz Pack']) })).every((l) => l.pack === 'Jazz Pack')).toBe(true);
    expect(LOOPS.filter((l) => loopMatches(l, { favoritesOnly: true, favorites: new Set([one.id]) })).map((l) => l.id)).toEqual([one.id]);
  });
});

describe('loops through their instruments', () => {
  it('a spread of loops from every pack sounds without clipping', async () => {
    const { existsSync, readFileSync } = await import('node:fs');
    const { join, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const { CMD, notesToEvents, parseSf2, peak, registerSoundFont, renderOffline, toDb } = await import('@gbr/engine');
    const { applySmart } = await import('../patches');
    const sf2 = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'apps', 'desktop', 'resources', 'content', 'soundfonts', 'FluidR3_GM.sf2');
    const font = existsSync(sf2);
    if (font) {
      const bytes = readFileSync(sf2);
      const parsed = parseSf2(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      registerSoundFont('gm', parsed.meta, parsed.data);
    }
    const LIBRARY = new Set(['sampler', 'tapekeys', 'studio-strings', 'studio-horns']);
    const silent: string[] = [];
    for (let i = 0; i < LOOPS.length; i += 23) {
      const l = LOOPS[i]!;
      const patch = applySmart(findPatch(l.patchId)!).patch;
      const base = !font && LIBRARY.has(patch.instrument!.typeId) ? patch.fallback! : patch.instrument!;
      // The suggested track volume of loops on velocity-insensitive instruments.
      const instrument = { ...base, state: { ...base.state, level: (base.state.level ?? 0) + (l.volumeDb ?? 0) } };
      const notes = loopNotes(l).filter((n) => n.tick < 2 * 2 * PPQ);
      const out = renderOffline({
        seconds: 2,
        setup: (e) => {
          e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument, effects: patch.effects, arp: patch.arp, layer: font ? patch.layer : null, events: notesToEvents(notes.map((n) => ({ tick: n.tick, length: n.length, note: n.pitch, velocity: n.velocity }))) } });
          e.queue.push(CMD.play);
        },
      });
      const p = toDb(Math.max(peak(out.left), peak(out.right)));
      if (p < -40 || p > 0) silent.push(`${l.id} (${l.patchId}): peak ${p.toFixed(1)}`);
    }
    expect(silent).toEqual([]);
  }, 300_000);
});

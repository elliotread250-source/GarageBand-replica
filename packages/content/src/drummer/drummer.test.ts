const PPQ = 960;
import { type DrummerRegion, createProject, trackEvents } from '@gbr/model';
import { describe, expect, it } from 'vitest';
import { findPatch } from '../patches';
import { DRUMMERS, DRUMMER_GENRES, GM, drummerRegionNotes, findDrummer, generateDrummer, readSettings, type DrummerNote } from './index';

const BAR = PPQ * 4;
const run = (id: string, settings: Record<string, number | string | boolean> = {}, bars = 4, extra: Partial<Parameters<typeof generateDrummer>[1]> = {}) =>
  generateDrummer(findDrummer(id), { start: 0, end: bars * BAR, settings, seed: 1, numerator: 4, denominator: 4, ...extra });
const at = (notes: DrummerNote[], pitch: number) => notes.filter((n) => n.pitch === pitch);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

describe('drummers', () => {
  it('has 31 drummers across seven genres, eight presets each, playing kits that exist', () => {
    expect(DRUMMERS).toHaveLength(31);
    expect(new Set(DRUMMERS.map((d) => d.genre))).toEqual(new Set(DRUMMER_GENRES));
    expect(new Set(DRUMMERS.map((d) => d.id)).size).toBe(31);
    for (const d of DRUMMERS) {
      expect(d.presets, d.name).toHaveLength(8);
      expect(new Set(d.presets.map((p) => p.name)).size, d.name).toBe(8);
      expect(findPatch(d.kitPatchId), `${d.name} kit ${d.kitPatchId}`).toBeDefined();
      for (const bank of [d.style.kick, d.style.snare, d.style.hat, d.style.perc]) {
        expect(bank, d.name).toHaveLength(8);
        for (const p of bank) expect(p, d.name).toMatch(/^[XxOog-]{16}$/);
      }
    }
  });

  it('every preset of every drummer plays, inside the region, on real drum notes', () => {
    const valid = new Set<number>(Object.values(GM));
    for (const d of DRUMMERS) {
      for (const p of d.presets) {
        const notes = generateDrummer(d, { start: BAR, end: 9 * BAR, settings: p.settings as Record<string, number | string | boolean>, seed: 7, numerator: 4, denominator: 4 });
        expect(notes.length, `${d.name} ${p.name}`).toBeGreaterThan(8);
        for (const n of notes) {
          expect(n.tick >= BAR && n.tick < 9 * BAR, `${d.name} ${p.name} tick ${n.tick}`).toBe(true);
          expect(n.velocity >= 1 && n.velocity <= 127).toBe(true);
          expect(valid.has(n.pitch) || Object.values(d.style.notes ?? {}).includes(n.pitch), `${d.name} pitch ${n.pitch}`).toBe(true);
        }
      }
    }
  });

  it('is deterministic for a seed and varies with it', () => {
    const s = { complexity: 0.8, fill: 0.6, ghost: 1 };
    expect(run('lyle', s)).toEqual(run('lyle', s));
    expect(JSON.stringify(generateDrummer(findDrummer('lyle'), { start: 0, end: 4 * BAR, settings: s, seed: 2, numerator: 4, denominator: 4 }))).not.toBe(JSON.stringify(run('lyle', s)));
  });

  it('plays the backbeat on two and four, and half time on three', () => {
    const notes = run('rowan', { fill: 0, complexity: 0.5, kickPattern: 1 }, 2);
    expect(at(notes, GM.snare).filter((n) => n.velocity > 60).map((n) => Math.round((n.tick % BAR) / PPQ))).toEqual([1, 3, 1, 3]);
    const half = run('rowan', { fill: 0, complexity: 0.5, kickPattern: 1, tempoFeel: 'half' }, 2);
    expect(at(half, GM.snare).filter((n) => n.velocity > 60).map((n) => Math.round(n.tick / PPQ))).toEqual([2, 6]);
  });

  it('gets louder and busier along the XY pad', () => {
    const soft = run('dmitri', { loudness: 0.1, fill: 0 });
    const loud = run('dmitri', { loudness: 0.95, fill: 0 });
    expect(mean(loud.map((n) => n.velocity))).toBeGreaterThan(mean(soft.map((n) => n.velocity)) + 30);
    expect(run('dmitri', { complexity: 0.95, fill: 0 }).length).toBeGreaterThan(run('dmitri', { complexity: 0.05, fill: 0 }).length);
    // Loud acoustic drummers move to the ride.
    expect(at(loud, GM.ride).length).toBeGreaterThan(0);
    expect(at(soft, GM.ride)).toHaveLength(0);
  });

  it('fills the last bar with toms, then crashes on the next downbeat', () => {
    const notes = run('rowan', { fill: 0.6, complexity: 0.9 }, 8);
    const toms = notes.filter((n) => [GM.tomHigh, GM.tomHighMid, GM.tomLowMid, GM.tomLow, GM.tomFloor].includes(n.pitch as never));
    expect(toms.length).toBeGreaterThan(3);
    // Fills every four bars at this amount: bar 4 and bar 8.
    expect(new Set(toms.map((n) => Math.floor(n.tick / BAR)))).toEqual(new Set([3, 7]));
    expect(at(notes, GM.crash).map((n) => n.tick)).toContain(4 * BAR);
    // Switching toms off keeps fills on the snare.
    expect(run('rowan', { fill: 0.6, complexity: 0.9, toms: false }, 8).filter((n) => n.pitch === GM.tomHigh)).toHaveLength(0);
  });

  it('swings the off-beats and pushes or pulls the snare', () => {
    const straight = run('nova', { fill: 0, cymbalPattern: 6, complexity: 0.5 }, 1);
    const swung = run('nova', { fill: 0, cymbalPattern: 6, complexity: 0.5, swing: 1, swingGrid: '16' }, 1);
    expect(at(straight, GM.hat).every((n) => n.tick % (PPQ / 4) === 0)).toBe(true);
    expect(at(swung, GM.hat).filter((n) => n.tick % (PPQ / 4) !== 0).length).toBeGreaterThan(3);
    const pushed = at(run('tariq', { fill: 0, feel: 1 }, 1), GM.snare)[0]!;
    const pulled = at(run('tariq', { fill: 0, feel: -1 }, 1), GM.snare)[0]!;
    expect(pushed.tick).toBeLessThan(PPQ);
    expect(pulled.tick).toBeGreaterThan(PPQ);
  });

  it('follows another track rhythm with the kick', () => {
    const follow = [0, PPQ * 1.5, PPQ * 2.75];
    const notes = run('felix', { fill: 0, follow: 'bass', complexity: 0.8 }, 1, { follow });
    const step = PPQ / 4;
    expect(at(notes, GM.kick).map((n) => Math.round(n.tick / step) * step)).toEqual(follow);
  });

  it('plays percussion and switches sections off', () => {
    const tamb = run('rowan', { perc: true, percPattern: 2, fill: 0 }, 1);
    expect(at(tamb, GM.tambourine).length).toBeGreaterThan(4);
    const noKit = run('rowan', { kickSnare: false, cymbals: false, perc: true, fill: 0 }, 1);
    expect(noKit.every((n) => n.pitch === GM.tambourine)).toBe(true);
    // Percussionists play congas and a shaker, never a kick drum.
    const hands = run('marisol', DRUMMERS.find((d) => d.id === 'marisol')!.presets[1]!.settings as Record<string, number | string | boolean>, 2);
    expect(at(hands, GM.kick)).toHaveLength(0);
    expect(at(hands, GM.congaLow).length).toBeGreaterThan(0);
    expect(at(hands, GM.shaker).length).toBeGreaterThan(0);
  });

  it('follows the bar length in 3/4 and 6/8', () => {
    const waltz = generateDrummer(findDrummer('grace'), { start: 0, end: 4 * 3 * PPQ, settings: { fill: 0 }, seed: 1, numerator: 3, denominator: 4 });
    // The pattern restarts every three beats: a kick on each downbeat.
    for (let bar = 0; bar < 4; bar++) expect(at(waltz, GM.kick).some((n) => Math.abs(n.tick - bar * 3 * PPQ) <= 20), `bar ${bar}`).toBe(true);
    const compound = generateDrummer(findDrummer('grace'), { start: 0, end: 2 * 3 * PPQ, settings: { fill: 0 }, seed: 1, numerator: 6, denominator: 8 });
    expect(compound.every((n) => n.tick < 2 * 3 * PPQ)).toBe(true);
  });

  it('reads settings safely and plays through the project events', () => {
    expect(readSettings({ complexity: 4, kickPattern: -3, tempoFeel: 'half', swing: 'x' })).toMatchObject({ complexity: 1, kickPattern: 0, tempoFeel: 'half', swing: 0 });
    const p = createProject();
    const track = { ...p.tracks[0]!, type: 'drummer' as const };
    const region: DrummerRegion = { id: 'd1', name: 'Drummer', kind: 'drummer', start: 0, length: 4 * BAR, offset: 0, loopLength: 0, mute: false, settings: { drummer: 'rowan', fill: 0 }, seed: 3 };
    track.regions = [region];
    p.tracks = [track];
    const events = trackEvents(p, track, true, (r) => drummerRegionNotes(p, r));
    expect(events.length / 4).toBe(drummerRegionNotes(p, region).length * 2);
    expect(trackEvents(p, track, true).length).toBe(0);
  });
});

describe('drummers through their kits', () => {
  it('every drummer sounds on its own kit, without clipping', async () => {
    const { CMD, notesToEvents, peak, renderOffline, toDb } = await import('@gbr/engine');
    const { applySmart } = await import('../patches');
    const quiet: string[] = [];
    for (const d of DRUMMERS) {
      const patch = applySmart(findPatch(d.kitPatchId)!).patch;
      const notes = generateDrummer(d, { start: 0, end: 2 * BAR, settings: d.presets[1]!.settings as Record<string, number | string | boolean>, seed: 1, numerator: 4, denominator: 4 });
      const out = renderOffline({
        seconds: 2,
        setup: (e) => {
          e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: patch.instrument, effects: patch.effects, events: notesToEvents(notes.map((n) => ({ tick: n.tick, length: n.length, note: n.pitch, velocity: n.velocity }))) } });
          e.queue.push(CMD.play);
        },
      });
      const p = toDb(Math.max(peak(out.left), peak(out.right)));
      if (p < -30 || p > 0) quiet.push(`${d.name}: peak ${p.toFixed(1)}`);
    }
    expect(quiet).toEqual([]);
  }, 60_000);
});

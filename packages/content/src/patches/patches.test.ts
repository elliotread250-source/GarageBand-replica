import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CMD, notesToEvents, parseSf2, peak, registerSoundFont, renderOffline, rms, toDb } from '@gbr/engine';
import { patchSchema } from '@gbr/model';
import { describe, expect, it } from 'vitest';
import { ALL_PATCHES, CURATED, GENERAL_MIDI, applySmart, defaultSmart, findPatch, type PatchDef } from './index';

const here = dirname(fileURLToPath(import.meta.url));
const sf2 = join(here, '..', '..', '..', '..', 'apps', 'desktop', 'resources', 'content', 'soundfonts', 'FluidR3_GM.sf2');
const hasFont = existsSync(sf2);

describe('patch library', () => {
  it('has at least 80 curated patches plus the full General MIDI bank', () => {
    expect(CURATED.length).toBeGreaterThanOrEqual(80);
    expect(GENERAL_MIDI.length).toBe(128 + 9);
  });

  it('uses unique ids and names within each category', () => {
    expect(new Set(ALL_PATCHES.map((p) => p.id)).size).toBe(ALL_PATCHES.length);
    const names = new Map<string, Set<string>>();
    for (const p of ALL_PATCHES) {
      const key = p.path.join('/');
      const set = names.get(key) ?? new Set();
      expect(set.has(p.name), `${p.name} repeated in ${key}`).toBe(false);
      set.add(p.name);
      names.set(key, set);
    }
  });

  it('never uses a manufacturer trademark in a patch name', () => {
    const marks = /fender|marshall|vox|steinway|hammond|rhodes|wurlitzer|moog|roland|korg|yamaha|nord|leslie|clavinet|mellotron|prophet|juno|minimoog|tb-?303|tr-?808|tr-?909|dx7/i;
    expect(ALL_PATCHES.filter((p) => marks.test(p.name)).map((p) => p.name)).toEqual([]);
  });

  it('gives every sampled patch a synthesised fallback', () => {
    expect(ALL_PATCHES.filter((p) => p.instrument?.typeId === 'sampler' && !p.fallback).map((p) => p.id)).toEqual([]);
  });

  it('produces valid document patches, and default knobs do not change the designed sound', () => {
    for (const def of ALL_PATCHES) {
      const applied = applySmart(def);
      expect(patchSchema.safeParse(applied.patch).success, def.id).toBe(true);
      for (const [param, value] of Object.entries(def.instrument?.state ?? {})) {
        const after = applied.patch.instrument!.state[param]!;
        expect(Math.abs(after - value), `${def.id} ${param}`).toBeLessThan(Math.max(1e-6, Math.abs(value) * 1e-6));
      }
    }
  });

  it('maps knobs to parameters and sends', () => {
    const def = findPatch('piano/concert-grand')!;
    const applied = applySmart(def, { ...defaultSmart(def), brightness: 0, ambience: 1 });
    expect(applied.patch.instrument!.state.cutoff).toBe(-48);
    expect(applied.reverbSend).toBeCloseTo(0.8, 6);
  });
});

/** Single note at velocity 100 held for a bar (or a short groove for kits), measured over the held part. */
function measure(def: PatchDef, levelOffset = 0) {
  const inst = applySmart(def).patch.instrument!;
  const state = { ...inst.state, level: (inst.state.level ?? 0) + levelOffset };
  const isKit = def.instrument?.state.bank === 128;
  const isBass = /bass/i.test(def.path.join(' ') + def.name) && !/drum/i.test(def.path.join(' '));
  const note = isBass ? 40 : def.path.includes('Lead') ? 72 : 60;
  const notes = isKit ? [0, 480, 960, 1440, 1920, 2400, 2880, 3360].map((tick, i) => ({ tick, length: 200, note: [36, 42, 38, 42][i % 4]!, velocity: 100 })) : [{ tick: 0, length: 3840, note, velocity: 100 }];
  const out = renderOffline({
    seconds: 2,
    setup: (e) => {
      e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: inst.typeId, state }, events: notesToEvents(notes) } });
      e.queue.push(CMD.play);
    },
  });
  return { rmsDb: toDb(rms(out.left, 2205, 66150)), peakDb: toDb(Math.max(peak(out.left), peak(out.right))) };
}

describe.skipIf(!hasFont)('patch loudness gate (needs the General MIDI SoundFont)', () => {
  const bytes = hasFont ? readFileSync(sf2) : Buffer.alloc(0);
  if (hasFont) {
    const parsed = parseSf2(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    registerSoundFont('gm', parsed.meta, parsed.data);
  }

  // CALIBRATE=1 rewrites levels.json from fresh measurements.
  it.runIf(process.env.CALIBRATE === '1')('calibrates level offsets', () => {
    const levels: Record<string, number> = {};
    const file = join(here, 'levels.json');
    const previous = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>;
    for (const def of ALL_PATCHES) {
      const prior = previous[def.id] ?? 0;
      const m = measure(def);
      // Loudness target -16 dBFS RMS, but never closer than 6 dB to full scale (struck and plucked sounds).
      const offset = Math.round((prior + Math.min(-16 - m.rmsDb, -6 - m.peakDb)) * 10) / 10;
      levels[def.id] = Math.max(-30, Math.min(18, offset));
    }
    writeFileSync(file, `${JSON.stringify(levels, null, 1)}\n`);
  });

  it.skipIf(process.env.CALIBRATE === '1')('every patch is near -16 dBFS RMS or peak-limited, with 3 dB of headroom', () => {
    const outside: string[] = [];
    for (const def of ALL_PATCHES) {
      const m = measure(def);
      const loudEnough = m.rmsDb >= -19 || m.peakDb >= -7.5;
      if (!loudEnough || m.rmsDb > -13 || m.peakDb > -3) outside.push(`${def.id}: rms ${m.rmsDb.toFixed(1)} peak ${m.peakDb.toFixed(1)}`);
    }
    expect(outside).toEqual([]);
  }, 120_000);
});

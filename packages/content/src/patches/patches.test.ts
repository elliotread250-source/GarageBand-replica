import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CMD, notesToEvents, parseSf2, peak, processorSpecs, registerSoundFont, renderOffline, rms, toDb } from '@gbr/engine';
import { patchSchema } from '@gbr/model';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_PATCHES } from '../templates';
import { ALL_PATCHES, CURATED, DEFAULT_INSTRUMENT_PATCH_ID, GENERAL_MIDI, applySmart, defaultSmart, findPatch, type PatchDef } from './index';

const here = dirname(fileURLToPath(import.meta.url));
const sf2 = join(here, '..', '..', '..', '..', 'apps', 'desktop', 'resources', 'content', 'soundfonts', 'FluidR3_GM.sf2');
const hasFont = existsSync(sf2);

describe('patch library', () => {
  it('has the full designed library (spec 13) plus the General MIDI bank', () => {
    expect(CURATED.length).toBeGreaterThanOrEqual(590);
    expect(GENERAL_MIDI.length).toBe(128 + 9);
    const count = (path: string) => CURATED.filter((p) => p.path.join('/') === path).length;
    const expected: Record<string, number> = {
      Piano: 14, 'Electric Piano': 16, Organ: 20, Clav: 8, 'Tape Keys': 10, 'Harpsichord and Keyboard Oddities': 6,
      'Synthesizer/Bass': 36, 'Synthesizer/Lead': 36, 'Synthesizer/Pad': 36, 'Synthesizer/Bell': 16, 'Synthesizer/Plucked': 20,
      'Synthesizer/Classics': 20, 'Synthesizer/Strings and Brass': 14, 'Synthesizer/Rhythmic': 18, 'Synthesizer/Soundscape': 18,
      'Synthesizer/FX': 20, Arpeggiator: 24, Bass: 14, Guitar: 18, Mallet: 12, Orchestral: 46, 'Studio Strings': 9, 'Studio Horns': 10,
      'Woodwind and Solo Reeds': 8, 'Drum Kit': 20, 'Electronic Drum Kit': 26, Percussion: 16, World: 64, Cinematic: 16,
    };
    const actual = Object.fromEntries(Object.keys(expected).map((k) => [k, count(k)]));
    expect(actual).toEqual(expected);
  });

  it('names only processors and parameters the engines have, within their ranges', () => {
    const problems: string[] = [];
    const check = (id: string, where: string, proc: { typeId: string; state: Record<string, number> } | null | undefined) => {
      if (!proc) return;
      const specs = processorSpecs(proc.typeId);
      if (specs.length === 0) return void problems.push(`${id} ${where}: unknown ${proc.typeId}`);
      for (const [param, value] of Object.entries(proc.state)) {
        const spec = specs.find((s) => s.id === param);
        if (!spec) problems.push(`${id} ${where}: ${proc.typeId} has no ${param}`);
        else if (value < spec.min - 1e-9 || value > spec.max + 1e-9) problems.push(`${id} ${where}: ${param} ${value} outside ${spec.min}..${spec.max}`);
      }
    };
    for (const def of CURATED) {
      check(def.id, 'instrument', def.instrument);
      check(def.id, 'fallback', def.fallback);
      check(def.id, 'layer', def.layer);
      check(def.id, 'arp', def.arp);
      def.effects.forEach((e, i) => check(def.id, `effect ${i}`, e));
      for (const c of def.layout.controls) {
        for (const t of c.targets) {
          if (t.kind === 'effect' && !def.effects[t.slot]) problems.push(`${def.id}: knob ${c.id} points at empty slot ${t.slot}`);
          if (t.kind === 'layer' && !def.layer) problems.push(`${def.id}: knob ${c.id} points at a missing layer`);
        }
      }
    }
    expect(problems).toEqual([]);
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
    const changed: string[] = [];
    for (const def of ALL_PATCHES) {
      const applied = applySmart(def);
      expect(patchSchema.safeParse(applied.patch).success, def.id).toBe(true);
      const same = (where: string, before: Record<string, number> | undefined, after: Record<string, number> | undefined) => {
        for (const [param, value] of Object.entries(before ?? {})) {
          const now = after?.[param] ?? NaN;
          if (!(Math.abs(now - value) < Math.max(1e-6, Math.abs(value) * 1e-6))) changed.push(`${def.id} ${where} ${param}: ${value} -> ${now}`);
        }
      };
      same('instrument', def.instrument?.state, applied.patch.instrument?.state);
      same('layer', def.layer?.state, applied.patch.layer?.state ?? undefined);
      def.effects.forEach((e, i) => same(`effect ${i}`, e.state, applied.patch.effects[i]?.state));
    }
    expect(changed).toEqual([]);
  });

  it('has every patch the templates and new tracks load', () => {
    const ids = [DEFAULT_INSTRUMENT_PATCH_ID, ...Object.values(TEMPLATE_PATCHES).flat()];
    expect(ids.filter((id) => !id.startsWith('drummer:') && !findPatch(id))).toEqual([]);
    const drummers = ids.filter((id) => id.startsWith('drummer:')).map((id) => id.slice(8));
    expect(drummers).toEqual(['tariq', 'nova', 'grace']);
  });

  it('maps knobs to parameters and sends', () => {
    const def = findPatch('piano/concert-grand')!;
    const applied = applySmart(def, { ...defaultSmart(def), treble: 0, reverb: 1, sustain: 1 });
    expect(applied.patch.effects[0]!.state.hsGain).toBe(-12);
    expect(applied.patch.instrument!.state.release).toBeCloseTo(10, 6);
    expect(applied.reverbSend).toBeCloseTo(0.8, 6);
  });
});

/**
 * Single note at velocity 100 held for a bar (or a short groove for kits and percussion), through the patch's
 * own effects, arpeggiator and layer, measured over the held part. Sends are left out (the shared buses).
 */
function measure(def: PatchDef, levelOffset = 0) {
  const applied = applySmart(def).patch;
  const inst = applied.instrument!;
  const state = { ...inst.state, level: (inst.state.level ?? 0) + levelOffset };
  const layer = applied.layer ? { ...applied.layer, state: { ...applied.layer.state, level: (applied.layer.state.level ?? 0) + levelOffset } } : null;
  const isKit = def.instrument?.state.bank === 128 || inst.typeId === 'drumkit' || inst.typeId === 'drum-machine';
  const isPerc = def.path[0] === 'Percussion';
  const isBass = /bass/i.test(def.path.join(' ') + def.name) && !isKit;
  const note = isBass ? 40 : def.path.includes('Lead') ? 72 : 60;
  // Percussion kits mix hand percussion (congas, shakers, cowbell) with claps, snaps and rims.
  const groove = isPerc && isKit ? [60, 39, 63, 38, 54, 37, 70, 56, 62, 39, 64, 38, 75, 37, 69, 82] : [36, 42, 38, 42];
  const hits = Array.from({ length: 16 }, (_, i) => i * 240);
  // Swells (reverse cymbals, risers) peak late, so they are held and measured for longer.
  const long = /reverse|riser|swell/i.test(def.name);
  const notes = isKit || isPerc ? hits.map((tick, i) => ({ tick, length: 120, note: isKit ? groove[i % groove.length]! : note, velocity: 100 })) : [{ tick: 0, length: long ? 7680 : 3840, note, velocity: 100 }];
  const out = renderOffline({
    seconds: long ? 4 : 2,
    setup: (e) => {
      e.handleMessage({ type: 'setTrack', slot: 0, config: { instrument: { typeId: inst.typeId, state }, effects: applied.effects, arp: applied.arp, layer, events: notesToEvents(notes) } });
      e.queue.push(CMD.play);
    },
  });
  return { rmsDb: toDb(rms(out.left, 2205, long ? 170000 : 66150)), peakDb: toDb(Math.max(peak(out.left), peak(out.right))) };
}

describe.skipIf(!hasFont)('patch loudness gate (needs the General MIDI SoundFont)', () => {
  const bytes = hasFont ? readFileSync(sf2) : Buffer.alloc(0);
  if (hasFont) {
    const parsed = parseSf2(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    registerSoundFont('gm', parsed.meta, parsed.data);
  }

  it.runIf(process.env.PROBE !== undefined)('probes patches', () => {
    for (const id of (process.env.PROBE ?? '').split(',')) {
      const def = findPatch(id)!;
      const m = measure(def);
      process.stdout.write(`PROBE ${id} level ${def.instrument?.state.level} rms ${m.rmsDb.toFixed(1)} peak ${m.peakDb.toFixed(1)}\n`);
    }
  });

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
  }, 1_800_000);

  it.skipIf(process.env.CALIBRATE === '1')('every patch is near -16 dBFS RMS or peak-limited, with 3 dB of headroom', () => {
    const outside: string[] = [];
    for (const def of ALL_PATCHES) {
      const m = measure(def);
      const loudEnough = m.rmsDb >= -19 || m.peakDb >= -7.5;
      if (!loudEnough || m.rmsDb > -13 || m.peakDb > -3) outside.push(`${def.id}: rms ${m.rmsDb.toFixed(1)} peak ${m.peakDb.toFixed(1)}`);
    }
    expect(outside).toEqual([]);
  }, 1_200_000);
});

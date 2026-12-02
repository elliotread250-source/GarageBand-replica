import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IR_LIBRARY, PEDALS, effectInfo, processorSpecs, setState } from '@gbr/engine';
import { patchSchema } from '@gbr/model';
import { describe, expect, it } from 'vitest';
import { AUDIO_PATCHES, IR_INDEX, PEDAL_NAMES, type PatchDef, applySmart, defaultSmart, findPatch } from './index';

const count = (folder: string) => AUDIO_PATCHES.filter((p) => p.path.join('/') === folder).length;

describe('audio-track patches (spec 16.4)', () => {
  it('has every category with at least the listed number of patches', () => {
    expect(count('Voice')).toBeGreaterThanOrEqual(22);
    expect(count('Acoustic Guitar')).toBe(8);
    expect(count('Electric Guitar and Bass/Clean Guitar')).toBe(12);
    expect(count('Electric Guitar and Bass/Crunch Guitar')).toBe(12);
    expect(count('Electric Guitar and Bass/Distorted Guitar')).toBe(14);
    expect(count('Electric Guitar and Bass/Experimental Guitar')).toBe(8);
    expect(count('Electric Guitar and Bass/Clean Bass')).toBe(6);
    expect(count('Electric Guitar and Bass/Crunch Bass')).toBe(5);
    expect(count('Electric Guitar and Bass/Experimental Bass')).toBe(4);
    expect(count('Drums and Percussion')).toBe(10);
    expect(count('Studio Instruments')).toBe(10);
    expect(new Set(AUDIO_PATCHES.map((p) => p.id)).size).toBe(AUDIO_PATCHES.length);
    expect(findPatch('audio/no-effects')?.name).toBe('No Effects');
  });

  it('names pedals and impulse responses the way the engine does', () => {
    expect([...PEDAL_NAMES]).toEqual(PEDALS.map((p) => p.name));
    for (const [name, index] of Object.entries(IR_INDEX)) expect(IR_LIBRARY[index]?.name, name).toBe(name);
  });

  it('uses only real effects and parameters, and its Smart Controls drive real parameters', () => {
    for (const def of AUDIO_PATCHES) {
      for (const fx of def.effects) {
        expect(effectInfo(fx.typeId), `${def.id}: ${fx.typeId}`).toBeDefined();
        const ids = new Set(processorSpecs(fx.typeId).map((s) => s.id));
        for (const param of Object.keys(fx.state)) expect(ids.has(param), `${def.id}: ${fx.typeId}.${param}`).toBe(true);
      }
      for (const c of def.layout.controls) {
        for (const t of c.targets) {
          if (t.kind !== 'effect') continue;
          const fx = def.effects[t.slot];
          expect(fx, `${def.id}: ${c.id}`).toBeDefined();
          expect(processorSpecs(fx!.typeId).some((s) => s.id === t.param), `${def.id}: ${c.id} -> ${t.param}`).toBe(true);
        }
      }
      expect(def.layout.controls.length).toBeLessThanOrEqual(12);
    }
  });

  it('produces valid patches whose default knobs keep the designed settings', () => {
    for (const def of AUDIO_PATCHES) {
      const applied = applySmart(def, defaultSmart(def));
      expect(patchSchema.safeParse(applied.patch).success, def.id).toBe(true);
      def.effects.forEach((fx, i) => {
        for (const [param, value] of Object.entries(fx.state)) {
          expect(applied.patch.effects[i]!.state[param], `${def.id} ${fx.typeId}.${param}`).toBeCloseTo(value, 4);
        }
      });
      expect(applied.reverbSend ?? 0).toBeCloseTo(def.sends?.reverb ?? 0, 6);
    }
  });

  it('every chain stays finite and audible, with sane level', () => {
    const odd: string[] = [];
    for (const def of AUDIO_PATCHES) {
      const m = measure(def);
      const amped = def.effects.some((p) => p.typeId.endsWith('amp-designer'));
      // Amp patches are trimmed to about -18 dB RMS on the test signal; other chains keep roughly the input level.
      if (!m.finite || m.rmsDb < -45 || m.peakDb > 0 || (amped && Math.abs(m.rmsDb + 18) > 3 && m.peakDb < -8)) odd.push(`${def.id}: rms ${m.rmsDb.toFixed(1)} peak ${m.peakDb.toFixed(1)}`);
    }
    expect(odd).toEqual([]);
  }, 120_000);

  // CALIBRATE=1 rewrites audio-levels.json.
  it.runIf(process.env.CALIBRATE === '1')('calibrates amp patch output trims', () => {
    const file = join(dirname(fileURLToPath(import.meta.url)), 'audio-levels.json');
    const previous = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>;
    const levels: Record<string, number> = {};
    for (const def of AUDIO_PATCHES) {
      if (!def.effects.some((p) => p.typeId.endsWith('amp-designer'))) continue;
      const m = measure(def);
      // The amp's Output slider tops out at +6 dB (trim +12 on the usual -6).
      levels[def.id] = Math.max(-54, Math.min(12, Math.round(((previous[def.id] ?? 0) + Math.min(-18 - m.rmsDb, -6 - m.peakDb)) * 10) / 10));
    }
    writeFileSync(file, `${JSON.stringify(levels, null, 1)}\n`);
  }, 120_000);
});

/** A plucked, decaying saw like a DI guitar (about -29 dB RMS, -15 dB peak), one second through the patch's chain. */
function measure(def: PatchDef) {
  const sr = 44100;
  const ctx = { sampleRate: sr, tempo: 120, playing: true, beat: 0 };
  const chain = def.effects.map((p) => {
    const fx = effectInfo(p.typeId)!.create(sr);
    setState(fx, p.state);
    return fx;
  });
  let sum = 0;
  let peak = 0;
  let n = 0;
  let finite = true;
  for (let b = 0; b < sr / 128; b++) {
    const l = new Float32Array(128);
    const r = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      const t = (b * 128 + i) / sr;
      const env = Math.exp(-((t * 4) % 1) * 3);
      const v = 0.25 * env * ((((t * 110) % 1) * 2 - 1) * 0.7 + Math.sin(2 * Math.PI * 220 * t) * 0.3);
      l[i] = v;
      r[i] = v;
    }
    for (const fx of chain) fx.process(l, r, 128, ctx);
    if (b <= 40) continue;
    for (let i = 0; i < 128; i++) {
      if (!Number.isFinite(l[i]!) || !Number.isFinite(r[i]!)) finite = false;
      sum += l[i]! * l[i]! + r[i]! * r[i]!;
      n += 2;
      peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
    }
  }
  return { finite, rmsDb: 10 * Math.log10(sum / n + 1e-20), peakDb: 20 * Math.log10(peak + 1e-20) };
}

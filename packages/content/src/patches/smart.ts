import type { Patch, Processor } from '@gbr/model';
import type { PatchDef, SmartControl, SmartLayout, SmartTarget } from './types';

const knob = (id: string, label: string, def: number, ...targets: SmartTarget[]): SmartControl => ({ id, label, kind: 'knob', default: def, targets });
const toggle = (id: string, label: string, def: number, ...targets: SmartTarget[]): SmartControl => ({ id, label, kind: 'switch', default: def, targets });
const inst = (param: string, min: number, max: number, curve: 'lin' | 'exp' = 'lin'): SmartTarget => ({ kind: 'instrument', param, min, max, curve });
const send = (which: 'echo' | 'reverb', max = 0.8): SmartTarget => ({ kind: 'send', send: which, min: 0, max });

/** Sampled acoustic instruments (pianos, strings, guitars, world). */
export function samplerLayout(skin: SmartLayout['skin'] = 'wood'): SmartLayout {
  return {
    skin,
    controls: [
      knob('brightness', 'Brightness', 0.75, inst('cutoff', -48, 16)),
      knob('attack', 'Attack', 0.5, inst('attack', 0.1, 10, 'exp')),
      knob('release', 'Release', 0.5, inst('release', 0.1, 10, 'exp')),
      knob('dynamics', 'Dynamics', 0.5, inst('velSens', 0, 2)),
      knob('tune', 'Tune', 0.5, inst('tune', -50, 50)),
      knob('width', 'Stereo Width', 0.67, inst('width', 0, 1.5)),
      knob('echo', 'Echo', 0, send('echo')),
      knob('ambience', 'Ambience', 0.2, send('reverb')),
    ],
  };
}

/** Analog synth face: the classic eleven plus mono/poly. */
export function synthLayout(): SmartLayout {
  return {
    skin: 'aluminium',
    controls: [
      knob('cutoff', 'Cutoff', 0.7, inst('filter1Cutoff', 40, 18000, 'exp')),
      knob('resonance', 'Resonance', 0.15, inst('filter1Res', 0, 0.95)),
      knob('attack', 'Attack', 0.05, inst('ampAttack', 0.0005, 4, 'exp')),
      knob('release', 'Release', 0.3, inst('ampRelease', 0.005, 6, 'exp')),
      knob('glide', 'Glide', 0, inst('glide', 0.001, 1, 'exp')),
      knob('lfoRate', 'LFO Rate', 0.4, inst('lfo1Rate', 0.05, 20, 'exp')),
      knob('lfoDepth', 'LFO Depth', 0, inst('mod1Amount', 0, 0.6)),
      knob('drive', 'Drive', 0, inst('drive', 0, 1)),
      knob('chorus', 'Chorus', 0.2, inst('chorusMix', 0, 1)),
      knob('echo', 'Echo', 0, send('echo')),
      knob('reverb', 'Reverb', 0.15, send('reverb')),
      toggle('mono', 'Mono', 0, inst('voiceMode', 0, 2)),
    ],
  };
}

/** Maps a 0..1 knob position into a target's range. */
export function mapValue(t: SmartTarget, v: number): number {
  const x = Math.max(0, Math.min(1, v));
  if (t.kind === 'send') return t.min + (t.max - t.min) * x;
  if (t.curve === 'exp' && t.min > 0) return t.min * Math.pow(t.max / t.min, x);
  return t.min + (t.max - t.min) * x;
}

/** Inverse of mapValue: where a knob sits for a parameter value. */
export function unmapValue(t: SmartTarget, value: number): number {
  if (t.kind !== 'send' && t.curve === 'exp' && t.min > 0) return Math.log(value / t.min) / Math.log(t.max / t.min);
  return (value - t.min) / (t.max - t.min || 1);
}

export interface AppliedPatch {
  patch: Patch;
  echoSend?: number;
  reverbSend?: number;
}

function targetValue(def: PatchDef, t: SmartTarget): number | undefined {
  if (t.kind === 'instrument') return def.instrument?.state[t.param];
  if (t.kind === 'layer') return def.layer?.state[t.param];
  if (t.kind === 'effect') return def.effects[t.slot]?.state[t.param];
  return def.sends?.[t.send];
}

/**
 * Where each knob starts for a patch: an explicit default from the patch, else the position that reproduces the
 * patch's own parameter value (so the knobs never change a designed sound), else the layout default.
 */
export function defaultSmart(def: PatchDef): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of def.layout.controls) {
    const explicit = def.smartDefaults?.[c.id];
    if (explicit !== undefined) {
      out[c.id] = explicit;
      continue;
    }
    // A knob driving several parameters (a kit's toms) starts where the first one the patch sets sits.
    const t = c.targets.find((x) => targetValue(def, x) !== undefined) ?? c.targets[0];
    let v = c.default;
    if (t?.kind === 'instrument') {
      const value = def.instrument?.state[t.param];
      if (value !== undefined) v = c.kind === 'switch' ? (value > t.min ? 1 : 0) : unmapValue(t, value);
    } else if (t?.kind === 'layer') {
      const value = def.layer?.state[t.param];
      if (value !== undefined) v = c.kind === 'switch' ? (value > t.min ? 1 : 0) : unmapValue(t, value);
    } else if (t?.kind === 'effect') {
      const value = def.effects[t.slot]?.state[t.param];
      if (value !== undefined) v = c.kind === 'switch' ? (value > Math.min(t.min, t.max) ? 1 : 0) : unmapValue(t, value);
    } else if (t?.kind === 'send') {
      const value = def.sends?.[t.send];
      if (value !== undefined) v = unmapValue(t, value);
    }
    out[c.id] = Math.max(0, Math.min(1, v));
  }
  return out;
}

/** Applies Smart Control values to a patch's processors (and returns the send levels they set). */
export function applySmart(def: PatchDef, smartIn?: Record<string, number>): AppliedPatch {
  const smart = { ...defaultSmart(def), ...smartIn };
  const instrument: Processor | null = def.instrument ? { ...def.instrument, state: { ...def.instrument.state } } : null;
  const fallback: Processor | null = def.fallback ? { ...def.fallback, state: { ...def.fallback.state } } : null;
  const effects = def.effects.map((e) => ({ ...e, state: { ...e.state } }));
  const layer: Processor | null = def.layer ? { ...def.layer, state: { ...def.layer.state } } : null;
  let echoSend = def.sends?.echo;
  let reverbSend = def.sends?.reverb;
  for (const control of def.layout.controls) {
    const value = smart[control.id] ?? control.default;
    for (const t of control.targets) {
      const mapped = mapValue(t, value);
      if (t.kind === 'instrument') {
        // A switch that is on keeps the patch's own "on" value (e.g. legato rather than plain mono).
        const original = def.instrument?.state[t.param];
        const on = original !== undefined && original > t.min ? original : t.max;
        const v = control.kind === 'switch' ? (value >= 0.5 ? on : t.min) : mapped;
        if (instrument) instrument.state[t.param] = v;
        // Synth fallbacks follow controls they share names with.
        if (fallback && instrument?.typeId === fallback.typeId) fallback.state[t.param] = v;
      } else if (t.kind === 'layer') {
        if (layer) layer.state[t.param] = mapped;
      } else if (t.kind === 'effect') {
        const fx = effects[t.slot];
        if (fx) fx.state[t.param] = mapped;
      } else if (t.send === 'echo') echoSend = mapped;
      else reverbSend = mapped;
    }
  }
  const values: Record<string, number> = {};
  for (const c of def.layout.controls) values[c.id] = smart[c.id] ?? c.default;
  return {
    patch: { patchId: def.id, name: def.name, category: def.path[0] ?? '', instrument, effects, smart: values, fallback, arp: def.arp ? { ...def.arp, state: { ...def.arp.state } } : null, layer },
    echoSend,
    reverbSend,
  };
}

export { knob, toggle, inst, send };

/**
 * Moves Smart Controls on a patch that is already on a track: only the parameters and sends the controls drive
 * change; everything else (plug-ins added later, other parameters) is kept.
 */
export function applySmartToPatch(patch: Patch, def: PatchDef, values: Record<string, number>): AppliedPatch {
  const instrument = patch.instrument ? { ...patch.instrument, state: { ...patch.instrument.state } } : null;
  const fallback = patch.fallback ? { ...patch.fallback, state: { ...patch.fallback.state } } : patch.fallback ?? null;
  const effects = patch.effects.map((e) => ({ ...e, state: { ...e.state } }));
  const layer = patch.layer ? { ...patch.layer, state: { ...patch.layer.state } } : (patch.layer ?? null);
  let echoSend: number | undefined;
  let reverbSend: number | undefined;
  const smart = { ...patch.smart };
  for (const control of def.layout.controls) {
    if (!(control.id in values)) continue;
    const value = Math.max(0, Math.min(1, values[control.id]!));
    smart[control.id] = value;
    for (const t of control.targets) {
      const mapped = mapValue(t, value);
      if (t.kind === 'instrument') {
        const original = def.instrument?.state[t.param];
        const on = original !== undefined && original > t.min ? original : t.max;
        const v = control.kind === 'switch' ? (value >= 0.5 ? on : t.min) : mapped;
        if (instrument) instrument.state[t.param] = v;
        if (fallback && instrument?.typeId === fallback.typeId) fallback.state[t.param] = v;
      } else if (t.kind === 'layer') {
        if (layer) layer.state[t.param] = mapped;
      } else if (t.kind === 'effect') {
        const fx = effects[t.slot];
        if (fx) fx.state[t.param] = mapped;
      } else if (t.send === 'echo') echoSend = mapped;
      else reverbSend = mapped;
    }
  }
  return { patch: { ...patch, instrument, fallback, effects, smart, layer }, echoSend, reverbSend };
}

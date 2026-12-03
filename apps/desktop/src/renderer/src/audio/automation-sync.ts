import { mapValue } from '@gbr/content';
import { type AutomationLaneConfig, TARGET, evaluateAutomation, processorSpecs } from '@gbr/engine';
import type { AutomationLane, Patch, Project, Track } from '@gbr/model';
import { defForPatch } from '../state/patches';

/** Knob lanes are sampled this many times per segment, so curved parameter maps (cutoff, release) stay smooth. */
const SMART_STEPS = 12;

const triples = (pts: readonly { tick: number; value: number; curve: number }[]) => {
  const out = new Float64Array(pts.length * 3);
  pts.forEach((p, i) => out.set([p.tick, p.value, p.curve], i * 3));
  return out;
};

/** A knob lane resampled into the knob's own 0..1 positions (straight segments between samples). */
function sampleKnob(lane: AutomationLane): { tick: number; value: number }[] {
  const pts = lane.points;
  if (pts.length <= 1) return pts.map((p) => ({ tick: p.tick, value: p.value }));
  const src = triples(pts);
  const out: { tick: number; value: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!.tick;
    const b = pts[i + 1]!.tick;
    for (let k = 0; k < SMART_STEPS; k++) {
      const t = a + ((b - a) * k) / SMART_STEPS;
      out.push({ tick: t, value: evaluateAutomation(src, t) });
    }
  }
  out.push({ tick: pts[pts.length - 1]!.tick, value: pts[pts.length - 1]!.value });
  return out;
}

/** The engine lanes for a track's (or master's) automation, in engine units, with Smart Controls mapped to what they drive. */
export function engineLanes(lanes: readonly AutomationLane[], patch: Patch | null, type: Track['type'] | 'master', instrumentTypeId: string | null): AutomationLaneConfig[] {
  const out: AutomationLaneConfig[] = [];
  const paramLane = (target: number, typeId: string | undefined, id: string, pts: Float64Array) => {
    if (!typeId) return;
    const index = processorSpecs(typeId).findIndex((p) => p.id === id);
    if (index >= 0) out.push({ target: { kind: 'param', target, index }, points: pts });
  };
  for (const lane of lanes) {
    if (lane.points.length === 0) continue;
    const pts = triples(lane.points);
    const p = lane.param;
    if (p === 'volume') out.push({ target: { kind: 'strip', field: 'gainDb' }, points: pts });
    else if (p === 'pan') out.push({ target: { kind: 'strip', field: 'pan' }, points: triples(lane.points.map((x) => ({ ...x, value: x.value / 64 }))) });
    else if (p === 'echo' || p === 'reverb') out.push({ target: { kind: 'strip', field: p }, points: pts });
    else if (p.startsWith('inst:')) {
      // Only when the engine runs the patch's own instrument (not its synth stand-in).
      if (patch?.instrument && patch.instrument.typeId === instrumentTypeId) paramLane(TARGET.instrument, instrumentTypeId, p.slice(5), pts);
    } else if (p.startsWith('fx:')) {
      const [, slot, id] = p.split(':');
      const n = Number(slot);
      paramLane(TARGET.effect + n, patch?.effects[n]?.typeId, id ?? '', pts);
    } else if (p.startsWith('smart:') && patch && type !== 'master') {
      const control = defForPatch(patch, type).layout.controls.find((c) => c.id === p.slice(6));
      if (!control) continue;
      const knob = sampleKnob(lane);
      for (const target of control.targets) {
        const mapped = (v: number) => mapValue(target, v);
        const line = triples(knob.map((k) => ({ tick: k.tick, value: mapped(k.value), curve: 0 })));
        if (target.kind === 'send') out.push({ target: { kind: 'strip', field: target.send }, points: line });
        else if (target.kind === 'instrument' && patch.instrument?.typeId === instrumentTypeId) paramLane(TARGET.instrument, instrumentTypeId ?? undefined, target.param, line);
        else if (target.kind === 'effect') paramLane(TARGET.effect + target.slot, patch.effects[target.slot]?.typeId, target.param, line);
      }
    }
  }
  return out;
}

/** A key that changes whenever what the engine should automate changes. */
export function automationKey(lanes: readonly AutomationLane[], on: boolean, patch: Patch | null, instrumentTypeId: string | null): string {
  if (!on || lanes.every((l) => l.points.length === 0)) return '';
  return JSON.stringify([lanes, instrumentTypeId, patch?.instrument?.typeId, patch?.effects.map((e) => e.typeId), patch?.patchId]);
}

export function masterLanes(doc: Project): AutomationLaneConfig[] {
  return engineLanes(doc.master.automation.filter((l) => l.param === 'volume' || l.param === 'pan'), null, 'master', null);
}

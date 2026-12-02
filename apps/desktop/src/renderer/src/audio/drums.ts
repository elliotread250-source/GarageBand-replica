import type { Patch } from '@gbr/model';

/** Drum kits and drum machines play fixed pieces, so they never follow the transposition track. */
export function isDrumPatch(patch: Patch): boolean {
  const inst = patch.instrument;
  if (!inst) return false;
  return inst.typeId === 'drumkit' || inst.typeId === 'drum-machine' || (inst.typeId === 'sampler' && inst.state.bank === 128);
}

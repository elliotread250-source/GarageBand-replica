import type { Processor } from '@gbr/model';
import type { PatchDef, SmartControl } from './types';

/** Master-track patches (spec 16.4): EQ, compressor, limiter and width, with optional colour. */
const controls: SmartControl[] = [
  { id: 'low', label: 'Low', kind: 'knob', default: 0.5, targets: [{ kind: 'effect', slot: 0, param: 'lsGain', min: -6, max: 6 }] },
  { id: 'mid', label: 'Mid', kind: 'knob', default: 0.5, targets: [{ kind: 'effect', slot: 0, param: 'p2Gain', min: -6, max: 6 }] },
  { id: 'high', label: 'High', kind: 'knob', default: 0.5, targets: [{ kind: 'effect', slot: 0, param: 'hsGain', min: -6, max: 6 }] },
  { id: 'compression', label: 'Compression', kind: 'knob', default: 0.3, targets: [{ kind: 'effect', slot: 1, param: 'threshold', min: 0, max: -30 }, { kind: 'effect', slot: 1, param: 'ratio', min: 1.2, max: 4 }] },
  { id: 'limiter', label: 'Limiter', kind: 'knob', default: 0.2, targets: [{ kind: 'effect', slot: 2, param: 'gain', min: 0, max: 9 }] },
  { id: 'width', label: 'Width', kind: 'knob', default: 0.5, targets: [{ kind: 'effect', slot: 3, param: 'spread', min: 0.5, max: 1.5 }] },
];

interface Tone {
  low?: number;
  mid?: number;
  high?: number;
  thr?: number;
  ratio?: number;
  limit?: number;
  width?: number;
  extra?: Processor[];
}

function master(name: string, t: Tone): PatchDef {
  const effects: Processor[] = [
    { typeId: 'channel-eq', state: { hpOn: 1, hpFreq: 25, lsOn: 1, lsFreq: 90, lsGain: t.low ?? 0, p2On: 1, p2Freq: 900, p2Gain: t.mid ?? 0, p2Q: 0.7, hsOn: 1, hsFreq: 10000, hsGain: t.high ?? 0 } },
    { typeId: 'compressor', state: { threshold: t.thr ?? -9, ratio: t.ratio ?? 2, attack: 20, release: 150, knee: 8, autoGain: 1, model: 3 } },
    { typeId: 'limiter', state: { gain: t.limit ?? 1.8, ceiling: -0.3, release: 120 } },
    { typeId: 'direction-mixer', state: { spread: t.width ?? 1 } },
    ...(t.extra ?? []),
  ];
  return {
    id: `master/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    path: ['Master'],
    trackType: 'master',
    icon: 'master',
    keywords: ['master', 'mastering'],
    instrument: null,
    effects,
    layout: { skin: 'rack', controls },
  };
}

export const MASTER_PATCHES: PatchDef[] = [
  { ...master('Factory Default', { thr: 0, ratio: 1, limit: 0 }), effects: [] },
  master('Pop Master', { low: 1.5, high: 2, thr: -12, ratio: 2.5, limit: 4 }),
  master('Rock Master', { low: 1, mid: 1, high: 1.5, thr: -14, ratio: 3, limit: 5 }),
  master('Hip Hop Master', { low: 3, mid: -1, high: 1, thr: -12, ratio: 3, limit: 5 }),
  master('EDM Loud', { low: 2.5, high: 2.5, thr: -16, ratio: 4, limit: 8, width: 1.2 }),
  master('Acoustic Open', { low: -0.5, high: 1.5, thr: -8, ratio: 1.6, limit: 1.5, width: 1.1 }),
  master('Jazz Natural', { thr: -6, ratio: 1.5, limit: 1 }),
  master('Classical Wide', { thr: -4, ratio: 1.3, limit: 0.5, width: 1.25 }),
  master('Lo-Fi Tape', { low: 1, high: -4, thr: -14, ratio: 3, limit: 3, extra: [{ typeId: 'tape-delay', state: { sync: 0, time: 10, feedback: 0, wow: 0.5, flutter: 0.6, saturation: 0.6, mix: 0.08 } }, { typeId: 'bitcrusher', state: { bits: 14, downsample: 2, mix: 0.4 } }] }),
  master('Vintage Warm', { low: 1.5, high: -1.5, thr: -10, ratio: 2, limit: 3, extra: [{ typeId: 'overdrive', state: { drive: 2, tone: 9000, level: -2 } }] }),
  master('Bright & Airy', { high: 3, thr: -10, ratio: 2, limit: 3, extra: [{ typeId: 'exciter', state: { freq: 8000, harmonics: 0.2 } }] }),
  master('Bass Heavy', { low: 4, mid: -1, thr: -12, ratio: 2.5, limit: 4 }),
  master('Radio Ready', { low: 1, mid: 1.5, high: 2, thr: -18, ratio: 4, limit: 7 }),
  master('Podcast Voice Master', { low: -2, mid: 2, high: 1.5, thr: -18, ratio: 3, limit: 6, width: 0.6 }),
  master('Live Room', { thr: -8, ratio: 2, limit: 2, width: 1.15, extra: [{ typeId: 'reverb', state: { size: 0.4, decay: 0.8, mix: 0.08 } }] }),
  master('Clean Limiter Only', { thr: 0, ratio: 1, limit: 3 }),
];

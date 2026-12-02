import type { Patch, Processor } from '@gbr/model';

/** Where a Smart Control writes: an instrument or effect parameter, or a track send. */
export type SmartTarget =
  | { kind: 'instrument'; param: string; min: number; max: number; curve?: 'lin' | 'exp' }
  | { kind: 'layer'; param: string; min: number; max: number; curve?: 'lin' | 'exp' }
  | { kind: 'effect'; slot: number; param: string; min: number; max: number; curve?: 'lin' | 'exp' }
  | { kind: 'send'; send: 'echo' | 'reverb'; min: number; max: number };

export interface SmartControl {
  id: string;
  label: string;
  kind: 'knob' | 'switch';
  /** 0..1 */
  default: number;
  targets: SmartTarget[];
}

export type PanelSkin = 'wood' | 'aluminium' | 'cream' | 'tolex' | 'console' | 'rack';

export interface SmartLayout {
  skin: PanelSkin;
  controls: SmartControl[];
}

export interface PatchDef {
  id: string;
  name: string;
  /** Library path: ["Piano"], ["Synthesizer", "Bass"], ["Legacy", "General MIDI"]. */
  path: string[];
  trackType: 'instrument' | 'audio' | 'drummer' | 'master';
  icon: string;
  keywords: string[];
  instrument: Processor | null;
  fallback?: Processor | null;
  /** Arpeggiator in front of the instrument (spec 13.17 patches have it on). */
  arp?: Processor | null;
  /** A second instrument layered with the first. */
  layer?: Processor | null;
  effects: Processor[];
  layout: SmartLayout;
  /** Starting knob positions (0..1) that differ from what the patch's own parameters imply. */
  smartDefaults?: Record<string, number>;
  /** Track send levels this patch sets (0..1). */
  sends?: { echo?: number; reverb?: number };
  /** Audio patches for guitar and bass turn on the track's input noise gate at this threshold (dB). */
  inputGate?: number;
  /** True for patches the user saved. */
  user?: boolean;
}

export type { Patch, Processor };

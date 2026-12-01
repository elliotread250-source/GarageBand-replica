import { DEFAULT_TEMPO, type KeySignature, type TimeSignature } from '@gbr/shared';
import { create } from 'zustand';
import type { TemplateId } from './ui';

/**
 * The open project as the shell sees it. Phase 0 keeps only the header facts;
 * the full document model (@gbr/model) takes this over in Phase 2.
 */
interface ProjectState {
  name: string;
  template: TemplateId;
  tempo: number;
  key: KeySignature;
  timeSignature: TimeSignature;
  dirty: boolean;
  create(opts: { template: TemplateId; tempo: number; key: KeySignature; timeSignature: TimeSignature }): void;
}

export const useProject = create<ProjectState>((set) => ({
  name: 'Untitled',
  template: 'empty',
  tempo: DEFAULT_TEMPO,
  key: { root: 0, mode: 'major' },
  timeSignature: { numerator: 4, denominator: 4 },
  dirty: false,
  create: (opts) => set({ ...opts, name: 'Untitled', dirty: false }),
}));

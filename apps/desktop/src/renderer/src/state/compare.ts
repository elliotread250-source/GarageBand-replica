import { create } from 'zustand';

/** Compare: the selected track plays its patch as saved while this is on (engine only; the document is untouched). */
export const useCompare = create<{ trackId: string | null }>(() => ({ trackId: null }));

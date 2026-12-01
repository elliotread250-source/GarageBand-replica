/** Short random ids for tracks, regions and notes. Tests can swap in a counter for stable output. */
let generator: () => string = () => {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 12);
  return Math.random().toString(36).slice(2, 14);
};

export function newId(prefix: string): string {
  return `${prefix}${generator()}`;
}

/** Replaces the id generator (tests only). Returns a function that restores the previous one. */
export function setIdGenerator(fn: () => string): () => void {
  const previous = generator;
  generator = fn;
  return () => {
    generator = previous;
  };
}

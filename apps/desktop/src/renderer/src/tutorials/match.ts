/** Pure checks the tutorials use to recognise what was played. */

export const pitchClass = (note: number): number => ((note % 12) + 12) % 12;

export const BLACK_PITCH_CLASSES: ReadonlySet<number> = new Set([1, 3, 6, 8, 10]);

/** True if the pitch classes in `wanted` were played in this order (other notes in between are fine). */
export function playedInOrder(notes: readonly number[], wanted: readonly number[]): boolean {
  let i = 0;
  for (const n of notes) {
    if (i < wanted.length && pitchClass(n) === wanted[i]) i++;
  }
  return i >= wanted.length;
}

/** True if the tune was played with its notes moving the right way (the same shape in any octave or key). */
export function playedTune(notes: readonly number[], tune: readonly number[]): boolean {
  if (tune.length === 0) return true;
  if (notes.length < tune.length) return false;
  const shape = tune.slice(1).map((n, i) => n - tune[i]!);
  // Allow at most one wrong or extra note per eight played, so a slip does not mean starting again.
  for (let start = 0; start + tune.length <= notes.length; start++) {
    let i = start + 1;
    let k = 0;
    let slips = 0;
    const allowed = Math.floor(tune.length / 8);
    while (k < shape.length && i < notes.length) {
      if (notes[i]! - notes[i - 1]! === shape[k]) {
        k++;
        i++;
      } else if (slips < allowed && i + 1 < notes.length && notes[i + 1]! - notes[i - 1]! === shape[k]) {
        slips++;
        i += 2;
        k++;
      } else break;
    }
    if (k === shape.length && pitchClass(notes[start]!) === pitchClass(tune[0]!)) return true;
  }
  return false;
}

/** True if some set of held notes contained all of these pitch classes at once. */
export function heldTogether(chords: readonly (readonly number[])[], wanted: readonly number[]): boolean {
  return chords.some((c) => {
    const pcs = new Set(c.map(pitchClass));
    return wanted.every((p) => pcs.has(p));
  });
}

/** True if the values went above and below where they started (octave or velocity buttons pressed both ways). */
export function movedBothWays(values: readonly number[]): boolean {
  if (values.length < 2) return false;
  let up = false;
  let down = false;
  for (let i = 1; i < values.length; i++) {
    if (values[i]! > values[i - 1]!) up = true;
    if (values[i]! < values[i - 1]!) down = true;
  }
  return up && down;
}

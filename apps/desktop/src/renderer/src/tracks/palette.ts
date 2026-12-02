import type { IconName } from '@gbr/ui-kit';

/** Assign Track Colour: twelve named colours (palette indexes 0 to 11). */
export const TRACK_COLOURS: readonly { name: string; hue: number; sat: number }[] = [
  { name: 'red', hue: 2, sat: 62 },
  { name: 'orange', hue: 28, sat: 70 },
  { name: 'yellow', hue: 46, sat: 72 },
  { name: 'green', hue: 118, sat: 45 },
  { name: 'teal', hue: 168, sat: 50 },
  { name: 'cyan', hue: 192, sat: 60 },
  { name: 'blue', hue: 214, sat: 62 },
  { name: 'indigo', hue: 240, sat: 48 },
  { name: 'purple', hue: 276, sat: 46 },
  { name: 'pink', hue: 326, sat: 55 },
  { name: 'brown', hue: 26, sat: 32 },
  { name: 'grey', hue: 220, sat: 6 },
];

/** A palette colour as CSS, at a lightness. */
export function paletteCss(index: number, lightness = 46): string {
  const c = TRACK_COLOURS[index % TRACK_COLOURS.length]!;
  return `hsl(${c.hue} ${c.sat}% ${lightness}%)`;
}

/** Region body and title-strip colours for a track colour. */
export function paletteRegion(index: number): [string, string] {
  return [paletteCss(index, 42), paletteCss(index, 30)];
}

/** Change Icon: the icons a track can show. */
export const TRACK_ICON_CHOICES: readonly IconName[] = ['keys', 'guitar', 'drum', 'mic', 'wave', 'note', 'loop', 'headphones', 'metronome', 'knob', 'star', 'heart'];

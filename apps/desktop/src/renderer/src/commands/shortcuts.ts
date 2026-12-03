import { COMMAND_DEFS } from './definitions';

const CODE_NAMES: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'NumpadEnter', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab',
  Escape: 'Escape', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Comma: ',', Period: '.', Slash: '/', Backquote: '`', BracketLeft: '[',
  BracketRight: ']', Semicolon: ';', Quote: "'", Minus: '-', Equal: '=', Backslash: '\\', NumpadMultiply: 'Numpad*',
  NumpadAdd: 'Numpad+', NumpadSubtract: 'Numpad-', NumpadDecimal: 'Numpad.', NumpadDivide: 'Numpad/',
};

/** Physical key name for a keyboard event, independent of layout and Shift state. */
export function keyNameFromCode(code: string): string | null {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code;
  if (/^F\d{1,2}$/.test(code)) return code;
  return CODE_NAMES[code] ?? null;
}

export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  getModifierState?: (key: string) => boolean;
}

/**
 * Builds a canonical chord such as "Ctrl+Alt+Shift+Backspace".
 * AltGr reports as Ctrl+Alt on Windows; it is treated as "no chord" so typing
 * accented characters never fires a command.
 */
export function chordFromEvent(e: KeyLike): string | null {
  if (e.getModifierState?.('AltGraph')) return null;
  const key = keyNameFromCode(e.code);
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/** Normalises user-typed or stored chords to the canonical modifier order. */
export function normalizeChord(chord: string): string {
  const parts = chord === '+' ? ['+'] : chord.split('+').map((p) => p.trim()).filter(Boolean);
  const key = parts.pop() ?? '';
  const mods = new Set(parts.map((m) => m.toLowerCase()));
  const out: string[] = [];
  if (mods.has('ctrl')) out.push('Ctrl');
  if (mods.has('alt')) out.push('Alt');
  if (mods.has('shift')) out.push('Shift');
  out.push(key.length === 1 ? key.toUpperCase() : key);
  return out.join('+');
}

/** chord -> command id, with user remaps applied over the defaults. */
export function buildKeymap(overrides: Record<string, string> = {}): Map<string, string> {
  const map = new Map<string, string>();
  for (const def of COMMAND_DEFS) {
    const custom = overrides[def.id];
    const keys = custom !== undefined ? (custom ? [custom] : []) : (def.keys ?? []);
    for (const k of keys) map.set(normalizeChord(k), def.id);
  }
  return map;
}

export function primaryShortcut(id: string, overrides: Record<string, string> = {}): string | undefined {
  const custom = overrides[id];
  if (custom !== undefined) return custom || undefined;
  return COMMAND_DEFS.find((d) => d.id === id)?.keys?.[0];
}

export function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset'].includes(target.type);
  }
  return target instanceof HTMLSelectElement;
}

const SLIDER_KEYS = new Set(['Left', 'Right', 'Up', 'Down', 'Home', 'End', 'PageUp', 'PageDown']);

/** Arrow, Home, End and Page keys move a focused slider (track volume, Smart Controls) instead of running commands. */
export function isSliderKey(chord: string, target: EventTarget | null): boolean {
  return SLIDER_KEYS.has(chord) && target instanceof HTMLElement && target.matches('input[type="range"], [role="slider"]');
}

/** Chords that must keep their native meaning inside text fields. */
const TEXT_EDITING = new Set(['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Ctrl+Left', 'Ctrl+Right', 'Ctrl+Backspace']);

/** Should this chord reach the command system given where focus is? */
export function chordAllowedInTarget(chord: string, textFocused: boolean): boolean {
  if (!textFocused) return true;
  if (TEXT_EDITING.has(chord)) return false;
  // Single keys and Shift+key type characters; Alt alone may compose characters too.
  return chord.startsWith('Ctrl+') || /^F\d{1,2}$/.test(chord);
}

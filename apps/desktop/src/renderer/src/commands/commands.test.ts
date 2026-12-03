import { describe, expect, it } from 'vitest';
import { hasString } from '../i18n';
import { COMMAND_DEFS, COMMAND_IDS } from './definitions';
import { MENUS, menuCommandIds } from './menus';
import { buildKeymap, chordAllowedInTarget, chordFromEvent, normalizeChord } from './shortcuts';

const ev = (code: string, mods: Partial<{ ctrl: boolean; alt: boolean; shift: boolean; altGr: boolean }> = {}) => ({
  code,
  ctrlKey: Boolean(mods.ctrl),
  altKey: Boolean(mods.alt),
  shiftKey: Boolean(mods.shift),
  metaKey: false,
  getModifierState: (k: string) => k === 'AltGraph' && Boolean(mods.altGr),
});

describe('command definitions', () => {
  it('has unique ids and a title string for every command', () => {
    expect(COMMAND_IDS.size).toBe(COMMAND_DEFS.length);
    const missing = COMMAND_DEFS.filter((d) => !hasString(`cmd.${d.id}`)).map((d) => d.id);
    expect(missing).toEqual([]);
  });

  it('never binds one chord to two commands', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const d of COMMAND_DEFS) {
      for (const k of d.keys ?? []) {
        const n = normalizeChord(k);
        if (seen.has(n)) clashes.push(`${n}: ${seen.get(n)} vs ${d.id}`);
        seen.set(n, d.id);
      }
    }
    expect(clashes).toEqual([]);
  });
});

describe('menus', () => {
  it('contains the nine menus in order', () => {
    expect(MENUS.map((m) => m.id)).toEqual(['file', 'edit', 'track', 'record', 'mix', 'share', 'view', 'window', 'help']);
  });
  it('only references defined commands', () => {
    expect(menuCommandIds().filter((id) => !COMMAND_IDS.has(id))).toEqual([]);
  });
});

describe('shortcuts', () => {
  const keymap = buildKeymap();
  it('maps the spec shortcuts', () => {
    expect(keymap.get(chordFromEvent(ev('KeyY'))!)).toBe('view.library');
    expect(keymap.get(chordFromEvent(ev('KeyB'))!)).toBe('view.smartControls');
    expect(keymap.get(chordFromEvent(ev('KeyE'))!)).toBe('view.editor');
    expect(keymap.get(chordFromEvent(ev('KeyO'))!)).toBe('view.loopBrowser');
    expect(keymap.get(chordFromEvent(ev('Slash', { shift: true }))!)).toBe('view.quickHelp');
    expect(keymap.get(chordFromEvent(ev('KeyP', { ctrl: true, alt: true }))!)).toBe('view.notePad');
    expect(keymap.get(chordFromEvent(ev('Backspace', { ctrl: true, alt: true, shift: true }))!)).toBe('mix.deleteAutomation');
    expect(keymap.get(chordFromEvent(ev('Comma', { ctrl: true }))!)).toBe('app.settings');
    expect(keymap.get(chordFromEvent(ev('Space'))!)).toBe('transport.playStop');
    expect(keymap.get(chordFromEvent(ev('NumpadMultiply'))!)).toBe('transport.record');
    expect(keymap.get(chordFromEvent(ev('Backquote'))!)).toBe('view.catchPlayhead');
  });
  it('treats AltGr as typing, not Ctrl+Alt', () => {
    expect(chordFromEvent(ev('KeyP', { ctrl: true, alt: true, altGr: true }))).toBeNull();
  });
  it('keeps single keys and clipboard chords out of commands while typing', () => {
    expect(chordAllowedInTarget('A', true)).toBe(false);
    expect(chordAllowedInTarget('Shift+D', true)).toBe(false);
    expect(chordAllowedInTarget('Ctrl+C', true)).toBe(false);
    expect(chordAllowedInTarget('Ctrl+S', true)).toBe(true);
    expect(chordAllowedInTarget('A', false)).toBe(true);
  });
  it('applies user remaps and unbinding', () => {
    const custom = buildKeymap({ 'view.library': 'Ctrl+Shift+L', 'view.editor': '' });
    expect(custom.get('Ctrl+Shift+L')).toBe('view.library');
    expect(custom.get('Y')).toBeUndefined();
    expect(custom.get('E')).toBeUndefined();
  });
});

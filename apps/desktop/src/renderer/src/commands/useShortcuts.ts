import { useEffect, useMemo } from 'react';
import { useDialogQueue } from '../state/dialogs';
import { useUi } from '../state/ui';
import { lastArea } from '../state/focus-area';
import { usePianoRoll } from '../editors/piano-roll-state';
import { runCommand } from './registry';
import { buildKeymap, chordAllowedInTarget, chordFromEvent, isSliderKey, isTextTarget } from './shortcuts';

/** Routes key presses to commands for the whole window. */
export function useShortcuts(): void {
  const overrides = useUi((s) => s.settings?.shortcuts);
  const keymap = useMemo(() => buildKeymap(overrides ?? {}), [overrides]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const chord = chordFromEvent(e);
      if (!chord) return;
      const ui = useUi.getState();
      // Modal dialogs and the chooser own the keyboard, apart from app-level Ctrl chords.
      const modal = ui.dialog !== null || ui.view === 'chooser' || useDialogQueue.getState().current !== null || document.querySelector('[role="menu"]') !== null;
      if (modal && !chord.startsWith('Ctrl+') && !/^F\d{1,2}$/.test(chord)) return;
      if (!chordAllowedInTarget(chord, isTextTarget(e.target))) return;
      if (isSliderKey(chord, e.target)) return;
      // Keys go to the Piano Roll when it was the last thing clicked, even if a button took focus since.
      const pianoRoll = usePianoRoll.getState().keyHandler;
      const inEditor = e.target instanceof HTMLElement && e.target.closest('[data-testid="pane-editor"]') !== null;
      if (pianoRoll && !modal && !isTextTarget(e.target) && (inEditor || lastArea() === 'editor')) {
        pianoRoll(e);
        if (e.defaultPrevented) return;
      }
      // Space and Enter keep their meaning on focused buttons and other controls.
      if ((chord === 'Space' || chord === 'Enter') && e.target instanceof HTMLElement && e.target.closest('button, [role="button"], a, summary, [role="menuitem"], [role="option"], [role="tab"]')) return;
      const id = keymap.get(chord);
      if (!id) return;
      if (runCommand(id)) {
        e.preventDefault();
        e.stopPropagation();
      } else if (chord.startsWith('Ctrl+')) {
        // Known but unavailable: still swallow so Chromium defaults (reload, print, zoom) never fire.
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keymap]);
}

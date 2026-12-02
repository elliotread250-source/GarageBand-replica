/**
 * Where the user last clicked: keys then go to that part of the window even when nothing there has keyboard
 * focus (after clicking a button, for instance), so shortcuts work without clicking the background first.
 */
export type Area = 'editor' | 'tracks' | 'other';
let last: Area = 'other';

export function lastArea(): Area {
  return last;
}

/** Remembers the clicked area, and lets go of mouse-clicked buttons so the keyboard stays with the app. */
export function startFocusTracking(): void {
  window.addEventListener(
    'pointerdown',
    (e) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('[data-testid="pane-editor"]')) last = 'editor';
      else if (el?.closest?.('[data-testid="tracks-area"]')) last = 'tracks';
      else if (el?.closest?.('[role="dialog"], [role="menu"]')) return;
      else last = 'other';
    },
    true,
  );
  window.addEventListener(
    'click',
    (e) => {
      // Keyboard-activated clicks (detail 0) keep focus for keyboard users.
      if (e.detail === 0) return;
      const el = (e.target as HTMLElement | null)?.closest?.('button, [role="button"], [role="tab"], input[type="range"], input[type="checkbox"], input[type="radio"]') as HTMLElement | null;
      if (!el || el.closest('[role="dialog"], [role="menu"], [data-keep-focus], [data-testid="musical-typing"]')) return;
      el.blur();
    },
    true,
  );
}

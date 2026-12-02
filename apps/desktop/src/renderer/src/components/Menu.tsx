import { Icon } from '@gbr/ui-kit';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { commandLabel, isChecked, isEnabled, isImplemented, runCommand } from '../commands/registry';
import { primaryShortcut } from '../commands/shortcuts';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import styles from './Menu.module.css';

/** A resolved menu row. Menus from commands/menus.ts are converted to these, and context menus build them directly. */
export type MenuEntry =
  | { kind: 'command'; id: string }
  | { kind: 'action'; label: string; run: () => void; enabled?: boolean; checked?: boolean; shortcut?: string }
  | { kind: 'label'; label: string }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; items: MenuEntry[] };

interface MenuListProps {
  items: MenuEntry[];
  x: number;
  y: number;
  /** Called when this menu level is dismissed (Escape, Left arrow in a submenu, click outside). */
  onClose: () => void;
  /** Called after an item runs: closes every level. Defaults to onClose. */
  onDone?: () => void;
  /** Arrow left/right at the top level (used by the menu bar to switch menus). */
  onNavigate?: (dir: -1 | 1) => void;
  depth?: number;
}

function rowState(item: MenuEntry, overrides: Record<string, string>) {
  if (item.kind === 'command') {
    const implemented = isImplemented(item.id);
    return {
      label: commandLabel(item.id) ?? t(`cmd.${item.id}`),
      enabled: implemented && isEnabled(item.id),
      checked: isChecked(item.id),
      shortcut: primaryShortcut(item.id, overrides),
      title: implemented ? undefined : t('common.notAvailable'),
    };
  }
  if (item.kind === 'action') {
    return { label: item.label, enabled: item.enabled !== false, checked: Boolean(item.checked), shortcut: item.shortcut, title: undefined };
  }
  if (item.kind === 'submenu') return { label: item.label, enabled: item.items.length > 0, checked: false, shortcut: undefined, title: undefined };
  return { label: item.kind === 'label' ? item.label : '', enabled: false, checked: false, shortcut: undefined, title: undefined };
}

export function MenuList({ items, x, y, onClose, onDone, onNavigate, depth = 0 }: MenuListProps) {
  const done = onDone ?? onClose;
  const ref = useRef<HTMLDivElement>(null);
  const overrides = useUi((s) => s.settings?.shortcuts) ?? {};
  const [active, setActive] = useState(-1);
  const [openSub, setOpenSub] = useState(-1);
  const [pos, setPos] = useState({ x, y });

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = Math.max(4, Math.min(x, window.innerWidth - r.width - 4));
    const ny = Math.max(4, Math.min(y, window.innerHeight - r.height - 4));
    setPos({ x: nx, y: ny });
  }, [x, y, items]);

  // Every menu level takes focus when it opens, so Escape and the arrow keys act on the menu the user sees.
  useEffect(() => {
    ref.current?.focus();
  }, []);
  // When a submenu closes (by key or by hovering another item), focus returns here.
  useEffect(() => {
    if (openSub < 0) ref.current?.focus();
  }, [openSub]);

  const selectable = (i: number) => {
    const it = items[i];
    return Boolean(it && it.kind !== 'separator' && it.kind !== 'label' && rowState(it, overrides).enabled);
  };
  const step = (from: number, dir: 1 | -1) => {
    for (let n = 1; n <= items.length; n++) {
      const i = (from + dir * n + items.length * 2) % items.length;
      if (selectable(i)) return i;
    }
    return -1;
  };
  const activate = (i: number) => {
    const it = items[i];
    if (!it || !selectable(i)) return;
    if (it.kind === 'submenu') {
      setOpenSub(i);
      return;
    }
    done();
    if (it.kind === 'command') runCommand(it.id);
    else if (it.kind === 'action') it.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowDown': setActive((a) => step(a, 1)); break;
      case 'ArrowUp': setActive((a) => step(a < 0 ? 0 : a, -1)); break;
      case 'Home': setActive(step(-1, 1)); break;
      case 'End': setActive(step(0, -1)); break;
      case 'Enter':
      case ' ': activate(active); break;
      case 'ArrowRight':
        if (items[active]?.kind === 'submenu' && selectable(active)) setOpenSub(active);
        else onNavigate?.(1);
        break;
      case 'ArrowLeft':
        if (depth > 0) onClose();
        else onNavigate?.(-1);
        break;
      case 'Escape': onClose(); break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const subItem = openSub >= 0 ? items[openSub] : undefined;
  const subRect = openSub >= 0 ? ref.current?.querySelector<HTMLElement>(`[data-index="${openSub}"]`)?.getBoundingClientRect() : undefined;

  return (
    <>
      <div
        ref={ref}
        className={styles.menu}
        style={{ left: pos.x, top: pos.y }}
        role="menu"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((item, i) => {
          if (item.kind === 'separator') return <div key={i} className={styles.separator} role="separator" />;
          if (item.kind === 'label') return <div key={i} className={styles.label}>{item.label}</div>;
          const st = rowState(item, overrides);
          return (
            <div
              key={i}
              data-index={i}
              data-command={item.kind === 'command' ? item.id : undefined}
              role={st.checked ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={st.checked || undefined}
              aria-disabled={!st.enabled}
              aria-haspopup={item.kind === 'submenu' || undefined}
              title={st.title}
              className={`${styles.item} ${i === active || i === openSub ? styles.active : ''} ${st.enabled ? '' : styles.disabled}`}
              onMouseEnter={() => {
                setActive(i);
                setOpenSub(item.kind === 'submenu' && st.enabled ? i : -1);
              }}
              onClick={() => activate(i)}
            >
              <span className={styles.check}>{st.checked ? <Icon name="check" size={12} /> : null}</span>
              <span className={styles.text}>{st.label}</span>
              {st.shortcut ? <span className={styles.shortcut}>{st.shortcut}</span> : null}
              {item.kind === 'submenu' ? <Icon name="chevronRight" size={12} className={styles.arrow} /> : null}
            </div>
          );
        })}
      </div>
      {subItem?.kind === 'submenu' && subRect ? (
        <MenuList
          items={subItem.items}
          x={subRect.right - 2}
          y={subRect.top - 5}
          depth={depth + 1}
          onClose={() => {
            setOpenSub(-1);
            ref.current?.focus();
          }}
          onDone={done}
          onNavigate={undefined}
          key={`sub-${openSub}`}
        />
      ) : null}
    </>
  );
}

interface ContextMenuState {
  x: number;
  y: number;
  items: MenuEntry[];
}

let showContextMenuImpl: ((state: ContextMenuState) => void) | null = null;

/** Opens a context menu at the pointer. Usable from any component or canvas handler. */
export function showContextMenu(e: { clientX: number; clientY: number; preventDefault?: () => void }, items: MenuEntry[]): void {
  e.preventDefault?.();
  showContextMenuImpl?.({ x: e.clientX, y: e.clientY, items });
}

/** Mounted once at the app root; renders whichever context menu is open. */
export function ContextMenuHost() {
  const [state, setState] = useState<ContextMenuState | null>(null);
  useEffect(() => {
    showContextMenuImpl = setState;
    return () => {
      showContextMenuImpl = null;
    };
  }, []);
  if (!state) return null;
  return (
    <div className={styles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && setState(null)} onContextMenu={(e) => { e.preventDefault(); setState(null); }}>
      <MenuList items={state.items} x={state.x} y={state.y} onClose={() => setState(null)} />
    </div>
  );
}

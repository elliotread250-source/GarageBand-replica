import { useEffect, useMemo, useRef, useState } from 'react';
import { MENUS, type MenuItem } from '../commands/menus';
import type { BackupInfo } from '@gbr/shared';
import { onCommandsChanged } from '../commands/registry';
import { openPath, restoreBackup } from '../state/file-actions';
import { useProject } from '../state/project';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { MenuList, type MenuEntry } from './Menu';
import styles from './Shell.module.css';

function resolve(items: MenuItem[], dynamic: (kind: 'recent' | 'backups') => MenuEntry[]): MenuEntry[] {
  return items.map((item): MenuEntry => {
    if (item.kind === 'submenu') {
      const extra = item.dynamic ? dynamic(item.dynamic) : [];
      return { kind: 'submenu', label: t(item.label), items: [...extra, ...resolve(item.items, dynamic)] };
    }
    return item;
  });
}

export function MenuBar() {
  const [open, setOpen] = useState<number>(-1);
  const [, force] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const recent = useUi((s) => s.settings?.recentProjects);
  const path = useProject((s) => s.path);
  const [backups, setBackups] = useState<BackupInfo[]>([]);

  useEffect(() => onCommandsChanged(() => force((n) => n + 1)), []);
  // The backup list is read from disk each time the File menu opens.
  useEffect(() => {
    if (open !== 0 || !path) return;
    void window.gbr.project.listBackups(path).then(setBackups, () => setBackups([]));
  }, [open, path]);

  const dynamic = useMemo(
    () => (kind: 'recent' | 'backups'): MenuEntry[] => {
      if (kind === 'recent') {
        if (!recent || recent.length === 0) return [{ kind: 'label', label: t('menu.noRecent') }];
        return recent.slice(0, 20).map((r) => ({ kind: 'action', label: r.name, run: () => void openPath(r.path) }));
      }
      if (!path || backups.length === 0) return [{ kind: 'label', label: t('menu.noBackups') }];
      return backups.map((b) => ({ kind: 'action', label: new Date(b.date).toLocaleString(), run: () => void restoreBackup(b.path) }));
    },
    [recent, path, backups],
  );

  const menu = open >= 0 ? MENUS[open] : undefined;
  const rect = open >= 0 ? buttons.current[open]?.getBoundingClientRect() : undefined;
  const close = () => setOpen(-1);

  return (
    <div className={styles.menuBar} role="menubar" data-qh="menuBar">
      {MENUS.map((m, i) => (
        <button
          key={m.id}
          ref={(el) => {
            buttons.current[i] = el;
          }}
          role="menuitem"
          aria-haspopup="true"
          aria-expanded={open === i}
          data-menu={m.id}
          className={`${styles.menuTitle} ${open === i ? styles.menuTitleOpen : ''}`}
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen(open === i ? -1 : i);
          }}
          onMouseEnter={() => open >= 0 && setOpen(i)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(i);
            } else if (e.key === 'ArrowRight') buttons.current[(i + 1) % MENUS.length]?.focus();
            else if (e.key === 'ArrowLeft') buttons.current[(i + MENUS.length - 1) % MENUS.length]?.focus();
          }}
        >
          {t(m.label)}
        </button>
      ))}
      {menu && rect ? (
        <div className={styles.menuBackdrop} onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <MenuList
            key={menu.id}
            items={resolve(menu.items, dynamic)}
            x={rect.left}
            y={rect.bottom + 1}
            onClose={close}
            onNavigate={(dir) => setOpen((o) => (o + dir + MENUS.length) % MENUS.length)}
          />
        </div>
      ) : null}
    </div>
  );
}

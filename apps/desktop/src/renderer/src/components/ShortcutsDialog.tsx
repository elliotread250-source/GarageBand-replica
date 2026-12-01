import { useMemo, useState } from 'react';
import { COMMAND_DEFS, type CommandGroup } from '../commands/definitions';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

const GROUPS: CommandGroup[] = ['projects', 'tracks', 'transport', 'modes', 'panes', 'editing', 'editors', 'share', 'help'];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const overrides = useUi((s) => s.settings?.shortcuts);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COMMAND_DEFS.map((d) => {
      const custom = overrides?.[d.id];
      const keys = custom !== undefined ? (custom ? [custom] : []) : (d.keys ?? []);
      return { id: d.id, group: d.group, title: t(`cmd.${d.id}`), keys };
    }).filter((r) => r.keys.length > 0 && (!q || r.title.toLowerCase().includes(q) || r.keys.some((k) => k.toLowerCase().includes(q))));
  }, [query, overrides]);

  return (
    <Dialog title={t('shortcuts.title')} onClose={onClose} testId="dialog-shortcuts">
      <div className={styles.shortcuts}>
        <div className={styles.shortcutSearch}>
          <input type="search" data-autofocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('shortcuts.search')} aria-label={t('shortcuts.search')} />
        </div>
        <div className={styles.shortcutList}>
          {rows.length === 0 ? <div className={styles.listEmpty}>{t('shortcuts.none')}</div> : null}
          {GROUPS.map((g) => {
            const inGroup = rows.filter((r) => r.group === g);
            if (inGroup.length === 0) return null;
            return (
              <div key={g}>
                <div className={styles.shortcutGroup}>{t(`group.${g}`)}</div>
                {inGroup.map((r) => (
                  <div key={r.id} className={styles.shortcutRow} data-command={r.id}>
                    <span>{r.title}</span>
                    <span>{r.keys.map((k) => <kbd key={k} className={styles.kbd}>{k}</kbd>)}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}

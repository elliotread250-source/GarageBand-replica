import { useEffect, useMemo, useState } from 'react';
import { COMMAND_DEFS, type CommandGroup } from '../commands/definitions';
import { chordFromEvent, normalizeChord } from '../commands/shortcuts';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { Dialog } from './Dialog';
import styles from './Dialogs.module.css';

const GROUPS: CommandGroup[] = ['projects', 'tracks', 'transport', 'modes', 'panes', 'editing', 'editors', 'share', 'help'];
const MODIFIER_CODES = new Set(['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight']);

async function saveShortcuts(patch: Record<string, string>): Promise<void> {
  useUi.getState().setSettings(await window.gbr.settings.set({ shortcuts: patch }));
}

/** Help > Keyboard Shortcuts: every command and its keys, searchable; Change assigns new keys. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [capturing, setCapturing] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const overrides = useUi((s) => s.settings?.shortcuts);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COMMAND_DEFS.map((d) => {
      const custom = overrides?.[d.id];
      const keys = custom !== undefined ? (custom ? [custom] : []) : (d.keys ?? []);
      const changed = custom !== undefined && custom !== (d.keys?.[0] ?? '');
      return { id: d.id, group: d.group, title: t(`cmd.${d.id}`), keys, changed, defaults: d.keys ?? [] };
    }).filter((r) => !q || r.title.toLowerCase().includes(q) || r.keys.some((k) => k.toLowerCase().includes(q)));
  }, [query, overrides]);

  // While capturing, the next key chord is the new shortcut; Escape cancels and Backspace clears it.
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (MODIFIER_CODES.has(e.code)) return;
      if (e.code === 'Escape') {
        setCapturing(null);
        return;
      }
      const id = capturing;
      if (e.code === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setCapturing(null);
        void saveShortcuts({ [id]: '' });
        return;
      }
      const chord = chordFromEvent(e);
      if (!chord) return;
      const norm = normalizeChord(chord);
      const patch: Record<string, string> = { [id]: norm };
      // A chord belongs to one command: take it away from any other.
      const current = useUi.getState().settings?.shortcuts ?? {};
      const taken: string[] = [];
      for (const d of COMMAND_DEFS) {
        if (d.id === id) continue;
        const keys = current[d.id] !== undefined ? (current[d.id] ? [current[d.id]!] : []) : (d.keys ?? []);
        if (keys.some((k) => normalizeChord(k) === norm)) {
          patch[d.id] = '';
          taken.push(t(`cmd.${d.id}`));
        }
      }
      setNotice(taken.length ? t('shortcuts.moved', { keys: norm, commands: taken.join(', ') }) : '');
      setCapturing(null);
      void saveShortcuts(patch);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing]);

  const resetAll = () => {
    const patch: Record<string, string> = {};
    for (const d of COMMAND_DEFS) if (overrides?.[d.id] !== undefined) patch[d.id] = d.keys?.[0] ?? '';
    setNotice('');
    void saveShortcuts(patch);
  };

  return (
    <Dialog
      title={t('shortcuts.title')}
      onClose={onClose}
      testId="dialog-shortcuts"
      footer={<button className={styles.button} onClick={resetAll} data-testid="shortcuts-reset-all">{t('shortcuts.resetAll')}</button>}
    >
      <div className={styles.shortcuts}>
        <div className={styles.shortcutSearch}>
          <input type="search" data-autofocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('shortcuts.search')} aria-label={t('shortcuts.search')} />
        </div>
        {notice ? <div className={styles.shortcutNotice} role="status">{notice}</div> : null}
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
                    <span className={styles.shortcutKeys}>
                      {capturing === r.id ? <span className={styles.capturing}>{t('shortcuts.press')}</span> : r.keys.map((k) => <kbd key={k} className={styles.kbd}>{k}</kbd>)}
                      <button className={styles.linkButton} onClick={() => setCapturing(capturing === r.id ? null : r.id)} data-change={r.id}>{t('shortcuts.change')}</button>
                      {r.changed ? <button className={styles.linkButton} onClick={() => void saveShortcuts({ [r.id]: r.defaults[0] ?? '' })} data-reset={r.id}>{t('shortcuts.reset')}</button> : null}
                    </span>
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

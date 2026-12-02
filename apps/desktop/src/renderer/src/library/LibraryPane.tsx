import { type PatchDef, findDrummer } from '@gbr/content';
import { DrummerLibrary } from '../drummer/DrummerLibrary';
import { Icon, type IconName } from '@gbr/ui-kit';
import { useEffect, useMemo, useState } from 'react';
import { useSoundLibrary } from '../audio/soundfonts';
import { showContextMenu } from '../components/Menu';
import { t } from '../i18n';
import { allPatchDefs, deleteUserPatch, loadPatch, revertPatch, saveUserPatch, useUserPatches } from '../state/patches';
import { useProject } from '../state/project';
import { create } from 'zustand';
import styles from './Library.module.css';

/** Where the browser is: path prefix being shown in the right column. */
export const useLibraryNav = create<{ nav: string[]; query: string }>(() => ({ nav: [], query: '' }));

const CATEGORY_ICON: Record<string, IconName> = {
  Piano: 'keys', 'Electric Piano': 'keys', Organ: 'keys', 'Harpsichord and Keyboard Oddities': 'keys', Mallet: 'note',
  Bass: 'guitar', Guitar: 'guitar', Orchestral: 'note', 'Woodwind and Solo Reeds': 'note', World: 'note',
  Synthesizer: 'wave', 'Drum Kit': 'drum', 'Electronic Drum Kit': 'drum', Legacy: 'folder', 'User Patches': 'star',
  Voice: 'mic', 'Acoustic Guitar': 'guitar', 'Electric Guitar and Bass': 'guitar', 'Drums and Percussion': 'drum', 'Studio Instruments': 'note',
};
const CATEGORY_COLOR: Record<string, string> = {
  Piano: '#7a5b3a', 'Electric Piano': '#9a6a2e', Organ: '#8a3d2e', Synthesizer: '#2f6fb3', Bass: '#3d6b3a', Guitar: '#7a4a2a',
  Orchestral: '#6b3a5c', 'Drum Kit': '#8a7a20', 'Electronic Drum Kit': '#8a7a20', World: '#3a6b6b', Mallet: '#5c5c8a',
  Voice: '#2f6f8a', 'Acoustic Guitar': '#8a6a3a', 'Electric Guitar and Bass': '#8a3a3a', 'Drums and Percussion': '#8a7a20', 'Studio Instruments': '#5c4a7a',
};

/** The list shown for a path prefix: sub-folders first, then the patches that live exactly there. */
function childrenOf(defs: readonly PatchDef[], nav: readonly string[]): { folders: string[]; patches: PatchDef[] } {
  const folders = new Set<string>();
  const patches: PatchDef[] = [];
  for (const d of defs) {
    if (nav.some((p, i) => d.path[i] !== p)) continue;
    if (d.path.length > nav.length) folders.add(d.path[nav.length]!);
    else if (d.path.length === nav.length) patches.push(d);
  }
  return { folders: [...folders], patches };
}

export function LibraryPane() {
  const doc = useProject((s) => s.doc);
  const userPatches = useUserPatches((s) => s.patches);
  const gm = useSoundLibrary((s) => s.gm);
  const { nav, query } = useLibraryNav();
  const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId) ?? null;
  const kind = track?.type === 'audio' ? 'audio' : 'instrument';
  const defs = useMemo(() => allPatchDefs().filter((d) => d.trackType === kind), [userPatches, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = track ? defs.find((d) => d.id === track.patch.patchId) : undefined;
  const [, setTick] = useState(0);

  // Open the category of the track's patch when the selected track changes.
  useEffect(() => {
    if (!query) useLibraryNav.setState({ nav: current ? current.path : [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  if (!track) return <div className={styles.empty} data-testid="pane-library">{t('library.noTrack')}</div>;
  if (track.type === 'drummer') {
    return (
      <div className={styles.pane} data-testid="pane-library">
        <Hero name={findDrummer(track.drummer).name} category={findDrummer(track.drummer).genre} />
        <DrummerLibrary trackId={track.id} drummerId={findDrummer(track.drummer).id} kitId={track.patch.patchId} />
      </div>
    );
  }

  const top = childrenOf(defs, []).folders;
  const q = query.trim().toLowerCase();
  const results = q ? defs.filter((d) => d.name.toLowerCase().includes(q) || d.keywords.some((k) => k.includes(q)) || d.path.join(' ').toLowerCase().includes(q)) : null;
  const level = nav.length >= 1 ? childrenOf(defs, nav) : { folders: [], patches: [] };
  const rightPatches = results ?? level.patches;
  const select = (def: PatchDef) => {
    loadPatch(track.id, def);
    setTick((n) => n + 1);
  };

  return (
    <div className={styles.pane} data-testid="pane-library" data-qh="library">
      <Hero name={track.patch.name || track.name} category={current?.path[0] ?? track.patch.category} />
      <div className={styles.controls}>
        <select aria-label={t('library.allSounds')} value="all" onChange={() => undefined}>
          <option value="all">{t('library.allSounds')}</option>
        </select>
        <input
          type="search"
          placeholder={t('library.search')}
          aria-label={t('library.search')}
          value={query}
          data-testid="library-search"
          onChange={(e) => useLibraryNav.setState({ query: e.target.value })}
          onKeyDown={(e) => e.stopPropagation()}
        />
        {gm === 'missing' ? <div className={styles.notice}>{t('library.gmMissing')}</div> : null}
      </div>
      <div className={styles.columns}>
        {results ? null : (
          <div className={styles.column} role="listbox" aria-label="Categories" data-testid="library-categories">
            {top.map((c) => (
              <button key={c} className={styles.row} role="option" data-open={nav[0] === c} aria-selected={false} data-category={c} onClick={() => useLibraryNav.setState({ nav: [c] })}>
                <span className={styles.rowText}>{c}</span>
                <Icon name="chevronRight" size={10} className={styles.chevron} />
              </button>
            ))}
          </div>
        )}
        <div className={styles.column} role="listbox" aria-label="Patches" data-testid="library-patches">
          {!results && nav.length > 1 ? (
            <button className={`${styles.row} ${styles.back}`} onClick={() => useLibraryNav.setState({ nav: nav.slice(0, -1) })}>
              <Icon name="chevronLeft" size={10} /> <span className={styles.rowText}>{nav[nav.length - 2]}</span>
            </button>
          ) : null}
          {!results
            ? level.folders.map((f) => (
                <button key={f} className={styles.row} role="option" aria-selected={false} data-folder={f} onClick={() => useLibraryNav.setState({ nav: [...nav, f] })}>
                  <span className={styles.rowText}>{f}</span>
                  <Icon name="chevronRight" size={10} className={styles.chevron} />
                </button>
              ))
            : null}
          {rightPatches.map((d) => (
            <button
              key={d.id}
              className={styles.row}
              role="option"
              aria-selected={d.id === track.patch.patchId}
              data-patch={d.name}
              title={results ? d.path.join(' ▸ ') : undefined}
              onClick={() => select(d)}
              onContextMenu={(e) =>
                d.user
                  ? showContextMenu(e, [
                      { kind: 'action', label: t('library.delete'), run: () => void deleteUserPatch(d) },
                      { kind: 'action', label: t('library.showInExplorer'), run: () => void window.gbr.patches.revealUserFolder() },
                    ])
                  : showContextMenu(e, [])
              }
            >
              <span className={styles.rowText}>{d.name}</span>
            </button>
          ))}
          {results && results.length === 0 ? <div className={styles.empty}>{t('library.noResults')}</div> : null}
        </div>
      </div>
      <div className={styles.footer}>
        <button onClick={() => revertPatch(track.id)} data-testid="library-revert">{t('library.revert')}</button>
        <button disabled={!current?.user} onClick={() => current && void deleteUserPatch(current)}>{t('library.delete')}</button>
        <button onClick={() => void saveUserPatch(track.id)} data-testid="library-save">{t('library.save')}</button>
      </div>
    </div>
  );
}

function Hero({ name, category }: { name: string; category: string }) {
  return (
    <div className={styles.hero}>
      <div className={styles.heroArt} style={{ background: CATEGORY_COLOR[category] ?? '#4a4a50' }}>
        <Icon name={CATEGORY_ICON[category] ?? 'keys'} size={36} />
      </div>
      <div className={styles.heroName} data-testid="library-patch-name">{name}</div>
    </div>
  );
}

/** [ and ]: previous or next patch in the list the selected patch belongs to. */
export function stepPatch(dir: -1 | 1): void {
  const doc = useProject.getState().doc;
  const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
  if (!track || track.type === 'drummer') return;
  const defs = allPatchDefs().filter((d) => d.trackType === track.type);
  const current = defs.find((d) => d.id === track.patch.patchId);
  const siblings = current ? defs.filter((d) => d.path.join('/') === current.path.join('/')) : defs;
  const index = current ? siblings.indexOf(current) : -1;
  const next = siblings[(index + dir + siblings.length) % siblings.length];
  if (next) loadPatch(track.id, next);
}

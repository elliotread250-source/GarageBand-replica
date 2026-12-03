import { LOOP_DESCRIPTORS, LOOP_GENRES, LOOP_INSTRUMENTS, LOOP_PACKS, type LoopDef, type LoopFilter, loopMatches, transposeForKey } from '@gbr/content';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { USER_PACK, addLoop, availableLoops, loadUserLoops, previewLoop, toggleFavorite, usePreview, useUserLoops } from './actions';
import styles from './Loops.module.css';

type Scale = NonNullable<LoopFilter['scale']>;
/** The browser's own state: view, keyword buttons, pack, scale, search and favourites-only. */
export const useLoopBrowser = create<{ view: 'buttons' | 'columns'; keywords: string[]; pack: string; scale: Scale; text: string; favoritesOnly: boolean; column: 'instrument' | 'genre' | 'descriptor' | 'favorites' }>(() => ({
  view: 'buttons',
  keywords: [],
  pack: 'all',
  scale: 'any',
  text: '',
  favoritesOnly: false,
  column: 'instrument',
}));

const ROW = 24;
const KIND_LABEL = { midi: 'loops.kindMidi', audio: 'loops.kindAudio', drummer: 'loops.kindDrummer' } as const;
const KEYS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** The Loop Browser (spec 15.2): keyword buttons or columns, filters, search, favourites, preview and drag to add. */
export function LoopBrowser() {
  const state = useLoopBrowser();
  const settings = useUi((s) => s.settings);
  const user = useUserLoops((s) => s.loops);
  const previewing = usePreview((s) => s.id);
  const adding = usePreview((s) => s.adding);
  const volume = usePreview((s) => s.volume);
  const projectKey = useProject((s) => s.doc.key.root);
  const favorites = useMemo(() => new Set(settings?.loops.favorites ?? []), [settings?.loops.favorites]);
  const removedPacks = settings?.loops.removedPacks;
  const removed = useMemo(() => removedPacks ?? [], [removedPacks]);
  const all = useMemo(() => availableLoops(removed, user), [removed, user]);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    void loadUserLoops();
    // Leaving the browser stops the preview.
    return () => previewLoop(null);
  }, []);

  // Everything except the keyword buttons, so each button can show whether it would still find something.
  const base = useMemo(() => {
    const relevant = settings?.loops.filterRelevant ?? false;
    return all.filter((l) => {
      if (state.pack !== 'all' && l.pack !== state.pack) return false;
      if (relevant && l.key !== null && Math.abs(transposeForKey(l, projectKey)) > 2) return false;
      return loopMatches(l, { scale: state.scale, text: state.text, favorites, favoritesOnly: state.favoritesOnly || state.column === 'favorites' && state.view === 'columns' });
    });
  }, [all, state.pack, state.scale, state.text, state.favoritesOnly, state.column, state.view, favorites, settings?.loops.filterRelevant, projectKey]);
  const results = useMemo(() => base.filter((l) => loopMatches(l, { keywords: state.keywords })), [base, state.keywords]);
  const available = (k: string) => base.some((l) => loopMatches(l, { keywords: [...state.keywords, k] }));

  const toggle = (k: string) => useLoopBrowser.setState((s) => ({ keywords: s.keywords.includes(k) ? s.keywords.filter((x) => x !== k) : [...s.keywords, k] }));
  const click = (l: LoopDef) => {
    setSelected(l.id);
    usePreview.setState({ selected: l.id });
    previewLoop(previewing === l.id ? null : l);
  };
  const addAtPlayhead = (l: LoopDef) => {
    const doc = useProject.getState().doc;
    const tick = Math.round(useTransport.getState().tick);
    const bar = (doc.timeSignature.numerator * 4 * 960) / doc.timeSignature.denominator;
    void addLoop(l, { trackId: doc.ui.selectedTrackId, tick: Math.floor(tick / bar) * bar });
  };

  return (
    <div className={styles.browser} data-testid="loop-browser">
      <div className={styles.toolbar}>
        <div className={styles.segment} role="group" aria-label={t('loops.view')}>
          <button aria-pressed={state.view === 'buttons'} onClick={() => useLoopBrowser.setState({ view: 'buttons' })} title={t('loops.buttonView')} data-testid="loops-view-buttons">
            {t('loops.buttonsShort')}
          </button>
          <button aria-pressed={state.view === 'columns'} onClick={() => useLoopBrowser.setState({ view: 'columns' })} title={t('loops.columnView')} data-testid="loops-view-columns">
            {t('loops.columnsShort')}
          </button>
        </div>
        <select value={state.pack} onChange={(e) => useLoopBrowser.setState({ pack: e.target.value })} aria-label={t('loops.pack')} data-testid="loops-pack">
          <option value="all">{t('loops.allPacks')}</option>
          {[...LOOP_PACKS, USER_PACK].filter((p) => !removed.includes(p)).map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={state.scale} onChange={(e) => useLoopBrowser.setState({ scale: e.target.value as Scale })} aria-label={t('loops.scale')} data-testid="loops-scale">
          {(['any', 'major', 'minor', 'neither', 'good-for-both'] as const).map((s) => <option key={s} value={s}>{t(`loops.scales.${s}`)}</option>)}
        </select>
        <button className={styles.reset} onClick={() => useLoopBrowser.setState({ keywords: [], text: '', favoritesOnly: false, scale: 'any' })} title={t('loops.reset')} data-testid="loops-reset">
          <Icon name="close" size={11} />
        </button>
      </div>
      <input className={styles.search} type="search" placeholder={t('loops.search')} value={state.text} onChange={(e) => useLoopBrowser.setState({ text: e.target.value })} data-testid="loops-search" />

      {state.view === 'buttons' ? (
        <div className={styles.buttons} data-testid="loops-buttons">
          {[LOOP_INSTRUMENTS, LOOP_GENRES].map((group, gi) => (
            <div key={gi} className={styles.buttonGroup}>
              {group.map((k) => (
                <button key={k} className={styles.keyword} aria-pressed={state.keywords.includes(k)} disabled={!state.keywords.includes(k) && !available(k)} onClick={() => toggle(k)} data-keyword={k}>
                  {k}
                </button>
              ))}
            </div>
          ))}
          <div className={styles.pairs}>
            {LOOP_DESCRIPTORS.map(([a, b]) => (
              <div key={a} className={styles.pair}>
                {[a, b].map((k) => (
                  <button key={k} className={styles.keyword} aria-pressed={state.keywords.includes(k)} disabled={!state.keywords.includes(k) && !available(k)} onClick={() => toggle(k)} data-keyword={k}>
                    {k}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <label className={styles.favOnly}>
            <input type="checkbox" checked={state.favoritesOnly} onChange={(e) => useLoopBrowser.setState({ favoritesOnly: e.target.checked })} data-testid="loops-favorites-only" />
            {t('loops.favoritesOnly')}
          </label>
        </div>
      ) : (
        <div className={styles.columns} data-testid="loops-columns">
          <div className={styles.column}>
            {(['instrument', 'genre', 'descriptor', 'favorites'] as const).map((c) => (
              <button key={c} aria-pressed={state.column === c} onClick={() => useLoopBrowser.setState({ column: c, keywords: [] })} data-column={c}>
                {t(`loops.by.${c}`)}
              </button>
            ))}
          </div>
          <div className={styles.column}>
            {(state.column === 'instrument' ? LOOP_INSTRUMENTS : state.column === 'genre' ? LOOP_GENRES : state.column === 'descriptor' ? LOOP_DESCRIPTORS.flat() : []).map((k) => {
              const count = base.filter((l) => loopMatches(l, { keywords: [k] })).length;
              return (
                <button key={k} aria-pressed={state.keywords[0] === k} disabled={count === 0} onClick={() => useLoopBrowser.setState({ keywords: state.keywords[0] === k ? [] : [k] })} data-keyword={k}>
                  <span>{k}</span>
                  <small>{count}</small>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <ResultList
        loops={results}
        selected={selected}
        previewing={previewing}
        adding={adding}
        favorites={favorites}
        showOriginal={settings?.loops.showOriginalTempoKey ?? true}
        onClick={click}
        onDouble={addAtPlayhead}
      />

      <div className={styles.footer}>
        <span data-testid="loops-count">{t('loops.count', { n: results.length })}</span>
        <Icon name="speaker" size={12} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          aria-label={t('loops.previewVolume')}
          onChange={(e) => {
            usePreview.setState({ volume: Number(e.target.value) });
            const id = usePreview.getState().id;
            const l = id ? all.find((x) => x.id === id) : undefined;
            if (l) previewLoop(l);
          }}
        />
        <button className={styles.link} onClick={() => useUi.getState().openDialog('soundPacks')} data-testid="loops-packs">{t('loops.soundPacks')}</button>
      </div>
    </div>
  );
}

function ResultList(props: {
  loops: LoopDef[];
  selected: string | null;
  previewing: string | null;
  adding: string | null;
  favorites: ReadonlySet<string>;
  showOriginal: boolean;
  onClick: (l: LoopDef) => void;
  onDouble: (l: LoopDef) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(300);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Only the rows in view are drawn: the full library is more than 3,000 loops.
  const first = Math.max(0, Math.floor(scroll / ROW) - 5);
  const last = Math.min(props.loops.length, Math.ceil((scroll + height) / ROW) + 5);
  return (
    <div className={styles.results} ref={box} onScroll={(e) => setScroll(e.currentTarget.scrollTop)} role="grid" aria-label={t('loops.results')} data-testid="loops-results">
      <div style={{ height: props.loops.length * ROW, position: 'relative' }}>
        {props.loops.slice(first, last).map((l, i) => (
          <div
            key={l.id}
            role="row"
            aria-selected={props.selected === l.id}
            className={styles.row}
            style={{ top: (first + i) * ROW }}
            data-loop={l.name}
            data-kind={l.kind}
            data-previewing={props.previewing === l.id ? '' : undefined}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-gbr-loop', l.id);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => props.onClick(l)}
            onDoubleClick={() => props.onDouble(l)}
            title={`${l.name}: ${l.instrument}, ${l.genre}. ${t(KIND_LABEL[l.kind])}`}
          >
            <span role="gridcell" className={styles.cell}>
              <button
                className={styles.star}
                aria-pressed={props.favorites.has(l.id)}
                aria-label={t('loops.favorite')}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavorite(l.id);
                }}
              >
                {props.favorites.has(l.id) ? '★' : '☆'}
              </button>
            </span>
            <span role="gridcell" className={`${styles.kind} ${styles[l.kind]}`} aria-label={t(KIND_LABEL[l.kind])} />
            <span role="gridcell" className={styles.name}>{props.adding === l.id ? `${l.name} …` : l.name}</span>
            <span role="gridcell" className={styles.beats}>{l.beats}</span>
            {props.showOriginal ? (
              <>
                <span role="gridcell" className={styles.tempo}>{l.tempo}</span>
                <span role="gridcell" className={styles.key}>{l.key === null ? '-' : `${KEYS[l.key]}${l.scale === 'minor' ? 'm' : ''}`}</span>
              </>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}


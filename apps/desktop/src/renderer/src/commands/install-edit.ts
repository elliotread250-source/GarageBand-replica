import { copySelectedPoints, deleteSelectedPoints, pastePoints } from '../automation/lane-edit';
import { useAutomation } from '../automation/params';
import { DEFAULT_DRUMMER_PATCH, DEFAULT_GUITAR_PATCH_ID, DEFAULT_INSTRUMENT_PATCH, DEFAULT_VOICE_PATCH_ID, applySmart, findPatch } from '@gbr/content';
import { convertToMidi, setUpDrummerTrack } from '../drummer/actions';
import {
  type Project, type SplitNotePolicy, TrackLimitError, type TrackType, addRegion, addTrack, clearSolos, deleteAndMove, deleteRegions,
  deleteTracks, deleteUnusedTracks, duplicateTrack, findRegion, joinMidiRegions, notesCross, projectContentEnd, regionEnd,
  recordingSettings, renderArpeggiosToRegions, setRegions, setTrack, splitRegions, toggleLoop, unmuteAll,
} from '@gbr/model';
import { PPQ, ticksPerBar } from '@gbr/shared';
import { renderArpeggio } from '@gbr/engine';
import type { MenuEntry } from '../components/Menu';
import { setLocked } from '../audio/freeze';
import { TRACK_COLOURS, TRACK_ICON_CHOICES } from '../tracks/palette';
import { t } from '../i18n';
import { clipboardAt, copyRegions, hasClipboard } from '../state/clipboard';
import { ask, prompt } from '../state/dialogs';
import { clearRecent, closeProject, open, revertToSaved, save, saveAs } from '../state/file-actions';
import { edit, history, redo, undo, useProject, view } from '../state/project';
import { useSelection } from '../state/selection';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { useView } from '../state/view';
import { pxPerTick } from '../tracks/geometry';
import { registerCommands } from './registry';

const doc = (): Project => useProject.getState().doc;
const inStudio = () => useUi.getState().view === 'studio';
const selected = () => useSelection.getState().regions;
const hasSelection = () => inStudio() && selected().length > 0;
const selectedTrack = () => doc().tracks.find((tr) => tr.id === doc().ui.selectedTrackId);
const hasTrack = () => inStudio() && Boolean(selectedTrack());
/** Automation points selected in automation view. */
const hasPoints = () => inStudio() && useView.getState().automation && (useAutomation.getState().selection?.ticks.length ?? 0) > 0;
const toast = (m: string, kind: 'info' | 'warning' | 'error' = 'info') => useUi.getState().toast(m, kind);
/** A MIDI region on a track whose arpeggiator is on. */
const arpRegion = (id: string) => {
  const ref = findRegion(doc(), id);
  return ref?.region.kind === 'midi' && Boolean(ref.track.patch.arp) && (ref.track.patch.arp?.state.on ?? 1) >= 0.5;
};

/** A new track's patch and sends: microphone tracks start with Natural Vocal, guitar or bass tracks with Clean Combo. */
function patchFor(type: TrackType, guitar = false) {
  if (type === 'instrument') return { patch: DEFAULT_INSTRUMENT_PATCH };
  if (type === 'drummer') return { patch: DEFAULT_DRUMMER_PATCH };
  const def = findPatch(guitar ? DEFAULT_GUITAR_PATCH_ID : DEFAULT_VOICE_PATCH_ID)!;
  return { ...applySmart(def), inputGate: def.inputGate };
}

/** Adds `count` tracks below the selected one. Shows the limit message instead of failing silently. */
export function newTracks(type: TrackType, count = 1, extra: { monitor?: boolean; input?: string; guitar?: boolean } = {}): void {
  try {
    edit(count > 1 ? t('undo.newTracks') : t('undo.newTrack'), (d) => {
      const selectedIndex = d.tracks.findIndex((tr) => tr.id === d.ui.selectedTrackId);
      let index = selectedIndex >= 0 ? selectedIndex + 1 : d.tracks.length;
      for (let i = 0; i < count; i++) {
        // Audio and drummer tracks are named by type; instrument tracks by their patch.
        const name = type === 'audio' ? 'Audio' : type === 'drummer' ? 'Drummer' : undefined;
        const start = patchFor(type, extra.guitar);
        const track = addTrack(d, type, { patch: start.patch, index: index++, name });
        if ('echoSend' in start && start.echoSend !== undefined) track.echoSend = start.echoSend;
        if ('reverbSend' in start && start.reverbSend !== undefined) track.reverbSend = start.reverbSend;
        // Guitar and bass patches start with the input noise gate on (spec 6.1).
        if ('inputGate' in start && start.inputGate !== undefined) track.recording = { ...recordingSettings(track), gate: true, gateDb: start.inputGate };
        // A drummer track comes with its drummer, kit and a region to the end of the song.
        if (type === 'drummer') setUpDrummerTrack(d, track);
        if (extra.monitor !== undefined) track.monitor = extra.monitor;
        if (extra.input) track.input = extra.input;
      }
    });
  } catch (err) {
    if (err instanceof TrackLimitError) toast(t('tracks.limit'), 'warning');
    else throw err;
  }
}

let splitPolicy: SplitNotePolicy | null = null;

async function splitAtPlayhead(): Promise<void> {
  const tick = Math.max(0, Math.round(useTransport.getState().tick));
  const d = doc();
  let ids = [...selected()];
  if (ids.length === 0) {
    const track = selectedTrack();
    ids = track ? track.regions.filter((r) => r.start < tick && regionEnd(r) > tick).map((r) => r.id) : [];
  }
  ids = ids.filter((id) => {
    const ref = findRegion(d, id);
    return ref && ref.region.start < tick && regionEnd(ref.region) > tick;
  });
  if (ids.length === 0) return;
  let policy: SplitNotePolicy = splitPolicy ?? 'shorten';
  if (!splitPolicy && ids.some((id) => notesCross(findRegion(d, id)!.region, tick))) {
    const choice = await ask(t('split.title'), t('split.message'), [
      { id: 'keep', label: t('split.keep') },
      { id: 'shorten', label: t('split.shorten'), primary: true },
      { id: 'split', label: t('split.split') },
      { id: 'cancel', label: t('common.cancel'), cancel: true },
    ], t('split.remember'));
    if (choice === 'cancel') return;
    policy = choice as SplitNotePolicy;
    splitPolicy = policy;
  }
  const created = edit(t('undo.split'), (draft) => splitRegions(draft, ids, tick, policy));
  useSelection.getState().set([...ids, ...created]);
}

export async function renameSelectedRegions(): Promise<void> {
  const ids = selected();
  const first = ids[0] ? findRegion(doc(), ids[0]) : null;
  if (!first) return;
  const name = await prompt(t('rename.regionTitle'), t('rename.name'), first.region.name, t('rename.confirm'));
  if (name === null) return;
  edit(t('undo.renameRegion'), (d) => setRegions(d, ids, { name: name.trim() }));
}

async function renameSelectedTrack(): Promise<void> {
  const track = selectedTrack();
  if (!track) return;
  const name = await prompt(t('rename.trackTitle'), t('rename.name'), track.name, t('rename.confirm'));
  if (name && name.trim()) edit(t('undo.renameTrack'), (d) => setTrack(d, track.id, { name }));
}

function paste(): void {
  const track = selectedTrack();
  if (!track || !hasClipboard()) return;
  const d = doc();
  const index = d.tracks.indexOf(track);
  const tick = Math.max(0, Math.round(useTransport.getState().tick));
  const ids = edit(t('undo.paste'), (draft) => {
    const added: string[] = [];
    for (const item of clipboardAt(tick, index)) {
      const target = draft.tracks[item.trackIndex];
      if (!target) continue;
      const region = addRegion(draft, target.id, item.region);
      if (region) added.push(region.id);
    }
    return added;
  });
  if (ids.length === 0) toast(t('paste.wrongTrack'), 'info');
  useSelection.getState().set(ids);
}

function selectNeighbour(dir: -1 | 1): void {
  const track = selectedTrack();
  if (!track || track.regions.length === 0) return;
  const current = selected().map((id) => track.regions.findIndex((r) => r.id === id)).filter((i) => i >= 0);
  const pivot = current.length === 0 ? (dir > 0 ? -1 : track.regions.length) : dir > 0 ? Math.max(...current) : Math.min(...current);
  const next = track.regions[Math.max(0, Math.min(track.regions.length - 1, pivot + dir))];
  if (next) useSelection.getState().set([next.id]);
}

function selectTrackBy(dir: -1 | 1): void {
  const d = doc();
  const index = d.tracks.findIndex((tr) => tr.id === d.ui.selectedTrackId);
  const next = d.tracks[Math.max(0, Math.min(d.tracks.length - 1, index + dir))];
  if (next) view((draft) => {
    draft.ui.selectedTrackId = next.id;
  });
}

function zoomBy(factor: number): void {
  const v = useView.getState();
  const zoom = Math.max(1.5, Math.min(640, doc().ui.zoom * factor));
  const centre = (v.scrollX + v.viewWidth / 2) / pxPerTick(doc().ui.zoom);
  view((d) => {
    d.ui.zoom = zoom;
  });
  v.requestScrollX(centre * pxPerTick(zoom) - v.viewWidth / 2);
}

function zoomToFit(): void {
  const d = doc();
  const end = Math.max(projectContentEnd(d), ticksPerBar(d.timeSignature) * 8);
  const v = useView.getState();
  view((draft) => {
    draft.ui.zoom = Math.max(1.5, Math.min(640, ((v.viewWidth - 40) / end) * 960));
  });
  v.requestScrollX(0);
}

const toggleHeader = (key: 'recordEnable' | 'monitoring' | 'lock' | 'groove') => ({
  run: () => edit(t('undo.configureHeader'), (d) => {
    d.ui.header[key] = !d.ui.header[key];
  }),
  enabled: inStudio,
  checked: () => doc().ui.header[key],
});

const grid = (value: string) => ({
  run: () => view((d) => {
    d.ui.grid = value;
  }),
  enabled: inStudio,
  checked: () => doc().ui.grid === value,
});

const height = (value: 'small' | 'medium' | 'large') => ({
  run: () => view((d) => {
    d.ui.trackHeight = value;
  }),
  enabled: inStudio,
  checked: () => doc().ui.trackHeight === value,
});

const trackToggle = (field: 'mute' | 'solo' | 'armed' | 'monitor', label: string, typeCheck?: (type: TrackType) => boolean) => ({
  run: () => {
    const track = selectedTrack();
    if (track && (!typeCheck || typeCheck(track.type))) edit(label, (d) => setTrack(d, track.id, { [field]: !track[field] }));
  },
  enabled: hasTrack,
  checked: () => Boolean(selectedTrack()?.[field]),
});

export function installEditCommands(): void {
  registerCommands({
    // File
    'file.open': { run: () => void open() },
    'file.close': { run: () => void closeProject(), enabled: () => useUi.getState().hasProject },
    'file.save': { run: () => void save(), enabled: () => useUi.getState().hasProject },
    'file.importAudio': { run: () => void import('../audio/import').then((m) => m.chooseAndImportAudio()), enabled: inStudio },
    'file.importMidi': {
      run: () =>
        void import('../audio/import-midi').then(async (m) => {
          const paths = await window.gbr.media.chooseImport('midi');
          if (paths.length) await m.importMidiFiles(paths);
        }),
      enabled: inStudio,
    },
    'file.saveAs': { run: () => void saveAs(), enabled: () => useUi.getState().hasProject },
    'file.revert': { run: () => void revertToSaved(), enabled: () => Boolean(useProject.getState().path) && useProject.getState().revision !== useProject.getState().savedRevision },
    'file.clearRecent': { run: () => void clearRecent(), enabled: () => (useUi.getState().settings?.recentProjects.length ?? 0) > 0 },

    // Edit
    'edit.undo': { run: undo, enabled: () => inStudio() && history.undoLabel !== null, label: () => (history.undoLabel ? `${t('cmd.edit.undo')} ${history.undoLabel}` : t('cmd.edit.undo')) },
    'edit.redo': { run: redo, enabled: () => inStudio() && history.redoLabel !== null, label: () => (history.redoLabel ? `${t('cmd.edit.redo')} ${history.redoLabel}` : t('cmd.edit.redo')) },
    'edit.copy': { run: () => copySelectedPoints() || copyRegions(doc(), selected()), enabled: () => hasSelection() || hasPoints() },
    'edit.cut': {
      run: () => {
        copyRegions(doc(), selected());
        edit(t('undo.cut'), (d) => deleteRegions(d, selected()));
        useSelection.getState().clear();
      },
      enabled: hasSelection,
    },
    'edit.paste': { run: () => pastePoints() || paste(), enabled: () => hasTrack() && (hasClipboard() || (useView.getState().automation && useAutomation.getState().clipboard.length > 0)) },
    'edit.pasteReplace': { run: paste, enabled: () => hasTrack() && hasClipboard() },
    'edit.delete': {
      run: () => {
        if (deleteSelectedPoints()) return;
        edit(t('undo.delete'), (d) => deleteRegions(d, selected()));
        useSelection.getState().clear();
      },
      enabled: () => hasSelection() || hasPoints(),
    },
    'edit.deleteAndMove': {
      run: () => {
        edit(t('undo.deleteAndMove'), (d) => deleteAndMove(d, selected()));
        useSelection.getState().clear();
      },
      enabled: hasSelection,
    },
    'edit.selectAll': { run: () => useSelection.getState().set(doc().tracks.flatMap((tr) => tr.regions.map((r) => r.id))), enabled: inStudio },
    'edit.deselectAll': { run: () => useSelection.getState().clear(), enabled: inStudio },
    'edit.split': { run: () => void splitAtPlayhead(), enabled: hasTrack },
    'edit.join': {
      run: () => {
        const d = doc();
        const midi = selected().filter((id) => findRegion(d, id)?.region.kind === 'midi');
        const audioIds = selected().filter((id) => findRegion(d, id)?.region.kind === 'audio');
        if (audioIds.length >= 2) void import('../audio/bounce').then((m) => m.joinAudioRegions(audioIds));
        if (midi.length < 2) return;
        const ids = edit(t('undo.join'), (draft) => joinMidiRegions(draft, midi));
        useSelection.getState().set(ids);
      },
      enabled: () => hasSelection() && selected().length > 1,
    },
    // Render Arpeggio to Region: the arpeggiated notes become the region's notes; that track's arpeggiator goes off.
    'edit.renderArpeggio': {
      run: () => {
        const ids = selected().filter(arpRegion);
        if (ids.length === 0) return;
        let switched: string[] = [];
        edit(t('undo.renderArpeggio'), (d) => {
          switched = renderArpeggiosToRegions(d, ids, (notes, state) => renderArpeggio(notes, state, PPQ));
        });
        if (switched.length > 0) toast(t('arp.rendered'));
      },
      enabled: () => hasSelection() && selected().some(arpRegion),
    },
    'edit.loop': { run: () => edit(t('undo.loop'), (d) => toggleLoop(d, selected(), projectContentEnd(d))), enabled: hasSelection },
    'edit.quantize': {
      run: () => edit(t('undo.quantize'), (d) => {
        for (const id of selected()) {
          const ref = findRegion(d, id);
          if (ref?.region.kind === 'midi' && ref.region.quantize.grid === 'off') setRegions(d, [id], { quantize: { grid: '1/16', strength: 100 } });
        }
      }),
      enabled: hasSelection,
    },
    'edit.renameRegions': { run: () => void renameSelectedRegions(), enabled: hasSelection },
    'nav.prevRegion': { run: () => selectNeighbour(-1), enabled: hasTrack },
    'nav.nextRegion': { run: () => selectNeighbour(1), enabled: hasTrack },
    'transport.toEnd': { run: () => transportActions.locate(projectContentEnd(doc())), enabled: inStudio },

    // Tracks
    'track.new': { run: () => useUi.getState().openNewTrackDialog(), enabled: inStudio },
    'track.newAudio': { run: () => newTracks('audio'), enabled: inStudio },
    'track.newInstrument': { run: () => newTracks('instrument'), enabled: inStudio },
    'track.newDrummer': {
      run: () => {
        newTracks('drummer');
        if (useUi.getState().bottom !== 'editor') useUi.getState().toggleBottom('editor');
      },
      enabled: inStudio,
    },
    'edit.addToLoopLibrary': {
      run: () => useUi.getState().openDialog('addLoop'),
      enabled: () => hasSelection() && selected().some((id) => ['midi', 'drummer'].includes(findRegion(doc(), id)?.region.kind ?? '')),
    },
    'edit.convertToMidi': {
      run: () => {
        for (const id of selected().filter((x) => findRegion(doc(), x)?.region.kind === 'drummer')) convertToMidi(id);
      },
      enabled: () => hasSelection() && selected().some((id) => findRegion(doc(), id)?.region.kind === 'drummer'),
    },
    'track.duplicate': {
      run: () => {
        const track = selectedTrack();
        if (!track) return;
        try {
          edit(t('undo.duplicateTrack'), (d) => duplicateTrack(d, track.id));
        } catch (err) {
          if (err instanceof TrackLimitError) toast(t('tracks.limit'), 'warning');
        }
      },
      enabled: hasTrack,
    },
    'track.delete': {
      run: () => {
        const track = selectedTrack();
        if (track) edit(t('undo.deleteTrack'), (d) => deleteTracks(d, [track.id]));
      },
      enabled: hasTrack,
    },
    'track.deleteUnused': { run: () => edit(t('undo.deleteUnused'), (d) => deleteUnusedTracks(d)), enabled: () => inStudio() && doc().tracks.some((tr) => tr.regions.length === 0) },
    'track.rename': { run: () => void renameSelectedTrack(), enabled: hasTrack },
    'patch.next': { run: () => void import('../library/LibraryPane').then((m) => m.stepPatch(1)), enabled: hasTrack },
    'patch.prev': { run: () => void import('../library/LibraryPane').then((m) => m.stepPatch(-1)), enabled: hasTrack },
    'track.selectUp': { run: () => selectTrackBy(-1), enabled: hasTrack },
    'track.selectDown': { run: () => selectTrackBy(1), enabled: hasTrack },
    'track.configureHeader': {
      run: () =>
        void import('../components/Menu').then((m) =>
          m.showContextMenu({ clientX: window.innerWidth / 2 - 100, clientY: 160 }, [
            { kind: 'label', label: t('cmd.track.configureHeader') },
            { kind: 'command', id: 'header.recordEnable' },
            { kind: 'command', id: 'header.monitoring' },
            { kind: 'command', id: 'header.lock' },
            { kind: 'command', id: 'header.groove' },
          ]),
        ),
      enabled: inStudio,
    },
    'header.recordEnable': toggleHeader('recordEnable'),
    'header.monitoring': toggleHeader('monitoring'),
    'header.lock': toggleHeader('lock'),
    'header.groove': toggleHeader('groove'),
    'track.color': {
      run: () => void import('../components/Menu').then((m) => m.showContextMenu({ clientX: window.innerWidth / 2 - 100, clientY: 160 }, [{ kind: 'label', label: t('cmd.track.color') }, ...colourMenu()])),
      enabled: hasTrack,
    },
    'track.freeze': {
      run: () => {
        const track = selectedTrack();
        if (track) setLocked(track.id, !track.locked);
      },
      enabled: () => hasTrack() && (selectedTrack()?.regions.length ?? 0) > 0,
      checked: () => Boolean(selectedTrack()?.locked),
    },
    'track.solo': trackToggle('solo', t('undo.solo')),
    'track.mute': trackToggle('mute', t('undo.mute')),
    'record.enableSelected': trackToggle('armed', t('undo.recordEnable')),
    'track.monitoring': trackToggle('monitor', t('undo.monitoring'), (type) => type === 'audio'),
    'track.clearSolo': { run: () => edit(t('undo.clearSolos'), clearSolos), enabled: () => inStudio() && doc().tracks.some((tr) => tr.solo) },
    'mix.resetSolos': { run: () => edit(t('undo.clearSolos'), clearSolos), enabled: () => inStudio() && doc().tracks.some((tr) => tr.solo) },
    'mix.unmuteAll': { run: () => edit(t('undo.unmuteAll'), unmuteAll), enabled: () => inStudio() && doc().tracks.some((tr) => tr.mute) },

    // View
    'view.snap': { run: () => view((d) => { d.ui.snap = !d.ui.snap; }), enabled: inStudio, checked: () => doc().ui.snap },
    'view.alignmentGuides': { run: () => view((d) => { d.ui.alignmentGuides = !d.ui.alignmentGuides; }), enabled: inStudio, checked: () => doc().ui.alignmentGuides },
    'view.catchPlayhead': { run: () => useView.setState((s) => ({ catchPlayhead: !s.catchPlayhead })), enabled: inStudio, checked: () => useView.getState().catchPlayhead },
    'view.zoomIn': { run: () => zoomBy(1.5), enabled: inStudio },
    'view.zoomOut': { run: () => zoomBy(1 / 1.5), enabled: inStudio },
    'view.zoomFit': { run: zoomToFit, enabled: inStudio },
    'grid.auto': grid('auto'),
    'grid.bar': grid('bar'),
    'grid.1/2': grid('1/2'),
    'grid.1/4': grid('1/4'),
    'grid.1/8': grid('1/8'),
    'grid.1/16': grid('1/16'),
    'grid.1/32': grid('1/32'),
    'grid.1/64': grid('1/64'),
    'grid.1/4T': grid('1/4T'),
    'grid.1/8T': grid('1/8T'),
    'grid.1/16T': grid('1/16T'),
    'grid.swingLight': grid('swingLight'),
    'grid.swingHeavy': grid('swingHeavy'),
    'height.small': height('small'),
    'height.medium': height('medium'),
    'height.large': height('large'),
  });
}

/** Right-click menu for regions (the clicked region is already selected). */
export function regionContextMenu(): MenuEntry[] {
  const d = doc();
  const ids = selected();
  const muted = ids.every((id) => findRegion(d, id)?.region.mute);
  return [
    { kind: 'command', id: 'edit.cut' },
    { kind: 'command', id: 'edit.copy' },
    { kind: 'command', id: 'edit.paste' },
    { kind: 'command', id: 'edit.delete' },
    { kind: 'separator' },
    { kind: 'command', id: 'edit.split' },
    { kind: 'command', id: 'edit.join' },
    { kind: 'command', id: 'edit.loop' },
    { kind: 'command', id: 'edit.renameRegions' },
    { kind: 'command', id: 'edit.convertToMidi' },
    { kind: 'command', id: 'edit.addToLoopLibrary' },
    { kind: 'action', label: muted ? t('region.unmute') : t('region.mute'), run: () => edit(muted ? t('undo.unmuteRegion') : t('undo.muteRegion'), (draft) => setRegions(draft, ids, { mute: !muted })) },
  ];
}

/** Change Icon: the icon choices for the selected track. */
function iconMenu(): MenuEntry[] {
  const track = selectedTrack();
  return [
    { kind: 'action', label: t('track.iconDefault'), checked: !track || !(TRACK_ICON_CHOICES as readonly string[]).includes(track.icon), run: () => setIcon(null) },
    ...TRACK_ICON_CHOICES.map((name) => ({ kind: 'action' as const, label: t(`track.icons.${name}`), checked: track?.icon === name, run: () => setIcon(name) })),
  ];
}
function setIcon(name: string | null): void {
  const track = selectedTrack();
  if (!track) return;
  const fallback = { instrument: 'keyboard', audio: 'microphone', drummer: 'drum-kit' }[track.type];
  edit(t('undo.changeIcon'), (d) => setTrack(d, track.id, { icon: name ?? fallback }));
}

/** Assign Track Colour: twelve colours and the track type's own. */
export function colourMenu(): MenuEntry[] {
  const track = selectedTrack();
  return [
    { kind: 'action', label: t('track.colourDefault'), checked: track?.color === null, run: () => setColour(null) },
    ...TRACK_COLOURS.map((c, i) => ({ kind: 'action' as const, label: t(`track.colours.${c.name}`), checked: track?.color === i, run: () => setColour(i) })),
  ];
}
function setColour(index: number | null): void {
  const track = selectedTrack();
  if (track) edit(t('undo.trackColour'), (d) => setTrack(d, track.id, { color: index }));
}

/** Right-click menu for track headers. */
export function trackContextMenu(): MenuEntry[] {
  return [
    { kind: 'command', id: 'track.newAudio' },
    { kind: 'command', id: 'track.newInstrument' },
    { kind: 'command', id: 'track.newDrummer' },
    { kind: 'separator' },
    { kind: 'command', id: 'track.duplicate' },
    { kind: 'command', id: 'track.delete' },
    { kind: 'command', id: 'track.rename' },
    { kind: 'submenu', label: t('track.changeIcon'), items: iconMenu() },
    { kind: 'submenu', label: t('cmd.track.color'), items: colourMenu() },
    { kind: 'separator' },
    { kind: 'command', id: 'track.configureHeader' },
    { kind: 'command', id: 'mix.showAutomation' },
    { kind: 'command', id: 'track.freeze' },
  ];
}

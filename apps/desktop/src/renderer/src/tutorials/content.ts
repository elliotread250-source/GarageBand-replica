import type { DrummerRegion, MidiRegion, Project, Track } from '@gbr/model';
import { useMusicalTyping } from '../audio/musical-typing';
import { runCommand } from '../commands/registry';
import { usePianoRoll } from '../editors/piano-roll-state';
import { t } from '../i18n';
import { stepPatch } from '../library/LibraryPane';
import { useProject, view } from '../state/project';
import { useSelection } from '../state/selection';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import type { Tutorial, Watch } from './engine';
import { BLACK_PITCH_CLASSES, heldTogether, movedBothWays, pitchClass, playedInOrder, playedTune } from './match';
import { ensureInstrumentTrack, ensureMelodyRegion, ensureProject, ensureSong, focusTyping, releaseTyping, withoutTyping } from './setup';

const doc = (): Project => useProject.getState().doc;
const ui = () => useUi.getState();
const typing = () => useMusicalTyping.getState();
const exists = (selector: string) => document.querySelector(selector) !== null;

const C_MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11, 0];
/** Twinkle, Twinkle, Little Star (traditional): A A G G H H G, F F D D S S A. */
export const TWINKLE = [60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60];

function midiRegions(p: Project): { track: Track; region: MidiRegion }[] {
  return p.tracks.flatMap((track) => track.regions.filter((r): r is MidiRegion => r.kind === 'midi').map((region) => ({ track, region })));
}

function noteCount(p: Project): number {
  return midiRegions(p).reduce((n, x) => n + x.region.notes.length, 0);
}

function regionCount(p: Project): number {
  return p.tracks.reduce((n, tr) => n + tr.regions.length, 0);
}

/** A note (matched by id) whose field differs from when the step began. */
function noteChanged(w: Watch, field: 'pitch' | 'length' | 'tick'): boolean {
  const before = new Map(midiRegions(w.startDoc).flatMap((x) => x.region.notes.map((n) => [n.id, n[field]] as const)));
  return midiRegions(doc()).some((x) => x.region.notes.some((n) => before.has(n.id) && before.get(n.id) !== n[field]));
}

/** A track (matched by id) whose value differs from when the step began. */
function trackChanged(w: Watch, pick: (tr: Track) => unknown): boolean {
  const before = new Map(w.startDoc.tracks.map((tr) => [tr.id, JSON.stringify(pick(tr))]));
  return doc().tracks.some((tr) => before.has(tr.id) && before.get(tr.id) !== JSON.stringify(pick(tr)));
}

function selectedTrack(): Track | undefined {
  const d = doc();
  return d.tracks.find((tr) => tr.id === d.ui.selectedTrackId);
}

/** The region the Piano Roll shows: the selected MIDI region, else the selected track's first. */
function editedRegion(): MidiRegion | undefined {
  const d = doc();
  for (const id of useSelection.getState().regions) {
    const r = d.tracks.flatMap((tr) => tr.regions).find((x) => x.id === id);
    if (r?.kind === 'midi') return r;
  }
  return selectedTrack()?.regions.find((r): r is MidiRegion => r.kind === 'midi');
}

function openPane(pane: 'editor' | 'smartControls'): void {
  if (ui().bottom !== pane) ui().toggleBottom(pane);
}

const PIANO: Tutorial = {
  id: 'piano',
  icon: 'keys',
  minutes: 10,
  prepare: ensureInstrumentTrack,
  steps: [
    { key: 'welcome' },
    {
      key: 'open',
      keys: ['Ctrl', 'K'],
      target: ['[data-testid="musical-typing"]', '[data-menu="window"]'],
      done: () => typing().open,
      showMe: () => focusTyping(),
    },
    { key: 'middleC', keys: ['A'], target: '[data-key="KeyA"]', enter: focusTyping, done: (w) => w.notes.some((n) => pitchClass(n) === 0) },
    { key: 'scale', keys: ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K'], target: '[data-testid="musical-typing"]', enter: focusTyping, done: (w) => playedInOrder(w.notes, C_MAJOR_SCALE) },
    { key: 'black', keys: ['W', 'E', 'T', 'Y', 'U'], target: '[data-key="KeyW"]', enter: focusTyping, done: (w) => w.notes.some((n) => BLACK_PITCH_CLASSES.has(pitchClass(n))) },
    { key: 'chordC', keys: ['A', '+', 'D', '+', 'G'], target: '[data-testid="musical-typing"]', enter: focusTyping, done: (w) => heldTogether(w.chords, [0, 4, 7]) },
    { key: 'chordsFG', keys: ['F', '+', 'H', '+', 'K', '·', 'G', '+', 'J', '+', 'L'], target: '[data-testid="musical-typing"]', enter: focusTyping, done: (w) => heldTogether(w.chords, [5, 9, 0]) && heldTogether(w.chords, [7, 11, 2]) },
    { key: 'octave', keys: ['Z', 'X'], target: '[data-testid="typing-octave"]', enter: focusTyping, done: (w) => movedBothWays(w.bases) },
    { key: 'velocity', keys: ['C', 'V'], target: '[data-testid="typing-velocity"]', enter: focusTyping, done: (w) => movedBothWays(w.velocities) },
    { key: 'tune', keys: ['A', 'A', 'G', 'G', 'H', 'H', 'G', '·', 'F', 'F', 'D', 'D', 'S', 'S', 'A'], target: '[data-testid="musical-typing"]', enter: focusTyping, done: (w) => playedTune(w.notes, TWINKLE) },
    {
      key: 'onscreen',
      target: '[data-testid="typing-switch"]',
      done: (w) => typing().open && typing().view === 'piano' && w.notes.length >= 2,
      showMe: () => useMusicalTyping.setState({ open: true, focused: true, view: 'piano' }),
    },
    { key: 'midi', target: '[data-testid="midi-dot"]' },
    { key: 'finish' },
  ],
};

const RECORD: Tutorial = {
  id: 'record',
  icon: 'record',
  minutes: 5,
  prepare: async () => {
    const ok = await ensureInstrumentTrack();
    if (ok) focusTyping();
    return ok;
  },
  steps: [
    { key: 'welcome' },
    {
      key: 'countIn',
      target: '[data-command="record.countIn"]',
      done: () => useTransport.getState().countInOn,
      showMe: () => void (useTransport.getState().countInOn || runCommand('record.countIn')),
    },
    { key: 'start', keys: ['Enter'], target: '[data-command="transport.toStart"], [data-testid="lcd"]', done: () => !useTransport.getState().playing && useTransport.getState().tick === 0, showMe: () => transportActions.toStart() },
    {
      key: 'record',
      keys: ['R', '…', 'Space'],
      target: '[data-command="transport.record"]',
      enter: focusTyping,
      done: (w) => w.recorded && !useTransport.getState().recording && noteCount(doc()) > noteCount(w.startDoc),
    },
    { key: 'listen', keys: ['Enter', 'Space'], target: '[data-command="transport.play"]', done: (w) => w.played },
    { key: 'undo', keys: ['Ctrl', 'Z'] },
    {
      key: 'quantize',
      keys: ['Q'],
      target: '[data-testid="tracks-area"]',
      enter: releaseTyping,
      done: (w) => w.edits.includes(t('undo.quantize')) || midiRegions(doc()).some((x) => x.region.quantize.grid !== 'off' && midiRegions(w.startDoc).some((y) => y.region.id === x.region.id && y.region.quantize.grid === 'off')),
      showMe: () => {
        const last = midiRegions(doc()).filter((x) => x.region.notes.length > 0).sort((a, b) => b.region.start - a.region.start)[0];
        if (!last) return;
        useSelection.getState().set([last.region.id]);
        runCommand('edit.quantize');
      },
    },
    { key: 'finish' },
  ],
};

const SOUNDS: Tutorial = {
  id: 'sounds',
  icon: 'library',
  minutes: 4,
  prepare: ensureInstrumentTrack,
  steps: [
    { key: 'library', keys: ['Y'], target: '[data-command="view.library"]', enter: releaseTyping, done: () => ui().library, showMe: () => void (ui().library || runCommand('view.library')) },
    {
      key: 'pick',
      keys: [']'],
      target: '[data-testid="pane-library"]',
      done: (w) => trackChanged(w, (tr) => tr.patch.patchId),
      showMe: () => stepPatch(1),
    },
    { key: 'play', keys: ['A', 'S', 'D', 'F'], target: '[data-testid="musical-typing"]', enter: focusTyping, done: (w) => w.notes.length >= 4 },
    { key: 'smart', keys: ['B'], target: '[data-command="view.smartControls"]', enter: releaseTyping, done: () => ui().bottom === 'smartControls', showMe: () => openPane('smartControls') },
    { key: 'knob', target: '[data-testid="pane-smart-controls"]', done: (w) => trackChanged(w, (tr) => [tr.patch.smart, tr.reverbSend, tr.echoSend]) },
    { key: 'finish' },
  ],
};

const PIANO_ROLL: Tutorial = {
  id: 'pianoRoll',
  icon: 'scissors',
  minutes: 6,
  prepare: withoutTyping(ensureMelodyRegion),
  steps: [
    {
      key: 'open',
      keys: ['E'],
      target: ['[data-testid="piano-roll"]', '[data-command="view.editor"]'],
      enter: releaseTyping,
      done: () => ui().bottom === 'editor' && usePianoRoll.getState().tab === 'pianoRoll' && exists('[data-testid="piano-roll"]'),
      showMe: () => {
        usePianoRoll.setState({ tab: 'pianoRoll' });
        openPane('editor');
      },
    },
    { key: 'select', target: '[data-testid="piano-roll"]', done: () => usePianoRoll.getState().selected.length > 0 },
    { key: 'pitch', keys: ['↑', '↓'], target: '[data-testid="piano-roll"]', done: (w) => noteChanged(w, 'pitch') },
    { key: 'length', target: '[data-testid="piano-roll"]', done: (w) => noteChanged(w, 'length') },
    {
      key: 'add',
      keys: ['Ctrl', '+', '🖱'],
      target: '[data-testid="piano-roll"]',
      done: (w) => {
        const r = editedRegion();
        const before = r && midiRegions(w.startDoc).find((x) => x.region.id === r.id);
        return !!r && !!before && r.notes.length > before.region.notes.length;
      },
    },
    {
      key: 'delete',
      keys: ['Delete'],
      target: '[data-testid="piano-roll"]',
      done: (w) => {
        const r = editedRegion();
        const before = r && midiRegions(w.startDoc).find((x) => x.region.id === r.id);
        return !!r && !!before && r.notes.length < before.region.notes.length;
      },
    },
    {
      key: 'quantize',
      target: '[data-testid="region-quantize"]',
      done: (w) => w.edits.includes(t('undo.quantize')) || w.edits.includes(t('undo.quantizeNotes')),
    },
    { key: 'score', target: '[data-testid="tab-score"]', done: () => usePianoRoll.getState().tab === 'score', showMe: () => usePianoRoll.setState({ tab: 'score' }) },
    { key: 'finish' },
  ],
};

const COMPOSE: Tutorial = {
  id: 'compose',
  icon: 'sparkle',
  minutes: 3,
  prepare: withoutTyping(ensureProject),
  steps: [
    { key: 'open', keys: ['Ctrl', 'Shift', 'N'], target: '[data-menu="file"]', done: () => ui().dialog === 'compose', showMe: () => void runCommand('file.compose') },
    {
      key: 'describe',
      target: ['[data-testid="compose-text"]', '[data-testid="tracks-area"]'],
      done: (w) => {
        const now = doc().globals.arrangement;
        const before = w.startDoc.globals.arrangement;
        return now.length > 0 && (now.length !== before.length || doc().meta.name !== w.startDoc.meta.name);
      },
      showMe: async () => {
        const { composeAndOpen } = await import('../compose/build');
        if (ui().dialog === 'compose') ui().closeDialog();
        await composeAndOpen({ text: t('tutorials.composeSong'), variation: 0, target: 'new' });
      },
    },
    { key: 'listen', keys: ['Space'], target: '[data-command="transport.play"]', done: (w) => w.played },
    { key: 'change', keys: ['Y'], enter: releaseTyping, target: ['[data-testid="pane-library"]', '[data-command="view.library"]'], done: (w) => trackChanged(w, (tr) => tr.patch.patchId) },
    { key: 'another' },
    { key: 'finish' },
  ],
};

function drummerRegions(p: Project): DrummerRegion[] {
  return p.tracks.flatMap((tr) => tr.regions.filter((r): r is DrummerRegion => r.kind === 'drummer'));
}

const BEATS: Tutorial = {
  id: 'beats',
  icon: 'drum',
  minutes: 5,
  prepare: withoutTyping(ensureProject),
  steps: [
    {
      key: 'drummer',
      keys: ['Ctrl', 'Alt', 'U'],
      target: '[data-menu="track"]',
      done: (w) => doc().tracks.filter((tr) => tr.type === 'drummer').length > w.startDoc.tracks.filter((tr) => tr.type === 'drummer').length,
      showMe: () => void runCommand('track.newDrummer'),
    },
    {
      key: 'editor',
      keys: ['E'],
      enter: releaseTyping,
      target: ['[data-testid="drummer-editor"]', '[data-command="view.editor"]'],
      done: () => exists('[data-testid="drummer-editor"]'),
      showMe: () => {
        const drummer = doc().tracks.find((tr) => tr.type === 'drummer');
        if (!drummer) return;
        useSelection.getState().clear();
        view((d) => {
          d.ui.selectedTrackId = drummer.id;
        });
        openPane('editor');
      },
    },
    {
      key: 'style',
      target: '[data-testid="drummer-editor"]',
      done: (w) => {
        const before = new Map(drummerRegions(w.startDoc).map((r) => [r.id, JSON.stringify(r.settings)]));
        return drummerRegions(doc()).some((r) => before.has(r.id) && before.get(r.id) !== JSON.stringify(r.settings));
      },
    },
    { key: 'listen', keys: ['Space'], target: '[data-command="transport.play"]', done: (w) => w.played },
    { key: 'loops', keys: ['O'], target: '[data-command="view.loopBrowser"]', enter: releaseTyping, done: () => ui().right === 'loops', showMe: () => void (ui().right === 'loops' || ui().toggleRight('loops')) },
    {
      key: 'addLoop',
      target: ['[data-testid="loop-browser"]', '[data-testid="tracks-area"]'],
      done: (w) => regionCount(doc()) > regionCount(w.startDoc),
      showMe: async () => {
        const { availableLoops, addLoop, useUserLoops } = await import('../loops/actions');
        const removed = ui().settings?.loops.removedPacks ?? [];
        const def = availableLoops(removed, useUserLoops.getState().loops).find((l) => l.kind === 'midi');
        if (def) await addLoop(def, { trackId: null, tick: 0 });
      },
    },
    { key: 'finish' },
  ],
};

const MIX: Tutorial = {
  id: 'mix',
  icon: 'speaker',
  minutes: 5,
  prepare: withoutTyping(ensureSong),
  steps: [
    { key: 'welcome', keys: ['Space'] },
    { key: 'volume', target: '[data-testid="volume"]', done: (w) => trackChanged(w, (tr) => tr.volumeDb) },
    { key: 'pan', target: '[data-testid="pan"]', done: (w) => trackChanged(w, (tr) => tr.pan) },
    { key: 'muteSolo', target: ['[data-testid="mute"]', '[data-testid="tracks-area"]'], done: (w) => trackChanged(w, (tr) => [tr.mute, tr.solo]) },
    { key: 'export', target: '[data-menu="share"]', done: () => ui().dialog === 'exportSong', showMe: () => void runCommand('share.exportSong') },
    { key: 'save', target: '[data-testid="export-run"]', done: (w) => w.exported },
    { key: 'finish' },
  ],
};

/** Every tutorial, in the order the list shows them. */
export const TUTORIALS: readonly Tutorial[] = [PIANO, SOUNDS, RECORD, PIANO_ROLL, COMPOSE, BEATS, MIX];

export function findTutorial(id: string): Tutorial | undefined {
  return TUTORIALS.find((x) => x.id === id);
}

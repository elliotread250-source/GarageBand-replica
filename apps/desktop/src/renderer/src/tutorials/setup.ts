import { type MidiRegion, type Project, addRegion, barTicks, createMidiRegion, createProject, newId } from '@gbr/model';
import { PPQ } from '@gbr/shared';
import { typingReleaseAll, useMusicalTyping } from '../audio/musical-typing';
import { composeRequest, songProject } from '../compose/build';
import { t } from '../i18n';
import { addPatchTrack, adoptGenerated, confirmDiscard } from '../state/file-actions';
import { edit, useProject, view } from '../state/project';
import { useSelection } from '../state/selection';
import { transportActions } from '../state/transport';
import { useUi } from '../state/ui';

const PIANO = 'piano/concert-grand';

/** A new unsaved project with one piano track, selected. */
function pianoProject(): Project {
  const doc = createProject({ name: t('tutorials.projectName') });
  const track = addPatchTrack(doc, PIANO);
  doc.ui.selectedTrackId = track?.id ?? null;
  return doc;
}

/** Makes sure the studio is showing a project (a piano project if none is open). */
export async function ensureProject(): Promise<boolean> {
  const ui = useUi.getState();
  if (ui.dialog) ui.closeDialog();
  if (!ui.hasProject) adoptGenerated(pianoProject());
  else ui.enterStudio();
  return true;
}

/** Makes sure an unlocked software instrument track is selected, adding a piano if there is none. */
export async function ensureInstrumentTrack(): Promise<boolean> {
  await ensureProject();
  const doc = useProject.getState().doc;
  const selected = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
  if (selected?.type === 'instrument' && !selected.locked) return true;
  const other = doc.tracks.find((tr) => tr.type === 'instrument' && !tr.locked);
  if (other) {
    view((d) => {
      d.ui.selectedTrackId = other.id;
    });
    return true;
  }
  try {
    edit(t('tutorials.addPiano'), (d) => {
      const track = addPatchTrack(d, PIANO);
      if (track) d.ui.selectedTrackId = track.id;
    });
  } catch {
    useUi.getState().toast(t('tracks.limit'), 'warning');
    return false;
  }
  return true;
}

/** Twinkle, Twinkle, Little Star (traditional), as [pitch, beats]. */
const MELODY: readonly [number, number][] = [
  [60, 1], [60, 1], [67, 1], [67, 1], [69, 1], [69, 1], [67, 2],
  [65, 1], [65, 1], [64, 1], [64, 1], [62, 1], [62, 1], [60, 2],
];

/** Selects a MIDI region with notes on the instrument track, writing a short melody there if it has none. */
export async function ensureMelodyRegion(): Promise<boolean> {
  if (!(await ensureInstrumentTrack())) return false;
  const doc = useProject.getState().doc;
  const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId)!;
  let region = track.regions.find((r): r is MidiRegion => r.kind === 'midi' && r.notes.length >= 4);
  if (!region) {
    const bar = barTicks(doc);
    const end = track.regions.reduce((e, r) => Math.max(e, r.start + (r.loopLength || r.length)), 0);
    const start = Math.ceil(end / bar) * bar;
    const beats = MELODY.reduce((n, [, b]) => n + b, 0);
    const made = createMidiRegion(start, Math.ceil((beats * PPQ) / bar) * bar, t('tutorials.melodyName'));
    let tick = 0;
    made.notes = MELODY.map(([pitch, b]) => {
      // Played a little loose on purpose, so Quantize has something to fix.
      const loose = tick === 0 ? 0 : ((tick / PPQ) % 3) * 23 - 20;
      const note = { id: newId('n'), tick: Math.max(0, tick + loose), length: Math.round(b * PPQ * 0.9), pitch, velocity: 90 };
      tick += b * PPQ;
      return note;
    });
    edit(t('tutorials.addMelody'), (d) => {
      addRegion(d, track.id, made);
    });
    region = made;
  }
  useSelection.getState().set([region.id]);
  transportActions.locate(region.start);
  return true;
}

/** Opens a short composed song to mix, unless the open project already has music in it. */
export async function ensureSong(): Promise<boolean> {
  const ui = useUi.getState();
  if (ui.dialog) ui.closeDialog();
  const doc = useProject.getState().doc;
  if (ui.hasProject && doc.tracks.length >= 2 && doc.tracks.some((tr) => tr.regions.length > 0)) {
    ui.enterStudio();
    return true;
  }
  const song = composeRequest({ text: t('tutorials.mixSong'), variation: 0, target: 'new' });
  if (!(await confirmDiscard())) return false;
  adoptGenerated(songProject(song));
  return true;
}

/** Opens Musical Typing (keeping the on-screen piano if that is showing) and gives it the keyboard. */
export function focusTyping(): void {
  const s = useMusicalTyping.getState();
  useMusicalTyping.setState({ open: true, focused: true, view: s.open ? s.view : 'typing' });
}

/** Hands single-letter keys back to the app (E, Y and O play notes while Musical Typing has them). */
export function releaseTyping(): void {
  if (useMusicalTyping.getState().focused) useMusicalTyping.setState({ focused: false });
}

/** Closes Musical Typing so it does not cover the editors and mixer a tutorial points at. */
export function closeTyping(): void {
  if (!useMusicalTyping.getState().open) return;
  typingReleaseAll();
  useMusicalTyping.setState({ open: false, focused: false });
}

/** Runs a preparation, then closes Musical Typing. */
export function withoutTyping(prepare: () => Promise<boolean>): () => Promise<boolean> {
  return async () => {
    const ok = await prepare();
    if (ok) closeTyping();
    return ok;
  };
}

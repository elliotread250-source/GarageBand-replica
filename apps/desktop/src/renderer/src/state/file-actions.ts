import { setUpDrummerTrack } from '../drummer/actions';
import { DEFAULT_INSTRUMENT_PATCH, TEMPLATE_PATCHES, applySmart, findPatch } from '@gbr/content';
import { InvalidProjectError, NewerVersionError, type Project, type Track, addTrack, createProject, parseProject, recordingSettings, serializeProject } from '@gbr/model';
import { keyLabel } from '@gbr/shared';
import type { Draft } from 'immer';
import { liveAllNotesOff } from '../audio/live-notes';
import { t } from '../i18n';
import { ask } from './dialogs';
import { edit, history, isEdited, loadDocument, useProject } from './project';
import { clearClips } from '../audio/clips';
import { clearVariants } from '../audio/variants';
import { carryMediaTo, resetUntitledRoot, untitledMediaRoot } from '../audio/media';
import { useSelection } from './selection';
import { useTransport } from './transport';
import { type TemplateId, useUi } from './ui';

const toast = (message: string, kind: 'info' | 'warning' | 'error' = 'info') => useUi.getState().toast(message, kind);
let appVersion = '0.0.0';
export function setAppVersion(version: string): void {
  appVersion = version;
}

/** The document as it is written to disk: current cycle settings included. */
function snapshot(): Project {
  const doc = useProject.getState().doc;
  const tr = useTransport.getState();
  return { ...doc, cycle: { on: tr.cycle, start: tr.cycleStart, end: tr.cycleEnd }, meta: { ...doc.meta, appVersion } };
}

function nameFromPath(path: string): string {
  return path.replace(/^.*[\\/]/, '').replace(/\.gbrp$/i, '');
}

async function rememberRecent(path: string, doc: Project): Promise<void> {
  const settings = useUi.getState().settings;
  if (!settings) return;
  const entry = { path, name: doc.meta.name, modified: new Date().toISOString(), tempo: doc.tempo[0]?.bpm ?? 120, key: keyLabel(doc.key) };
  const recent = [entry, ...settings.recentProjects.filter((r) => r.path.toLowerCase() !== path.toLowerCase())].slice(0, 20);
  useUi.getState().setSettings(await window.gbr.settings.set({ recentProjects: recent }));
}

/** Applies a freshly loaded or created document to the whole app. */
function adopt(doc: Project, path: string | null, edited = false, untitledMedia: string | null = null): void {
  liveAllNotesOff();
  clearClips();
  clearVariants();
  resetUntitledRoot(path ? null : untitledMedia);
  useSelection.getState().clear();
  loadDocument(doc, path, edited);
  const tr = useTransport.getState();
  tr.setCycleRange(doc.cycle.start, doc.cycle.end);
  if (tr.cycle !== doc.cycle.on) tr.toggleCycle();
  useUi.getState().enterStudio();
}

/** Loads a document built by the app (a lesson), as an unsaved project. */
export function adoptGenerated(doc: Project): void {
  adopt(doc, null);
  void window.gbr.project.clearRecovery();
}

/** Offers to save unsaved changes. Returns false if the user cancelled. */
export async function confirmDiscard(): Promise<boolean> {
  if (!useUi.getState().hasProject || !isEdited()) return true;
  const choice = await ask(
    t('file.unsavedTitle'),
    t('file.unsavedMessage', { name: useProject.getState().doc.meta.name }),
    [
      { id: 'save', label: t('file.save'), primary: true },
      { id: 'discard', label: t('file.dontSave') },
      { id: 'cancel', label: t('common.cancel'), cancel: true },
    ],
  );
  if (choice === 'cancel') return false;
  if (choice === 'save') return save();
  return true;
}

export interface NewProjectRequest {
  template: TemplateId;
  tempo: number;
  key: Project['key'];
  timeSignature: { numerator: number; denominator: number };
}

/** Adds a track that plays a Library patch, as the templates do. Null if the patch does not exist. */
export function addPatchTrack(doc: Project | Draft<Project>, id: string, index?: number): Track | null {
  const def = findPatch(id);
  if (!def) return null;
  const applied = applySmart(def);
  const audio = def.trackType === 'audio';
  const track = addTrack(doc as Project, audio ? 'audio' : 'instrument', { patch: applied.patch, name: def.name, index });
  if (applied.reverbSend !== undefined) track.reverbSend = applied.reverbSend;
  if (applied.echoSend !== undefined) track.echoSend = applied.echoSend;
  if (audio) {
    // Ready to play through: monitoring on, and the guitar patches' input gate.
    track.monitor = true;
    if (def.inputGate !== undefined) track.recording = { ...recordingSettings(track), gate: true, gateDb: def.inputGate };
  }
  return track;
}

export async function newProject(req: NewProjectRequest): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  const doc = createProject({ tempo: req.tempo, key: req.key, timeSignature: req.timeSignature, appVersion });
  // Templates: one track per patch, the first selected.
  const patchIds = TEMPLATE_PATCHES[req.template as keyof typeof TEMPLATE_PATCHES] ?? [];
  for (const id of patchIds) {
    if (id.startsWith('drummer:')) {
      const track = addTrack(doc, 'drummer', { name: 'Drummer' });
      setUpDrummerTrack(doc, track, id.slice('drummer:'.length));
      continue;
    }
    addPatchTrack(doc, id);
  }
  if (doc.tracks[0]) doc.ui.selectedTrackId = doc.tracks[0].id;
  adopt(doc, null);
  await window.gbr.project.clearRecovery();
  if (req.template === 'empty') useUi.getState().openNewTrackDialog();
  return true;
}

export async function save(): Promise<boolean> {
  const path = useProject.getState().path;
  if (!path) return saveAs();
  return writeTo(path);
}

export async function saveAs(): Promise<boolean> {
  const current = useProject.getState();
  const chosen = await window.gbr.project.chooseSavePath(current.path ? nameFromPath(current.path) : current.doc.meta.name);
  if (!chosen) return false;
  // The project takes the name the user typed.
  edit('Rename Project', (d) => {
    d.meta.name = nameFromPath(chosen);
  }, { silent: true });
  return writeTo(chosen);
}

async function writeTo(path: string): Promise<boolean> {
  try {
    const doc = snapshot();
    // Changes made while the write is in flight stay "edited".
    const savedRevision = useProject.getState().revision;
    // A project saved somewhere new takes its recordings and imports along.
    await carryMediaTo(path, doc);
    await window.gbr.project.write(path, serializeProject(doc));
    useProject.setState({ savedRevision, path });
    await window.gbr.project.clearRecovery();
    await rememberRecent(path, doc);
    return true;
  } catch (err) {
    toast(t('file.saveFailed', { detail: err instanceof Error ? err.message : String(err) }), 'error');
    return false;
  }
}

function describeOpenError(err: unknown): string {
  if (err instanceof NewerVersionError) return t('file.newerVersion');
  if (err instanceof InvalidProjectError) return t('file.damaged', { detail: err.details });
  return t('file.openFailed', { detail: err instanceof Error ? err.message : String(err) });
}

export async function openPath(path: string): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  let doc: Project;
  try {
    doc = parseProject(await window.gbr.project.read(path));
  } catch (err) {
    toast(describeOpenError(err), 'error');
    const settings = useUi.getState().settings;
    if (settings && !(await window.gbr.project.exists(path))) {
      useUi.getState().setSettings(await window.gbr.settings.set({ recentProjects: settings.recentProjects.filter((r) => r.path !== path) }));
    }
    return false;
  }
  adopt({ ...doc, meta: { ...doc.meta, name: nameFromPath(path) } }, path);
  await window.gbr.project.clearRecovery();
  await rememberRecent(path, doc);
  return true;
}

/** File > Project Backups: loads an autosaved version in place of the open project. Saving writes it over the project. */
export async function restoreBackup(backupPath: string): Promise<void> {
  const path = useProject.getState().path;
  if (!path || !(await confirmDiscard())) return;
  try {
    const doc = parseProject(await window.gbr.project.read(backupPath));
    adopt({ ...doc, meta: { ...doc.meta, name: nameFromPath(path) } }, path, true);
    toast(t('file.backupRestored'));
  } catch (err) {
    toast(describeOpenError(err), 'error');
  }
}

export async function open(): Promise<boolean> {
  const path = await window.gbr.project.chooseOpenPath();
  return path ? openPath(path) : false;
}

export async function revertToSaved(): Promise<void> {
  const path = useProject.getState().path;
  if (!path || !isEdited()) return;
  const choice = await ask(t('file.revertTitle'), t('file.revertMessage'), [
    { id: 'revert', label: t('file.revert'), primary: true },
    { id: 'cancel', label: t('common.cancel'), cancel: true },
  ]);
  if (choice !== 'revert') return;
  try {
    adopt(parseProject(await window.gbr.project.read(path)), path);
  } catch (err) {
    toast(describeOpenError(err), 'error');
  }
}

/** File > Close: back to the Project Chooser. */
export async function closeProject(): Promise<void> {
  if (!(await confirmDiscard())) return;
  liveAllNotesOff();
  await window.gbr.project.clearRecovery();
  clearClips();
  resetUntitledRoot();
  loadDocument(createProject({ appVersion }), null);
  useUi.setState({ hasProject: false, view: 'chooser' });
}

export async function clearRecent(): Promise<void> {
  useUi.getState().setSettings(await window.gbr.settings.set({ recentProjects: [] }));
}

// ------------------------------------------------------------------ autosave and recovery

let autosaveTimer: ReturnType<typeof setInterval> | null = null;
let lastAutosavedRevision = -1;

/** Writes a recovery copy (and a project backup when saved) if anything changed since the last one. */
export async function autosave(): Promise<void> {
  const state = useProject.getState();
  if (!useUi.getState().hasProject || !isEdited() || state.revision === lastAutosavedRevision) return;
  lastAutosavedRevision = state.revision;
  const json = serializeProject(snapshot());
  try {
    await window.gbr.project.writeRecovery(json, state.path, untitledMediaRoot());
    if (state.path) await window.gbr.project.writeBackup(state.path, json);
  } catch (err) {
    void window.gbr.app.log('warn', `Autosave failed: ${String(err)}`);
  }
}

export function startAutosave(seconds: number): void {
  if (autosaveTimer) clearInterval(autosaveTimer);
  autosaveTimer = setInterval(() => void autosave(), Math.max(15, seconds) * 1000);
}

/** On launch: offers to restore the project that was open when the app last stopped unexpectedly. */
export async function offerRecovery(): Promise<boolean> {
  const record = await window.gbr.project.readRecovery();
  if (!record) return false;
  let doc: Project;
  try {
    doc = parseProject(record.json);
  } catch {
    await window.gbr.project.clearRecovery();
    return false;
  }
  const choice = await ask(t('file.recoverTitle'), t('file.recoverMessage', { name: doc.meta.name }), [
    { id: 'recover', label: t('file.recover'), primary: true },
    { id: 'discard', label: t('file.discard'), cancel: true },
  ]);
  if (choice !== 'recover') {
    await window.gbr.project.clearRecovery();
    return false;
  }
  adopt(doc, record.savedPath, true, record.mediaRoot ?? null);
  toast(t('file.recovered'));
  return true;
}

/** The window's close button with unsaved changes. */
export async function handleCloseRequest(): Promise<void> {
  if (await confirmDiscard()) {
    await window.gbr.project.clearRecovery();
    await window.gbr.window.forceClose();
  }
}

/** Keeps the main process informed so closing the window can ask first. */
export function trackEditedState(): void {
  let last = false;
  useProject.subscribe(() => {
    const edited = isEdited() && useUi.getState().hasProject;
    if (edited !== last) {
      last = edited;
      void window.gbr.window.setDocumentEdited(edited);
    }
  });
}

/** Used by templates and the New Track dialog defaults. */
export { DEFAULT_INSTRUMENT_PATCH, history };

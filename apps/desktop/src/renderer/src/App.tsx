import { installShareCommands } from './commands/install-share';
import { MovieWindow } from './automation/Movie';
import { installNavigationCommands } from './commands/install-navigation';
import { startFocusTracking } from './state/focus-area';
import { installAutomationCommands } from './commands/install-automation';
import { AddLoopDialog, SoundPacksDialog } from './loops/LoopDialogs';
import type { AppInfo } from '@gbr/shared';
import { useEffect, useState } from 'react';
import { bootAudio } from './audio/boot';
import { audio } from './audio/engine-client';
import { liveNoteOff, liveNoteOn, useLiveNotes } from './audio/live-notes';
import { LessonView } from './lessons/LessonView';
import { ComposeDialog } from './compose/ComposeDialog';
import { TranscribeDialog } from './transcribe/TranscribeDialog';
import { UserGuide } from './help/UserGuide';
import { Coach } from './tutorials/Coach';
import { TutorialsDialog } from './tutorials/TutorialList';
import { Tour, useFirstRunTour } from './help/Tour';
import { checkForUpdatesQuietly } from './help/updates';
import { frozenView } from './audio/freeze';
import { eventsFor } from './audio/engine-sync';
import { EV } from '@gbr/shared';
import { useLesson } from './lessons/store';
import { useSoundLibrary } from './audio/soundfonts';
import { useClips } from './audio/clips';
import { edit, useProject } from './state/project';
import { createEmptyMidiRegion, newId, setNotes } from '@gbr/model';
import { useSelection } from './state/selection';
import { useTransport } from './state/transport';
import { installShellCommands } from './commands/install-shell';
import { installTransportCommands } from './commands/install-transport';
import { useShortcuts } from './commands/useShortcuts';
import { AboutDialog } from './components/AboutDialog';
import { ControlBar } from './components/ControlBar';
import { ContextMenuHost } from './components/Menu';
import { MenuBar } from './components/MenuBar';
import { QuickHelp, Toasts, TransportAnnouncer } from './components/Overlays';
import { MusicalTypingWindow } from './components/MusicalTyping';
import { PluginEditorWindow } from './smart/SmartControls';
import { TunerWindow } from './components/Tuner';
import { loadUserPatches } from './state/patches';
import { AskDialogHost } from './components/AskDialog';
import { ExportDialog, ExportProgress } from './components/ExportDialog';
import { CalibrateDialog } from './components/CalibrateDialog';
import { NewTrackDialog } from './components/NewTrackDialog';
import { BottomPane, Library, RightPane } from './components/Panes';
import { installEditCommands } from './commands/install-edit';
import { autosave, handleCloseRequest, offerRecovery, openPath, setAppVersion, startAutosave, trackEditedState } from './state/file-actions';
import { TracksArea } from './tracks/TracksArea';
import { ProjectChooser } from './components/ProjectChooser';
import { SettingsDialog } from './components/SettingsDialog';
import styles from './components/Shell.module.css';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Splitter } from './components/Splitter';
import { TitleBar } from './components/TitleBar';
import { t } from './i18n';
import { useUi } from './state/ui';

installShellCommands();
installTransportCommands();
installEditCommands();
installAutomationCommands();
installNavigationCommands();
startFocusTracking();
installShareCommands();
trackEditedState();

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const view = useUi((s) => s.view);
  const hasProject = useUi((s) => s.hasProject);
  const dialog = useUi((s) => s.dialog);
  const closeDialog = useUi((s) => s.closeDialog);
  useShortcuts();
  useFirstRunTour(info?.testMode);

  useEffect(() => {
    void window.gbr.app.getInfo().then((appInfo) => {
      setInfo(appInfo);
      setAppVersion(appInfo.version);
      // The automated UI tests read engine state through this handle. It does not exist in normal runs.
      if (appInfo.testMode) {
        Object.assign(window, { __gbrTest: { audio, useTransport, useLiveNotes, useProject, useSelection, useSoundLibrary, useClips, useLesson, liveNoteOn, liveNoteOff, useUi, addNotes: addTestNotes, noteOns: testNoteOns }, __gbrAutosave: autosave });
      }
    });
    void window.gbr.settings.get().then((s) => {
      useUi.getState().setSettings(s);
      if (s.general.showQuickHelpOnLaunch && !useUi.getState().quickHelp) useUi.getState().toggleQuickHelp();
      setTimeout(checkForUpdatesQuietly, 8000);
      void bootAudio(s);
      startAutosave(s.advanced.autosaveSeconds);
      void loadUserPatches();
      // A file opened from Explorer wins over crash recovery.
      void window.gbr.project.takeOpenRequest().then(async (path) => {
        if (path) await openPath(path);
        else await offerRecovery();
      });
    });
    const offOpen = window.gbr.project.onOpenRequest((path) => void openPath(path));
    const offClose = window.gbr.window.onCloseRequested(() => void handleCloseRequest());
    const offSettings = window.gbr.settings.onChange((s) => {
      const prev = useUi.getState().settings;
      useUi.getState().setSettings(s);
      if (prev && prev.advanced.autosaveSeconds !== s.advanced.autosaveSeconds) startAutosave(s.advanced.autosaveSeconds);
    });
    return () => {
      offOpen();
      offClose();
      offSettings();
    };
  }, []);

  // No stray browser behaviour: drops and the default context menu do nothing unless a component handles them.
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    window.addEventListener('contextmenu', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
      window.removeEventListener('contextmenu', block);
    };
  }, []);

  return (
    <div className={styles.app} data-view={view} data-platform={info?.platform}>
      <TitleBar platform={info?.platform ?? ''} />
      <MenuBar />
      {view === 'lesson' ? <LessonView /> : view === 'studio' || hasProject ? <Studio /> : <div className={styles.body} />}
      {view === 'chooser' ? <ProjectChooser /> : null}
      {dialog === 'about' ? <AboutDialog info={info} onClose={closeDialog} /> : null}
      {dialog === 'settings' ? <SettingsDialog onClose={closeDialog} /> : null}
      {dialog === 'shortcuts' ? <ShortcutsDialog onClose={closeDialog} /> : null}
      {dialog === 'newTrack' ? <NewTrackDialog /> : null}
      {dialog === 'exportSong' ? <ExportDialog /> : null}
      {dialog === 'calibrate' ? <CalibrateDialog /> : null}
      {dialog === 'soundPacks' ? <SoundPacksDialog /> : null}
      <MovieWindow />
      {dialog === 'addLoop' ? <AddLoopDialog /> : null}
      {dialog === 'userGuide' ? <UserGuide /> : null}
      {dialog === 'compose' ? <ComposeDialog /> : null}
      {dialog === 'transcribe' ? <TranscribeDialog /> : null}
      {dialog === 'tutorials' ? <TutorialsDialog /> : null}
      <ExportProgress />
      <AskDialogHost />
      {view === 'studio' || view === 'lesson' ? <MusicalTypingWindow /> : null}
      {view === 'studio' ? <PluginEditorWindow /> : null}
      {view === 'studio' || view === 'lesson' ? <TunerWindow /> : null}
      <QuickHelp />
      <Toasts />
      <TransportAnnouncer />
      <Tour />
      <Coach />
      <ContextMenuHost />
    </div>
  );
}

function Studio() {
  const library = useUi((s) => s.library);
  const bottom = useUi((s) => s.bottom);
  const right = useUi((s) => s.right);
  const sizes = useUi((s) => s.sizes);
  const setSize = useUi((s) => s.setSize);

  return (
    <>
      <ControlBar />
      <div className={styles.body}>
        {library ? (
          <>
            <Library width={sizes.library} />
            <Splitter axis="v" size={sizes.library} direction={1} min={180} max={420} onResize={(px) => setSize('library', px)} label={t('cmd.view.library')} />
          </>
        ) : null}
        <div className={styles.center}>
          <TracksArea />
          {bottom ? (
            <>
              <Splitter axis="h" size={sizes.bottom} direction={-1} min={140} max={Math.round(window.innerHeight * 0.7)} onResize={(px) => setSize('bottom', px)} label={t(bottom === 'smartControls' ? 'cmd.view.smartControls' : 'cmd.view.editor')} />
              <BottomPane height={sizes.bottom} />
            </>
          ) : null}
        </div>
        {right ? (
          <>
            <Splitter axis="v" size={sizes.right} direction={-1} min={240} max={520} onResize={(px) => setSize('right', px)} label="Right pane" />
            <RightPane width={sizes.right} />
          </>
        ) : null}
      </div>
    </>
  );
}

/** Test hook: adds a MIDI region with notes to a track in one undoable step. */
/** Note-on ticks the engine is given for a track (after groove matching and freezing). */
function testNoteOns(trackIndex: number): number[] {
  const doc = frozenView(useProject.getState().doc);
  const track = doc.tracks[trackIndex];
  if (!track) return [];
  const ev = eventsFor(doc, track);
  const out: number[] = [];
  for (let o = 0; o < ev.length; o += 4) if (ev[o + 1] === EV.noteOn) out.push(ev[o]!);
  return out;
}

function addTestNotes(trackIndex: number, start: number, length: number, notes: { tick: number; length: number; pitch: number; velocity: number }[]): string | null {
  return edit('Add Notes', (doc) => {
    const track = doc.tracks[trackIndex];
    if (!track) return null;
    const region = createEmptyMidiRegion(doc, track.id, start, length);
    if (!region) return null;
    setNotes(doc, region.id, notes.map((n) => ({ ...n, id: newId('n') })));
    return region.id;
  });
}

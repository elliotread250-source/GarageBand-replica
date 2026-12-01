import type { AppInfo } from '@gbr/shared';
import { useEffect, useState } from 'react';
import { bootAudio } from './audio/boot';
import { audio } from './audio/engine-client';
import { useLiveNotes } from './audio/live-notes';
import { useTransport } from './state/transport';
import { installShellCommands } from './commands/install-shell';
import { installTransportCommands } from './commands/install-transport';
import { useShortcuts } from './commands/useShortcuts';
import { AboutDialog } from './components/AboutDialog';
import { ControlBar } from './components/ControlBar';
import { ContextMenuHost } from './components/Menu';
import { MenuBar } from './components/MenuBar';
import { QuickHelp, Toasts } from './components/Overlays';
import { MusicalTypingWindow } from './components/MusicalTyping';
import { BottomPane, Library, RightPane, TracksArea } from './components/Panes';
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

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const view = useUi((s) => s.view);
  const hasProject = useUi((s) => s.hasProject);
  const dialog = useUi((s) => s.dialog);
  const closeDialog = useUi((s) => s.closeDialog);
  useShortcuts();

  useEffect(() => {
    void window.gbr.app.getInfo().then((appInfo) => {
      setInfo(appInfo);
      // The automated UI tests read engine state through this handle. It does not exist in normal runs.
      if (appInfo.testMode) (window as unknown as { __gbrTest: unknown }).__gbrTest = { audio, useTransport, useLiveNotes };
    });
    void window.gbr.settings.get().then((s) => {
      useUi.getState().setSettings(s);
      if (s.general.showQuickHelpOnLaunch && !useUi.getState().quickHelp) useUi.getState().toggleQuickHelp();
      void bootAudio(s);
    });
    return window.gbr.settings.onChange((s) => useUi.getState().setSettings(s));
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
      {view === 'studio' || hasProject ? <Studio /> : <div className={styles.body} />}
      {view === 'chooser' ? <ProjectChooser /> : null}
      {dialog === 'about' ? <AboutDialog info={info} onClose={closeDialog} /> : null}
      {dialog === 'settings' ? <SettingsDialog onClose={closeDialog} /> : null}
      {dialog === 'shortcuts' ? <ShortcutsDialog onClose={closeDialog} /> : null}
      {view === 'studio' ? <MusicalTypingWindow /> : null}
      <QuickHelp />
      <Toasts />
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

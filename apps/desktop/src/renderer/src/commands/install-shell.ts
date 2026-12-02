import { useExport } from '../audio/export';
import { useTuner } from '../components/Tuner';
import { useProject } from '../state/project';
import { type LcdMode, useUi } from '../state/ui';
import { registerCommands } from './registry';

/** Behaviour for the commands the window shell owns: panes, dialogs, app lifecycle. */
export function installShellCommands(): void {
  const ui = () => useUi.getState();
  const inStudio = () => ui().view === 'studio';
  const selectedIsAudio = () => {
    const doc = useProject.getState().doc;
    return doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId)?.type === 'audio';
  };
  const lcd = (mode: LcdMode) => ({ run: () => ui().setLcdMode(mode), checked: () => ui().lcdMode === mode });

  registerCommands({
    'file.new': { run: () => ui().showChooser() },
    'app.quit': {
      run: () =>
        void import('../state/file-actions').then(async ({ confirmDiscard }) => {
          if (await confirmDiscard()) {
            await window.gbr.project.clearRecovery();
            await window.gbr.app.quit();
          }
        }),
    },
    'app.settings': { run: () => ui().openDialog('settings') },
    'help.about': { run: () => ui().openDialog('about') },
    'record.calibrate': { run: () => ui().openDialog('calibrate'), enabled: inStudio },
    // The tuner listens to an audio track's input, so it needs one selected.
    'window.tuner': {
      run: () => useTuner.setState((s) => ({ open: !s.open })),
      enabled: () => inStudio() && (useTuner.getState().open || selectedIsAudio()),
      checked: () => useTuner.getState().open,
    },
    'share.exportSong': {
      run: () => ui().openDialog('exportSong'),
      enabled: () => inStudio() && !useExport.getState().running,
    },
    'help.shortcuts': { run: () => ui().openDialog('shortcuts') },
    'help.reportIssue': { run: () => void window.gbr.app.openExternal('issues') },

    'view.library': { run: () => ui().toggleLibrary(), enabled: inStudio, checked: () => ui().library },
    'view.quickHelp': { run: () => ui().toggleQuickHelp(), checked: () => ui().quickHelp },
    'view.smartControls': { run: () => ui().toggleBottom('smartControls'), enabled: inStudio, checked: () => ui().bottom === 'smartControls' },
    'editor.pianoRoll': {
      run: () => {
        void import('../editors/piano-roll-state').then((m) => m.usePianoRoll.setState({ tab: 'pianoRoll' }));
        if (ui().bottom !== 'editor') ui().toggleBottom('editor');
      },
      enabled: inStudio,
    },
    'view.editor': { run: () => ui().toggleBottom('editor'), enabled: inStudio, checked: () => ui().bottom === 'editor' },
    'view.loopBrowser': { run: () => ui().toggleRight('loops'), enabled: inStudio, checked: () => ui().right === 'loops' },
    'view.notePad': { run: () => ui().toggleRight('notepad'), enabled: inStudio, checked: () => ui().right === 'notepad' },
    'view.mediaBrowser': { run: () => ui().toggleRight('media'), enabled: inStudio, checked: () => ui().right === 'media' },
    'view.fullScreen': {
      run: () => void window.gbr.window.setFullScreen(!ui().fullScreen),
      checked: () => ui().fullScreen,
    },

    'lcd.beatsProject': lcd('beatsProject'),
    'lcd.beatsTime': lcd('beatsTime'),
    'lcd.beats': lcd('beats'),
    'lcd.time': lcd('time'),
  });
}

import { useExport } from '../audio/export';
import { useChooser } from '../components/ProjectChooser';
import { useTuner } from '../components/Tuner';
import { useProject } from '../state/project';
import { usePluginEditor } from '../smart/plugins';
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
  /** Window > Show Amp Designer / Show Pedalboard: the selected track's plug-in window. */
  const pluginWindow = (types: string[]) => {
    const slotOf = () => {
      const doc = useProject.getState().doc;
      const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
      const index = track ? track.patch.effects.findIndex((fx) => types.includes(fx.typeId)) : -1;
      return track && index >= 0 ? { trackId: track.id, index } : null;
    };
    const isOpen = () => {
      const at = slotOf();
      const open = usePluginEditor.getState();
      return at !== null && open.trackId === at.trackId && open.target === at.index;
    };
    return {
      run: () => {
        const at = slotOf();
        if (!at) return;
        usePluginEditor.setState(isOpen() ? { trackId: null, target: null } : { trackId: at.trackId, target: at.index });
      },
      enabled: () => inStudio() && slotOf() !== null,
      checked: isOpen,
    };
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
    'window.ampDesigner': pluginWindow(['amp-designer', 'bass-amp-designer']),
    'window.pedalboard': pluginWindow(['pedalboard']),
    'share.exportSong': {
      run: () => ui().openDialog('exportSong'),
      enabled: () => inStudio() && !useExport.getState().running,
    },
    'help.shortcuts': { run: () => ui().openDialog('shortcuts') },
    'help.reportIssue': { run: () => void window.gbr.app.openExternal('issues') },
    'help.userGuide': { run: () => ui().openDialog('userGuide') },
    'file.transcribe': { run: () => ui().openDialog('transcribe') },
    'file.compose': { run: () => (ui().hasProject ? ui().openDialog('compose') : (useChooser.setState({ section: 'compose' }), ui().showChooser())) },
    'help.checkUpdates': { run: () => void import('../help/updates').then((m) => m.checkForUpdates()) },
    'help.tutorials': {
      run: () => {
        if (ui().view === 'chooser') useChooser.setState({ section: 'tutorials' });
        else ui().openDialog('tutorials');
      },
    },
    'help.tour': { run: () => void import('../help/Tour').then((m) => m.startTour()) },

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
    'editor.score': {
      run: () => {
        void import('../editors/piano-roll-state').then((m) => m.usePianoRoll.setState({ tab: 'score' }));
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

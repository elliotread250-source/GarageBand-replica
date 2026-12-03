import { deleteUnusedTakes } from '@gbr/model';
import { liveAllNotesOff } from '../audio/live-notes';
import { captureLastPerformance, toggleRecord, useRecorder } from '../audio/recorder';
import { t as tr } from '../i18n';
import { edit } from '../state/project';
import { useSelection } from '../state/selection';
import { typingReleaseAll, useMusicalTyping } from '../audio/musical-typing';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { registerCommands } from './registry';

const settingsPatch = (patch: Parameters<typeof window.gbr.settings.set>[0]) =>
  void window.gbr.settings.set(patch).then((s) => useUi.getState().setSettings(s));

/** Record > Count-in: None turns the count-in off; 1 or 2 bars sets the length and turns it on. */
const countIn = (bars: 0 | 1 | 2) => ({
  run: () => {
    settingsPatch({ metronome: { countInBars: bars } });
    const on = useTransport.getState().countInOn;
    if ((bars > 0) !== on) useTransport.getState().toggleCountIn();
  },
  checked: () => (bars === 0 ? !useTransport.getState().countInOn : useTransport.getState().countInOn && (useUi.getState().settings?.metronome.countInBars ?? 1) === bars),
});

const cycleMode = (mode: 'takes' | 'merge') => ({
  run: () => settingsPatch({ general: { cycleRecordingMode: mode } }),
  checked: () => (useUi.getState().settings?.general.cycleRecordingMode ?? 'takes') === mode,
});

/** Transport, metronome and live-input window commands (Phase 1). */
export function installTransportCommands(): void {
  const inStudio = () => useUi.getState().view === 'studio';
  const t = () => useTransport.getState();
  const openTyping = (view: 'typing' | 'piano') => {
    const s = useMusicalTyping.getState();
    if (s.open && s.view === view) {
      typingReleaseAll();
      useMusicalTyping.setState({ open: false, focused: false });
    } else {
      typingReleaseAll();
      useMusicalTyping.setState({ open: true, focused: true, view });
    }
  };

  registerCommands({
    'transport.playStop': { run: transportActions.playStop, enabled: inStudio },
    'transport.play': { run: transportActions.play, enabled: inStudio, checked: () => t().playing },
    'transport.stop': {
      run: () => {
        transportActions.stop();
        liveAllNotesOff();
      },
      enabled: inStudio,
    },
    'transport.rewind': { run: () => transportActions.moveBars(-1), enabled: inStudio },
    'transport.forward': { run: () => transportActions.moveBars(1), enabled: inStudio },
    'transport.toStart': { run: transportActions.toStart, enabled: inStudio },
    'transport.cycle': { run: () => t().toggleCycle(), enabled: inStudio, checked: () => t().cycle },
    'record.metronome': { run: () => t().toggleMetronome(), enabled: inStudio, checked: () => t().metronome },
    'record.countIn': { run: () => t().toggleCountIn(), enabled: inStudio, checked: () => t().countInOn },
    'transport.record': { run: toggleRecord, enabled: inStudio, checked: () => t().recording || useRecorder.getState().active },
    'record.captureLast': {
      run: () => {
        if (!captureLastPerformance()) useUi.getState().toast(tr('record.nothingToCapture'), 'info');
      },
      enabled: inStudio,
    },
    'countIn.none': countIn(0),
    'countIn.one': countIn(1),
    'countIn.two': countIn(2),
    'cycleRec.takes': cycleMode('takes'),
    'cycleRec.merge': cycleMode('merge'),
    'record.deleteUnusedTakes': {
      run: () => {
        const ids = useSelection.getState().regions;
        edit(tr('undo.deleteUnusedTakes'), (d) => deleteUnusedTakes(d, ids.length ? ids : undefined));
      },
      enabled: inStudio,
    },
    'window.musicalTyping': { run: () => openTyping('typing'), enabled: inStudio, checked: () => useMusicalTyping.getState().open && useMusicalTyping.getState().view === 'typing' },
    'window.keyboard': { run: () => openTyping('piano'), enabled: inStudio, checked: () => useMusicalTyping.getState().open && useMusicalTyping.getState().view === 'piano' },
  });
}

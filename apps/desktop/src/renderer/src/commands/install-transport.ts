import { liveAllNotesOff } from '../audio/live-notes';
import { typingReleaseAll, useMusicalTyping } from '../audio/musical-typing';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { registerCommands } from './registry';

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
    'window.musicalTyping': { run: () => openTyping('typing'), enabled: inStudio, checked: () => useMusicalTyping.getState().open && useMusicalTyping.getState().view === 'typing' },
    'window.keyboard': { run: () => openTyping('piano'), enabled: inStudio, checked: () => useMusicalTyping.getState().open && useMusicalTyping.getState().view === 'piano' },
  });
}

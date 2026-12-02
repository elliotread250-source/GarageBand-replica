import { MASTER_OWNER, addAutomationPoint, createFadeOut, projectContentEnd } from '@gbr/model';
import { t } from '../i18n';
import { useAutomation } from '../automation/params';
import { openMovie, useMovie } from '../automation/Movie';
import { edit, useProject, view } from '../state/project';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { useView } from '../state/view';
import { docTempoMap } from '../tracks/waveform';
import { registerCommands } from './registry';

const inStudio = () => useUi.getState().view === 'studio';
const doc = () => useProject.getState().doc;
const selectedTrack = () => doc().tracks.find((tr) => tr.id === doc().ui.selectedTrackId);
type GlobalFlag = 'showMaster' | 'showArrangement' | 'showTempo' | 'showTransposition' | 'showMovie';
const toggleGlobal = (flag: GlobalFlag) => ({
  run: () => view((d) => {
    d.globals[flag] = !d.globals[flag];
  }),
  enabled: inStudio,
  checked: () => doc().globals[flag],
});

/** Mix menu automation commands and Track > Show global tracks (spec 18, 19). */
export function installAutomationCommands(): void {
  registerCommands({
    'mix.showAutomation': {
      run: () => useView.setState((s) => ({ automation: !s.automation })),
      enabled: inStudio,
      checked: () => useView.getState().automation,
    },
    'mix.fadeOut': {
      run: () => {
        const d = doc();
        const end = projectContentEnd(d);
        // Ten seconds, at the tempo where the fade starts.
        const tempo = docTempoMap(d);
        const start = Math.max(0, tempo.secondsToTicks(Math.max(0, tempo.ticksToSeconds(end) - 10)));
        edit(t('undo.fadeOut'), (draft) => {
          createFadeOut(draft, end, end - start);
          draft.globals.showMaster = true;
        });
        useView.setState({ automation: true });
      },
      enabled: () => inStudio() && projectContentEnd(doc()) > 0,
    },
    'mix.deleteAutomation': {
      run: () => {
        const tr = selectedTrack();
        if (!tr) return;
        edit(t('undo.deleteAutomation'), (d) => {
          const x = d.tracks.find((y) => y.id === tr.id);
          if (x) x.automation = [];
        });
        useAutomation.setState({ selection: null });
      },
      enabled: () => inStudio() && (selectedTrack()?.automation.some((l) => l.points.length > 0) ?? false),
    },
    'mix.moveAutomationWithRegions': {
      run: () => useAutomation.setState((s) => ({ moveWithRegions: !s.moveWithRegions })),
      enabled: inStudio,
      checked: () => useAutomation.getState().moveWithRegions,
    },
    'mix.recordAutomation': {
      run: () => useAutomation.setState((s) => ({ write: !s.write })),
      enabled: inStudio,
      checked: () => useAutomation.getState().write,
    },
    'movie.open': { run: () => void openMovie(), enabled: inStudio },
    'movie.remove': {
      run: () => {
        edit(t('undo.removeMovie'), (d) => {
          d.globals.movie = null;
        });
        useMovie.setState({ fileId: null, url: null, duration: 0, thumbs: [], window: false });
      },
      enabled: () => inStudio() && doc().globals.movie !== null,
    },
    'track.showMaster': toggleGlobal('showMaster'),
    'track.showArrangement': toggleGlobal('showArrangement'),
    'track.showTempo': toggleGlobal('showTempo'),
    'track.showTransposition': toggleGlobal('showTransposition'),
    'track.showMovie': toggleGlobal('showMovie'),
  });
}

/**
 * Touch-write (Mix > Record Automation): while the song plays, moving a fader, pan or Smart Control writes points
 * at the playhead into that parameter's lane.
 */
export function touchWrite(owner: string, param: string, value: number): void {
  if (!useAutomation.getState().write || !useTransport.getState().playing) return;
  const tick = Math.max(0, Math.round(useTransport.getState().tick));
  edit(t('undo.recordAutomation'), (d) => addAutomationPoint(d, owner, param, tick, value), { coalesce: `touch:${owner}:${param}` });
}

export { MASTER_OWNER };

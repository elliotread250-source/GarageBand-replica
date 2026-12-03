import { findLoop } from '@gbr/content';
import { cutTimeRange, deleteTempoPoint, deleteTranspositionPoint, findRegion, setTempoPoint, setTranspositionPoint } from '@gbr/model';
import { ticksPerBar } from '@gbr/shared';
import { addNextMarker } from '../automation/GlobalTracks';
import { useSettingsTab } from '../components/SettingsDialog';
import { t } from '../i18n';
import { previewLoop, usePreview } from '../loops/actions';
import { printScore, scoreTarget } from '../score/print';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { currentTick, transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { docTempoMap } from '../tracks/waveform';
import { registerCommands } from './registry';

const inStudio = () => useUi.getState().view === 'studio';
const doc = () => useProject.getState().doc;
const tr = () => useTransport.getState();
const bar = () => ticksPerBar(doc().timeSignature);
const beat = () => bar() / doc().timeSignature.numerator;

/** The span Edit > Cut Section removes: the cycle area when Cycle is on, else the arrangement section at the playhead. */
function sectionSpan(): [number, number] | null {
  const s = tr();
  if (s.cycle && s.cycleEnd > s.cycleStart) return [s.cycleStart, s.cycleEnd];
  const tick = currentTick();
  const m = doc().globals.arrangement.find((x) => tick >= x.start && tick < x.start + x.length);
  return m ? [m.start, m.start + m.length] : null;
}

/** Points Delete Tempo/Transposition Points removes: those in the cycle area, else the last one at or before the playhead. */
function pointsToDelete(points: readonly { tick: number }[], keepZero: boolean): number[] {
  const s = tr();
  const candidates = points.filter((p) => !(keepZero && p.tick === 0));
  if (s.cycle && s.cycleEnd > s.cycleStart) return candidates.filter((p) => p.tick >= s.cycleStart && p.tick < s.cycleEnd).map((p) => p.tick);
  const tick = currentTick();
  const before = candidates.filter((p) => p.tick <= tick + 1);
  return before.length ? [before[before.length - 1]!.tick] : [];
}

const snapToBeat = (tick: number) => Math.round(tick / beat()) * beat();

/** Transport navigation, locators, arrangement, tempo and transposition editing, and a few window commands. */
export function installNavigationCommands(): void {
  registerCommands({
    'transport.playFromSelection': {
      run: () => {
        const d = doc();
        const starts = useSelection.getState().regions.map((id) => findRegion(d, id)?.region.start).filter((x): x is number => x !== undefined);
        if (starts.length === 0) return;
        if (tr().playing) transportActions.stop();
        transportActions.locate(Math.min(...starts));
        transportActions.play();
      },
      enabled: () => inStudio() && useSelection.getState().regions.length > 0,
    },
    'transport.preview': {
      run: () => {
        // The Loop Browser's selected loop, else the selected region from its start.
        const p = usePreview.getState();
        const loop = useUi.getState().right === 'loops' && p.selected ? findLoop(p.selected) : undefined;
        if (loop) {
          previewLoop(p.id === loop.id ? null : loop);
          return;
        }
        const ref = useSelection.getState().regions.map((id) => findRegion(doc(), id)).find(Boolean);
        if (!ref) return;
        if (tr().playing) {
          transportActions.stop();
          return;
        }
        transportActions.locate(ref.region.start);
        transportActions.play();
      },
      enabled: inStudio,
    },
    'cycle.forward': {
      run: () => {
        const s = tr();
        const len = s.cycleEnd - s.cycleStart;
        s.setCycleRange(s.cycleStart + len, s.cycleEnd + len);
      },
      enabled: () => inStudio() && tr().cycleEnd > tr().cycleStart,
    },
    'cycle.back': {
      run: () => {
        const s = tr();
        const len = s.cycleEnd - s.cycleStart;
        const start = Math.max(0, s.cycleStart - len);
        s.setCycleRange(start, start + len);
      },
      enabled: () => inStudio() && tr().cycleStart > 0,
    },
    'transport.toLeftLocator': { run: () => transportActions.locate(tr().cycleStart), enabled: inStudio },
    'transport.toRightLocator': { run: () => transportActions.locate(tr().cycleEnd), enabled: inStudio },
    'record.metronomeSettings': {
      run: () => {
        useSettingsTab.setState({ tab: 'metronome' });
        useUi.getState().openDialog('settings');
      },
      enabled: () => useUi.getState().view !== 'lesson',
    },
    'window.soundLibrary': { run: () => useUi.getState().openDialog('soundPacks'), enabled: inStudio },
    'edit.addArrangementMarker': { run: addNextMarker, enabled: inStudio },
    'edit.cutSection': {
      run: () => {
        const span = sectionSpan();
        if (!span) return;
        edit(t('undo.cutSection'), (d) => cutTimeRange(d, span[0], span[1]));
        const s = tr();
        if (s.cycle) s.toggleCycle();
        transportActions.locate(span[0]);
      },
      enabled: () => inStudio() && sectionSpan() !== null,
    },
    'tempo.addPoint': {
      run: () => {
        const tick = Math.max(1, snapToBeat(currentTick()));
        const bpm = docTempoMap(doc()).bpmAtTick(tick);
        edit(t('undo.tempo'), (d) => {
          setTempoPoint(d, tick, bpm);
          d.globals.showTempo = true;
        });
      },
      enabled: inStudio,
    },
    'tempo.deletePoints': {
      run: () => {
        const ticks = pointsToDelete(doc().tempo, true);
        edit(t('undo.tempo'), (d) => ticks.forEach((tk) => deleteTempoPoint(d, tk)));
      },
      enabled: () => inStudio() && pointsToDelete(doc().tempo, true).length > 0,
    },
    'transposition.addPoint': {
      run: () => {
        const tick = snapToBeat(currentTick());
        const before = doc().globals.transposition.filter((p) => p.tick <= tick);
        edit(t('undo.transposition'), (d) => {
          setTranspositionPoint(d, tick, before[before.length - 1]?.semitones ?? 0);
          d.globals.showTransposition = true;
        });
      },
      enabled: inStudio,
    },
    'transposition.deletePoints': {
      run: () => {
        const ticks = pointsToDelete(doc().globals.transposition, false);
        edit(t('undo.transposition'), (d) => ticks.forEach((tk) => deleteTranspositionPoint(d, tk)));
      },
      enabled: () => inStudio() && pointsToDelete(doc().globals.transposition, false).length > 0,
    },
    'file.printScore': {
      run: () => {
        const target = scoreTarget();
        if (target) void printScore(target.region, target.trackName);
      },
      enabled: () => inStudio() && scoreTarget() !== null,
    },
    'editor.flex': {
      run: () => {
        const track = flexTrack();
        if (!track) return;
        edit(t('audioEditor.enableFlex'), (d) => {
          const x = d.tracks.find((y) => y.id === track.id);
          if (x) x.flex = !track.flex;
        });
      },
      enabled: () => inStudio() && flexTrack() !== undefined,
      checked: () => Boolean(flexTrack()?.flex),
    },
  });
}

/** The audio track Enable Flex applies to: the selected audio region's track, else the selected audio track. */
function flexTrack() {
  const d = doc();
  const ref = useSelection.getState().regions.map((id) => findRegion(d, id)).find((r) => r?.region.kind === 'audio');
  if (ref) return ref.track;
  const track = d.tracks.find((x) => x.id === d.ui.selectedTrackId);
  return track?.type === 'audio' ? track : undefined;
}

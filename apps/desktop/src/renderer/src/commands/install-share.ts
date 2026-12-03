import { exportArchive, exportMidi, exportMovie, exportRingtone, exportStems } from '../audio/share';
import { useExport } from '../audio/export';
import { useMovie } from '../automation/Movie';
import { exportScorePdf, scoreTarget } from '../score/print';
import { useProject } from '../state/project';
import { useUi } from '../state/ui';
import { registerCommands } from './registry';

const inStudio = () => useUi.getState().view === 'studio';
const idle = () => inStudio() && !useExport.getState().running;
const hasContent = () => idle() && useProject.getState().doc.tracks.some((tr) => tr.regions.length > 0);

/** Share menu (spec 20): ringtone, stems, MIDI, archive and movie, beside Export Song to Disk. */
export function installShareCommands(): void {
  registerCommands({
    'share.exportRingtone': { run: () => void exportRingtone(), enabled: hasContent },
    'share.exportStems': { run: () => void exportStems(), enabled: hasContent },
    'share.exportMidi': { run: () => void exportMidi(), enabled: () => idle() && useProject.getState().doc.tracks.some((tr) => tr.regions.some((r) => r.kind !== 'audio')) },
    'share.exportArchive': { run: () => void exportArchive(), enabled: idle },
    'share.exportMovie': { run: () => void exportMovie(), enabled: () => idle() && Boolean(useMovie.getState().url) },
    'share.exportScorePdf': {
      run: () => {
        const target = scoreTarget();
        if (target) void exportScorePdf(target.region, target.trackName);
      },
      enabled: () => idle() && scoreTarget() !== null,
    },
    'movie.exportAudio': { run: () => void exportMovie(), enabled: () => idle() && Boolean(useMovie.getState().url) },
  });
}

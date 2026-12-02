import { type MidiRegion, findRegion } from '@gbr/model';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useUi } from '../state/ui';
import { keyFifths, layoutScore } from './layout';
import { renderScore } from './render';
import { autoClef, regionScoreNotes, useScore } from './ScoreView';
import { ticksPerBar } from '@gbr/shared';

/** The region's score as a printable HTML page (A4, black on white). */
export function scoreHtml(region: MidiRegion, trackName: string): string {
  const doc = useProject.getState().doc;
  const notes = regionScoreNotes(region);
  const choice = useScore.getState().clef;
  const clef = choice === 'auto' ? autoClef(notes, /piano|keys|organ/i.test(trackName)) : choice;
  const layout = layoutScore(notes, { numerator: doc.timeSignature.numerator, denominator: doc.timeSignature.denominator, fifths: keyFifths(doc.key.root, doc.key.mode), clef, bars: Math.ceil(region.length / ticksPerBar(doc.timeSignature)) });
  const title = [doc.meta.name, trackName].filter(Boolean).join(' · ');
  const { svg } = renderScore(layout, { width: 700, title, ink: '#000' });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, '')}</title><style>@page { size: A4; margin: 14mm } html, body { margin: 0; background: #fff } svg { display: block; margin: 0 auto }</style></head><body>${svg}</body></html>`;
}

/** Share > Export Score as PDF (and the Score editor's Print button). */
export async function exportScorePdf(region: MidiRegion, trackName: string): Promise<void> {
  const name = `${useProject.getState().doc.meta.name || 'Score'}${trackName ? ` - ${trackName}` : ''}`;
  const path = await window.gbr.exports.chooseSavePath(name, 'pdf', useProject.getState().path);
  if (!path) return;
  try {
    const bytes = await window.gbr.exports.printPdf(scoreHtml(region, trackName));
    await window.gbr.exports.write(path, bytes);
    useUi.getState().toast(t('export.done', { file: path.split(/[\\/]/).pop() ?? path }), 'info', [{ label: t('export.reveal'), run: () => void window.gbr.project.reveal(path) }]);
  } catch (err) {
    useUi.getState().toast(err instanceof Error ? err.message : String(err), 'error');
  }
}

/** File > Print Score: the system print dialog for the region's score. */
export async function printScore(region: MidiRegion, trackName: string): Promise<void> {
  try {
    await window.gbr.exports.print(scoreHtml(region, trackName));
  } catch (err) {
    useUi.getState().toast(err instanceof Error ? err.message : String(err), 'error');
  }
}

/** The region Export Score as PDF prints: the selected MIDI region, else the first on the selected track. */
export function scoreTarget(): { region: MidiRegion; trackName: string } | null {
  const doc = useProject.getState().doc;
  for (const id of useSelection.getState().regions) {
    const ref = findRegion(doc, id);
    if (ref?.region.kind === 'midi') return { region: ref.region, trackName: ref.track.name };
  }
  const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
  const first = track?.regions.find((r): r is MidiRegion => r.kind === 'midi');
  return track && first ? { region: first, trackName: track.name } : null;
}

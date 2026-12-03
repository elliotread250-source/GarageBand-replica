import { applySmart, generalMidiPatch } from '@gbr/content';
import { SmfError, TrackLimitError, addRegion, addTrack, barTicks, createMidiRegion, newId, parseSmf } from '@gbr/model';
import { t } from '../i18n';
import { ask } from '../state/dialogs';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';

const toast = (message: string, kind: 'info' | 'warning' | 'error' = 'info') => useUi.getState().toast(message, kind);

/**
 * File > Import > MIDI File: one software-instrument track per MIDI track and channel,
 * with the General MIDI patch for its program (channel 10 gets a drum kit). The tempo
 * map and time signature come along, after asking when the project already has material.
 */
export async function importMidiFiles(paths: string[], atTick?: number): Promise<void> {
  for (const path of paths) {
    const file = path.replace(/^.*[\\/]/, '');
    let smf;
    try {
      smf = parseSmf(await window.gbr.media.readExternal(path));
    } catch (err) {
      toast(t('import.failed', { file, detail: err instanceof SmfError || err instanceof Error ? err.message : String(err) }), 'error');
      continue;
    }
    if (smf.parts.length === 0) {
      toast(t('import.noMidiTracks'), 'warning');
      continue;
    }
    const doc = useProject.getState().doc;
    const hasMaterial = doc.tracks.some((tr) => tr.regions.length > 0);
    let importTempo = smf.tempos.length > 0 || smf.timeSignature !== null;
    if (importTempo && hasMaterial) {
      const choice = await ask(t('import.tempoTitle'), t('import.tempoMessage'), [
        { id: 'no', label: t('import.tempoNo'), cancel: true },
        { id: 'yes', label: t('import.tempoYes'), primary: true },
      ]);
      importTempo = choice === 'yes';
    }
    // Empty projects get the file from bar 1; otherwise it lands at the bar under the playhead.
    const bar = barTicks(doc);
    const start = atTick ?? (hasMaterial ? Math.floor(useTransport.getState().tick / bar) * bar : 0);
    const regionIds: string[] = [];
    try {
      edit(t('undo.importMidi'), (d) => {
        if (importTempo) {
          const ts = smf.timeSignature;
          if (ts && ts.numerator >= 1 && ts.numerator <= 32 && [2, 4, 8, 16].includes(ts.denominator)) {
            d.timeSignature = { numerator: ts.numerator, denominator: ts.denominator as 2 | 4 | 8 | 16 };
          }
          if (smf.tempos.length > 0) {
            const points = smf.tempos.map((p) => ({ tick: p.tick + start, bpm: Math.max(5, Math.min(990, p.bpm)), ramp: false }));
            if (points[0]!.tick > 0) points.unshift({ tick: 0, bpm: start > 0 ? (d.tempo[0]?.bpm ?? points[0]!.bpm) : points[0]!.bpm, ramp: false });
            d.tempo = points.filter((p, i) => i === 0 || p.tick !== points[i - 1]!.tick);
          }
        }
        const barLen = barTicks(d);
        let index = d.tracks.findIndex((tr) => tr.id === d.ui.selectedTrackId) + 1 || d.tracks.length;
        for (const part of smf.parts) {
          const def = generalMidiPatch(part.program ?? 0, part.channel === 9);
          const track = addTrack(d, 'instrument', { patch: applySmart(def).patch, index: index++, name: part.name || def.name });
          const end = part.notes.reduce((m, n) => Math.max(m, n.tick + n.length), 1);
          const region = createMidiRegion(start, Math.ceil(end / barLen) * barLen, part.name || def.name);
          region.notes = part.notes.map((n) => ({ ...n, id: newId('n') }));
          region.controllers = part.controllers.filter((c) => c.tick < region.length);
          const placed = addRegion(d, track.id, region);
          if (placed) regionIds.push(placed.id);
        }
      });
    } catch (err) {
      if (err instanceof TrackLimitError) toast(t('tracks.limit'), 'warning');
      else throw err;
    }
    useSelection.getState().set(regionIds);
  }
}

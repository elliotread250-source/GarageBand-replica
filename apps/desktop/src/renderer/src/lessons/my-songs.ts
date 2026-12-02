import { generalMidiPatch } from '@gbr/content';
import { parseSmf } from '@gbr/model';
import type { MySong } from '@gbr/shared';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useUi } from '../state/ui';

const PIANO = 'piano/studio-grand';
const GUITAR = 'guitar/steel-string-acoustic';
const id = () => `mine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const clean = (notes: readonly { tick: number; length: number; pitch: number; velocity: number }[]) =>
  notes.slice(0, 20000).map((n) => ({ tick: Math.max(0, Math.round(n.tick)), length: Math.max(1, Math.round(n.length)), pitch: n.pitch, velocity: Math.max(1, Math.min(127, Math.round(n.velocity))) }));

/** My Songs > From MIDI File: the busiest non-drum part becomes yours, the rest the band. */
export async function mySongFromMidi(instrument: 'piano' | 'guitar'): Promise<MySong | null> {
  const paths = await window.gbr.media.chooseImport('midi');
  const path = paths?.[0];
  if (!path) return null;
  try {
    const smf = parseSmf(await window.gbr.media.readExternal(path));
    const melodic = smf.parts.filter((p) => p.channel !== 9);
    if (melodic.length === 0) throw new Error(t('import.noMidiTracks'));
    const main = melodic.reduce((a, b) => (b.notes.length > a.notes.length ? b : a));
    const ts = smf.timeSignature ?? { numerator: 4, denominator: 4 };
    return {
      id: id(),
      title: path.replace(/^.*[\\/]/, '').replace(/\.midi?$/i, ''),
      created: new Date().toISOString(),
      instrument,
      tempo: Math.max(20, Math.min(300, smf.tempos[0]?.bpm ?? 120)),
      numerator: ts.numerator,
      denominator: ts.denominator,
      keyRoot: 0,
      keyMode: 'major',
      patchId: instrument === 'piano' ? PIANO : GUITAR,
      teacher: clean(main.notes),
      band: smf.parts
        .filter((p) => p !== main)
        .slice(0, 16)
        .map((p) => ({ name: p.name || t('lesson.track.band'), patchId: generalMidiPatch(p.program ?? 0, p.channel === 9).id, drums: p.channel === 9, notes: clean(p.notes) })),
    };
  } catch (err) {
    useUi.getState().toast(t('import.failed', { file: path.replace(/^.*[\\/]/, ''), detail: err instanceof Error ? err.message : String(err) }), 'error');
    return null;
  }
}

/** Instrument tracks with notes in the open project. */
export function projectMidiTracks(): { id: string; name: string }[] {
  return useProject.getState().doc.tracks.filter((tr) => tr.type !== 'audio' && tr.regions.some((r) => r.kind === 'midi' && r.notes.length > 0)).map((tr) => ({ id: tr.id, name: tr.name }));
}

/** My Songs > From Project Track: that track is yours, the project's other instrument tracks are the band. */
export function mySongFromProject(trackId: string, instrument: 'piano' | 'guitar'): MySong | null {
  const doc = useProject.getState().doc;
  const notesOf = (tid: string) =>
    doc.tracks
      .find((tr) => tr.id === tid)!
      .regions.flatMap((r) => (r.kind === 'midi' ? r.notes.filter((n) => n.tick >= r.offset && n.tick < r.offset + r.length).map((n) => ({ ...n, tick: r.start + n.tick - r.offset, pitch: Math.max(0, Math.min(127, n.pitch + r.transpose)) })) : []));
  const mine = doc.tracks.find((tr) => tr.id === trackId);
  if (!mine) return null;
  return {
    id: id(),
    title: `${doc.meta.name} - ${mine.name}`,
    created: new Date().toISOString(),
    instrument,
    tempo: doc.tempo[0]?.bpm ?? 120,
    numerator: doc.timeSignature.numerator,
    denominator: doc.timeSignature.denominator,
    keyRoot: doc.key.root,
    keyMode: doc.key.mode,
    patchId: instrument === 'piano' ? PIANO : GUITAR,
    teacher: clean(notesOf(trackId).sort((a, b) => a.tick - b.tick)),
    band: doc.tracks
      .filter((tr) => tr.id !== trackId && tr.type === 'instrument' && tr.regions.some((r) => r.kind === 'midi'))
      .slice(0, 16)
      .map((tr) => ({ name: tr.name, patchId: tr.patch.patchId || PIANO, drums: false, notes: clean(notesOf(tr.id)) })),
  };
}

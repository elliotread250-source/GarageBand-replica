import { type Arrangement, PPQ, applySmart, composeSong, describeSong, findDrummer, findPatch } from '@gbr/content';
import { type Project, addArrangementMarker, addRegion, addTrack, barTicks, createDrummerRegion, createMidiRegion, createProject, newId, projectContentEnd } from '@gbr/model';
import type { Draft } from 'immer';
import { setUpDrummerTrack } from '../drummer/actions';
import { t } from '../i18n';
import { adoptGenerated, confirmDiscard } from '../state/file-actions';
import { edit, useProject } from '../state/project';
import { transportActions } from '../state/transport';
import { useUi } from '../state/ui';

const QUIET_INTROS = new Set(['ballad', 'cinematic', 'folk', 'classical', 'ambient', 'gospel', 'rnb', 'jazz', 'country']);

/**
 * Puts a composed song into a project from `offset` (a bar line): one track per part with a region per
 * section, a Drummer track whose energy follows the sections, and arrangement markers naming them.
 */
export function placeSong(doc: Project | Draft<Project>, song: Arrangement, offset = 0): string[] {
  const p = doc as Project;
  const scale = barTicks(p) / ((PPQ * 4 * song.timeSignature.numerator) / song.timeSignature.denominator);
  const bar = barTicks(p);
  const trackIds: string[] = [];
  for (const part of song.tracks) {
    const def = findPatch(part.patchId);
    const applied = def ? applySmart(def) : undefined;
    const track = addTrack(p, 'instrument', { name: part.name, patch: applied?.patch });
    if (applied?.reverbSend !== undefined) track.reverbSend = applied.reverbSend;
    if (applied?.echoSend !== undefined) track.echoSend = applied.echoSend;
    // A gentle mix: bass and chords under the tune, pads further back.
    track.volumeDb = part.role === 'melody' ? -2 : part.role === 'bass' ? -4 : part.role === 'pad' ? -11 : part.role === 'arp' || part.role === 'counter' ? -9 : -7;
    if (part.role === 'arp') track.pan = -0.25;
    if (part.role === 'counter') track.pan = 0.25;
    if (part.role === 'pad') track.pan = 0.1;
    for (const s of song.sections) {
      const start = s.start * bar;
      const end = (s.start + s.bars) * bar;
      const notes = part.notes.filter((n) => n.tick * scale >= start && n.tick * scale < end);
      if (notes.length === 0) continue;
      const region = createMidiRegion(offset + start, end - start, s.name);
      region.notes = notes.map((n) => ({ id: newId('n'), tick: Math.round(n.tick * scale) - start, length: Math.max(1, Math.round(n.length * scale)), pitch: n.pitch, velocity: n.velocity }));
      addRegion(p, track.id, region);
    }
    trackIds.push(track.id);
  }
  if (song.drums) {
    const drummer = findDrummer(song.drums.drummerId);
    const track = addTrack(p, 'drummer', { name: drummer.name, index: 0 });
    setUpDrummerTrack(p, track, drummer.id);
    track.regions = [];
    const preset = drummer.presets[song.drums.presetIndex] ?? drummer.presets[0]!;
    song.sections.forEach((s, i) => {
      if (i === 0 && s.energy < 0.35 && QUIET_INTROS.has(song.spec.genre)) return;
      const shape = song.drums!.sections[i]!;
      const settings = { ...(preset.settings as Record<string, number | string | boolean>), drummer: drummer.id, preset: preset.name, complexity: shape.complexity, loudness: shape.loudness, fill: shape.fill };
      track.regions.push(createDrummerRegion(offset + s.start * bar, s.bars * bar, settings, (song.spec.title.length * 7919 + i * 104729) & 0x7fffffff, s.name));
    });
    trackIds.unshift(track.id);
  }
  for (const s of song.sections) addArrangementMarker(p, s.name, offset + s.start * bar, s.bars * bar);
  p.globals.showArrangement = true;
  return trackIds;
}

/** A new project holding a composed song. */
export function songProject(song: Arrangement): Project {
  const doc = createProject({ name: song.title, tempo: song.tempo, key: song.key, timeSignature: song.timeSignature });
  const ids = placeSong(doc, song);
  doc.ui.selectedTrackId = ids.find((id) => doc.tracks.find((tr) => tr.id === id)?.name === 'Melody') ?? ids[0] ?? null;
  // Zoomed so the whole song fits a typical window.
  const bars = song.sections.reduce((n, s) => n + s.bars, 0);
  doc.ui.zoom = Math.max(6, Math.min(24, Math.floor(1400 / Math.max(1, bars))));
  doc.cycle = { on: false, start: 0, end: barTicks(doc) * 4 };
  return doc;
}

export interface ComposeRequest {
  text: string;
  variation: number;
  /** 'new' makes a new project; 'add' adds the song after what is already there (in the project's tempo and key). */
  target: 'new' | 'add';
  /** A melody to build the song around (from a selected region), instead of one in the words. */
  melody?: { pitch: number; beats: number }[];
}

/** The song a request makes (for the dialog's summary). */
export function composeRequest(req: ComposeRequest): Arrangement {
  const spec = describeSong(req.text, req.variation);
  if (req.melody?.length) spec.melody = req.melody;
  if (req.target === 'add') {
    const doc = useProject.getState().doc;
    spec.tempo = Math.round(doc.tempo[0]?.bpm ?? spec.tempo);
    // The project's key, unless the description names one.
    if (!/\bin (?:the key of )?[a-g]\b|\bkey\b/i.test(req.text)) spec.key = { ...doc.key };
    spec.timeSignature = { ...doc.timeSignature };
  }
  return composeSong(spec, req.variation);
}

/** Makes the song: a new project, or new tracks in this one. */
export async function composeAndOpen(req: ComposeRequest): Promise<Arrangement | null> {
  const song = composeRequest(req);
  if (req.target === 'new') {
    if (!(await confirmDiscard())) return null;
    adoptGenerated(songProject(song));
  } else {
    const doc = useProject.getState().doc;
    const bar = barTicks(doc);
    const offset = Math.ceil(projectContentEnd(doc) / bar) * bar;
    edit(t('compose.undo'), (d) => {
      placeSong(d, song, offset);
    });
    transportActions.locate(offset);
  }
  useUi.getState().toast(t('compose.made', { title: song.title }), 'info');
  return song;
}

/** A MIDI region's top line as a melody (one note per onset, lengths in beats), for "build it around my melody". */
export function regionMelody(notes: readonly { tick: number; length: number; pitch: number }[]): { pitch: number; beats: number }[] {
  const byTick = new Map<number, number>();
  for (const n of notes) byTick.set(n.tick, Math.max(byTick.get(n.tick) ?? 0, n.pitch));
  const ticks = [...byTick.keys()].sort((a, b) => a - b);
  return ticks.slice(0, 32).map((tick, i) => {
    const next = ticks[i + 1];
    const own = notes.find((n) => n.tick === tick)?.length ?? PPQ;
    const beats = Math.round(((next !== undefined ? next - tick : own) / PPQ) * 4) / 4;
    return { pitch: byTick.get(tick)!, beats: Math.max(0.25, Math.min(4, beats)) };
  });
}

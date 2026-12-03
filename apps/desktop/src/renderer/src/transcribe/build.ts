import { applySmart, findPatch } from '@gbr/content';
import type { Transcription, TranscribedNote } from '@gbr/engine';
import { type Project, addArrangementMarker, addRegion, addTrack, barTicks, createMidiRegion, createProject, newId } from '@gbr/model';
import { decodeAudioFile, importAudioFiles } from '../audio/import';
import { t } from '../i18n';
import { adoptGenerated, confirmDiscard } from '../state/file-actions';
import { edit, view } from '../state/project';
import { useUi } from '../state/ui';
import TranscribeWorker from './transcribe.worker?worker';
import type { TranscribeReply } from './transcribe.worker';

export type BandStyle = 'band' | 'electronic' | 'orchestra' | 'piano';

/** Who plays each part in each style (a kit of null: no drums). */
export const STYLE_PATCHES: Record<BandStyle, { drums: string | null; bass: string; chords: string; melody: string }> = {
  band: { drums: 'drum-kit/studio-standard-kit', bass: 'bass/fingerstyle-electric-bass', chords: 'electric-piano/classic-electric-piano', melody: 'synthesizer/lead/vocal-formant-lead' },
  electronic: { drums: 'electronic-drum-kit/punchy-house-kit', bass: 'synthesizer/bass/analog-saw-bass', chords: 'synthesizer/pad/warm-analog-pad', melody: 'synthesizer/lead/classic-saw-lead' },
  orchestra: { drums: null, bass: 'orchestral/cellos', chords: 'orchestral/string-ensemble', melody: 'orchestral/flute' },
  piano: { drums: null, bass: 'piano/studio-grand', chords: 'piano/studio-grand', melody: 'piano/studio-grand' },
};

const PPQ = 960;

/** Chords as held triads (re-struck each bar) voiced close to one another. */
export function chordNotes(tr: Transcription): TranscribedNote[] {
  const out: TranscribedNote[] = [];
  let centre = 60;
  for (const c of tr.chords) {
    const tones = [c.root, (c.root + (c.minor ? 3 : 4)) % 12, (c.root + 7) % 12];
    const voicing = tones.map((pc) => {
      let p = 48 + pc;
      while (p < centre - 6) p += 12;
      while (p > centre + 6) p -= 12;
      return p;
    });
    centre = voicing.reduce((a, b) => a + b, 0) / 3;
    for (let b = c.beat; b < c.beat + c.beats; ) {
      const barEnd = (Math.floor(b / 4) + 1) * 4;
      const end = Math.min(c.beat + c.beats, barEnd);
      for (const p of voicing) out.push({ beat: b, beats: end - b, pitch: p, velocity: 72 });
      b = end;
    }
  }
  return out;
}

function trackPatch(id: string) {
  const def = findPatch(id);
  return def ? applySmart(def) : undefined;
}

/** A project holding the transcription: drums, bass, chords and the tune, each on its own track. */
export function transcriptionProject(tr: Transcription, name: string, style: BandStyle): { doc: Project; lead: number } {
  const doc = createProject({ name, tempo: tr.tempo, key: tr.key, timeSignature: { numerator: 4, denominator: 4 } });
  const bar = barTicks(doc);
  // Bar 1 starts at `origin`; the recording starts `lead` ticks later.
  const lead = Math.round(((-tr.origin * tr.tempo) / 60) * PPQ);
  const parts = STYLE_PATCHES[style];
  const sections = tr.sections.length ? tr.sections : [{ bar: 0, bars: tr.bars, label: 'A' }];
  const add = (name: string, patchId: string, notes: TranscribedNote[], volumeDb: number) => {
    if (notes.length === 0) return null;
    const applied = trackPatch(patchId);
    const track = addTrack(doc, 'instrument', { name, patch: applied?.patch });
    if (applied?.reverbSend !== undefined) track.reverbSend = applied.reverbSend;
    track.volumeDb = volumeDb;
    for (const s of sections) {
      const from = s.bar * 4;
      const to = (s.bar + s.bars) * 4;
      const inside = notes.filter((n) => n.beat >= from && n.beat < to);
      if (inside.length === 0) continue;
      const region = createMidiRegion(s.bar * bar, s.bars * bar, name);
      region.notes = inside.map((n) => ({ id: newId('n'), tick: Math.round((n.beat - from) * PPQ), length: Math.max(1, Math.round(n.beats * PPQ) - 10), pitch: n.pitch, velocity: n.velocity }));
      addRegion(doc, track.id, region);
    }
    return track;
  };
  if (parts.drums) add(t('transcribe.track.drums'), parts.drums, tr.drums, -4);
  if (style === 'piano') {
    // One piano: the tune on top, chords in the middle and the bass in the left hand.
    const all = [...tr.melody, ...chordNotes(tr).map((n) => ({ ...n, velocity: 58 })), ...tr.bass.map((n) => ({ ...n, velocity: Math.min(90, n.velocity) }))].sort((a, b) => a.beat - b.beat);
    add(t('transcribe.track.piano'), parts.melody, all, -3);
  } else {
    add(t('transcribe.track.bass'), parts.bass, tr.bass, -5);
    add(t('transcribe.track.chords'), parts.chords, chordNotes(tr), -10);
    add(t('transcribe.track.melody'), parts.melody, tr.melody, -3);
  }
  for (const s of sections) addArrangementMarker(doc, t('transcribe.part', { label: s.label }), s.bar * bar, s.bars * bar);
  doc.globals.showArrangement = true;
  doc.ui.selectedTrackId = doc.tracks[doc.tracks.length - 1]?.id ?? null;
  doc.ui.zoom = Math.max(6, Math.min(24, Math.floor(1400 / Math.max(1, tr.bars))));
  return { doc, lead };
}

/** Reads and decodes a file, then listens to it in a worker. */
export async function analyseFile(path: string, onProgress: (stage: string, fraction: number) => void): Promise<Transcription> {
  const bytes = await window.gbr.media.readExternal(path);
  onProgress('decoding', 0);
  const decoded = await decodeAudioFile(bytes, path);
  if ((decoded.channels[0]?.length ?? 0) === 0) throw new Error(t('transcribe.noAudio'));
  const worker = new TranscribeWorker();
  try {
    return await new Promise<Transcription>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<TranscribeReply>) => {
        const m = e.data;
        if (m.type === 'progress') onProgress(m.stage, m.fraction);
        else if (m.type === 'done') resolve(m.result);
        else reject(new Error(m.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || 'The analysis stopped unexpectedly'));
      worker.postMessage({ channels: decoded.channels, sampleRate: decoded.sampleRate }, decoded.channels.map((c) => c.buffer as ArrayBuffer));
    });
  } finally {
    worker.terminate();
  }
}

/** Makes the project, with the original recording on a muted track lined up under the instruments. */
export async function openTranscription(tr: Transcription, path: string, style: BandStyle, keepOriginal: boolean): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  const name = path.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const { doc, lead } = transcriptionProject(tr, name, style);
  adoptGenerated(doc);
  if (keepOriginal) {
    view((d) => {
      d.ui.selectedTrackId = null;
    });
    const placed = await importAudioFiles([path], { tick: lead });
    if (placed > 0) {
      edit(t('transcribe.original'), (d) => {
        const track = d.tracks[d.tracks.length - 1];
        if (track?.type === 'audio') {
          track.name = t('transcribe.track.original');
          track.mute = true;
        }
      }, { silent: true });
    }
  }
  useUi.getState().toast(t('transcribe.made', { name }), 'info');
  return true;
}

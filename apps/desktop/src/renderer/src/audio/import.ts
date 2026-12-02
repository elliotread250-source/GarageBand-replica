import { decodeAiff, decodeWav, encodeWav } from '@gbr/engine';
import { DEFAULT_AUDIO_PATCH } from '@gbr/content';
import { TrackLimitError, addRegion, addTrack, createAudioRegion } from '@gbr/model';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { docTempoMap } from '../tracks/waveform';
import { registerClip, sharedChannels } from './clips';
import { ensureMediaRoot } from './media';

export const AUDIO_EXTENSIONS = /\.(wav|wave|aif|aiff|aifc|flac|mp3|m4a|aac|ogg|oga|opus)$/i;
export const MIDI_EXTENSIONS = /\.(mid|midi|smf)$/i;

interface Decoded {
  sampleRate: number;
  channels: Float32Array[];
}

function baseName(path: string): string {
  return path.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
}

/** Decodes any supported audio file: WAV and AIFF here, compressed formats through Chromium. */
export async function decodeAudioFile(bytes: Uint8Array, name: string): Promise<Decoded> {
  if (/\.(wav|wave)$/i.test(name)) {
    try {
      return decodeWav(bytes);
    } catch {
      // Unusual WAV encodings fall through to the browser decoder.
    }
  }
  if (/\.(aif|aiff|aifc)$/i.test(name)) return decodeAiff(bytes);
  const ctx = new OfflineAudioContext(1, 1, 44100);
  const buffer = await ctx.decodeAudioData(bytes.slice().buffer);
  const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice());
  return { sampleRate: buffer.sampleRate, channels };
}

/** A file name not yet used in the project's Audio Files folder. */
function uniqueName(base: string, taken: Set<string>): string {
  const clean = base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 180) || 'Audio';
  let name = `${clean}.wav`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${clean} ${n}.wav`;
  taken.add(name.toLowerCase());
  return name;
}

/**
 * Imports audio files: each is copied into the project's Audio Files folder as WAV and
 * placed as an orange region (Follow Tempo off). The first lands on `trackId` (if it is an
 * unlocked audio track) or the selected audio track; others get new audio tracks below.
 */
export async function importAudioFiles(paths: string[], at: { trackId?: string; tick?: number } = {}): Promise<number> {
  const files = paths.filter((p) => AUDIO_EXTENSIONS.test(p));
  if (files.length === 0) return 0;
  const root = await ensureMediaRoot();
  const taken = new Set((await window.gbr.media.list(root, 'Audio Files')).map((f) => f.toLowerCase()));
  const ready: { fileId: string; seconds: number; name: string }[] = [];
  for (const path of files) {
    try {
      const bytes = await window.gbr.media.readExternal(path);
      const decoded = await decodeAudioFile(bytes, path);
      const frames = decoded.channels[0]?.length ?? 0;
      if (frames === 0) throw new Error('The file holds no audio');
      const fileId = uniqueName(baseName(path), taken);
      // WAV files are kept bit for bit; everything else is stored as 24-bit WAV.
      const isWav = /\.(wav|wave)$/i.test(path);
      await window.gbr.media.write(root, `Audio Files/${fileId}`, isWav ? bytes : encodeWav(decoded.channels, decoded.sampleRate, { bitDepth: 24 }));
      registerClip({ id: fileId, sampleRate: decoded.sampleRate, channels: sharedChannels(decoded.channels) });
      ready.push({ fileId, seconds: frames / decoded.sampleRate, name: baseName(path) });
    } catch (err) {
      useUi.getState().toast(t('import.failed', { file: baseName(path), detail: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }
  if (ready.length === 0) return 0;

  const doc = useProject.getState().doc;
  const start = Math.max(0, Math.round(at.tick ?? useTransport.getState().tick));
  const tempo = docTempoMap(doc);
  const startSeconds = tempo.ticksToSeconds(start);
  const regionIds: string[] = [];
  try {
    edit(t('undo.importAudio'), (d) => {
      const usable = (id: string | null | undefined) => {
        const tr = d.tracks.find((x) => x.id === id);
        return tr && tr.type === 'audio' && !tr.locked ? tr : undefined;
      };
      let track = usable(at.trackId) ?? usable(d.ui.selectedTrackId);
      let index = track ? d.tracks.indexOf(track) : d.tracks.findIndex((x) => x.id === d.ui.selectedTrackId) + 1 || d.tracks.length;
      for (const file of ready) {
        if (!track) {
          track = addTrack(d, 'audio', { patch: DEFAULT_AUDIO_PATCH, index, name: file.name });
        }
        index = d.tracks.indexOf(track) + 1;
        const end = Math.ceil(tempo.secondsToTicks(startSeconds + file.seconds));
        const region = createAudioRegion(start, Math.max(1, end - start), file.fileId, { name: file.name, imported: true, sourceTempo: d.tempo[0]?.bpm ?? 120 });
        const placed = addRegion(d, track.id, region);
        if (placed) regionIds.push(placed.id);
        d.ui.selectedTrackId = track.id;
        track = undefined;
      }
    });
  } catch (err) {
    if (err instanceof TrackLimitError) useUi.getState().toast(t('tracks.limit'), 'warning');
    else throw err;
  }
  useSelection.getState().set(regionIds);
  return regionIds.length;
}

/** File > Import > Audio File (Ctrl+Shift+I). */
export async function chooseAndImportAudio(): Promise<void> {
  const paths = await window.gbr.media.chooseImport('audio');
  if (paths.length) await importFiles(paths);
}

/** Explorer drops: audio files become audio regions, MIDI files instrument tracks. */
export async function importFiles(paths: string[], at: { trackId?: string; tick?: number } = {}): Promise<void> {
  // Movies open on the movie track (with their soundtrack), like Open Movie.
  const moviePath = paths.find((p) => /\.(mp4|m4v|mov|webm)$/i.test(p));
  if (moviePath) {
    const { openMoviePath } = await import('../automation/Movie');
    await openMoviePath(moviePath);
  }
  const audioPaths = paths.filter((p) => AUDIO_EXTENSIONS.test(p) && !/\.(mp4|m4v|mov|webm)$/i.test(p));
  const midiPaths = paths.filter((p) => MIDI_EXTENSIONS.test(p));
  if (audioPaths.length) await importAudioFiles(audioPaths, at);
  if (midiPaths.length) {
    const { importMidiFiles } = await import('./import-midi');
    await importMidiFiles(midiPaths, at.tick);
  }
}

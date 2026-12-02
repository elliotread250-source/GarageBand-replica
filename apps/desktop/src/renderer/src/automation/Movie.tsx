import { createAudioRegion, addTrack, addRegion } from '@gbr/model';
import { DEFAULT_AUDIO_PATCH } from '@gbr/content';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { registerClip, sharedChannels } from '../audio/clips';
import { decodeAudioFile } from '../audio/import';
import { ensureMediaRoot, mediaRoot } from '../audio/media';
import { FloatingWindow } from '../components/FloatingWindow';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { useView } from '../state/view';
import { HEADER_WIDTH, prepareCanvas, pxPerTick } from '../tracks/geometry';
import { docTempoMap } from '../tracks/waveform';
import styles from './Automation.module.css';

/** The open movie: a URL for the player, its length, thumbnails for the lane, and whether its window shows. */
export const useMovie = create<{ fileId: string | null; url: string | null; duration: number; thumbs: ImageBitmap[]; window: boolean }>(() => ({
  fileId: null,
  url: null,
  duration: 0,
  thumbs: [],
  window: false,
}));

async function loadThumbs(url: string): Promise<{ duration: number; thumbs: ImageBitmap[] }> {
  const video = document.createElement('video');
  video.muted = true;
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('The movie could not be read'));
  });
  const duration = video.duration || 0;
  const thumbs: ImageBitmap[] = [];
  const count = Math.max(1, Math.min(24, Math.ceil(duration / 2)));
  for (let i = 0; i < count; i++) {
    video.currentTime = (duration * (i + 0.5)) / count;
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
    });
    thumbs.push(await createImageBitmap(video, { resizeHeight: 40, resizeQuality: 'low' }));
  }
  return { duration, thumbs };
}

async function show(fileId: string, bytes: Uint8Array): Promise<void> {
  const prev = useMovie.getState().url;
  if (prev) URL.revokeObjectURL(prev);
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: fileId.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4' }));
  useMovie.setState({ fileId, url, duration: 0, thumbs: [], window: true });
  try {
    const info = await loadThumbs(url);
    if (useMovie.getState().url === url) useMovie.setState(info);
  } catch {
    useUi.getState().toast(t('movie.unreadable'), 'warning');
  }
}

/** Track > Open Movie: copies the movie into the project, shows the movie track and window, and imports its sound. */
export async function openMovie(): Promise<void> {
  const [path] = await window.gbr.media.chooseImport('movie');
  if (!path) return;
  const bytes = await window.gbr.media.readExternal(path);
  const root = await ensureMediaRoot();
  const fileId = (path.split(/[\\/]/).pop() ?? 'Movie.mp4').replace(/[\\/:*?"<>|]/g, '_');
  await window.gbr.media.write(root, `Movie/${fileId}`, bytes);
  // The movie's own soundtrack becomes an audio track, when it has one.
  let audio: { fileId: string; seconds: number } | null = null;
  try {
    const decoded = await decodeAudioFile(bytes, path);
    const frames = decoded.channels[0]?.length ?? 0;
    if (frames > 0) {
      const { encodeWav } = await import('@gbr/engine');
      const audioId = `${fileId.replace(/\.[^.]+$/, '')} Audio.wav`;
      await window.gbr.media.write(root, `Audio Files/${audioId}`, encodeWav(decoded.channels, decoded.sampleRate, { bitDepth: 24 }));
      registerClip({ id: audioId, sampleRate: decoded.sampleRate, channels: sharedChannels(decoded.channels) });
      audio = { fileId: audioId, seconds: frames / decoded.sampleRate };
    }
  } catch {
    // A silent movie: no audio track.
  }
  edit(t('undo.openMovie'), (d) => {
    d.globals.movie = { fileId, offset: 0 };
    d.globals.showMovie = true;
    if (audio) {
      const tempo = docTempoMap(d);
      const track = addTrack(d, 'audio', { patch: DEFAULT_AUDIO_PATCH, name: t('movie.audioTrack') });
      addRegion(d, track.id, createAudioRegion(0, Math.max(1, Math.ceil(tempo.secondsToTicks(audio.seconds))), audio.fileId, { name: t('movie.audioTrack'), imported: true, sourceTempo: d.tempo[0]?.bpm ?? 120 }));
    }
  });
  await show(fileId, bytes);
}

/** On project open: load the project's movie, if it has one. */
export async function restoreMovie(): Promise<void> {
  const movie = useProject.getState().doc.globals.movie;
  const root = mediaRoot();
  if (!movie || !root) {
    if (!movie) useMovie.setState({ fileId: null, url: null, duration: 0, thumbs: [], window: false });
    return;
  }
  if (useMovie.getState().fileId === movie.fileId) return;
  try {
    await show(movie.fileId, await window.gbr.media.read(root, `Movie/${movie.fileId}`));
  } catch {
    useUi.getState().toast(t('movie.missing', { file: movie.fileId }), 'warning');
  }
}

export function MovieRow() {
  const movie = useProject((s) => s.doc.globals.movie);
  const { thumbs, duration } = useMovie();
  const doc = useProject((s) => s.doc);
  const scrollX = useView((s) => s.scrollX);
  const width = useView((s) => s.viewWidth);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    void restoreMovie();
  }, [movie?.fileId]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = prepareCanvas(c, width, 48);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, 48);
    if (!movie || thumbs.length === 0 || duration <= 0) return;
    const tempo = docTempoMap(doc);
    const ppt = pxPerTick(doc.ui.zoom);
    const step = duration / thumbs.length;
    thumbs.forEach((bmp, i) => {
      const start = tempo.secondsToTicks(Math.max(0, i * step - movie.offset)) * ppt - scrollX;
      const end = tempo.secondsToTicks(Math.max(0, (i + 1) * step - movie.offset)) * ppt - scrollX;
      if (end < 0 || start > width) return;
      ctx.drawImage(bmp, start, 4, Math.max(1, end - start - 1), 40);
    });
  });
  return (
    <div className={styles.globalRow} style={{ height: 48 }} data-global="movie">
      <div className={styles.globalHeader} style={{ width: HEADER_WIDTH }}>
        <span>{t('global.movie')}</span>
        <span>
          <button onClick={() => void openMovie()} title={t('movie.open')} aria-label={t('movie.open')} data-testid="open-movie">
            <Icon name="folder" size={11} />
          </button>
          <button onClick={() => useMovie.setState((s) => ({ window: !s.window }))} disabled={!movie} title={t('movie.window')} aria-label={t('movie.window')}>
            <Icon name="media" size={11} />
          </button>
        </span>
      </div>
      <div className={styles.globalLane} data-testid="global-movie">
        <canvas ref={canvas} />
      </div>
    </div>
  );
}

/** The movie window: the picture follows the playhead (and plays with the song). */
export function MovieWindow() {
  const { url, window: open } = useMovie();
  const offset = useProject((s) => s.doc.globals.movie?.offset ?? 0);
  const video = useRef<HTMLVideoElement>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    const sync = () => {
      const v = video.current;
      if (!v) return;
      const { playing, tick } = useTransport.getState();
      const seconds = docTempoMap(useProject.getState().doc).ticksToSeconds(Math.max(0, tick)) + offset;
      if (playing) {
        if (v.paused) void v.play().catch(() => undefined);
        if (Math.abs(v.currentTime - seconds) > 0.15) v.currentTime = seconds;
      } else {
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - seconds) > 0.02) v.currentTime = seconds;
      }
    };
    const unsub = useTransport.subscribe(sync);
    sync();
    setTick((n) => n + 1);
    return unsub;
  }, [offset, url]);
  if (!open || !url) return null;
  return (
    <FloatingWindow title={t('movie.window')} onClose={() => useMovie.setState({ window: false })} initial={{ x: window.innerWidth - 400, y: 120 }} testId="movie-window" style={{ width: 360 }}>
      <div className={styles.movieWindow}>
        <video ref={video} src={url} muted playsInline data-testid="movie-video" />
      </div>
    </FloatingWindow>
  );
}

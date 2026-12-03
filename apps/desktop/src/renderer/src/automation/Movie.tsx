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
export const useMovie = create<{ fileId: string | null; url: string | null; duration: number; thumbs: ImageBitmap[]; aspect: number; window: boolean }>(() => ({
  aspect: 16 / 9,
  fileId: null,
  url: null,
  duration: 0,
  thumbs: [],
  window: false,
}));

/** Frames along the movie track: about one a second (up to 150), shown as they are read. */
async function loadThumbs(url: string, onProgress?: (info: { duration: number; thumbs: ImageBitmap[]; aspect: number }) => void): Promise<{ duration: number; thumbs: ImageBitmap[]; aspect: number }> {
  const video = document.createElement('video');
  video.muted = true;
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('The movie could not be read'));
  });
  const duration = video.duration || 0;
  const aspect = video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : 16 / 9;
  const thumbs: ImageBitmap[] = [];
  const count = Math.max(1, Math.min(150, Math.ceil(duration)));
  for (let i = 0; i < count; i++) {
    video.currentTime = (duration * (i + 0.5)) / count;
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
    });
    thumbs.push(await createImageBitmap(video, { resizeHeight: 80, resizeQuality: 'medium' }));
    if (onProgress && (i % 8 === 7 || i === count - 1)) onProgress({ duration, thumbs: [...thumbs], aspect });
  }
  return { duration, thumbs, aspect };
}

async function show(fileId: string, bytes: Uint8Array): Promise<void> {
  const prev = useMovie.getState().url;
  if (prev) URL.revokeObjectURL(prev);
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: fileId.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4' }));
  useMovie.setState({ fileId, url, duration: 0, thumbs: [], window: true });
  try {
    const info = await loadThumbs(url, (partial) => {
      if (useMovie.getState().url === url) useMovie.setState(partial);
    });
    if (useMovie.getState().url === url) useMovie.setState(info);
  } catch {
    useUi.getState().toast(t('movie.unreadable'), 'warning');
  }
}

/** Track > Open Movie: copies the movie into the project, shows the movie track and window, and imports its sound. */
export async function openMovie(): Promise<void> {
  const [path] = await window.gbr.media.chooseImport('movie');
  if (path) await openMoviePath(path);
}

/** Opens a movie file (from Open Movie, File > Import or a drop on the tracks). */
export async function openMoviePath(path: string): Promise<void> {
  const bytes = await window.gbr.media.readExternal(path);
  const root = await ensureMediaRoot();
  const fileId = (path.split(/[\\/]/).pop() ?? 'Movie.mp4').replace(/[\\/:*?"<>|]/g, '_');
  await window.gbr.media.write(root, `Movie/${fileId}`, bytes);
  // The movie's own soundtrack becomes an audio track, when it has one.
  let audio: { fileId: string; seconds: number } | null = null;
  try {
    // The decoder takes over the buffer it is given, so it gets a copy: the picture still needs the bytes.
    const decoded = await decodeAudioFile(bytes.slice(), path);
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
  const { thumbs, duration, aspect } = useMovie();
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
    // A continuous filmstrip: frames side by side at their own shape, each showing the moment under it.
    const tempo = docTempoMap(doc);
    const ppt = pxPerTick(doc.ui.zoom);
    const xAt = (seconds: number) => tempo.secondsToTicks(Math.max(0, seconds - movie.offset)) * ppt - scrollX;
    const x0 = xAt(movie.offset);
    const x1 = xAt(duration);
    const fw = Math.max(24, Math.round(40 * aspect));
    const step = duration / thumbs.length;
    ctx.fillStyle = '#000';
    ctx.fillRect(Math.max(0, x0), 3, Math.min(width, x1) - Math.max(0, x0), 42);
    for (let x = x0; x < x1; x += fw) {
      if (x + fw < 0) continue;
      if (x > width) break;
      const seconds = tempo.ticksToSeconds(Math.max(0, (x + fw / 2 + scrollX) / ppt)) + movie.offset;
      const bmp = thumbs[Math.max(0, Math.min(thumbs.length - 1, Math.floor(seconds / step)))]!;
      ctx.drawImage(bmp, x, 4, Math.min(fw - 1, x1 - x), 40);
    }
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
      <div className={styles.globalLane} data-testid="global-movie" data-frames={thumbs.length}>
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
    <FloatingWindow title={t('movie.window')} onClose={() => useMovie.setState({ window: false })} initial={{ x: window.innerWidth - 520, y: 120 }} testId="movie-window" style={{ width: 480 }} resizable dragAnywhere>
      <div className={styles.movieWindow}>
        <video ref={video} src={url} muted playsInline data-testid="movie-video" />
      </div>
    </FloatingWindow>
  );
}

import { drummerRegionNotes } from '@gbr/content';
import { decodeWav } from '@gbr/engine';
import { type Project, playedNotes, projectContentEnd, serializeProject, writeSmf } from '@gbr/model';
import { zipStore } from '@gbr/shared';
import { useMovie } from '../automation/Movie';
import { t } from '../i18n';
import { ask } from '../state/dialogs';
import { useProject } from '../state/project';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { docTempoMap } from '../tracks/waveform';
import { isDrumPatch } from './drums';
import { engineMessages, runExportWorker, useExport, watchCancel } from './export';
import type { ExportReply, ExportRequest } from './export.worker';
import { generalMidiData, loadGeneralMidi, useSoundLibrary } from './soundfonts';
import { mediaRoot, referencedMedia } from './media';
import { usesSampleLibrary } from './engine-sync';

const toast = (m: string, kind: 'info' | 'warning' | 'error' = 'info', path?: string) =>
  useUi.getState().toast(m, kind, path ? [{ label: t('export.reveal'), run: () => void window.gbr.project.reveal(path) }] : undefined);
const fail = (err: unknown) => ask(t('share.title'), t('share.failed'), [{ id: 'ok', label: t('common.ok'), primary: true, cancel: true }], err instanceof Error ? err.message : String(err));
const songName = () => useProject.getState().doc.meta.name || 'Untitled';

/** One offline render of the project (or a version of it) to an encoded file. */
async function render(doc: Project, format: ExportRequest['format'], range: { start: number; end: number }, extra: Partial<ExportRequest> = {}): Promise<Uint8Array> {
  if (doc.tracks.some((tr) => usesSampleLibrary(tr.patch)) && useSoundLibrary.getState().gm !== 'missing') await loadGeneralMidi();
  const info = useUi.getState().settings?.myInfo;
  const request: ExportRequest = {
    type: 'render',
    messages: engineMessages(doc),
    soundFont: generalMidiData(),
    masterGain: 10 ** (doc.master.volumeDb / 20),
    masterPan: doc.master.pan / 64,
    startTick: range.start,
    endTick: range.end,
    format,
    bitDepth: 24,
    kbps: 256,
    normalize: useUi.getState().settings?.advanced.autoNormalize ?? true,
    metadata: { title: doc.meta.name, artist: info?.artist ?? '', composer: info?.composer ?? '', album: info?.album ?? '' },
    cancel: new Int32Array(new SharedArrayBuffer(4)),
    ...extra,
  };
  watchCancel(request.cancel);
  const reply: ExportReply = await runExportWorker(request, (f) => useExport.setState({ fraction: f })).finally(() => watchCancel(null));
  if (reply.type === 'error') throw new Error(reply.message);
  if (reply.type !== 'done') throw new Error('cancelled');
  return reply.bytes;
}

async function withProgress<T>(job: () => Promise<T>): Promise<T | null> {
  useExport.setState({ running: true, fraction: 0 });
  try {
    return await job();
  } catch (err) {
    if (!(err instanceof Error && err.message === 'cancelled')) await fail(err);
    return null;
  } finally {
    useExport.setState({ running: false, fraction: 0 });
  }
}

/** Share > Export Song as Ringtone: the cycle area (or the first 40 seconds), at most 40 seconds, as AAC .m4r. */
export async function exportRingtone(): Promise<void> {
  const doc = useProject.getState().doc;
  const tempo = docTempoMap(doc);
  const tr = useTransport.getState();
  const end = projectContentEnd(doc);
  if (end <= 0) return void toast(t('export.nothing'), 'warning');
  let start = tr.cycle ? tr.cycleStart : 0;
  let stop = tr.cycle ? tr.cycleEnd : end;
  const limit = tempo.secondsToTicks(tempo.ticksToSeconds(start) + 40);
  if (stop > limit) {
    const choice = await ask(t('share.ringtoneTitle'), t('share.ringtoneLong'), [
      { id: 'trim', label: t('share.ringtoneTrim'), primary: true },
      { id: 'cancel', label: t('common.cancel'), cancel: true },
    ]);
    if (choice !== 'trim') return;
    stop = limit;
  }
  start = Math.max(0, start);
  const path = await window.gbr.exports.chooseSavePath(songName(), 'm4r', useProject.getState().path);
  if (!path) return;
  const bytes = await withProgress(() => render(doc, 'm4r', { start, end: stop }, { tail: false }));
  if (!bytes) return;
  await window.gbr.exports.write(path, bytes);
  toast(t('export.done', { file: path.split(/[\\/]/).pop() ?? path }), 'info', path);
}

/** Share > Export Tracks as Stems: each track with content, soloed, as a 24-bit WAVE file in a chosen folder. */
export async function exportStems(): Promise<void> {
  const doc = useProject.getState().doc;
  const end = projectContentEnd(doc);
  const tracks = doc.tracks.filter((tr) => tr.regions.length > 0);
  if (end <= 0 || tracks.length === 0) return void toast(t('export.nothing'), 'warning');
  const folder = await window.gbr.exports.chooseFolder(songName());
  if (!folder) return;
  const used = new Set<string>();
  const written = await withProgress(async () => {
    let n = 0;
    for (const [i, track] of tracks.entries()) {
      // The same song with only this track soloed: its effects, sends and automation all sound as in the mix.
      const solo: Project = { ...doc, tracks: doc.tracks.map((x) => ({ ...x, solo: x.id === track.id, mute: x.id === track.id ? false : x.mute })) };
      if (!useExport.getState().running) throw new Error('cancelled');
      const bytes = await render(solo, 'wav', { start: 0, end }, { normalize: false });
      let file = `${songName()} - ${track.name}`.replace(/[<>:"/\\|?*]/g, '_');
      for (let k = 2; used.has(file.toLowerCase()); k++) file = `${songName()} - ${track.name} ${k}`.replace(/[<>:"/\\|?*]/g, '_');
      used.add(file.toLowerCase());
      await window.gbr.exports.write(`${folder}${folder.includes('\\') ? '\\' : '/'}${file}.wav`, bytes);
      n++;
      useExport.setState({ fraction: (i + 1) / tracks.length });
    }
    return n;
  });
  if (written) toast(t('share.stemsDone', { n: written }), 'info');
}

/** Share > Export Song as MIDI File: every MIDI and drummer region, one track each, drums on channel 10. */
export async function exportMidi(): Promise<void> {
  const doc = useProject.getState().doc;
  let channel = 0;
  const tracks = doc.tracks
    .filter((tr) => tr.regions.some((r) => r.kind === 'midi' || r.kind === 'drummer'))
    .map((tr) => {
      const drums = tr.type === 'drummer' || isDrumPatch(tr.patch);
      const notes: { tick: number; length: number; pitch: number; velocity: number }[] = [];
      for (const r of tr.regions) {
        if (r.mute) continue;
        if (r.kind === 'midi') for (const { note, start, end } of playedNotes(r)) notes.push({ tick: start, length: Math.max(1, end - start), pitch: Math.max(0, Math.min(127, note.pitch + r.transpose)), velocity: Math.max(1, Math.min(127, note.velocity + r.velocityOffset)) });
        else if (r.kind === 'drummer') notes.push(...drummerRegionNotes(doc, r));
      }
      const inst = tr.patch.instrument;
      const program = !drums && inst?.typeId === 'sampler' && (inst.state.bank ?? 0) === 0 ? Math.round(inst.state.program ?? 0) : null;
      let ch = 9;
      if (!drums) {
        ch = channel % 16 === 9 ? ++channel % 16 : channel % 16;
        channel++;
      }
      return { name: tr.name, channel: ch, program, notes: notes.sort((a, b) => a.tick - b.tick) };
    });
  if (tracks.length === 0) return void toast(t('share.noMidi'), 'warning');
  const path = await window.gbr.exports.chooseSavePath(songName(), 'mid', useProject.getState().path);
  if (!path) return;
  try {
    await window.gbr.exports.write(path, writeSmf({ bpm: doc.tempo[0]?.bpm ?? 120, numerator: doc.timeSignature.numerator, denominator: doc.timeSignature.denominator, tracks }));
    toast(t('export.done', { file: path.split(/[\\/]/).pop() ?? path }), 'info', path);
  } catch (err) {
    await fail(err);
  }
}

/** Share > Save as Archive: the project and every file it uses in one .gbrz, which opens like a project. */
export async function exportArchive(): Promise<void> {
  const doc = useProject.getState().doc;
  const name = songName().replace(/[<>:"/\\|?*]/g, '_');
  const path = await window.gbr.exports.chooseSavePath(name, 'gbrz', useProject.getState().path);
  if (!path) return;
  await withProgress(async () => {
    const files: { name: string; data: Uint8Array }[] = [{ name: `${name}/${name}.gbrp`, data: new TextEncoder().encode(serializeProject(doc)) }];
    const root = mediaRoot();
    const rels = root ? referencedMedia(doc) : [];
    for (const [i, rel] of rels.entries()) {
      files.push({ name: `${name}/${rel}`, data: await window.gbr.media.read(root!, rel) });
      useExport.setState({ fraction: (i + 1) / Math.max(1, rels.length) });
    }
    await window.gbr.exports.write(path, zipStore(files));
  });
  toast(t('share.archiveDone', { file: path.split(/[\\/]/).pop() ?? path }), 'info', path);
}

/**
 * Share > Export Movie: the movie with the song as its soundtrack, as WebM (VP9 and Opus). The picture is
 * captured while it plays, so this takes as long as the movie.
 */
export async function exportMovie(): Promise<void> {
  const doc = useProject.getState().doc;
  const movie = useMovie.getState();
  if (!doc.globals.movie || !movie.url) return void toast(t('share.noMovie'), 'warning');
  const path = await window.gbr.exports.chooseSavePath(songName(), 'webm', useProject.getState().path);
  if (!path) return;
  const tempo = docTempoMap(doc);
  const offset = doc.globals.movie.offset;
  const seconds = Math.max(0.5, movie.duration - offset);
  const done = await withProgress(async () => {
    const wav = await render(doc, 'wav', { start: 0, end: tempo.secondsToTicks(seconds) }, { tail: false, normalize: false });
    const decoded = decodeWav(wav);
    const ctx = new AudioContext({ sampleRate: decoded.sampleRate });
    const buffer = ctx.createBuffer(decoded.channels.length, decoded.channels[0]!.length, decoded.sampleRate);
    decoded.channels.forEach((ch, i) => buffer.copyToChannel(new Float32Array(ch), i));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const dest = ctx.createMediaStreamDestination();
    source.connect(dest);
    const video = document.createElement('video');
    video.src = movie.url!;
    video.muted = true;
    await new Promise<void>((resolve) => {
      video.onloadeddata = () => resolve();
    });
    video.currentTime = offset;
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
    });
    const stream = new MediaStream([...(video as HTMLVideoElement & { captureStream(): MediaStream }).captureStream().getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 192_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start(1000);
    await video.play();
    source.start();
    const started = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        const elapsed = (performance.now() - started) / 1000;
        useExport.setState({ fraction: Math.min(1, elapsed / seconds) });
        if (elapsed >= seconds || video.ended || !useExport.getState().running) return resolve();
        setTimeout(tick, 100);
      };
      tick();
    });
    recorder.stop();
    video.pause();
    await stopped;
    await ctx.close();
    const bytes = new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer());
    await window.gbr.exports.write(path, bytes);
    return true;
  });
  if (done) toast(t('export.done', { file: path.split(/[\\/]/).pop() ?? path }), 'info', path);
}


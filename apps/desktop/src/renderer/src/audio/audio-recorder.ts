import { type AudioTake, commitAudioRecording, placeRecordedTake } from '@gbr/model';
import { CALIBRATION_SLOT } from '@gbr/engine';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useUi } from '../state/ui';
import { docTempoMap } from '../tracks/waveform';
import { ensureClip } from './clips';
import { audio } from './engine-client';
import { inputFor, slotOf } from './engine-sync';
import { ensureMediaRoot } from './media';

/** Samples per live-waveform peak. */
export const LIVE_PEAK = 256;
const FLUSH_SECONDS = 0.25;
const WARN_BYTES = 500 * 1024 * 1024;
const STOP_BYTES = 100 * 1024 * 1024;

interface TakeWriter {
  fileId: string;
  writer: Promise<number>;
  chain: Promise<unknown>;
  firstPos: number;
  frames: number;
  pending: Float32Array[];
  pendingLength: number;
  peaks: number[];
}

interface TrackRecording {
  trackId: string;
  channels: number;
  takes: TakeWriter[];
  current: TakeWriter | null;
  lastPos: number;
}

interface Session {
  root: string;
  bitDepth: 16 | 24;
  sampleRate: number;
  latency: number;
  tracks: Map<number, TrackRecording>;
  taken: Set<string>;
  failed: string | null;
  lastSpaceCheck: number;
  /** Where recording started, in engine samples: the first take is anchored here. */
  startPos: number;
}

let session: Session | null = null;
let calibrationSink: ((pos: number, samples: Float32Array) => void) | null = null;

/** Receives the raw input captured during latency calibration. */
export function setCalibrationSink(sink: ((pos: number, samples: Float32Array) => void) | null): void {
  calibrationSink = sink;
}

/** Audio tracks that record when Record is pressed (the engine captures exactly these). */
export function audioRecordTargets(): { trackId: string; slot: number; channels: number }[] {
  const doc = useProject.getState().doc;
  const out: { trackId: string; slot: number; channels: number }[] = [];
  for (const track of doc.tracks) {
    const input = inputFor(doc, track);
    const slot = slotOf(track.id);
    if (!input?.record || track.locked || slot === undefined) continue;
    out.push({ trackId: track.id, slot, channels: input.channels[1] >= 0 ? 2 : 1 });
  }
  return out;
}

/** Round trip in samples: the stored calibration for this device pair, else the measured latencies. */
function latencySamples(sampleRate: number): number {
  const settings = useUi.getState().settings;
  const key = `${settings?.audio.inputDeviceId ?? 'default'}|${settings?.audio.outputDeviceId ?? 'default'}`;
  const calibrated = settings?.audio.calibration[key];
  const ms = calibrated ?? (audio.getLatency()?.totalMs ?? 0) + audio.getInputLatencyMs();
  // Plug-in delay compensation delays what the performer hears by the same amount.
  return Math.max(0, Math.round((ms / 1000) * sampleRate + audio.transport('pdcLatency')));
}

function nextFileName(trackName: string, taken: Set<string>): string {
  const base = trackName.replace(/[\\/:*?"<>|#]/g, '_').trim() || 'Audio';
  for (let n = 1; ; n++) {
    const name = `${base}#${n}.wav`;
    if (!taken.has(name.toLowerCase())) {
      taken.add(name.toLowerCase());
      return name;
    }
  }
}

/** Starts a take (recording just began). Captured audio arriving before the files open is queued. */
export function beginAudioTake(targets: readonly { trackId: string; slot: number; channels: number }[], recordStartTick: number): void {
  if (targets.length === 0) return;
  const settings = useUi.getState().settings;
  const sampleRate = audio.getLatency()?.sampleRate ?? 44100;
  const s: Session = {
    root: '',
    bitDepth: settings?.advanced.recordingBitDepth ?? 24,
    sampleRate,
    latency: latencySamples(sampleRate),
    tracks: new Map(targets.map((tg) => [tg.slot, { trackId: tg.trackId, channels: tg.channels, takes: [], current: null, lastPos: -1 }])),
    taken: new Set(),
    failed: null,
    lastSpaceCheck: performance.now(),
    startPos: Math.round(docTempoMap(useProject.getState().doc).ticksToSeconds(recordStartTick) * sampleRate),
  };
  session = s;
  const ready = (async () => {
    s.root = await ensureMediaRoot();
    for (const f of await window.gbr.media.list(s.root, 'Audio Files')) s.taken.add(f.toLowerCase());
    const free = await window.gbr.media.freeSpace(s.root);
    if (free < STOP_BYTES) throw new Error(t('record.diskFull'));
    if (free < WARN_BYTES) useUi.getState().toast(t('record.diskLow'), 'warning');
  })();
  ready.catch((err: unknown) => fail(s, err));
  rootReady = ready;
}

let rootReady: Promise<void> = Promise.resolve();

function fail(s: Session, err: unknown): void {
  if (s.failed) return;
  s.failed = err instanceof Error ? err.message : String(err);
  audio.stopTransport();
  useUi.getState().toast(t('record.audioFailed', { detail: s.failed }), 'error');
}

function startTake(s: Session, rec: TrackRecording, pos: number): TakeWriter {
  const doc = useProject.getState().doc;
  const name = doc.tracks.find((tr) => tr.id === rec.trackId)?.name ?? 'Audio';
  const take: TakeWriter = { fileId: '', writer: Promise.resolve(0), chain: Promise.resolve(), firstPos: pos, frames: 0, pending: [], pendingLength: 0, peaks: [] };
  take.writer = rootReady.then(() => {
    take.fileId ||= nextFileName(name, s.taken);
    return window.gbr.media.recordStart(s.root, `Audio Files/${take.fileId}`, rec.channels, s.sampleRate, s.bitDepth);
  });
  take.writer.catch((err: unknown) => fail(s, err));
  take.chain = take.writer;
  rec.takes.push(take);
  rec.current = take;
  return take;
}

function flush(s: Session, take: TakeWriter): void {
  if (take.pendingLength === 0) return;
  const block = new Float32Array(take.pendingLength);
  let o = 0;
  for (const part of take.pending) {
    block.set(part, o);
    o += part.length;
  }
  take.pending = [];
  take.pendingLength = 0;
  take.chain = take.chain
    .then(() => take.writer)
    .then((id) => window.gbr.media.recordAppend(id, block))
    .catch((err: unknown) => fail(s, err));
}

/** Moves captured input from the audio thread into the take files. Call once per frame. */
export function pollAudioRecorder(): void {
  const s = session;
  audio.capture.drain((slot, pos, channels, samples) => {
    if (slot === CALIBRATION_SLOT) {
      calibrationSink?.(pos, samples);
      return;
    }
    const rec = s?.tracks.get(slot);
    if (!s || !rec || s.failed) return;
    // A jump back in position is a cycle wrap: the next pass is a new take.
    if (!rec.current || pos < rec.lastPos) {
      if (rec.current) flush(s, rec.current);
      const take = startTake(s, rec, pos);
      // The input can start a moment after recording does: the gap is silence, so the take starts on time.
      const gap = rec.takes.length === 1 ? pos - s.startPos : 0;
      if (gap > 0 && gap < s.sampleRate * 5) {
        take.firstPos = s.startPos;
        take.pending.push(new Float32Array(gap * channels));
        take.pendingLength += gap * channels;
        take.frames = gap;
      }
    }
    const take = rec.current!;
    const frames = samples.length / channels;
    // Mono capture into a stereo file (or the reverse) never happens: the channel count is fixed per take.
    take.pending.push(samples);
    take.pendingLength += samples.length;
    for (let i = 0; i < frames; i++) {
      const k = Math.floor((take.frames + i) / LIVE_PEAK);
      let m = take.peaks[k] ?? 0;
      for (let c = 0; c < channels; c++) m = Math.max(m, Math.abs(samples[i * channels + c]!));
      take.peaks[k] = m;
    }
    take.frames += frames;
    rec.lastPos = pos + frames;
    if (take.pendingLength >= s.sampleRate * FLUSH_SECONDS * channels) flush(s, take);
  });
  if (s && !s.failed && s.root && performance.now() - s.lastSpaceCheck > 10_000) {
    s.lastSpaceCheck = performance.now();
    void window.gbr.media.freeSpace(s.root).then((free) => {
      if (free < STOP_BYTES) fail(s, new Error(t('record.diskFull')));
    });
  }
}

/** Live waveforms of the takes being recorded, for drawing the growing red regions. */
export function liveAudio(): { trackId: string; firstPos: number; peaks: readonly number[]; sampleRate: number }[] {
  const s = session;
  if (!s) return [];
  const out: { trackId: string; firstPos: number; peaks: readonly number[]; sampleRate: number }[] = [];
  for (const rec of s.tracks.values()) if (rec.current) out.push({ trackId: rec.trackId, firstPos: rec.current.firstPos, peaks: rec.current.peaks, sampleRate: s.sampleRate });
  return out;
}

/** Recording stopped: closes the files and places the regions as one undo step. */
export async function finishAudioTake(): Promise<string[]> {
  const s = session;
  session = null;
  if (!s) return [];
  pollAudioRecorderInto(s);
  const done: { trackId: string; takes: AudioTake[] }[] = [];
  const doc = useProject.getState().doc;
  const tempo = docTempoMap(doc);
  const sr = s.sampleRate;
  for (const rec of s.tracks.values()) {
    const takes: AudioTake[] = [];
    for (const take of rec.takes) {
      flush(s, take);
      await take.chain;
      const id = await take.writer.catch(() => 0);
      if (id) await window.gbr.media.recordFinish(id).catch((err: unknown) => fail(s, err));
      if (s.failed || take.frames < sr * 0.05) continue;
      takes.push({ fileId: take.fileId, ...placeRecordedTake((sec) => tempo.secondsToTicks(sec), take.firstPos, take.frames, s.latency, sr) });
    }
    if (takes.length) done.push({ trackId: rec.trackId, takes });
  }
  if (done.length === 0) return [];
  const bpm = doc.tempo[0]?.bpm ?? 120;
  const ids = edit(t('undo.record'), (d) => done.map((x) => commitAudioRecording(d, x.trackId, x.takes, bpm)).filter((x): x is string => x !== null));
  for (const x of done) for (const tk of x.takes) void ensureClip(tk.fileId);
  return ids;
}

/** Drains whatever is still in the ring into a finished session. */
function pollAudioRecorderInto(s: Session): void {
  const keep = session;
  session = s;
  pollAudioRecorder();
  session = keep;
}

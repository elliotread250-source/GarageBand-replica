import { decodeWav } from '@gbr/engine';
import { type Project, type Track, createAudioRegion, regionEnd } from '@gbr/model';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { docTempoMap } from '../tracks/waveform';
import { registerClip, sharedChannels, useClips } from './clips';
import { engineMessages, runExportWorker } from './export';
import type { ExportRequest } from './export.worker';
import { ensureMediaRoot, mediaRoot } from './media';
import { generalMidiData, loadGeneralMidi, useSoundLibrary } from './soundfonts';
import { usesSampleLibrary } from './engine-sync';

/**
 * Freeze (spec 6.1 and 7): a locked track is rendered once, with its instrument and effects, into the project's
 * Freeze folder, and plays back from that file to save CPU. Volume, pan, sends and their automation still act
 * live. The render is keyed by everything it depends on; when any of it changes the track plays live again until
 * it is frozen anew (on the next Play).
 */

const STRIP_PARAMS = new Set(['volume', 'pan', 'echo', 'reverb']);

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0') + text.length.toString(16);
}

/** Tracks a track's sound depends on beyond itself: the groove track and drummer follow targets. */
function dependencies(doc: Project, track: Track): Track[] {
  const ids = new Set<string>();
  if (track.grooveFollow) for (const tr of doc.tracks) if (tr.grooveMaster && tr.id !== track.id) ids.add(tr.id);
  for (const r of track.regions) if (r.kind === 'drummer' && typeof r.settings.follow === 'string' && r.settings.follow) ids.add(r.settings.follow);
  return doc.tracks.filter((tr) => ids.has(tr.id));
}

const keys = new WeakMap<Track, { tempo: unknown; ts: unknown; tr: unknown; key: unknown; deps: unknown[]; value: string }>();
/** A key of everything the frozen sound depends on. */
export function freezeKey(doc: Project, track: Track): string {
  const deps = dependencies(doc, track).map((d) => d.regions);
  const hit = keys.get(track);
  if (hit && hit.tempo === doc.tempo && hit.ts === doc.timeSignature && hit.tr === doc.globals.transposition && hit.key === doc.key && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value;
  const value = hash(
    JSON.stringify({
      type: track.type,
      regions: track.regions,
      patch: track.patch,
      drummer: track.drummer,
      groove: track.grooveFollow ?? false,
      automation: track.automation.filter((l) => !STRIP_PARAMS.has(l.param)),
      automationOn: track.automationOn,
      tempo: doc.tempo,
      ts: doc.timeSignature,
      transposition: doc.globals.transposition,
      key: doc.key,
      deps,
    }),
  );
  keys.set(track, { tempo: doc.tempo, ts: doc.timeSignature, tr: doc.globals.transposition, key: doc.key, deps, value });
  return value;
}

/** Whether the track plays from its freeze file now. */
export function isFrozen(doc: Project, track: Track): boolean {
  return track.locked && track.freeze !== undefined && track.freeze.key === freezeKey(doc, track) && useClips.getState().missing[track.freeze.fileId] === undefined;
}

const lengths = new Map<string, number>();
const views = new WeakMap<Track, { fileId: string; ticks: number; view: Track }>();

/** The project as the engine should play it: frozen tracks become audio playback of their render. */
export function frozenView(doc: Project): Project {
  let changed = false;
  const tracks = doc.tracks.map((track) => {
    if (!isFrozen(doc, track)) return track;
    const fileId = track.freeze!.fileId;
    const seconds = lengths.get(fileId);
    if (seconds === undefined) return track;
    const ticks = Math.max(1, Math.round(docTempoMap(doc).secondsToTicks(seconds)));
    const hit = views.get(track);
    if (hit && hit.fileId === fileId && hit.ticks === ticks) {
      changed = true;
      return hit.view;
    }
    const region = createAudioRegion(0, ticks, fileId, { name: track.name });
    region.id = `freeze-${track.id}`;
    const view: Track = {
      ...track,
      type: 'audio',
      regions: [region],
      patch: { ...track.patch, instrument: null, effects: [], arp: null, layer: null, fallback: null },
      automation: track.automation.filter((l) => STRIP_PARAMS.has(l.param)),
      monitor: false,
      armed: false,
      grooveFollow: undefined,
    };
    views.set(track, { fileId, ticks, view });
    changed = true;
    return view;
  });
  return changed ? { ...doc, tracks } : doc;
}

/** The track alone, pre-fader and without the master's processing, for rendering. */
function renderDoc(doc: Project, track: Track): Project {
  const solo: Track = { ...track, volumeDb: 0, pan: 0, mute: false, solo: false, echoSend: 0, reverbSend: 0, locked: false, freeze: undefined, automation: track.automation.filter((l) => !STRIP_PARAMS.has(l.param)) };
  return {
    ...doc,
    master: { ...doc.master, volumeDb: 0, pan: 0, patch: { ...doc.master.patch, effects: [] }, automation: [] },
    tracks: [solo, ...dependencies(doc, track).map((d) => ({ ...d, mute: true, solo: false }))],
  };
}

const running = new Set<string>();

/** Renders a track into its freeze file (in the background) and stores the freeze on the track. */
export async function freezeTrack(trackId: string): Promise<boolean> {
  const doc = useProject.getState().doc;
  const track = doc.tracks.find((tr) => tr.id === trackId);
  if (!track || running.has(trackId)) return false;
  const end = Math.max(0, ...track.regions.map((r) => regionEnd(r)));
  if (end <= 0) return false;
  const key = freezeKey(doc, track);
  running.add(trackId);
  try {
    const solo = renderDoc(doc, track);
    if (solo.tracks.some((tr) => usesSampleLibrary(tr.patch)) && useSoundLibrary.getState().gm !== 'missing') await loadGeneralMidi();
    const request: ExportRequest = {
      type: 'render',
      messages: engineMessages(solo),
      soundFont: generalMidiData(),
      masterGain: 1,
      masterPan: 0,
      startTick: 0,
      endTick: end,
      format: 'wav',
      bitDepth: 24,
      kbps: 256,
      normalize: false,
      metadata: { title: track.name, artist: '', composer: '', album: '' },
      cancel: new Int32Array(new SharedArrayBuffer(4)),
    };
    const reply = await runExportWorker(request);
    if (reply.type !== 'done') throw new Error(reply.type === 'error' ? reply.message : 'cancelled');
    const fileId = `Freeze/${track.id}-${key.slice(0, 8)}.wav`;
    await window.gbr.media.write(await ensureMediaRoot(), fileId, reply.bytes);
    const wav = decodeWav(reply.bytes);
    lengths.set(fileId, wav.channels[0]!.length / wav.sampleRate);
    registerClip({ id: fileId, sampleRate: wav.sampleRate, channels: sharedChannels(wav.channels) });
    // Only if nothing changed while it rendered.
    const now = useProject.getState().doc.tracks.find((tr) => tr.id === trackId);
    if (!now || !now.locked || freezeKey(useProject.getState().doc, now) !== key) return false;
    edit(t('undo.freeze'), (d) => {
      const x = d.tracks.find((tr) => tr.id === trackId);
      if (x) x.freeze = { fileId, key };
    }, { coalesce: `freeze:${trackId}` });
    return true;
  } catch (err) {
    useUi.getState().toast(t('freeze.failed', { track: track.name, detail: err instanceof Error ? err.message : String(err) }), 'error');
    return false;
  } finally {
    running.delete(trackId);
  }
}

/** Loads the freeze files of an opened project, so frozen tracks play from them. */
export async function loadFreezeFiles(doc: Project): Promise<void> {
  const root = mediaRoot();
  if (!root) return;
  for (const track of doc.tracks) {
    const fileId = track.freeze?.fileId;
    if (!fileId || lengths.has(fileId)) continue;
    try {
      const wav = decodeWav(await window.gbr.media.read(root, fileId));
      lengths.set(fileId, wav.channels[0]!.length / wav.sampleRate);
      registerClip({ id: fileId, sampleRate: wav.sampleRate, channels: sharedChannels(wav.channels) });
    } catch {
      // A missing freeze file is regenerated on the next Play.
    }
  }
}

/** Locked tracks whose freeze is missing or out of date are frozen when playback starts. */
export function startFreezeWatcher(): void {
  useTransport.subscribe((s, prev) => {
    if (!s.playing || prev.playing) return;
    const doc = useProject.getState().doc;
    for (const track of doc.tracks) if (track.locked && !isFrozen(doc, track)) void freezeTrack(track.id);
  });
  useProject.subscribe((s, prev) => {
    if (s.path !== prev.path) void loadFreezeFiles(s.doc);
  });
}

/** Track Lock and Track > Freeze: locking freezes the track; unlocking plays it live again. */
export function setLocked(trackId: string, locked: boolean): void {
  edit(t(locked ? 'undo.freeze' : 'undo.unfreeze'), (d) => {
    const x = d.tracks.find((tr) => tr.id === trackId);
    if (!x) return;
    x.locked = locked;
    if (!locked) x.freeze = undefined;
  });
  if (locked) void freezeTrack(trackId);
}

import { DEFAULT_AUDIO_PATCH, LOOPS, type LoopDef, type LoopNote, applySmart, findDrummer, findLoop, findPatch, loopNotes, transposeForKey } from '@gbr/content';
import { decodeWav } from '@gbr/engine';
import { TrackLimitError, addRegion, addTrack, createAudioRegion, createDrummerRegion, createMidiRegion, newId, regionEnd } from '@gbr/model';
import { EV, EVENT_FIELDS, PPQ, dbToGain } from '@gbr/shared';
import { create } from 'zustand';
import { registerClip, sharedChannels } from '../audio/clips';
import { audio } from '../audio/engine-client';
import { arpFor, panToEngine, playableInstrument, playableLayer } from '../audio/engine-sync';
import type { ExportReply, ExportRequest } from '../audio/export.worker';
import ExportWorker from '../audio/export.worker?worker';
import { ensureMediaRoot } from '../audio/media';
import { generalMidiData, loadGeneralMidi, useSoundLibrary } from '../audio/soundfonts';
import { t } from '../i18n';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useUi } from '../state/ui';

/** Loops the user added with Add Region to Loop Library. */
export const useUserLoops = create<{ loops: LoopDef[] }>(() => ({ loops: [] }));
/** The loop being previewed, the preview volume (0..1) and loops being added (rendering audio). */
export const usePreview = create<{ id: string | null; volume: number; adding: string | null; selected: string | null }>(() => ({ id: null, volume: 0.8, adding: null, selected: null }));

export const USER_PACK = 'My Loops';

export async function loadUserLoops(): Promise<void> {
  const texts = await window.gbr.loops.listUser().catch(() => [] as string[]);
  const loops: LoopDef[] = [];
  for (const text of texts) {
    try {
      const l = JSON.parse(text) as LoopDef;
      if (l && typeof l.id === 'string' && Array.isArray(l.notes)) loops.push(l);
    } catch {
      // A damaged file is skipped; the others still load.
    }
  }
  useUserLoops.setState({ loops: loops.sort((a, b) => a.name.localeCompare(b.name)) });
}

/** A loop from the library or the user's own. */
export function findLoopAnywhere(id: string): LoopDef | undefined {
  return findLoop(id) ?? useUserLoops.getState().loops.find((l) => l.id === id);
}

const settings = () => useUi.getState().settings;
const saveLoopSettings = (patch: { favorites?: string[]; removedPacks?: string[] }) =>
  void window.gbr.settings.set({ loops: patch }).then((s) => useUi.getState().setSettings(s));

export function isFavorite(id: string): boolean {
  return settings()?.loops.favorites.includes(id) ?? false;
}
export function toggleFavorite(id: string): void {
  const now = settings()?.loops.favorites ?? [];
  saveLoopSettings({ favorites: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] });
}
/** Sound packs: removing hides a pack's loops (they come back when it is installed again). */
export function setPackInstalled(pack: string, installed: boolean): void {
  const removed = settings()?.loops.removedPacks ?? [];
  saveLoopSettings({ removedPacks: installed ? removed.filter((p) => p !== pack) : [...new Set([...removed, pack])] });
}

/** Every loop the browser can show: installed packs, then the user's own. */
export function availableLoops(removed: readonly string[], user: readonly LoopDef[]): LoopDef[] {
  const gone = new Set(removed);
  return [...LOOPS.filter((l) => !gone.has(l.pack)), ...(gone.has(USER_PACK) ? [] : user)];
}

/** Packs a loop's notes as engine events ([tick, kind, d1, d2]), transposed, repeated `passes` times. */
export function packLoopEvents(notes: readonly LoopNote[], transpose: number, passes: number, length: number): Int32Array {
  const rows: [number, number, number, number][] = [];
  for (let p = 0; p < passes; p++) {
    for (const n of notes) {
      const pitch = n.pitch + transpose;
      if (pitch < 0 || pitch > 127) continue;
      const tick = p * length + n.tick;
      rows.push([tick, EV.noteOn, pitch, n.velocity]);
      rows.push([tick + Math.max(1, Math.min(n.length, length - n.tick)), EV.noteOff, pitch, 0]);
    }
  }
  // Same tick: note-offs first, so a repeated note retriggers.
  rows.sort((a, b) => a[0] - b[0] || (a[1] === EV.noteOff ? -1 : 0) - (b[1] === EV.noteOff ? -1 : 0));
  const out = new Int32Array(rows.length * EVENT_FIELDS);
  rows.forEach((r, i) => out.set(r, i * EVENT_FIELDS));
  return out;
}

const lengthOf = (def: LoopDef) => def.beats * PPQ;
const keyShift = (def: LoopDef) => transposeForKey(def, useProject.getState().doc.key.root);
function loopPatch(def: LoopDef) {
  const patch = findPatch(def.patchId) ?? findPatch('electric-piano/classic-electric-piano')!;
  return applySmart(patch);
}

/** Plays a loop in the project's key and tempo, in step with the song when it plays; null stops. */
export function previewLoop(def: LoopDef | null): void {
  if (!def) {
    audio.post({ type: 'setPreview', preview: null });
    usePreview.setState({ id: null });
    return;
  }
  const applied = loopPatch(def);
  const usesLibrary = ['sampler', 'tapekeys', 'studio-strings', 'studio-horns', 'drumkit'].includes(applied.patch.instrument?.typeId ?? '');
  if (usesLibrary && useSoundLibrary.getState().gm === 'idle') void loadGeneralMidi().then(() => usePreview.getState().id === def.id && previewLoop(def));
  audio.post({
    type: 'setPreview',
    preview: {
      instrument: playableInstrument(applied.patch),
      effects: applied.patch.effects,
      arp: arpFor(applied.patch),
      layer: playableLayer(applied.patch),
      events: packLoopEvents(loopNotes(def), keyShift(def), 1, lengthOf(def)),
      lengthTicks: lengthOf(def),
      gain: usePreview.getState().volume * dbToGain(def.volumeDb ?? 0),
      reverbSend: applied.reverbSend ?? 0,
      echoSend: applied.echoSend ?? 0,
      sync: true,
    },
  });
  usePreview.setState({ id: def.id });
}

/** Renders a blue loop to a seamless audio file in the project (in the project's key and tempo). */
async function renderLoopAudio(def: LoopDef): Promise<{ fileId: string }> {
  const doc = useProject.getState().doc;
  const applied = loopPatch(def);
  if (useSoundLibrary.getState().gm !== 'missing') await loadGeneralMidi().catch(() => undefined);
  const len = lengthOf(def);
  const request: ExportRequest = {
    type: 'render',
    messages: [
      { type: 'setTempoMap', points: doc.tempo.map((p) => ({ tick: p.tick, bpm: p.bpm, ramp: p.ramp })) },
      {
        type: 'setTrack',
        slot: 0,
        config: {
          instrument: playableInstrument(applied.patch),
          effects: applied.patch.effects,
          arp: arpFor(applied.patch),
          layer: playableLayer(applied.patch),
          events: packLoopEvents(loopNotes(def), keyShift(def), 2, len),
          gain: dbToGain(def.volumeDb ?? 0),
          pan: panToEngine(0),
        },
      },
    ],
    soundFont: generalMidiData(),
    masterGain: 1,
    masterPan: 0,
    startTick: 0,
    endTick: 2 * len,
    format: 'wav',
    bitDepth: 24,
    kbps: 0,
    normalize: false,
    metadata: { title: def.name, artist: '', composer: '', album: '' },
    cancel: new Int32Array(new SharedArrayBuffer(4)),
    loopTicks: len,
  };
  const reply = await new Promise<ExportReply>((resolve) => {
    const worker = new ExportWorker();
    worker.onmessage = (e: MessageEvent<ExportReply>) => {
      if (e.data.type === 'progress') return;
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      resolve({ type: 'error', message: e.message || 'The loop could not be rendered' });
    };
    worker.postMessage(request);
  });
  if (reply.type !== 'done') throw new Error(reply.type === 'error' ? reply.message : 'cancelled');
  const root = await ensureMediaRoot();
  const taken = new Set((await window.gbr.media.list(root, 'Audio Files')).map((f) => f.toLowerCase()));
  const base = def.name.replace(/[\\/:*?"<>|#]/g, '_');
  let fileId = `${base}.wav`;
  for (let n = 2; taken.has(fileId.toLowerCase()); n++) fileId = `${base} ${n}.wav`;
  await window.gbr.media.write(root, `Audio Files/${fileId}`, reply.bytes);
  const decoded = decodeWav(reply.bytes);
  registerClip({ id: fileId, sampleRate: decoded.sampleRate, channels: sharedChannels(decoded.channels) });
  return { fileId };
}

/**
 * Adds a loop to the project at `tick`: on `trackId` when that track takes this kind of loop (instrument tracks take
 * green loops, audio tracks blue loops, drummer tracks yellow loops), otherwise on a new track below the others.
 */
export async function addLoop(def: LoopDef, at: { trackId?: string | null; tick: number }): Promise<void> {
  const tick = Math.max(0, Math.round(at.tick));
  const len = lengthOf(def);
  const shift = keyShift(def);
  let fileId = '';
  if (def.kind === 'audio') {
    usePreview.setState({ adding: def.id });
    try {
      fileId = (await renderLoopAudio(def)).fileId;
    } catch (err) {
      useUi.getState().toast(t('loops.addFailed', { name: def.name, detail: err instanceof Error ? err.message : String(err) }), 'error');
      return;
    } finally {
      usePreview.setState({ adding: null });
    }
  }
  const applied = loopPatch(def);
  let placedId: string | null = null;
  try {
    edit(t('undo.addLoop', { name: def.name }), (d) => {
      const wanted = def.kind === 'midi' ? 'instrument' : def.kind === 'audio' ? 'audio' : 'drummer';
      let track = d.tracks.find((tr) => tr.id === at.trackId && tr.type === wanted && !tr.locked);
      if (!track) {
        if (def.kind === 'drummer') {
          const drummer = findDrummer(def.drummer?.id);
          track = addTrack(d, 'drummer', { patch: applied.patch, name: drummer.name });
          track.drummer = drummer.id;
        } else {
          track = addTrack(d, wanted, { patch: def.kind === 'audio' ? DEFAULT_AUDIO_PATCH : applied.patch, name: def.kind === 'audio' ? def.name : applied.patch.name });
          if (def.kind === 'midi') track.volumeDb = def.volumeDb ?? 0;
        }
        if (applied.reverbSend !== undefined && def.kind !== 'audio') track.reverbSend = applied.reverbSend;
      }
      let region;
      if (def.kind === 'drummer') {
        const drummerId = track.drummer ?? def.drummer?.id;
        region = createDrummerRegion(tick, len, { ...(def.drummer?.settings ?? {}), drummer: findDrummer(drummerId).id }, def.drummer?.seed ?? 1, def.name);
      } else if (def.kind === 'audio') {
        region = createAudioRegion(tick, len, fileId, { name: def.name, sourceTempo: d.tempo[0]?.bpm ?? 120 });
        region.followTempo = true;
      } else {
        region = createMidiRegion(tick, len, def.name);
        region.notes = loopNotes(def).map((n) => ({ id: newId('n'), tick: n.tick, length: n.length, pitch: n.pitch, velocity: n.velocity }));
        // Green loops follow the project key through the region's transpose, keeping the notes as written.
        region.transpose = shift;
      }
      const placed = addRegion(d, track.id, region);
      placedId = placed?.id ?? null;
      d.ui.selectedTrackId = track.id;
    });
  } catch (err) {
    if (err instanceof TrackLimitError) useUi.getState().toast(t('tracks.limit'), 'warning');
    else throw err;
  }
  if (placedId) useSelection.getState().set([placedId]);
}

/** File > Add Region to Loop Library: saves a MIDI or drummer region as a loop of the user's own. */
export async function saveRegionAsLoop(regionId: string, meta: { name: string; instrument: LoopDef['instrument']; genre: LoopDef['genre']; descriptors: LoopDef['descriptors']; scale: LoopDef['scale'] }): Promise<boolean> {
  const doc = useProject.getState().doc;
  let ref: { track: (typeof doc.tracks)[number]; region: (typeof doc.tracks)[number]['regions'][number] } | null = null;
  for (const track of doc.tracks) for (const region of track.regions) if (region.id === regionId) ref = { track, region };
  if (!ref || (ref.region.kind !== 'midi' && ref.region.kind !== 'drummer')) return false;
  const { drummerRegionNotes } = await import('@gbr/content');
  const region = ref.region;
  const notes: LoopNote[] =
    region.kind === 'drummer'
      ? drummerRegionNotes(doc, region).map((n) => ({ tick: n.tick - region.start, length: n.length, pitch: n.pitch, velocity: n.velocity }))
      : region.notes.filter((n) => n.tick >= region.offset && n.tick < region.offset + region.length).map((n) => ({ tick: n.tick - region.offset, length: n.length, pitch: n.pitch + region.transpose, velocity: n.velocity }));
  const beats = Math.max(1, Math.round((regionEnd(region) - region.start) / PPQ));
  const slug = meta.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'loop';
  const def: LoopDef = {
    id: `user/${slug}`,
    name: meta.name,
    pack: USER_PACK,
    kind: 'midi',
    instrument: meta.instrument,
    genre: meta.genre,
    descriptors: meta.descriptors,
    key: meta.scale === 'neither' ? null : doc.key.root,
    scale: meta.scale,
    beats,
    tempo: doc.tempo[0]?.bpm ?? 120,
    patchId: ref.track.patch.patchId,
    notes: notes.filter((n) => n.tick >= 0 && n.tick < beats * PPQ).map((n) => ({ ...n, length: Math.max(1, Math.min(n.length, beats * PPQ - n.tick)) })),
  };
  await window.gbr.loops.saveUser(slug, JSON.stringify(def));
  await loadUserLoops();
  return true;
}

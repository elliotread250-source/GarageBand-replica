import { EV, EVENT_FIELDS, MAX_TRACKS, dbToGain } from '@gbr/shared';
import { type Project, type Track, audioSegments, inputChannels, recordingSettings, trackEvents } from '@gbr/model';
import { isDrumPatch } from './drums';
import { type InputConfig, MASTER_SLOT } from '@gbr/engine';
import { applySmart } from '@gbr/content';
import type { Patch } from '@gbr/model';
import { defForPatch } from '../state/patches';
import { useCompare } from '../state/compare';
import { useProject } from '../state/project';
import { frozenView } from './freeze';
import { audio } from './engine-client';
import { loadGeneralMidi, useSoundLibrary } from './soundfonts';
import { drummerRegionNotes } from '@gbr/content';
import { automationKey, engineLanes, masterLanes } from './automation-sync';
import { ensureClip, useClips } from './clips';
import { clipForRegion, useVariants } from './variants';

/** Engines that play the sample library (the acoustic kit has its own drum-synth fallback). */
const LIBRARY_ENGINES = new Set(['sampler', 'tapekeys', 'studio-strings', 'studio-horns']);
/** Engines that play from the sample library when it is there (so loading one fetches it). */
const USES_LIBRARY = new Set([...LIBRARY_ENGINES, 'drumkit']);

/** The instrument the engine should run: the sampled engine when its library is loaded, otherwise the synth fallback. */
export function playableInstrument(patch: Patch): Patch['instrument'] {
  const inst = patch.instrument;
  if (inst && LIBRARY_ENGINES.has(inst.typeId) && useSoundLibrary.getState().gm !== 'ready') return patch.fallback ?? null;
  return inst;
}

/** The layered instrument the engine should run (skipped when it needs a missing sample library). */
export function playableLayer(patch: Patch): Patch['instrument'] {
  const layer = patch.layer ?? null;
  if (layer && LIBRARY_ENGINES.has(layer.typeId) && useSoundLibrary.getState().gm !== 'ready') return null;
  return layer;
}

/** The arpeggiator the engine should run for a patch (null when off or absent). */
export function arpFor(patch: Patch): Patch['instrument'] {
  return patch.arp ?? null;
}

/**
 * Keeps the audio engine in step with the document. Tracks get engine slots;
 * structural changes (patch, regions) are posted as messages, mixer moves go
 * through the lock-free queue. Comparisons are by reference, which Immer keeps
 * stable for everything that did not change.
 */
interface Mirror {
  slot: number;
  track: Track;
  live: boolean;
  /** Serialized input config last sent, to post only changes. */
  input: string;
  /** Serialized audio segments last sent. */
  audio: string;
  /** What the engine automates for this track (see automationKey). */
  automation: string;
}

/** A track's audio regions as engine segments, each playing its rendered variant when one is needed and ready. */
function segmentsFor(doc: Project, track: Track) {
  return audioSegments(track, (r) => clipForRegion(doc, track, r));
}

/**
 * An audio track listens to the interface while it is selected, armed or monitoring.
 * It records when armed, or when it is selected and no track is armed.
 */
export function inputFor(doc: Project, track: Track): InputConfig | null {
  if (track.type !== 'audio') return null;
  const selected = track.id === doc.ui.selectedTrackId;
  if (!selected && !track.armed && !track.monitor) return null;
  const rec = recordingSettings(track);
  return {
    channels: inputChannels(track.input),
    gainDb: rec.levelDb,
    alc: rec.alc,
    gate: rec.gate,
    gateDb: rec.gateDb,
    // Several tracks may monitor the same input (Amp Collection): only the selected or record-enabled ones sound.
    monitor: track.monitor && (selected || track.armed),
    feedbackProtection: rec.feedbackProtection,
    // Armed tracks record when any track is armed; otherwise the selected one does.
    record: !track.locked && (doc.tracks.some((tr) => tr.armed) ? track.armed : selected),
  };
}

const slots = new Map<string, Mirror>();
const freeSlots: number[] = Array.from({ length: MAX_TRACKS }, (_, i) => MAX_TRACKS - 1 - i);
let lastDoc: Project | null = null;
let started = false;

export function panToEngine(pan: number): number {
  return pan < 0 ? pan / 64 : pan / 63;
}

function isLive(doc: Project, track: Track): boolean {
  // An expression pedal or controller can play the Pedalboard macros of the selected audio track.
  if (track.type === 'audio') return track.id === doc.ui.selectedTrackId && track.patch.effects.some((e) => e.typeId === 'pedalboard');
  // Instrument and drummer tracks play what the keyboard sends while selected (drummers play their kit).
  if (track.type !== 'instrument' && track.type !== 'drummer') return false;
  return track.id === doc.ui.selectedTrackId || track.armed;
}

function sendStrip(slot: number, track: Track, prev: Track | null): void {
  if (!prev || prev.volumeDb !== track.volumeDb) audio.setStrip(slot, 'gain', dbToGain(track.volumeDb));
  if (!prev || prev.pan !== track.pan) audio.setStrip(slot, 'pan', panToEngine(track.pan));
  if (!prev || prev.mute !== track.mute) audio.setStrip(slot, 'mute', track.mute ? 1 : 0);
  if (!prev || prev.solo !== track.solo) audio.setStrip(slot, 'solo', track.solo ? 1 : 0);
  if (!prev || prev.echoSend !== track.echoSend) audio.setStrip(slot, 'echoSend', track.echoSend);
  if (!prev || prev.reverbSend !== track.reverbSend) audio.setStrip(slot, 'reverbSend', track.reverbSend);
}

/** Whether a patch plays from the General MIDI sample library (its instrument or its layer). */
export function usesSampleLibrary(patch: Patch): boolean {
  return USES_LIBRARY.has(patch.instrument?.typeId ?? '') || USES_LIBRARY.has(patch.layer?.typeId ?? '');
}

/** A track's notes for the engine; drummer regions are played by their drummer, and drums never transpose. */
export function eventsFor(doc: Project, track: Track): Int32Array {
  const master = track.grooveFollow ? doc.tracks.find((tr) => tr.grooveMaster && tr.id !== track.id && tr.type !== 'audio') : undefined;
  return trackEvents(doc, track, track.type === 'drummer' || isDrumPatch(track.patch), (r) => drummerRegionNotes(doc, r), master ? grooveOnsets(doc, master) : undefined);
}

/** The groove track's note starts (spec 6.3), which following tracks are pulled to. */
function grooveOnsets(doc: Project, master: Track): number[] {
  const events = eventsFor(doc, master);
  const out: number[] = [];
  for (let o = 0; o < events.length; o += EVENT_FIELDS) if (events[o + 1] === EV.noteOn && out[out.length - 1] !== events[o]) out.push(events[o]!);
  return out;
}

const grooveMasterOf = (doc: Project | null) => doc?.tracks.find((tr) => tr.grooveMaster && tr.type !== 'audio');

/** A drummer part also changes with the time signature and with the track its kick follows. */
function drummerInputsChanged(prevDoc: Project | null, doc: Project, track: Track): boolean {
  if (track.type !== 'drummer' || !prevDoc) return false;
  if (prevDoc.timeSignature !== doc.timeSignature) return true;
  for (const r of track.regions) {
    const follow = r.kind === 'drummer' ? r.settings.follow : undefined;
    if (typeof follow !== 'string' || !follow) continue;
    if (prevDoc.tracks.find((tr) => tr.id === follow)?.regions !== doc.tracks.find((tr) => tr.id === follow)?.regions) return true;
  }
  return false;
}

/** Posts a track's automation when it changes; when it goes away, the static values apply again. */
function syncAutomation(mirror: Mirror, track: Track): void {
  const instrument = playableInstrument(track.patch);
  const key = automationKey(track.automation, track.automationOn, track.patch, instrument?.typeId ?? null);
  if (key === mirror.automation) return;
  const had = mirror.automation !== '';
  mirror.automation = key;
  audio.post({ type: 'setAutomation', slot: mirror.slot, lanes: key ? engineLanes(track.automation, track.patch, track.type, instrument?.typeId ?? null) : [] });
  if (!key && had) {
    sendStrip(mirror.slot, track, null);
    audio.post({ type: 'setInstrument', slot: mirror.slot, instrument });
    audio.post({ type: 'setEffects', slot: mirror.slot, effects: track.patch.effects });
  }
}

/** Starts loading every audio file the track's regions play. */
function loadClipsFor(track: Track): void {
  for (const r of track.regions) if (r.kind === 'audio') void ensureClip(r.fileId);
}

function sync(doc: Project): void {
  // The 148 MB General MIDI library loads the first time any track needs it.
  if (useSoundLibrary.getState().gm === 'idle' && doc.tracks.some((tr) => usesSampleLibrary(tr.patch))) void loadGeneralMidi();
  const prevDoc = lastDoc;
  lastDoc = doc;
  const seen = new Set<string>();
  const transpositionChanged = !prevDoc || prevDoc.globals.transposition !== doc.globals.transposition;
  for (const track of doc.tracks) {
    seen.add(track.id);
    const live = isLive(doc, track);
    const mirror = slots.get(track.id);
    if (!mirror) {
      const slot = freeSlots.pop();
      if (slot === undefined) continue;
      const input = inputFor(doc, track);
      const segments = segmentsFor(doc, track);
      slots.set(track.id, { slot, track, live, input: JSON.stringify(input), audio: JSON.stringify(segments), automation: '' });
      loadClipsFor(track);
      audio.post({
        type: 'setTrack',
        slot,
        config: {
          instrument: playableInstrument(track.patch),
          effects: track.patch.effects,
          arp: arpFor(track.patch),
          layer: playableLayer(track.patch),
          liveInput: live,
          events: eventsFor(doc, track),
          audio: segments,
          input,
          gain: dbToGain(track.volumeDb),
          pan: panToEngine(track.pan),
          mute: track.mute,
          solo: track.solo,
          echoSend: track.echoSend,
          reverbSend: track.reverbSend,
        },
      });
      syncAutomation(slots.get(track.id)!, track);
      continue;
    }
    const prev = mirror.track;
    if (prev !== track) {
      if (prev.patch.instrument !== track.patch.instrument || prev.patch.fallback !== track.patch.fallback) {
        audio.post({ type: 'setInstrument', slot: mirror.slot, instrument: playableInstrument(track.patch) });
      }
      if (prev.patch.effects !== track.patch.effects) audio.post({ type: 'setEffects', slot: mirror.slot, effects: track.patch.effects });
      if (prev.patch.arp !== track.patch.arp) audio.post({ type: 'setArp', slot: mirror.slot, arp: arpFor(track.patch) });
      if (prev.patch.layer !== track.patch.layer) audio.post({ type: 'setLayer', slot: mirror.slot, layer: playableLayer(track.patch) });
      sendStrip(mirror.slot, track, prev);
    }
    const grooveChanged = (track.grooveFollow || prev.grooveFollow) && (prev.grooveFollow !== track.grooveFollow || grooveMasterOf(prevDoc)?.regions !== grooveMasterOf(doc)?.regions);
    if (prev.regions !== track.regions || transpositionChanged || grooveChanged || drummerInputsChanged(prevDoc, doc, track)) audio.post({ type: 'setEvents', slot: mirror.slot, events: eventsFor(doc, track) });
    if (track.type === 'audio' || prev.type === 'audio') {
      // Regions, tempo, key and the track's pitch settings all shape what plays.
      const segments = segmentsFor(doc, track);
      const key = JSON.stringify(segments);
      if (key !== mirror.audio) {
        audio.post({ type: 'setAudio', slot: mirror.slot, segments });
        mirror.audio = key;
      }
      if (prev.regions !== track.regions) loadClipsFor(track);
    }
    syncAutomation(mirror, track);
    if (mirror.live !== live) audio.setStrip(mirror.slot, 'liveInput', live ? 1 : 0);
    const input = inputFor(doc, track);
    const inputKey = JSON.stringify(input);
    if (inputKey !== mirror.input) {
      audio.post({ type: 'setInput', slot: mirror.slot, input });
      mirror.input = inputKey;
    }
    mirror.track = track;
    mirror.live = live;
  }
  for (const [id, mirror] of slots) {
    if (seen.has(id)) continue;
    audio.post({ type: 'setTrack', slot: mirror.slot, config: null });
    freeSlots.push(mirror.slot);
    slots.delete(id);
  }
  if (!prevDoc || prevDoc.master.automation !== doc.master.automation) {
    audio.post({ type: 'setAutomation', slot: MASTER_SLOT, lanes: masterLanes(doc) });
    // Without master automation the master fader's own level applies again.
    if (prevDoc && masterLanes(doc).length === 0) audio.setMasterGain(dbToGain(doc.master.volumeDb));
  }
  if (!prevDoc || prevDoc.master !== doc.master) {
    audio.setMasterGain(dbToGain(doc.master.volumeDb));
    audio.setStrip(MASTER_SLOT, 'pan', panToEngine(doc.master.pan));
    if (!prevDoc || prevDoc.master.patch.effects !== doc.master.patch.effects) audio.post({ type: 'setMasterEffects', effects: doc.master.patch.effects });
    if (!prevDoc || prevDoc.master.echo !== doc.master.echo || prevDoc.master.reverb !== doc.master.reverb) {
      audio.post({ type: 'setMasterSends', echo: doc.master.echo.state, reverb: doc.master.reverb.state });
    }
  }
  if (!prevDoc || prevDoc.tempo !== doc.tempo) audio.post({ type: 'setTempoMap', points: doc.tempo.map((p) => ({ tick: p.tick, bpm: p.bpm, ramp: p.ramp })) });
  if (!prevDoc || prevDoc.timeSignature !== doc.timeSignature) {
    audio.post({ type: 'setTimeSignature', numerator: doc.timeSignature.numerator, denominator: doc.timeSignature.denominator });
  }
}

/** Engine slot for a track, for meters. */
export function slotOf(trackId: string): number | undefined {
  return slots.get(trackId)?.slot;
}

/** Forgets the mirror and re-sends the whole document (new engine after a restart, or a different project). */
export function resyncEngine(): void {
  for (const mirror of slots.values()) audio.post({ type: 'setTrack', slot: mirror.slot, config: null });
  slots.clear();
  freeSlots.length = 0;
  for (let i = MAX_TRACKS - 1; i >= 0; i--) freeSlots.push(i);
  lastDoc = null;
  sync(frozenView(useProject.getState().doc));
}

export function startEngineSync(): void {
  if (started) return;
  started = true;
  // When the sample library finishes loading (or turns out to be missing), swap sampler tracks over.
  // Compare: while on, the selected track plays its patch as saved in the Library.
  useCompare.subscribe((s, prev) => {
    for (const id of [prev.trackId, s.trackId]) {
      const mirror = id ? slots.get(id) : undefined;
      if (!mirror) continue;
      const patch = s.trackId === id ? applySmart(defForPatch(mirror.track.patch, mirror.track.type)).patch : mirror.track.patch;
      audio.post({ type: 'setInstrument', slot: mirror.slot, instrument: playableInstrument(patch) });
      audio.post({ type: 'setEffects', slot: mirror.slot, effects: patch.effects });
    }
  });
  useSoundLibrary.subscribe((s, prev) => {
    if (s.gm === prev.gm) return;
    for (const mirror of slots.values()) {
      if (USES_LIBRARY.has(mirror.track.patch.instrument?.typeId ?? '')) audio.post({ type: 'setInstrument', slot: mirror.slot, instrument: playableInstrument(mirror.track.patch) });
      if (LIBRARY_ENGINES.has(mirror.track.patch.layer?.typeId ?? '')) audio.post({ type: 'setLayer', slot: mirror.slot, layer: playableLayer(mirror.track.patch) });
    }
  });
  // A file loading or a variant finishing changes which clip a region plays.
  const refreshAudio = () => {
    const doc = useProject.getState().doc;
    for (const track of doc.tracks) {
      const mirror = slots.get(track.id);
      if (!mirror || track.type !== 'audio') continue;
      const segments = segmentsFor(doc, track);
      const key = JSON.stringify(segments);
      if (key !== mirror.audio) {
        audio.post({ type: 'setAudio', slot: mirror.slot, segments });
        mirror.audio = key;
      }
    }
  };
  useVariants.subscribe((s, prev) => {
    if (s.version !== prev.version) refreshAudio();
  });
  useClips.subscribe((s, prev) => {
    if (s.version !== prev.version) refreshAudio();
  });
  sync(frozenView(useProject.getState().doc));
  useProject.subscribe((state, prev) => {
    if (state.doc !== prev.doc) sync(frozenView(state.doc));
  });
}

/** The track playing in an engine slot. */
export function trackIdForSlot(slot: number): string | undefined {
  for (const [id, mirror] of slots) if (mirror.slot === slot) return id;
  return undefined;
}

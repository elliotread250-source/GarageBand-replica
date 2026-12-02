import { CMD, Engine, encodeWav } from '@gbr/engine';
import { type AudioRegion, type Track, createAudioRegion, deleteRegions, findRegion, regionEnd } from '@gbr/model';
import { audioSegments } from '@gbr/model';
import { t } from '../i18n';
import { ask } from '../state/dialogs';
import { edit, useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { docTempoMap } from '../tracks/waveform';
import { allClips, ensureClip, registerClip, sharedChannels } from './clips';
import { ensureMediaRoot } from './media';
import { clipForRegion, ensureVariants, variantRequest } from './variants';

const SR = 44100;

/** True when the regions are consecutive pieces of one file played as they are: they merge without a new file. */
function contiguous(regions: AudioRegion[], track: Track): boolean {
  const doc = useProject.getState().doc;
  const first = regions[0]!;
  return regions.every((r, i) => {
    if (r.fileId !== first.fileId || r.reverse || r.loopLength > 0 || r.gainDb !== first.gainDb || variantRequest(doc, track, r)) return false;
    if (r.start - r.offset !== first.start - first.offset) return false;
    return i === 0 || r.start === regionEnd(regions[i - 1]!);
  });
}

/** Renders the regions (with their gain, fades, reverse, stretch and pitch) into one new audio file. */
async function bounce(track: Track, regions: AudioRegion[]): Promise<{ fileId: string; start: number; length: number } | null> {
  const doc = useProject.getState().doc;
  await Promise.all(regions.map((r) => ensureClip(r.fileId)));
  await ensureVariants(doc);
  const start = regions[0]!.start;
  const end = Math.max(...regions.map((r) => regionEnd(r)));
  const tempo = docTempoMap(doc);
  const frames = Math.ceil((tempo.ticksToSeconds(end) - tempo.ticksToSeconds(start)) * SR);
  const engine = new Engine({ sampleRate: SR });
  engine.handleMessage({ type: 'setTempoMap', points: doc.tempo.map((p) => ({ tick: p.tick, bpm: p.bpm, ramp: p.ramp })) });
  for (const clip of allClips()) engine.handleMessage({ type: 'loadClip', clip });
  const only = { ...track, regions };
  engine.handleMessage({ type: 'setTrack', slot: 0, config: { audio: audioSegments(only, (r) => clipForRegion(doc, track, r)), gain: 1, pan: 0 } });
  engine.queue.push(CMD.setMetronome, 0, 0, 0, 0);
  engine.queue.push(CMD.locate, 0, start);
  engine.queue.push(CMD.play);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  engine.process(left, right);
  const mono = left.every((v, i) => v === right[i]);
  const root = await ensureMediaRoot();
  const taken = new Set((await window.gbr.media.list(root, 'Audio Files')).map((f) => f.toLowerCase()));
  const base = track.name.replace(/[\\/:*?"<>|#]/g, '_').trim() || 'Audio';
  let fileId = `${base}#1.wav`;
  for (let n = 2; taken.has(fileId.toLowerCase()); n++) fileId = `${base}#${n}.wav`;
  const channels = mono ? [left] : [left, right];
  await window.gbr.media.write(root, `Audio Files/${fileId}`, encodeWav(channels, SR, { bitDepth: 24 }));
  registerClip({ id: fileId, sampleRate: SR, channels: sharedChannels(channels) });
  return { fileId, start, length: end - start };
}

/** Edit > Join for audio: contiguous pieces merge; anything else is bounced to a new file after confirming. */
export async function joinAudioRegions(ids: readonly string[]): Promise<void> {
  const doc = useProject.getState().doc;
  const byTrack = new Map<string, { track: Track; regions: AudioRegion[] }>();
  for (const id of ids) {
    const ref = findRegion(doc, id);
    if (!ref || ref.region.kind !== 'audio' || ref.track.locked) continue;
    const entry = byTrack.get(ref.track.id) ?? { track: ref.track, regions: [] };
    entry.regions.push(ref.region);
    byTrack.set(ref.track.id, entry);
  }
  const groups = [...byTrack.values()].filter((g) => g.regions.length >= 2).map((g) => ({ ...g, regions: g.regions.sort((a, b) => a.start - b.start) }));
  if (groups.length === 0) return;
  const needBounce = groups.filter((g) => !contiguous(g.regions, g.track));
  if (needBounce.length) {
    const choice = await ask(t('join.title'), t('join.newFile'), [
      { id: 'cancel', label: t('common.cancel'), cancel: true },
      { id: 'create', label: t('common.create'), primary: true },
    ]);
    if (choice !== 'create') return;
  }
  const bounced = new Map<string, { fileId: string; start: number; length: number }>();
  for (const g of needBounce) {
    const result = await bounce(g.track, g.regions);
    if (result) bounced.set(g.track.id, result);
  }
  const created = edit(t('undo.join'), (d) => {
    const out: string[] = [];
    for (const g of groups) {
      const first = g.regions[0]!;
      const b = bounced.get(g.track.id);
      deleteRegions(d, g.regions.map((r) => r.id));
      const track = d.tracks.find((x) => x.id === g.track.id);
      if (!track) continue;
      const region = b
        ? createAudioRegion(b.start, b.length, b.fileId, { name: first.name })
        : { ...createAudioRegion(first.start, regionEnd(g.regions[g.regions.length - 1]!) - first.start, first.fileId, { name: first.name, imported: first.imported, sourceTempo: first.sourceTempo }), offset: first.offset, gainDb: first.gainDb };
      track.regions.push(region);
      track.regions.sort((x, y) => x.start - y.start);
      out.push(region.id);
    }
    return out;
  });
  useSelection.getState().set(created);
}

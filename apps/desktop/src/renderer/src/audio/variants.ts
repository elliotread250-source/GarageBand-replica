import type { AudioRegion, Project, Track } from '@gbr/model';
import { create } from 'zustand';
import { clipData, registerClip, sharedChannels } from './clips';
import type { StretchJob, StretchReply } from './stretch.worker';
import StretchWorker from './stretch.worker?worker';

/**
 * Regions that do not play their file as it is (Follow Tempo, flex, audio quantize,
 * Transpose, Pitch Correction) play a rendered variant. Variants render in a worker,
 * keyed by everything that affects them; until one is ready the file plays as it is.
 */
interface VariantState {
  /** Bumped when a variant finishes, so the engine and waveforms pick it up. */
  version: number;
  pending: number;
}
export const useVariants = create<VariantState>(() => ({ version: 0, pending: 0 }));

const ready = new Map<string, string>(); // key -> clip id
const wantedBy = new Map<string, string>(); // region id -> key it currently needs
const inFlight = new Map<string, Promise<void>>();
let worker: Worker | null = null;
const waiting = new Map<string, (reply: StretchReply) => void>();
let nextJob = 1;

function getWorker(): Worker {
  if (!worker) {
    worker = new StretchWorker();
    worker.onmessage = (e: MessageEvent<StretchReply>) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      done?.(e.data);
    };
  }
  return worker;
}

/** What a region needs rendered, or null when it plays its file as it is. */
export function variantRequest(doc: Project, track: Track, r: AudioRegion): StretchJob['request'] | null {
  const pc = track.pitchCorrection;
  const correction = pc && pc.amount > 0 ? { amount: pc.amount, key: pc.limitToKey ? doc.key : null } : null;
  const quantize = r.quantize && r.quantize.grid !== 'off' ? r.quantize : null;
  const flex = track.flex ? (r.flex ?? []) : [];
  if (!r.followTempo && flex.length === 0 && !quantize && r.transpose === 0 && !correction) return null;
  const clip = clipData(r.fileId);
  return {
    sampleRate: clip?.sampleRate ?? 44100,
    tempo: doc.tempo.map((p) => ({ tick: p.tick, bpm: p.bpm, ramp: p.ramp })),
    origin: r.start - r.offset,
    followTempo: r.followTempo,
    sourceTempo: r.sourceTempo,
    flex,
    quantize,
    transpose: r.transpose,
    correction,
  };
}

function keyOf(fileId: string, req: StretchJob['request']): string {
  return `${fileId}|${JSON.stringify(req)}`;
}

/** The clip a region should play now: its ready variant, else its file (and the variant starts rendering). */
export function clipForRegion(doc: Project, track: Track, r: AudioRegion): string {
  const req = variantRequest(doc, track, r);
  if (!req) return r.fileId;
  const key = keyOf(r.fileId, req);
  wantedBy.set(r.id, key);
  const id = ready.get(key);
  if (id) return id;
  // While a control is being dragged only the last setting is rendered.
  clearTimeout(debounce.get(r.id));
  debounce.set(r.id, setTimeout(() => void renderVariantFor(r.fileId, key, req), 120));
  return lastGood.get(r.id) ?? r.fileId;
}

const debounce = new Map<string, ReturnType<typeof setTimeout>>();
/** The last variant a region played, kept while its next one renders (avoids a jump back to the raw file). */
const lastGood = new Map<string, string>();

async function renderVariantFor(fileId: string, key: string, req: StretchJob['request']): Promise<void> {
  if (inFlight.has(key)) return inFlight.get(key);
  const source = clipData(fileId);
  if (!source) return; // retried when the file loads (engine-sync re-asks on clip changes)
  const job = (async () => {
    useVariants.setState((s) => ({ pending: s.pending + 1 }));
    try {
      const id = `${fileId}~${nextJob++}`;
      const reply = await new Promise<StretchReply>((resolve) => {
        waiting.set(id, resolve);
        getWorker().postMessage({ id, clipId: fileId, channels: source.channels.map((c) => c), request: { ...req, sampleRate: source.sampleRate } } satisfies StretchJob);
      });
      if ('error' in reply) return;
      registerClip({ id, sampleRate: source.sampleRate, channels: sharedChannels(reply.channels) });
      ready.set(key, id);
      for (const [regionId, k] of wantedBy) if (k === key) lastGood.set(regionId, id);
      useVariants.setState((s) => ({ version: s.version + 1 }));
    } finally {
      inFlight.delete(key);
      useVariants.setState((s) => ({ pending: s.pending - 1 }));
    }
  })();
  inFlight.set(key, job);
  return job;
}

/** Renders every variant the project needs (before an export). */
export async function ensureVariants(doc: Project): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const track of doc.tracks) {
    for (const r of track.regions) {
      if (r.kind !== 'audio') continue;
      const req = variantRequest(doc, track, r);
      if (!req) continue;
      const key = keyOf(r.fileId, req);
      if (!ready.has(key)) jobs.push(renderVariantFor(r.fileId, key, req));
    }
  }
  await Promise.all(jobs);
}

/** Forgets variants (another project was opened). */
export function clearVariants(): void {
  ready.clear();
  wantedBy.clear();
  lastGood.clear();
  useVariants.setState({ version: 0 });
}


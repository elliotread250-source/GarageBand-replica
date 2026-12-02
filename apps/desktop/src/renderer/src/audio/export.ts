import { type EngineMessage, MASTER_SLOT } from '@gbr/engine';
import { automationKey, engineLanes, masterLanes } from './automation-sync';
import { type Project, audioSegments, projectContentEnd, regionEnd } from '@gbr/model';
import { dbToGain } from '@gbr/shared';
import type { ExportFormat } from '@gbr/shared';
import { create } from 'zustand';
import { t } from '../i18n';
import { ask } from '../state/dialogs';
import { useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useUi } from '../state/ui';
import { eventsFor, panToEngine, playableInstrument, playableLayer, usesSampleLibrary } from './engine-sync';
import type { ExportReply, ExportRequest } from './export.worker';
import ExportWorker from './export.worker?worker';
import { generalMidiData, loadGeneralMidi, useSoundLibrary } from './soundfonts';
import { allClips, ensureClip } from './clips';
import { clipForRegion, ensureVariants } from './variants';

export type Mp3Quality = 'low' | 'medium' | 'high' | 'highest';
export const MP3_KBPS: Record<Mp3Quality, number> = { low: 64, medium: 128, high: 192, highest: 256 };

/** Bit rate of a lossy export: MP3 and AAC by the usual ladders, Opus lower for the same quality. */
export function kbpsFor(format: ExportFormat, quality: Mp3Quality): number {
  if (format === 'm4a' || format === 'm4r') return ({ low: 128, medium: 192, high: 256, highest: 320 } as const)[quality];
  if (format === 'ogg') return ({ low: 96, medium: 128, high: 160, highest: 256 } as const)[quality];
  return MP3_KBPS[quality];
}

export interface ExportOptions {
  name: string;
  format: ExportFormat;
  mp3Quality: Mp3Quality;
  bitDepth: 16 | 24;
  /** Export only the cycle area, or the length of the selected regions. */
  rangeOnly: boolean;
}

interface ExportState {
  running: boolean;
  fraction: number;
  /** The choices from the last export, offered again next time. */
  last: Omit<ExportOptions, 'name'>;
}

export const useExport = create<ExportState>(() => ({
  running: false,
  fraction: 0,
  last: { format: 'mp3', mp3Quality: 'high', bitDepth: 16, rangeOnly: false },
}));

let cancelFlag: Int32Array | null = null;

/** Asks a running export to stop; the worker checks the flag between blocks. */
export function cancelExport(): void {
  if (cancelFlag) Atomics.store(cancelFlag, 0, 1);
  // Jobs that are not a single render (stems, movie) watch `running`.
  if (useExport.getState().running && !cancelFlag) useExport.setState({ running: false });
}

/** Lets other renders (stems, ringtone, movie) be cancelled from the progress sheet. */
export function watchCancel(flag: Int32Array | null): void {
  cancelFlag = flag;
}

/** The span to export, in ticks: the whole song, or the cycle area or selected regions when asked. */
export function exportRange(doc: Project, rangeOnly: boolean, selected: readonly string[]): { start: number; end: number } {
  if (rangeOnly) {
    if (doc.cycle.on && doc.cycle.end > doc.cycle.start) return { start: doc.cycle.start, end: doc.cycle.end };
    let start = Infinity;
    let end = 0;
    const ids = new Set(selected);
    for (const tr of doc.tracks) {
      for (const r of tr.regions) {
        if (!ids.has(r.id)) continue;
        start = Math.min(start, r.start);
        end = Math.max(end, regionEnd(r));
      }
    }
    if (end > start) return { start, end };
  }
  return { start: 0, end: projectContentEnd(doc) };
}

/** Everything the offline engine needs to play the document, as the live engine hears it (minus monitoring). */
export function engineMessages(doc: Project): EngineMessage[] {
  const messages: EngineMessage[] = [
    // Audio files, shared with the worker rather than copied.
    ...allClips().map((clip): EngineMessage => ({ type: 'loadClip', clip })),
    { type: 'setTempoMap', points: doc.tempo.map((p) => ({ tick: p.tick, bpm: p.bpm, ramp: p.ramp })) },
    { type: 'setTimeSignature', numerator: doc.timeSignature.numerator, denominator: doc.timeSignature.denominator },
    { type: 'setMasterSends', echo: doc.master.echo.state, reverb: doc.master.reverb.state },
    { type: 'setMasterEffects', effects: doc.master.patch.effects },
  ];
  doc.tracks.forEach((track, slot) => {
    messages.push({
      type: 'setTrack',
      slot,
      config: {
        instrument: playableInstrument(track.patch),
        effects: track.patch.effects,
        arp: track.patch.arp ?? null,
        layer: playableLayer(track.patch),
        liveInput: false,
        events: eventsFor(doc, track),
        audio: audioSegments(track, (r) => clipForRegion(doc, track, r)),
        gain: dbToGain(track.volumeDb),
        pan: panToEngine(track.pan),
        mute: track.mute,
        solo: track.solo,
        echoSend: track.echoSend,
        reverbSend: track.reverbSend,
      },
    });
    // Automation renders exactly as it plays.
    const instrument = playableInstrument(track.patch);
    if (automationKey(track.automation, track.automationOn, track.patch, instrument?.typeId ?? null)) {
      messages.push({ type: 'setAutomation', slot, lanes: engineLanes(track.automation, track.patch, track.type, instrument?.typeId ?? null) });
    }
  });
  const master = masterLanes(doc);
  if (master.length > 0) messages.push({ type: 'setAutomation', slot: MASTER_SLOT, lanes: master });
  return messages;
}

function setProgress(fraction: number): void {
  useExport.setState({ fraction });
  void window.gbr.window.setProgress(fraction);
}

/** Runs one render in a fresh export worker; progress is reported in 1 % steps. */
export function runExportWorker(request: ExportRequest, onProgress?: (fraction: number) => void): Promise<ExportReply> {
  return new Promise<ExportReply>((resolve) => {
    const worker = new ExportWorker();
    let lastShown = 0;
    worker.onmessage = (e: MessageEvent<ExportReply>) => {
      if (e.data.type === 'progress') {
        if (e.data.fraction - lastShown >= 0.01) {
          lastShown = e.data.fraction;
          onProgress?.(e.data.fraction);
        }
        return;
      }
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      resolve({ type: 'error', message: e.message || 'The export worker stopped unexpectedly' });
    };
    worker.postMessage(request);
  });
}

/** Renders the song offline in a worker, encodes it and writes it where the user chooses. */
export async function exportSong(options: ExportOptions): Promise<void> {
  const { name, ...last } = options;
  useExport.setState({ last });
  const { doc, path: projectPath } = useProject.getState();
  const range = exportRange(doc, options.rangeOnly, useSelection.getState().regions);
  if (range.end <= range.start) {
    await ask(t('export.title'), t('export.nothing'), [{ id: 'ok', label: t('common.ok'), primary: true, cancel: true }]);
    return;
  }
  const target = await window.gbr.exports.chooseSavePath(name, options.format, projectPath);
  if (!target) return;

  // Set up before anything slow, so Cancel works from the first moment the progress sheet shows.
  const cancel = new Int32Array(new SharedArrayBuffer(4));
  cancelFlag = cancel;
  useExport.setState({ running: true, fraction: 0 });
  void window.gbr.window.setProgress(0);
  try {
    // Sampler tracks need the General MIDI library; without it they render with their synth stand-in.
    if (doc.tracks.some((tr) => usesSampleLibrary(tr.patch)) && useSoundLibrary.getState().gm !== 'missing') await loadGeneralMidi();
    // Every audio file the song plays must be in memory.
    await Promise.all(doc.tracks.flatMap((tr) => tr.regions.flatMap((r) => (r.kind === 'audio' ? [ensureClip(r.fileId)] : []))));
    // Stretched and pitched regions must be rendered before the song is.
    await ensureVariants(doc);
    if (Atomics.load(cancel, 0)) return;
    const info = useUi.getState().settings?.myInfo;
    const request: ExportRequest = {
      type: 'render',
      messages: engineMessages(doc),
      soundFont: generalMidiData(),
      masterGain: dbToGain(doc.master.volumeDb),
      masterPan: panToEngine(doc.master.pan),
      startTick: range.start,
      endTick: range.end,
      format: options.format,
      bitDepth: options.bitDepth,
      kbps: kbpsFor(options.format, options.mp3Quality),
      normalize: useUi.getState().settings?.advanced.autoNormalize ?? true,
      metadata: { title: name, artist: info?.artist ?? '', composer: info?.composer ?? '', album: info?.album ?? '' },
      cancel,
    };
    const reply = await runExportWorker(request, (f) => setProgress(f));
    if (reply.type === 'cancelled') return;
    if (reply.type === 'error') throw new Error(reply.message);
    if (reply.type !== 'done') return;
    setProgress(1);
    await window.gbr.exports.write(target, reply.bytes);
    const file = target.split(/[\\/]/).pop() ?? target;
    useUi.getState().toast(t('export.done', { file }), 'info', [{ label: t('export.reveal'), run: () => void window.gbr.project.reveal(target) }]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await ask(t('export.title'), t('export.failed'), [{ id: 'ok', label: t('common.ok'), primary: true, cancel: true }], message);
  } finally {
    cancelFlag = null;
    useExport.setState({ running: false, fraction: 0 });
    void window.gbr.window.setProgress(-1);
  }
}

import { type ExpectedNote, LessonScorer, chordMatch, chroma, hardestSection } from '@gbr/content';
import { PitchDetector } from '@gbr/engine';
import { ticksPerBar } from '@gbr/shared';
import { audio } from '../audio/engine-client';
import { inputStream } from '../audio/inputs';
import { onLiveNote } from '../audio/live-notes';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { useLesson } from './store';

let scorer: LessonScorer | null = null;
let unlisten: (() => void) | null = null;
let raf = 0;
let lastTick = 0;
let range: [number, number] = [0, 0];
let wholeSong = false;
let judge: AudioJudge | null = null;
const fades = new Map<number, number>();

const tickNow = () => audio.transport('positionTicks');

function makeScorer(): LessonScorer {
  const { lesson, notes, speed } = useLesson.getState();
  const bt = ticksPerBar(lesson!.timeSignature);
  // Tolerances in time, not ticks, so slow speeds are not stricter.
  const ticksPerMs = (lesson!.tempo * speed * 960) / 60000;
  const expected: ExpectedNote[] = notes.map((n) => ({ id: n.id, tick: n.tick, pitch: n.pitch }));
  const audioInput = useUi.getState().settings?.lessons.input === 'audio' && lesson!.instrument === 'guitar';
  return new LessonScorer(expected, { barTicks: bt, onTime: Math.round(110 * ticksPerMs), late: Math.round(280 * ticksPerMs), anyOctave: audioInput }, range[0] * bt, range[1] * bt);
}

function publish(done = false): void {
  if (!scorer) return;
  const lesson = useLesson.getState().lesson;
  if (!lesson) return;
  useLesson.setState({
    scoring: {
      from: range[0],
      to: range[1],
      percent: scorer.percent(),
      results: Object.fromEntries(scorer.results),
      wrong: [...scorer.wrong],
      bars: scorer.barScores(lesson.bars),
      counts: scorer.counts(),
      done,
    },
  });
}

function flash(pitch: number, result: 'correct' | 'timing' | 'wrong'): void {
  useLesson.setState((s) => ({ played: { ...s.played, [pitch]: result } }));
  clearTimeout(fades.get(pitch));
  fades.set(
    pitch,
    window.setTimeout(() => {
      useLesson.setState((s) => {
        const played = { ...s.played };
        delete played[pitch];
        return { played };
      });
    }, 450),
  );
}

function hear(pitch: number, tick = tickNow()): void {
  if (!scorer || !useTransport.getState().playing || tick < 0) return;
  const r = scorer.play(tick, pitch);
  flash(pitch, r.result);
  publish();
}

/**
 * Starts How Did I Play? for bars [from, to): notes you play are judged until the transport stops.
 * A cycle pass that wraps around starts a fresh attempt.
 */
export function startScoring(from: number, to: number): void {
  stopScoring(false);
  const { lesson } = useLesson.getState();
  if (!lesson) return;
  range = [from, to];
  wholeSong = from === 0 && to >= lesson.bars;
  scorer = makeScorer();
  lastTick = tickNow();
  publish();
  unlisten = onLiveNote((note) => hear(note));
  if (useUi.getState().settings?.lessons.input === 'audio' && lesson.instrument === 'guitar') judge = AudioJudge.create();
  let started = false;
  const frame = () => {
    if (!scorer) return;
    const playing = useTransport.getState().playing;
    const tick = tickNow();
    if (playing) started = true;
    if (started && !playing) {
      stopScoring(true);
      return;
    }
    if (playing) {
      const bt = lessonBar();
      if (tick < lastTick - bt / 2) {
        // Cycle wrapped: the attempt restarts.
        scorer = makeScorer();
      }
      lastTick = tick;
      judge?.listen(tick, (pitch, t) => hear(pitch, t), (t) => expectedAround(t));
      if (scorer.advance(tick).length > 0) publish();
      if (tick >= range[1] * bt + bt / 4 && !useTransport.getState().cycle) {
        audio.stopTransport();
      }
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

const lessonBar = () => ticksPerBar(useLesson.getState().lesson!.timeSignature);

function expectedAround(tick: number): number[] {
  const { notes, lesson } = useLesson.getState();
  if (!lesson) return [];
  const window = (lesson.tempo * 960 * 0.28) / 60;
  const near = notes.filter((n) => Math.abs(n.tick - tick) <= window);
  if (near.length === 0) return [];
  const first = near.reduce((a, b) => (Math.abs(a.tick - tick) <= Math.abs(b.tick - tick) ? a : b));
  // Notes struck together (a strum spreads a chord over a few ticks).
  return near.filter((n) => Math.abs(n.tick - first.tick) <= 120).map((n) => n.pitch);
}

/** Ends the attempt. With `finish`, misses are counted and a whole-song score goes into History. */
export function stopScoring(finish: boolean): void {
  cancelAnimationFrame(raf);
  unlisten?.();
  unlisten = null;
  judge?.close();
  judge = null;
  if (!scorer) return;
  if (finish) {
    const lesson = useLesson.getState().lesson;
    scorer.advance(Number.MAX_SAFE_INTEGER / 2);
    publish(true);
    const counts = scorer.counts();
    const judged = counts.correct + counts.timing + counts.missed;
    if (lesson && wholeSong && judged > 0 && counts.correct + counts.timing > 0) void saveHistory(lesson.id, scorer.percent());
  }
  scorer = null;
}

async function saveHistory(lessonId: string, percent: number): Promise<void> {
  const settings = useUi.getState().settings;
  if (!settings) return;
  const history = { ...settings.lessons.history };
  const list = [...(history[lessonId] ?? []), { date: new Date().toISOString(), percent, speed: useLesson.getState().speed }].slice(-100);
  history[lessonId] = list;
  useUi.getState().setSettings(await window.gbr.settings.set({ lessons: { ...settings.lessons, history } }));
}

/** The bars to practise after an attempt: the two lowest-scoring bars. */
export function hardestBars(): [number, number] | null {
  const s = useLesson.getState().scoring;
  return s ? hardestSection(s.bars, 2) : null;
}

/**
 * Judges a real instrument through the audio input: a rise in level is a new note or strum; single notes are
 * read with the pitch detector, chords by comparing the spectrum's chroma with the chord's notes.
 */
class AudioJudge {
  private readonly buf: Float32Array<ArrayBuffer>;
  private readonly spec: Float32Array<ArrayBuffer>;
  private readonly detector: PitchDetector;
  private level = 0;
  private lastOnset = 0;
  private pending: { at: number; tick: number } | null = null;

  private constructor(
    private readonly ctx: AudioContext,
    private readonly source: MediaStreamAudioSourceNode,
    private readonly analyser: AnalyserNode,
  ) {
    this.buf = new Float32Array(analyser.fftSize);
    this.spec = new Float32Array(analyser.frequencyBinCount);
    this.detector = new PitchDetector(ctx.sampleRate, analyser.fftSize, 0.15, 70);
  }

  static create(): AudioJudge | null {
    const ctx = audio.getContext();
    const stream = inputStream();
    if (!ctx || !stream) return null;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    source.connect(analyser);
    return new AudioJudge(ctx, source, analyser);
  }

  listen(tick: number, played: (pitch: number, tick: number) => void, expected: (tick: number) => number[]): void {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const rms = Math.sqrt(sum / this.buf.length);
    const now = performance.now();
    if (!this.pending && rms > 0.012 && rms > this.level * 1.8 && now - this.lastOnset > 90) {
      this.pending = { at: now, tick };
      this.lastOnset = now;
    }
    this.level = this.level * 0.85 + rms * 0.15;
    // Let the note settle for a moment before reading it.
    if (this.pending && now - this.pending.at > 45) {
      const at = this.pending.tick;
      this.pending = null;
      const want = expected(at);
      if (want.length >= 2) {
        this.analyser.getFloatFrequencyData(this.spec);
        const mags = Array.from(this.spec, (db) => (Number.isFinite(db) ? 10 ** (db / 20) : 0));
        const match = chordMatch(chroma(mags, this.ctx.sampleRate, this.analyser.fftSize), want);
        if (match >= 0.7) for (const p of want) played(p, at);
        else played(-1, at);
      } else {
        const hit = this.detector.detect(this.buf);
        if (hit && hit.clarity > 0.6) played(Math.round(69 + 12 * Math.log2(hit.hz / 440)), at);
      }
    }
  }

  close(): void {
    this.source.disconnect();
    this.analyser.disconnect();
  }
}

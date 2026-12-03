import { type Lesson, type NotationView, noteName } from '@gbr/content';
import { ticksPerBar } from '@gbr/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { keyFifths, layoutScore } from '../score/layout';
import { SIXTEENTH_PX, renderScore } from '../score/render';
import { useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { t } from '../i18n';
import { ChordGrid } from './ChordGrid';
import { COLOURS } from './colours';
import { type TeacherNote, useLesson } from './store';
import { renderTab } from './tab';
import styles from './Lesson.module.css';

/** Result colours for judged notes, and the teacher colour for notes sounding now. */
export function noteColours(current: ReadonlySet<string>): Map<string, string> {
  const results = useLesson.getState().scoring?.results ?? {};
  const out = new Map<string, string>();
  for (const [id, r] of Object.entries(results)) out.set(id, COLOURS[r]);
  for (const id of current) if (!out.has(id)) out.set(id, COLOURS.teacher);
  return out;
}

/** Ids of the teacher's notes sounding at `tick`. */
export function soundingAt(notes: readonly TeacherNote[], tick: number): TeacherNote[] {
  return notes.filter((n) => n.tick <= tick && tick < n.tick + Math.max(n.length, 120));
}

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, Math.floor(el.clientWidth - 16))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Keeps the playhead's line of music in view. */
function useFollow(box: React.RefObject<HTMLDivElement | null>, top: number | null, bottom: number | null): void {
  useEffect(() => {
    const el = box.current;
    if (!el || top === null || bottom === null) return;
    if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight) el.scrollTo({ top: Math.max(0, top - 12), behavior: 'smooth' });
  }, [box, top, bottom]);
}

export function Notation({ lesson, view }: { lesson: Lesson; view: NotationView }) {
  const notes = useLesson((s) => s.notes);
  const scoring = useLesson((s) => s.scoring);
  const tick = useTransport((s) => s.tick);
  const playing = useTransport((s) => s.playing);
  const current = useMemo(() => new Set(soundingAt(notes, tick).map((n) => n.id)), [notes, tick]);
  const currentKey = [...current].join(',');
  // Colours change when notes start or stop sounding and when notes are judged, not every frame.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const colours = useMemo(() => noteColours(current), [currentKey, scoring]);
  const barTicks = ticksPerBar(lesson.timeSignature);
  const bar = Math.max(0, Math.floor(tick / barTicks));
  if (view === 'chords') return <ChordsView lesson={lesson} bar={bar} playing={playing} />;
  if (view === 'grids') return <GridsView lesson={lesson} tick={tick} />;
  if (view === 'easy') return <EasyView lesson={lesson} notes={notes} colours={colours} bar={bar} />;
  if (view === 'tab') return <TabView lesson={lesson} notes={notes} colours={colours} tick={tick} />;
  if (view === 'tabStandard') {
    return (
      <div className={styles.stack}>
        <StaffView lesson={lesson} notes={notes} view="standard" colours={colours} tick={tick} />
        <TabView lesson={lesson} notes={notes} colours={colours} tick={tick} />
      </div>
    );
  }
  return <StaffView lesson={lesson} notes={notes} view={view} colours={colours} tick={tick} />;
}

function StaffView({ lesson, notes, view, colours, tick }: { lesson: Lesson; notes: readonly TeacherNote[]; view: NotationView; colours: ReadonlyMap<string, string>; tick: number }) {
  const [box, width] = useWidth();
  const guitar = lesson.instrument === 'guitar';
  const swing = lesson.band.style === 'shuffle';
  const shown = useMemo(
    () =>
      notes
        .filter((n) => (view === 'rightHand' ? n.hand !== 'L' : view === 'leftHand' ? n.hand !== 'R' : true))
        // Guitar music is written an octave above where it sounds; swung eighths are written straight.
        .map((n) => {
          const start = swing ? straighten(n.tick) : n.tick;
          const end = swing ? straighten(n.tick + n.length + 30) : n.tick + n.length;
          return { id: n.id, tick: start, length: Math.max(120, end - start - 20), velocity: n.velocity, pitch: n.pitch + (guitar ? 12 : 0) };
        }),
    [notes, view, guitar, swing],
  );
  const clef = guitar || view === 'rightHand' ? 'treble' : view === 'leftHand' ? 'bass' : 'grand';
  const layout = useMemo(
    () => layoutScore(shown, { numerator: lesson.timeSignature.numerator, denominator: lesson.timeSignature.denominator, fifths: keyFifths(lesson.key.root, lesson.key.mode), clef, bars: lesson.bars }),
    [shown, lesson, clef],
  );
  const render = useMemo(() => renderScore(layout, { width, ink: 'var(--text-primary, #e8e8e8)', colours }), [layout, width, colours]);
  const barTicks = ticksPerBar(lesson.timeSignature);
  const bar = Math.floor(tick / barTicks);
  const staves = render.staves.filter((st) => st.bars.some((b) => b.index === bar));
  let head: { x: number; top: number; bottom: number } | null = null;
  if (staves.length > 0 && tick >= 0 && bar < lesson.bars) {
    const st = staves[0]!;
    const b = st.bars.find((x) => x.index === bar)!;
    const sixteenths = (tick - bar * barTicks) / 240;
    head = { x: Math.min(b.x1 - 2, b.x0 + st.pad + sixteenths * SIXTEENTH_PX), top: Math.min(...staves.map((s) => s.top)) - 16, bottom: Math.max(...staves.map((s) => s.bottom)) + 16 };
  }
  useFollow(box, head?.top ?? null, head?.bottom ?? null);
  return (
    <div ref={box} className={styles.notation} tabIndex={0} data-testid="lesson-notation" data-view={view}>
      <div className={styles.sheet} style={{ width: render.width, height: render.height }}>
        <div dangerouslySetInnerHTML={{ __html: render.svg }} />
        {head ? <div className={styles.playhead} style={{ left: head.x, top: head.top, height: head.bottom - head.top }} /> : null}
      </div>
    </div>
  );
}

/** Swing is written as straight eighths: the triplet "and" (two thirds of a beat) is drawn on the half beat. */
function straighten(tick: number): number {
  const beat = Math.floor(tick / 960);
  const pos = tick - beat * 960;
  return beat * 960 + (Math.abs(pos - 640) <= 60 ? 480 : pos);
}

function TabView({ lesson, notes, colours, tick }: { lesson: Lesson; notes: readonly TeacherNote[]; colours: ReadonlyMap<string, string>; tick: number }) {
  const [box, width] = useWidth();
  const barTicks = ticksPerBar(lesson.timeSignature);
  const tab = useMemo(() => renderTab(notes, { bars: lesson.bars, barTicks, width, ink: 'var(--text-primary, #e8e8e8)', colours, chords: lesson.chords }), [notes, lesson, barTicks, width, colours]);
  const head = tab.at(tick);
  useFollow(box, head?.top ?? null, head?.bottom ?? null);
  return (
    <div ref={box} className={styles.notation} tabIndex={0} data-testid="lesson-tab">
      <div className={styles.sheet} style={{ width, height: tab.height }}>
        <div dangerouslySetInnerHTML={{ __html: tab.svg }} />
        {head ? <div className={styles.playhead} style={{ left: head.x, top: head.top, height: head.bottom - head.top }} /> : null}
      </div>
    </div>
  );
}

function ChordsView({ lesson, bar, playing }: { lesson: Lesson; bar: number; playing: boolean }) {
  const barTicks = ticksPerBar(lesson.timeSignature);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (playing) ref.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'nearest' });
  }, [bar, playing]);
  if (lesson.chords.length === 0) return <div className={styles.notationEmpty}>{t('lesson.noChords')}</div>;
  return (
    <div ref={ref} className={`${styles.notation} ${styles.chordBars}`} tabIndex={0} data-testid="lesson-chords">
      {Array.from({ length: lesson.bars }, (_, b) => {
        const inBar = lesson.chords.filter((c) => c.tick >= b * barTicks && c.tick < (b + 1) * barTicks);
        return (
          <div key={b} className={styles.chordBar} data-current={b === bar ? '' : undefined}>
            <span className={styles.barNumber}>{b + 1}</span>
            {inBar.map((c) => <span key={c.tick} className={styles.chordSymbol}>{c.symbol}</span>)}
            {inBar.length === 0 ? <span className={styles.chordRepeat}>%</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function GridsView({ lesson, tick }: { lesson: Lesson; tick: number }) {
  const leftHanded = useLessonSetup().leftHanded;
  const order: string[] = [];
  for (const c of lesson.chords) if (!order.includes(c.symbol)) order.push(c.symbol);
  const now = lesson.chords.find((c) => c.tick <= tick && tick < c.tick + c.length)?.symbol;
  if (order.length === 0) return <div className={styles.notationEmpty}>{t('lesson.noChords')}</div>;
  return (
    <div className={`${styles.notation} ${styles.grids}`} tabIndex={0} data-testid="lesson-grids">
      {order.map((s) => <ChordGrid key={s} symbol={s} active={s === now} scale={1.15} leftHanded={leftHanded} />)}
    </div>
  );
}

function EasyView({ lesson, notes, colours, bar }: { lesson: Lesson; notes: readonly TeacherNote[]; colours: ReadonlyMap<string, string>; bar: number }) {
  const barTicks = ticksPerBar(lesson.timeSignature);
  const flats = keyFifths(lesson.key.root, lesson.key.mode) < 0;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'nearest' });
  }, [bar]);
  return (
    <div ref={ref} className={`${styles.notation} ${styles.easy}`} tabIndex={0} data-testid="lesson-easy">
      {Array.from({ length: lesson.bars }, (_, b) => {
        const inBar = notes.filter((n) => n.tick >= b * barTicks && n.tick < (b + 1) * barTicks);
        // Notes struck together share a column.
        const columns: TeacherNote[][] = [];
        for (const n of inBar) {
          const last = columns[columns.length - 1];
          if (last && n.tick - last[0]!.tick <= 90) last.push(n);
          else columns.push([n]);
        }
        return (
          <div key={b} className={styles.easyBar} data-current={b === bar ? '' : undefined}>
            <span className={styles.barNumber}>{b + 1}</span>
            {columns.map((col) => (
              <span key={col[0]!.id} className={styles.easyColumn}>
                {[...col].sort((a, c) => c.pitch - a.pitch).map((n) => (
                  <span key={n.id} className={styles.easyNote} style={{ background: colours.get(n.id) }} data-hand={n.hand}>
                    {noteName(n.pitch, flats)}
                    {n.finger !== undefined ? <sub>{n.finger}</sub> : null}
                  </span>
                ))}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function useLessonSetup() {
  const s = useUiLessons();
  return { leftHanded: s?.leftHanded ?? false, playerView: s?.playerView ?? false, narration: s?.narration ?? false, input: s?.input ?? 'midi' };
}

function useUiLessons() {
  return useUi((s) => s.settings?.lessons);
}

import { CHORD_SHAPES, GUITAR_VIEWS, type Lesson, type NotationView, PIANO_VIEWS, bestStreak } from '@gbr/content';
import { ticksPerBar } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { useEffect, useMemo } from 'react';
import { useLiveNotes } from '../audio/live-notes';
import { useMusicalTyping } from '../audio/musical-typing';
import { toggleRecord } from '../audio/recorder';
import { useTuner } from '../components/Tuner';
import { t } from '../i18n';
import { transportActions, useTransport } from '../state/transport';
import { useUi } from '../state/ui';
import { audio } from '../audio/engine-client';
import { ChordGrid } from './ChordGrid';
import { COLOURS } from './colours';
import { type FretDot, Fretboard } from './Fretboard';
import { Keyboard, type LitKey, keyRange } from './Keyboard';
import { Notation, soundingAt, useLessonSetup } from './Notation';
import { changeInput, closeLesson, cycleBars, enterPlay, openLessonAsProject, selectStep, setChannel, setSpeed, speak, toggleSection } from './project';
import { hardestBars, startScoring, stopScoring } from './scoring';
import { type MixerChannel, useLesson } from './store';
import styles from './Lesson.module.css';

// Dark enough for white labels (4.5:1 or better).
const SECTION_COLOURS = ['#4a48c4', '#17748a', '#9a5c00', '#7d36a6', '#24753a', '#b0203f', '#1d6f99', '#806a00'];

async function setLessonSettings(patch: Partial<NonNullable<ReturnType<typeof useUi.getState>['settings']>['lessons']>): Promise<void> {
  const settings = useUi.getState().settings;
  if (!settings) return;
  useUi.getState().setSettings(await window.gbr.settings.set({ lessons: { ...settings.lessons, ...patch } }));
}

/** The full-window lesson (spec 19): instructor above, instrument and notation below, controls along the bottom. */
export function LessonView() {
  const lesson = useLesson((s) => s.lesson);
  const mode = useLesson((s) => s.mode);
  const panel = useLesson((s) => s.panel);
  const view = useLesson((s) => s.view);
  const showInstrument = useLesson((s) => s.showInstrument);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (useMusicalTyping.getState().open && useMusicalTyping.getState().focused) return;
      if (e.code === 'Space' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        transportActions.playStop();
      } else if (e.key === 'r' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        record();
      } else if (e.key === 'Escape' && useLesson.getState().panel) useLesson.setState({ panel: null });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  if (!lesson) return null;
  return (
    <div className={styles.lesson} data-testid="lesson-view" data-lesson={lesson.id} data-mode={mode}>
      <header className={styles.header}>
        <button className={styles.textButton} onClick={closeLesson} data-testid="lesson-close">
          <Icon name="chevronLeft" size={12} /> {t('lesson.allLessons')}
        </button>
        <span className={styles.lessonTitle}>{lesson.title}</span>
        <button className={styles.textButton} onClick={openLessonAsProject} data-testid="lesson-open-project">{t('lesson.openAsProject')}</button>
      </header>
      <div className={styles.body}>
        <Sidebar lesson={lesson} />
        <div className={styles.main}>
          <Instructor lesson={lesson} />
          <SectionBars lesson={lesson} />
          <div className={styles.bottomHalf} data-qh="lessonNotation">
            <div className={styles.notationBar}>
              <select value={view} onChange={(e) => useLesson.setState({ view: e.target.value as NotationView })} aria-label={t('lesson.notationView')} data-testid="lesson-view-select">
                {(lesson.instrument === 'piano' ? PIANO_VIEWS : GUITAR_VIEWS).map((v) => <option key={v} value={v}>{t(`lesson.views.${v}`)}</option>)}
              </select>
            </div>
            <Notation lesson={lesson} view={view} />
            {showInstrument ? <Instrument lesson={lesson} /> : null}
          </div>
        </div>
      </div>
      <Controls lesson={lesson} />
      {panel === 'mixer' ? <MixerPanel /> : null}
      {panel === 'setup' ? <SetupPanel lesson={lesson} /> : null}
      {panel === 'history' ? <HistoryPanel lesson={lesson} /> : null}
    </div>
  );
}

function Sidebar({ lesson }: { lesson: Lesson }) {
  const mode = useLesson((s) => s.mode);
  const chapter = useLesson((s) => s.chapter);
  const step = useLesson((s) => s.step);
  return (
    <nav className={styles.sidebar} aria-label={t('lesson.chapters')} data-qh="lessonChapters">
      <div className={styles.modeButtons} role="tablist">
        <button role="tab" aria-selected={mode === 'learn'} onClick={() => selectStep(chapter, step)} data-testid="lesson-learn">{t('lesson.learn')}</button>
        <button role="tab" aria-selected={mode === 'play'} onClick={enterPlay} data-testid="lesson-play">{t('lesson.play')}</button>
      </div>
      {lesson.chapters.map((c, ci) => (
        <div key={ci} className={styles.chapter}>
          <div className={styles.chapterTitle}>{c.title}</div>
          {c.steps.map((s, si) => (
            <button key={si} className={styles.stepButton} aria-current={mode === 'learn' && ci === chapter && si === step ? 'step' : undefined} onClick={() => selectStep(ci, si)} data-step={`${ci}:${si}`}>
              {s.title}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

function Instructor({ lesson }: { lesson: Lesson }) {
  const mode = useLesson((s) => s.mode);
  const chapter = useLesson((s) => s.chapter);
  const stepIndex = useLesson((s) => s.step);
  const scoring = useLesson((s) => s.scoring);
  const tick = useTransport((s) => s.tick);
  const setup = useLessonSetup();
  const step = lesson.chapters[chapter]?.steps[stepIndex];
  const flat = lesson.chapters.flatMap((c, ci) => c.steps.map((_, si) => [ci, si] as const));
  const index = flat.findIndex(([c, s]) => c === chapter && s === stepIndex);
  const go = (d: number) => {
    const next = flat[index + d];
    if (next) selectStep(next[0], next[1]);
  };
  const chordNow = lesson.chords.find((c) => c.tick <= tick && tick < c.tick + c.length)?.symbol;

  let picture: React.ReactNode = null;
  if (mode === 'learn' && step?.show?.chord) picture = <ChordGrid symbol={step.show.chord} scale={1.5} leftHanded={setup.leftHanded} />;
  else if (mode === 'learn' && step?.show?.notes) {
    const shown = step.show.notes;
    if (lesson.instrument === 'piano') {
      const [lo, hi] = keyRange(shown.map((n) => n.pitch), 2);
      picture = <Keyboard lo={lo} hi={hi} lit={new Map(shown.map((n) => [n.pitch, { colour: n.hand === 'L' ? '#5e5ce6' : COLOURS.teacher, finger: n.finger }]))} height={90} testId="lesson-demo-keys" />;
    } else {
      picture = <Fretboard dots={shown.filter((n) => n.string !== undefined).map((n) => ({ string: n.string!, fret: n.fret ?? 0, finger: n.finger, colour: COLOURS.teacher }))} frets={Math.max(5, ...shown.map((n) => (n.fret ?? 0) + 1))} leftHanded={setup.leftHanded} playerView={setup.playerView} height={130} testId="lesson-demo-frets" />;
    }
  } else if (lesson.instrument === 'guitar' && chordNow && CHORD_SHAPES[chordNow]) picture = <ChordGrid symbol={chordNow} scale={1.5} active leftHanded={setup.leftHanded} />;

  return (
    <section className={styles.instructor} data-testid="lesson-instructor" data-qh="lessonInstructor">
      <div className={styles.instructorText}>
        {mode === 'learn' && step ? (
          <>
            <div className={styles.stepCounter}>{t('lesson.stepOf', { n: index + 1, total: flat.length })} · {lesson.chapters[chapter]?.title}</div>
            <h2 className={styles.stepTitle} data-testid="lesson-step-title">{step.title}</h2>
            <p className={styles.stepText}>{step.text}</p>
            <div className={styles.stepButtons}>
              <button className={styles.button} disabled={index <= 0} onClick={() => go(-1)}>{t('lesson.previous')}</button>
              <button className={styles.button} onClick={() => speak(`${step.title}. ${step.text}`)} data-testid="lesson-speak">{t('lesson.speak')}</button>
              <button className={`${styles.button} ${styles.primary}`} disabled={index >= flat.length - 1} onClick={() => go(1)} data-testid="lesson-next">{t('lesson.next')}</button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.stepCounter}>{t(`lesson.levels.${lesson.level}`)}</div>
            <h2 className={styles.stepTitle}>{t('lesson.playAlong')}</h2>
            <p className={styles.stepText}>{lesson.summary} {t('lesson.playHint')}</p>
            {lesson.credit ? <p className={styles.credit}>{lesson.credit}</p> : null}
            {scoring ? <ScoreSummary /> : null}
          </>
        )}
      </div>
      <div className={styles.picture}>{picture}</div>
    </section>
  );
}

function ScoreSummary() {
  const scoring = useLesson((s) => s.scoring)!;
  const hard = scoring.done ? hardestBars() : null;
  return (
    <div className={styles.summary} data-testid="lesson-score">
      <span className={styles.percent} data-testid="lesson-percent">{scoring.percent}%</span>
      <span className={styles.counts}>
        <span style={{ color: COLOURS.correct }}>{t('lesson.correct', { n: scoring.counts.correct })}</span>
        <span style={{ color: COLOURS.timing }}>{t('lesson.timing', { n: scoring.counts.timing })}</span>
        <span style={{ color: COLOURS.wrong }}>{t('lesson.wrong', { n: scoring.counts.wrong + scoring.counts.missed })}</span>
      </span>
      {scoring.done ? (
        <>
          <button className={styles.button} onClick={() => useLesson.setState({ panel: 'history' })} data-testid="lesson-history">{t('lesson.history')}</button>
          {hard ? (
            <button
              className={styles.button}
              data-testid="lesson-review"
              onClick={() => {
                setSpeed(Math.max(0.5, useLesson.getState().speed - 0.25));
                useLesson.setState({ mode: 'learn', section: null });
                cycleBars(hard[0], hard[1]);
              }}
            >
              {t('lesson.reviewHardest', { from: hard[0] + 1, to: hard[1] })}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function SectionBars({ lesson }: { lesson: Lesson }) {
  const section = useLesson((s) => s.section);
  const scoring = useLesson((s) => s.scoring);
  const tick = useTransport((s) => s.tick);
  const total = lesson.bars * ticksPerBar(lesson.timeSignature);
  return (
    <div className={styles.sections} data-qh="lessonSections">
      <div className={styles.sectionRow} role="group" aria-label={t('lesson.sections')}>
        {lesson.sections.map((s, i) => (
          <button
            key={i}
            className={styles.section}
            style={{ flexGrow: s.bars, background: SECTION_COLOURS[i % SECTION_COLOURS.length] }}
            aria-pressed={section === i}
            onClick={() => toggleSection(i)}
            title={t('lesson.loopSection')}
            data-section={s.name}
          >
            {s.name}
          </button>
        ))}
        <div className={styles.sectionHead} style={{ left: `${Math.max(0, Math.min(1, tick / total)) * 100}%` }} />
      </div>
      {scoring ? (
        <div className={styles.progress} data-testid="lesson-progress">
          {scoring.bars.map((b, i) => (
            <span key={i} style={{ background: b === null ? 'transparent' : b >= 0.75 ? COLOURS.correct : b >= 0.4 ? COLOURS.timing : COLOURS.wrong }} data-bar-score={b === null ? undefined : b.toFixed(2)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Instrument({ lesson }: { lesson: Lesson }) {
  const notes = useLesson((s) => s.notes);
  const played = useLesson((s) => s.played);
  const held = useLiveNotes((s) => s.held);
  const tick = useTransport((s) => s.tick);
  const setup = useLessonSetup();
  const now = soundingAt(notes, tick);
  const range = useMemo(() => keyRange(notes.map((n) => n.pitch), lesson.instrument === 'piano' ? 3 : 2), [notes, lesson.instrument]);
  if (lesson.instrument === 'piano') {
    const lit = new Map<number, LitKey>();
    for (const n of now) lit.set(n.pitch, { colour: n.hand === 'L' ? '#5e5ce6' : COLOURS.teacher, finger: n.finger });
    for (const p of Object.keys(held).map(Number)) lit.set(p, { colour: COLOURS[played[p] ?? 'correct'], finger: lit.get(p)?.finger });
    for (const [p, r] of Object.entries(played)) lit.set(Number(p), { colour: COLOURS[r], finger: lit.get(Number(p))?.finger });
    return <div className={styles.instrument}><Keyboard lo={range[0]} hi={range[1]} lit={lit} testId="lesson-keyboard" /></div>;
  }
  const dots: FretDot[] = now.filter((n) => n.string !== undefined).map((n) => ({ string: n.string!, fret: n.fret ?? 0, finger: n.finger, colour: COLOURS.teacher }));
  return (
    <div className={styles.instrument}>
      <Fretboard dots={dots} frets={Math.max(12, ...notes.map((n) => (n.fret ?? 0) + 2))} leftHanded={setup.leftHanded} playerView={setup.playerView} testId="lesson-fretboard" />
    </div>
  );
}

function record(): void {
  const { lesson, mode, section } = useLesson.getState();
  if (!lesson) return;
  const tr = useTransport.getState();
  if (tr.recording || tr.playing) {
    audio.stopTransport();
    return;
  }
  // How Did I Play?: Play mode scores the whole song; elsewhere the looped bars.
  if (mode === 'play') {
    if (tr.cycle) tr.toggleCycle();
    transportActions.locate(0);
    startScoring(0, lesson.bars);
  } else {
    const bt = ticksPerBar(lesson.timeSignature);
    const from = tr.cycle ? Math.floor(tr.cycleStart / bt) : 0;
    const to = tr.cycle ? Math.ceil(tr.cycleEnd / bt) : lesson.bars;
    void section;
    startScoring(from, to);
  }
  toggleRecord();
}

function Controls({ lesson }: { lesson: Lesson }) {
  const playing = useTransport((s) => s.playing);
  const recording = useTransport((s) => s.recording);
  const cycle = useTransport((s) => s.cycle);
  const metronome = useTransport((s) => s.metronome);
  const speed = useLesson((s) => s.speed);
  const panel = useLesson((s) => s.panel);
  const typing = useMusicalTyping((s) => s.open);
  const tuner = useTuner((s) => s.open);
  const toggle = (p: 'mixer' | 'setup' | 'history') => useLesson.setState({ panel: panel === p ? null : p });
  return (
    <footer className={styles.controls} data-testid="lesson-controls">
      <button className={styles.iconButton} onClick={() => { stopScoring(false); transportActions.locate(useTransport.getState().cycle ? useTransport.getState().cycleStart : 0); }} aria-label={t('cmd.transport.toStart')} title={t('cmd.transport.toStart')}>
        <Icon name="rewind" size={14} />
      </button>
      <button className={styles.iconButton} onClick={() => transportActions.playStop()} aria-label={playing ? t('lesson.pause') : t('lesson.playButton')} aria-pressed={playing} data-testid="lesson-playpause">
        <Icon name={playing ? 'stop' : 'play'} size={14} />
      </button>
      <button className={`${styles.iconButton} ${styles.record}`} onClick={record} aria-pressed={recording} aria-label={t('lesson.record')} title={t('lesson.recordHint')} data-testid="lesson-record">
        <Icon name="record" size={14} />
      </button>
      <button className={styles.iconButton} aria-pressed={cycle} onClick={() => useTransport.getState().toggleCycle()} aria-label={t('cmd.transport.cycle')} title={t('cmd.transport.cycle')} data-testid="lesson-cycle">
        <Icon name="cycle" size={14} />
      </button>
      <label className={styles.speed}>
        {t('lesson.speed')}
        <input type="range" min={50} max={100} step={5} value={Math.round(speed * 100)} onChange={(e) => setSpeed(Number(e.target.value) / 100)} data-testid="lesson-speed" />
        <span>{Math.round(speed * 100)}%</span>
      </label>
      <button className={styles.textToggle} aria-pressed={metronome} onClick={() => useTransport.getState().toggleMetronome()} data-testid="lesson-metronome">{t('lesson.metronome')}</button>
      {lesson.instrument === 'guitar' ? <button className={styles.textToggle} aria-pressed={tuner} onClick={() => useTuner.setState({ open: !tuner })} data-testid="lesson-tuner">{t('lesson.tuner')}</button> : null}
      <button className={styles.textToggle} aria-pressed={typing} onClick={() => useMusicalTyping.setState({ open: !typing, focused: !typing, view: 'typing' })} data-testid="lesson-typing">{t('lesson.typing')}</button>
      <span className={styles.spacer} />
      <button className={styles.textToggle} aria-pressed={panel === 'mixer'} onClick={() => toggle('mixer')} data-testid="lesson-mixer">{t('lesson.mixer')}</button>
      <button className={styles.textToggle} aria-pressed={panel === 'setup'} onClick={() => toggle('setup')} data-testid="lesson-setup">{t('lesson.setup')}</button>
      <button className={styles.textToggle} aria-pressed={panel === 'history'} onClick={() => toggle('history')} data-testid="lesson-history-button">{t('lesson.history')}</button>
    </footer>
  );
}

function MixerPanel() {
  const mixer = useLesson((s) => s.mixer);
  const channels: MixerChannel[] = ['teacher', 'me', 'band', 'voice'];
  return (
    <div className={styles.popover} role="dialog" aria-label={t('lesson.mixer')} data-testid="lesson-mixer-panel">
      {channels.map((ch) => (
        <div key={ch} className={styles.mixerRow} data-channel={ch}>
          <span className={styles.mixerName}>{t(`lesson.channels.${ch}`)}</span>
          <input type="range" min={0} max={1} step={0.01} value={mixer[ch].volume} onChange={(e) => setChannel(ch, { volume: Number(e.target.value) })} aria-label={`${t(`lesson.channels.${ch}`)} ${t('lesson.volume')}`} />
          <button className={styles.textToggle} aria-pressed={mixer[ch].mute} onClick={() => setChannel(ch, { mute: !mixer[ch].mute })} data-mute={ch}>M</button>
          {ch !== 'voice' ? <button className={styles.textToggle} aria-pressed={mixer[ch].solo} onClick={() => setChannel(ch, { solo: !mixer[ch].solo })} data-solo={ch}>S</button> : <span className={styles.soloGap} />}
        </div>
      ))}
    </div>
  );
}

function SetupPanel({ lesson }: { lesson: Lesson }) {
  const setup = useLessonSetup();
  const showInstrument = useLesson((s) => s.showInstrument);
  const view = useLesson((s) => s.view);
  const devices = useUi((s) => s.settings?.audio.inputDeviceId);
  void devices;
  return (
    <div className={styles.popover} role="dialog" aria-label={t('lesson.setup')} data-testid="lesson-setup-panel">
      {lesson.instrument === 'guitar' ? (
        <label className={styles.setupRow}>
          {t('lesson.input')}
          <select
            value={setup.input}
            onChange={(e) => {
              const input = e.target.value as 'midi' | 'audio';
              void setLessonSettings({ input }).then(() => changeInput(input));
            }}
            data-testid="lesson-input"
          >
            <option value="midi">{t('lesson.inputMidi')}</option>
            <option value="audio">{t('lesson.inputAudio')}</option>
          </select>
        </label>
      ) : (
        <div className={styles.setupRow}>{t('lesson.inputMidi')}</div>
      )}
      <label className={styles.setupRow}>
        {t('lesson.notationView')}
        <select value={view} onChange={(e) => useLesson.setState({ view: e.target.value as NotationView })}>
          {(lesson.instrument === 'piano' ? PIANO_VIEWS : GUITAR_VIEWS).map((v) => <option key={v} value={v}>{t(`lesson.views.${v}`)}</option>)}
        </select>
      </label>
      <label className={styles.setupCheck}><input type="checkbox" checked={showInstrument} onChange={(e) => useLesson.setState({ showInstrument: e.target.checked })} />{t('lesson.showInstrument')}</label>
      {lesson.instrument === 'guitar' ? (
        <>
          <label className={styles.setupCheck}><input type="checkbox" checked={setup.leftHanded} onChange={(e) => void setLessonSettings({ leftHanded: e.target.checked })} data-testid="lesson-left-handed" />{t('lesson.leftHanded')}</label>
          <label className={styles.setupCheck}><input type="checkbox" checked={setup.playerView} onChange={(e) => void setLessonSettings({ playerView: e.target.checked })} data-testid="lesson-player-view" />{t('lesson.playerView')}</label>
        </>
      ) : null}
      <label className={styles.setupCheck}><input type="checkbox" checked={setup.narration} onChange={(e) => void setLessonSettings({ narration: e.target.checked })} />{t('lesson.narration')}</label>
    </div>
  );
}

function HistoryPanel({ lesson }: { lesson: Lesson }) {
  const history = useUi((s) => s.settings?.lessons.history[lesson.id]) ?? [];
  const W = 360;
  const H = 140;
  const best = history.reduce((m, h) => Math.max(m, h.percent), 0);
  const points = history.map((h, i) => [history.length === 1 ? W / 2 : 20 + (i * (W - 40)) / (history.length - 1), H - 16 - (h.percent / 100) * (H - 32)] as const);
  return (
    <div className={styles.popover} role="dialog" aria-label={t('lesson.history')} data-testid="lesson-history-panel">
      {history.length === 0 ? (
        <p className={styles.stepText}>{t('lesson.noHistory')}</p>
      ) : (
        <>
          <svg width={W} height={H} role="img" aria-label={t('lesson.history')}>
            {[0, 50, 100].map((p) => <line key={p} x1={20} x2={W - 20} y1={H - 16 - (p / 100) * (H - 32)} y2={H - 16 - (p / 100) * (H - 32)} stroke="currentColor" strokeOpacity={0.15} />)}
            <polyline points={points.map((p) => p.join(',')).join(' ')} fill="none" stroke={COLOURS.teacher} strokeWidth={2} />
            {points.map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r={4} fill={history[i]!.percent >= 80 ? COLOURS.correct : COLOURS.teacher} data-history-point={history[i]!.percent}>
                <title>{`${new Date(history[i]!.date).toLocaleString()}: ${history[i]!.percent}% at ${Math.round(history[i]!.speed * 100)}% speed`}</title>
              </circle>
            ))}
          </svg>
          <div className={styles.historyStats}>
            <span>{t('lesson.attempts', { n: history.length })}</span>
            <span>{t('lesson.best', { n: best })}</span>
            <span>{t('lesson.streak', { n: bestStreak(history) })}</span>
          </div>
        </>
      )}
    </div>
  );
}

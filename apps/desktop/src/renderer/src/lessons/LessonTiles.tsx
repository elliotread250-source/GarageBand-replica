import { GUITAR_LESSONS, type Lesson, PIANO_LESSONS, lessonFromSong } from '@gbr/content';
import { type MySong } from '@gbr/shared';
import { Icon } from '@gbr/ui-kit';
import { useState } from 'react';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import { openLesson } from './project';
import { mySongFromMidi, mySongFromProject, projectMidiTracks } from './my-songs';
import styles from '../components/Dialogs.module.css';
import { useChooser } from '../components/ProjectChooser';

type Tab = 'guitar' | 'piano' | 'mine';

/** Project Chooser > Learn to Play: lesson tiles in Guitar Lessons, Piano Lessons and My Songs. */
export function LessonTiles() {
  const tab = useChooser((s) => s.lessonTab);
  const setTab = (id: Tab) => useChooser.setState({ lessonTab: id });
  const settings = useUi((s) => s.settings);
  const hasProject = useUi((s) => s.hasProject);
  const history = settings?.lessons.history ?? {};
  const mine = (settings?.lessons.mySongs ?? []).map((s) => lessonFromSong(s));
  const list: Lesson[] = tab === 'guitar' ? GUITAR_LESSONS : tab === 'piano' ? PIANO_LESSONS : mine;
  const [instrument, setInstrument] = useState<'piano' | 'guitar'>('piano');
  const tracks = hasProject ? projectMidiTracks() : [];

  const save = async (song: MySong | null) => {
    if (!song || !settings) return;
    const mySongs = [...settings.lessons.mySongs, song].slice(-30);
    useUi.getState().setSettings(await window.gbr.settings.set({ lessons: { ...settings.lessons, mySongs } }));
  };
  const remove = async (id: string) => {
    if (!settings) return;
    useUi.getState().setSettings(await window.gbr.settings.set({ lessons: { ...settings.lessons, mySongs: settings.lessons.mySongs.filter((s) => s.id !== id) } }));
  };

  return (
    <div className={styles.lessonPane} data-testid="lesson-tiles">
      <div className={styles.segment} role="tablist">
        {(['guitar', 'piano', 'mine'] as const).map((id) => (
          <button key={id} role="tab" aria-pressed={tab === id} aria-selected={tab === id} onClick={() => setTab(id)} data-lesson-tab={id}>
            {t(`lesson.tabs.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'mine' ? (
        <div className={styles.mySongsBar}>
          <select value={instrument} onChange={(e) => setInstrument(e.target.value as 'piano' | 'guitar')} aria-label={t('lesson.instrument')} data-testid="my-song-instrument">
            <option value="piano">{t('lesson.piano')}</option>
            <option value="guitar">{t('lesson.guitar')}</option>
          </select>
          <button className={styles.button} onClick={() => void mySongFromMidi(instrument).then(save)} data-testid="my-song-midi">{t('lesson.fromMidi')}</button>
          {tracks.length > 0 ? (
            <select value="" onChange={(e) => e.target.value && void save(mySongFromProject(e.target.value, instrument))} aria-label={t('lesson.fromTrack')} data-testid="my-song-track">
              <option value="">{t('lesson.fromTrack')}</option>
              {tracks.map((tr) => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
            </select>
          ) : null}
        </div>
      ) : null}
      {list.length === 0 ? (
        <div className={styles.listEmpty}>{t('lesson.noMySongs')}</div>
      ) : (
        <div className={styles.lessonGrid} role="listbox" aria-label={t(`lesson.tabs.${tab}`)}>
          {list.map((l) => {
            const scores = history[l.id] ?? [];
            const best = scores.reduce((m, h) => Math.max(m, h.percent), 0);
            return (
              <button
                key={l.id}
                role="option"
                className={styles.lessonTile}
                data-lesson={l.id}
                onDoubleClick={() => void openLesson(l)}
                onKeyDown={(e) => e.key === 'Enter' && void openLesson(l)}
                onContextMenu={(e) => {
                  if (!l.mine) return;
                  e.preventDefault();
                  void remove(l.id);
                }}
                title={l.summary}
              >
                <span className={styles.lessonArt} data-instrument={l.instrument}>
                  <Icon name={l.instrument === 'piano' ? 'keys' : 'guitar'} size={26} />
                </span>
                <span className={styles.tileName}>{l.title}</span>
                <span className={styles.tileDesc}>{t(`lesson.levels.${l.level}`)}{scores.length ? ` · ${t('lesson.best', { n: best })}` : ''}</span>
                <span className={styles.lessonOpen} onClick={(e) => { e.stopPropagation(); void openLesson(l); }} role="presentation" data-open={l.id}>{t('lesson.open')}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

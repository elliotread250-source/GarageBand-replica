import { type MidiRegion, findRegion } from '@gbr/model';
import { Icon } from '@gbr/ui-kit';
import { isTextTarget } from '../commands/shortcuts';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useSelection } from '../state/selection';
import styles from './Editor.module.css';
import { PianoRoll } from './PianoRoll';
import { AudioEditor } from './AudioEditor';
import { useVariants } from '../audio/variants';
import { usePianoRoll } from './piano-roll-state';
import { RegionInspector } from './RegionInspector';
import { DrummerEditor } from '../drummer/DrummerEditor';
import { ScoreView } from '../score/ScoreView';

/** The bottom-pane editor. Which editor shows depends on the selected region or track. */
export function EditorPane() {
  const doc = useProject((s) => s.doc);
  const selection = useSelection((s) => s.regions);
  const midiOut = usePianoRoll((s) => s.midiOut);
  const showLane = usePianoRoll((s) => s.showLane);
  const tab = usePianoRoll((s) => s.tab);
  const processing = useVariants((s) => s.pending);

  // The selected MIDI region, else the first MIDI region on the selected track.
  let target: { region: MidiRegion; trackId: string } | null = null;
  for (const id of selection) {
    const ref = findRegion(doc, id);
    if (ref?.region.kind === 'midi') {
      target = { region: ref.region, trackId: ref.track.id };
      break;
    }
  }
  if (!target) {
    const track = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
    const first = track?.regions.find((r): r is MidiRegion => r.kind === 'midi');
    if (track && first) target = { region: first, trackId: track.id };
  }
  const track = target ? doc.tracks.find((tr) => tr.id === target.trackId) : null;
  const otherKind = selection.map((id) => findRegion(doc, id)?.region.kind).find((k) => k && k !== 'midi');

  // Drummer: the selected drummer region, else the first on the selected drummer track.
  const selectedTrack = doc.tracks.find((tr) => tr.id === doc.ui.selectedTrackId);
  const midiSelected = selection.some((id) => findRegion(doc, id)?.region.kind === 'midi');
  const selectedDrummer = midiSelected ? undefined : selection.map((id) => findRegion(doc, id)).find((ref) => ref?.region.kind === 'drummer');
  let drummerRegion: { track: { name: string }; region: { id: string } } | undefined = selectedDrummer ?? undefined;
  if (!drummerRegion && !midiSelected && !target && selectedTrack?.type === 'drummer') {
    const first = selectedTrack.regions.find((r) => r.kind === 'drummer');
    if (first) drummerRegion = { track: selectedTrack, region: first };
  }
  if (drummerRegion || (!target && !midiSelected && selectedTrack?.type === 'drummer' && otherKind !== 'audio')) {
    return (
      <div className={styles.pane} data-testid="pane-editor">
        <div className={styles.bar}>
          <span className={styles.title}>{drummerRegion ? `${t('drummer.editor')}: ${drummerRegion.track.name}` : t('drummer.editor')}</span>
          <span className={styles.spacer} />
        </div>
        {drummerRegion ? <DrummerEditor regionId={drummerRegion.region.id} /> : <div className={styles.empty}>{t('drummer.empty')}</div>}
      </div>
    );
  }

  // Audio: the selected audio region, else the first on the selected audio track.
  let audioTarget: { id: string; name: string; trackName: string } | null = null;
  for (const id of selection) {
    const ref = findRegion(doc, id);
    if (ref?.region.kind === 'audio') {
      audioTarget = { id, name: ref.region.name, trackName: ref.track.name };
      break;
    }
  }
  if (!audioTarget && !target && selectedTrack?.type === 'audio') {
    const first = selectedTrack.regions.find((r) => r.kind === 'audio');
    if (first) audioTarget = { id: first.id, name: first.name, trackName: selectedTrack.name };
  }
  if (audioTarget || (!target && selectedTrack?.type === 'audio' && otherKind !== 'drummer')) {
    return (
      <div className={styles.pane} data-testid="pane-editor">
        <div className={styles.bar}>
          <span className={styles.title}>{audioTarget ? `${audioTarget.trackName}: ${audioTarget.name || t('editor.untitledRegion')}` : t('audioEditor.title')}</span>
          <span className={styles.spacer} />
          {processing > 0 ? <span className={styles.title} data-testid="audio-processing">{t('audioEditor.processing')}</span> : null}
        </div>
        {audioTarget ? <AudioEditor regionId={audioTarget.id} /> : <div className={styles.empty}>{t('audioEditor.empty')}</div>}
      </div>
    );
  }

  return (
    <div
      className={styles.pane}
      data-testid="pane-editor"
      onKeyDown={(e) => {
        if (!isTextTarget(e.target)) usePianoRoll.getState().keyHandler?.(e);
      }}
    >
      <div className={styles.bar}>
        <span className={styles.title}>{target ? `${track?.name ?? ''}: ${target.region.name || t('editor.untitledRegion')}` : t('cmd.view.editor')}</span>
        {target ? (
          <div className={styles.tabs} role="group">
            <button aria-pressed={tab === 'pianoRoll'} onClick={() => usePianoRoll.setState({ tab: 'pianoRoll' })}>{t('cmd.editor.pianoRoll')}</button>
            <button aria-pressed={tab === 'score'} onClick={() => usePianoRoll.setState({ tab: 'score' })} data-testid="tab-score">{t('cmd.editor.score')}</button>
          </div>
        ) : null}
        <span className={styles.spacer} />
        {target ? (
          <>
            <button className={styles.toolButton} aria-pressed={showLane} onClick={() => usePianoRoll.setState({ showLane: !showLane })} title={t('editor.showLane')} data-testid="toggle-lane">
              <Icon name="automation" size={14} />
            </button>
            <button className={styles.toolButton} aria-pressed={midiOut} onClick={() => usePianoRoll.setState({ midiOut: !midiOut })} title={t('editor.midiOut')}>
              {t('editor.midiOutShort')}
            </button>
          </>
        ) : null}
      </div>
      {target ? (
        <div className={styles.body}>
          <RegionInspector region={target.region} />
          {tab === 'score' ? <ScoreView region={target.region} trackId={target.trackId} /> : <PianoRoll region={target.region} trackId={target.trackId} />}
        </div>
      ) : (
        <div className={styles.empty}>{otherKind ? t('editor.laterKind') : t('panes.editorEmpty')}</div>
      )}
    </div>
  );
}

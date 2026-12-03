import { touchWrite } from '../commands/install-automation';
import { AutomationRow } from '../automation/AutomationRow';
import { dbToFader, faderToDb } from '../automation/params';
import { useView } from '../state/view';
import { type Track, setTrack } from '@gbr/model';
import { Icon, type IconName, Knob } from '@gbr/ui-kit';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { slotOf } from '../audio/engine-sync';
import { LevelMeter } from '../components/LevelMeter';
import { showContextMenu } from '../components/Menu';
import { trackContextMenu } from '../commands/install-edit';
import { t } from '../i18n';
import { edit, endGesture, useProject, view } from '../state/project';
import styles from './Tracks.module.css';
import { TRACK_ICON_CHOICES, paletteCss } from './palette';
import { setLocked } from '../audio/freeze';

/** Fader position (0..1) <-> dB. 0.8 is 0 dB, the top is +6 dB, the bottom is silence. */
export { faderToDb, dbToFader };

const TYPE_COLORS: Record<Track['type'], string> = { instrument: 'var(--region-midi)', audio: 'var(--region-audio)', drummer: 'var(--region-drummer)' };
const TYPE_ICONS: Record<Track['type'], IconName> = { instrument: 'keys', audio: 'mic', drummer: 'drum' };

interface TrackHeaderProps {
  track: Track;
  index: number;
  top: number;
  height: number;
  selected: boolean;
  anySolo: boolean;
  onReorderStart: (e: React.PointerEvent, index: number) => void;
  dragging: boolean;
}

export function TrackHeader({ track, index, top, height, selected, anySolo, onReorderStart, dragging }: TrackHeaderProps) {
  const header = useProject((s) => s.doc.ui.header);
  const automationShown = useView((s) => s.automation);
  const [renaming, setRenaming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const size = height <= 44 ? 'small' : 'normal';
  const soloedOut = anySolo && !track.solo;
  useEffect(() => {
    if (renaming) input.current?.select();
  }, [renaming]);

  const select = () => {
    if (!selected) view((d) => {
      d.ui.selectedTrackId = track.id;
    });
  };
  const set = (label: string, fields: Parameters<typeof setTrack>[2], coalesce?: string) => edit(label, (d) => setTrack(d, track.id, fields), { coalesce });
  const finishRename = (value: string | null) => {
    setRenaming(false);
    if (value !== null && value.trim() && value.trim() !== track.name) set(t('undo.renameTrack'), { name: value });
  };
  const slot = slotOf(track.id);

  return (
    <div
      className={`${styles.header} ${size === 'small' ? styles.small : ''}`}
      style={{ top, height }}
      aria-selected={selected}
      role="row"
      aria-label={track.name}
      data-track={track.name}
      data-track-id={track.id}
      data-dragging={dragging}
      data-qh="trackHeader"
      onPointerDown={(e) => {
        select();
        if ((e.target as HTMLElement).closest('button, input, [role="slider"]')) return;
        onReorderStart(e, index);
      }}
      onContextMenu={(e) => {
        select();
        showContextMenu(e, trackContextMenu());
      }}
    >
      {header.groove ? <GrooveCell track={track} /> : null}
      <div className={styles.typeStripe} style={{ background: track.color !== null ? paletteCss(track.color) : TYPE_COLORS[track.type] }} />
      <div className={styles.icon} style={{ background: `color-mix(in srgb, ${track.color !== null ? paletteCss(track.color) : TYPE_COLORS[track.type]} 35%, #2a2a2c)` }} data-icon={iconOf(track)} data-frozen={track.locked && track.freeze ? '' : undefined}>
        <Icon name={iconOf(track)} size={size === 'small' ? 16 : 22} />
      </div>
      <div className={styles.main} role="gridcell">
        <div className={styles.topRow}>
          {renaming ? (
            <input
              ref={input}
              className={styles.nameInput}
              defaultValue={track.name}
              aria-label={t('cmd.track.rename')}
              onBlur={(e) => finishRename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') finishRename(e.currentTarget.value);
                else if (e.key === 'Escape') finishRename(null);
                e.stopPropagation();
              }}
            />
          ) : (
            <span className={styles.name} onDoubleClick={() => setRenaming(true)} data-testid="track-name">{track.name}</span>
          )}
          <HeaderButton label={t('track.mute')} pressed={track.mute} lit="var(--mute)" blink={soloedOut && !track.mute} onClick={() => set(t('undo.mute'), { mute: !track.mute })} icon="speaker" testId="mute" />
          <HeaderButton label={t('track.solo')} pressed={track.solo} lit="var(--solo)" litFg="#1c1c1e" onClick={() => set(t('undo.solo'), { solo: !track.solo })} icon="headphones" testId="solo" />
          {header.recordEnable ? <HeaderButton label={t('track.recordEnable')} pressed={track.armed} lit="var(--record-soft)" litFg="var(--record-text)" onClick={() => set(t('undo.recordEnable'), { armed: !track.armed })} icon="record" testId="arm" /> : null}
          {header.monitoring && track.type === 'audio' ? <HeaderButton label={t('track.monitoring')} pressed={track.monitor} lit="var(--monitor)" onClick={() => set(t('undo.monitoring'), { monitor: !track.monitor })} icon="monitor" testId="monitor" /> : null}
          {header.lock ? <HeaderButton label={t('track.lock')} pressed={track.locked} lit="#8e8e93" onClick={() => setLocked(track.id, !track.locked)} icon="lock" testId="lock" /> : null}
        </div>
        {automationShown ? <AutomationRow track={track} /> : null}
        <div className={styles.mixRow} hidden={automationShown}>
          <div className={styles.fader} title={`${t('track.volume')}: ${track.volumeDb <= -95.9 ? '−∞' : track.volumeDb.toFixed(1)} dB`}>
            <div className={styles.faderTrack}>{slot !== undefined ? <LevelMeter slot={slot} /> : null}</div>
            <div className={styles.faderHandle} style={{ left: `${dbToFader(track.volumeDb) * 100}%` }} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={dbToFader(track.volumeDb)}
              aria-label={`${track.name} ${t('track.volume')}`}
              aria-valuetext={`${track.volumeDb <= -95.9 ? '−∞' : track.volumeDb.toFixed(1)} dB`}
              data-testid="volume"
              onChange={(e) => {
                const db = Math.round(faderToDb(Number(e.target.value)) * 10) / 10;
                set(t('undo.volume'), { volumeDb: db }, `vol:${track.id}`);
                touchWrite(track.id, 'volume', db);
              }}
              onKeyDown={(e) => {
                // Keyboard steps in decibels: the 0.001 slider step is far finer than an ear can tell.
                const now = track.volumeDb <= -95.9 ? -60 : track.volumeDb;
                const steps: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 6, PageDown: -6 };
                let db: number | null = null;
                if (e.key in steps) db = Math.max(-96, Math.min(6, Math.round((now + steps[e.key]! * (e.shiftKey ? 0.1 : 1)) * 10) / 10));
                else if (e.key === 'Home') db = -96;
                else if (e.key === 'End') db = 6;
                if (db === null) return;
                e.preventDefault();
                set(t('undo.volume'), { volumeDb: db }, `vol:${track.id}`);
                touchWrite(track.id, 'volume', db);
              }}
              onPointerUp={endGesture}
              onKeyUp={endGesture}
              onDoubleClick={() => set(t('undo.volume'), { volumeDb: 0 })}
              onClick={(e) => e.ctrlKey && set(t('undo.volume'), { volumeDb: 0 })}
            />
          </div>
          <Knob
            value={track.pan}
            min={-64}
            max={63}
            step={1}
            defaultValue={0}
            bipolar
            label={`${track.name} ${t('track.pan')}`}
            format={(v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`)}
            onChange={(v) => {
              set(t('undo.pan'), { pan: v }, `pan:${track.id}`);
              touchWrite(track.id, 'pan', v);
            }}
            onCommit={endGesture}
            testId="pan"
            size={20}
          />
        </div>
      </div>
    </div>
  );
}

const iconOf = (track: Track): IconName => ((TRACK_ICON_CHOICES as readonly string[]).includes(track.icon) ? (track.icon as IconName) : TYPE_ICONS[track.type]);

/** Groove Track column (spec 6.3): a star makes this the groove track; other tracks can follow it. */
function GrooveCell({ track }: { track: Track }) {
  const master = useProject((s) => s.doc.tracks.find((tr) => tr.grooveMaster));
  const canFollow = track.type !== 'audio';
  return (
    <div className={styles.groove}>
      {track.type === 'audio' ? null : <button
        className={styles.grooveStar}
        aria-pressed={Boolean(track.grooveMaster)}
        aria-label={t('track.grooveMaster')}
        title={t('track.grooveMaster')}
        data-testid="groove-star"
        onClick={(e) => {
          e.stopPropagation();
          edit(t('undo.groove'), (d) => {
            const on = !track.grooveMaster;
            for (const tr of d.tracks) tr.grooveMaster = on && tr.id === track.id ? true : undefined;
            const me = d.tracks.find((tr) => tr.id === track.id);
            if (me && on) me.grooveFollow = undefined;
          });
        }}
      >
        <Icon name="star" size={11} />
      </button>}
      {master && !track.grooveMaster && canFollow ? (
        <input
          type="checkbox"
          checked={Boolean(track.grooveFollow)}
          aria-label={t('track.grooveFollow')}
          title={t('track.grooveFollow')}
          data-testid="groove-follow"
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            const on = e.target.checked;
            edit(t('undo.groove'), (d) => {
              const me = d.tracks.find((tr) => tr.id === track.id);
              if (me) me.grooveFollow = on ? true : undefined;
            });
          }}
        />
      ) : null}
    </div>
  );
}

function HeaderButton({ label, pressed, lit, litFg, onClick, icon, blink, testId }: { label: string; pressed: boolean; lit: string; litFg?: string; onClick: () => void; icon: IconName; blink?: boolean; testId: string }) {
  return (
    <button
      type="button"
      className={`${styles.hbtn} ${blink ? styles.blink : ''}`}
      style={{ '--lit': lit, '--lit-fg': litFg, ...(blink ? { background: 'var(--mute)' } : {}) } as CSSProperties}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={onClick}
    >
      <Icon name={icon} size={12} />
    </button>
  );
}

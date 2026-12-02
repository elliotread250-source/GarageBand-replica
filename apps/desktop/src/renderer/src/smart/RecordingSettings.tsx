import { type Track, inputChannels, recordingSettings } from '@gbr/model';
import { useAudioInput } from '../audio/inputs';
import { t } from '../i18n';
import { edit } from '../state/project';
import styles from './Smart.module.css';

type Settings = NonNullable<Track['recording']>;

function setRecording(trackId: string, change: Partial<Settings>, label: string, coalesce?: string): void {
  edit(label, (d) => {
    const tr = d.tracks.find((x) => x.id === trackId);
    if (tr) tr.recording = { ...recordingSettings(tr), ...change };
  }, coalesce ? { coalesce } : undefined);
}

function setTrackField(trackId: string, change: Partial<Pick<Track, 'input' | 'monitor'>>, label: string): void {
  edit(label, (d) => {
    const tr = d.tracks.find((x) => x.id === trackId);
    if (tr) Object.assign(tr, change);
  });
}

/** Smart Controls > Recording Settings for an audio track (spec 5.3). */
export function RecordingSettings({ track }: { track: Track }) {
  const device = useAudioInput();
  const rec = recordingSettings(track);
  const [first, second] = inputChannels(track.input);
  const stereo = second >= 0;
  const count = Math.max(2, device.channels);
  const options = stereo
    ? Array.from({ length: Math.floor(count / 2) }, (_, i) => ({ value: `${i * 2 + 1}+${i * 2 + 2}`, label: t('input.pair', { a: i * 2 + 1, b: i * 2 + 2 }) }))
    : Array.from({ length: count }, (_, i) => ({ value: String(i + 1), label: t('input.channel', { n: i + 1 }) }));
  const level = rec.levelDb <= -96 ? '-∞' : `${rec.levelDb > 0 ? '+' : ''}${rec.levelDb.toFixed(1)}`;
  return (
    <div className={styles.section} data-testid="recording-settings">
      <span className={styles.sectionTitle}>{t('input.title')}</span>
      {device.state === 'denied' ? <div className={styles.note}>{t('input.blocked')}</div> : null}
      {device.state === 'unavailable' ? <div className={styles.note}>{t('input.none')}</div> : null}
      <div className={styles.sliderRow}>
        <select
          aria-label={t('input.input')}
          value={stereo ? `${first + 1}+${second + 1}` : String(first + 1)}
          onChange={(e) => setTrackField(track.id, { input: e.target.value }, t('input.input'))}
          data-testid="input-select"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <button
          className={styles.btn}
          aria-pressed={stereo}
          title={stereo ? t('input.stereo') : t('input.mono')}
          onClick={() => setTrackField(track.id, { input: stereo ? String(first + 1) : `${Math.floor(first / 2) * 2 + 1}+${Math.floor(first / 2) * 2 + 2}` }, t('input.input'))}
          data-testid="input-stereo"
        >
          {stereo ? t('input.stereo') : t('input.mono')}
        </button>
      </div>
      <label className={styles.sliderRow}>
        {t('input.level')}
        <input
          type="range"
          min={-60}
          max={12}
          step={0.5}
          value={Math.max(-60, rec.levelDb)}
          onChange={(e) => {
            const v = Number(e.target.value);
            setRecording(track.id, { levelDb: v <= -60 ? -96 : v }, t('input.level'), `rl:${track.id}`);
          }}
          data-testid="input-level"
        />
        <span className={styles.value}>{level} dB</span>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={rec.alc} onChange={(e) => setRecording(track.id, { alc: e.target.checked }, t('input.alc'))} data-testid="input-alc" />
        {t('input.alc')}
      </label>
      <div className={styles.sliderRow}>
        <button className={styles.btn} aria-pressed={track.monitor} onClick={() => setTrackField(track.id, { monitor: !track.monitor }, t('input.monitoring'))} data-testid="input-monitor">
          {t('input.monitoring')}
        </button>
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={rec.feedbackProtection} onChange={(e) => setRecording(track.id, { feedbackProtection: e.target.checked }, t('input.feedbackProtection'))} data-testid="input-feedback" />
        {t('input.feedbackProtection')}
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={rec.gate} onChange={(e) => setRecording(track.id, { gate: e.target.checked }, t('input.gate'))} data-testid="input-gate" />
        {t('input.gate')}
      </label>
      <label className={styles.sliderRow}>
        <input
          type="range"
          min={-100}
          max={0}
          step={1}
          value={rec.gateDb}
          disabled={!rec.gate}
          aria-label={t('input.gateThreshold')}
          onChange={(e) => setRecording(track.id, { gateDb: Number(e.target.value) }, t('input.gateThreshold'), `gt:${track.id}`)}
          data-testid="input-gate-threshold"
        />
        <span className={styles.value}>{rec.gateDb} dB</span>
      </label>
    </div>
  );
}

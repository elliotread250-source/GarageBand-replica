import type { Track } from '@gbr/model';
import { Icon } from '@gbr/ui-kit';
import { t } from '../i18n';
import { edit } from '../state/project';
import { automationChoices, shownParam, useAutomation } from './params';
import styles from './Automation.module.css';

/** In automation view the track header picks the parameter its lane shows, and switches the track's automation on or off. */
export function AutomationRow({ track }: { track: Track }) {
  useAutomation((s) => s.params[track.id]);
  const param = shownParam(track.id);
  const choices = automationChoices(track);
  const groups = [...new Set(choices.map((c) => c.group))];
  const hasPoints = new Set(track.automation.filter((l) => l.points.length > 0).map((l) => l.param));
  return (
    <div className={styles.row} onPointerDown={(e) => e.stopPropagation()}>
      <button
        className={styles.power}
        aria-pressed={track.automationOn}
        aria-label={t('automation.on')}
        title={t('automation.on')}
        onClick={() => edit(t('undo.automationOn'), (d) => {
          const tr = d.tracks.find((x) => x.id === track.id);
          if (tr) tr.automationOn = !tr.automationOn;
        })}
        data-testid="automation-on"
      >
        <Icon name="power" size={10} />
      </button>
      <select
        className={styles.select}
        value={param}
        aria-label={`${track.name} ${t('automation.parameter')}`}
        onChange={(e) => useAutomation.setState((s) => ({ params: { ...s.params, [track.id]: e.target.value }, selection: null }))}
        data-testid="automation-param"
      >
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {choices.filter((c) => c.group === g).map((c) => (
              <option key={c.id} value={c.id}>{hasPoints.has(c.id) ? `● ${c.label}` : c.label}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

import { CURATED, DRUMMERS, DRUMMER_GENRES } from '@gbr/content';
import { t } from '../i18n';
import { loadPatch } from '../state/patches';
import { setTrackDrummer } from './actions';
import styles from './Drummer.module.css';

/** Kits a drummer can play: the acoustic kits, drum machines and percussion kits of the Library. */
const KITS = CURATED.filter((p) => p.instrument && (p.instrument.typeId === 'drumkit' || p.instrument.typeId === 'drum-machine'));

/** Library for a drummer track: drummers by genre (choosing one changes the player, the kit and the name), and the kit. */
export function DrummerLibrary({ trackId, drummerId, kitId }: { trackId: string; drummerId: string; kitId: string }) {
  return (
    <div className={styles.library} data-testid="drummer-library">
      <label className={styles.follow}>
        <span className={styles.genreTitle}>{t('drummer.kitLabel')}</span>
        <select
          value={kitId}
          onChange={(e) => {
            const def = KITS.find((k) => k.id === e.target.value);
            if (def) loadPatch(trackId, def);
          }}
          aria-label={t('drummer.kitLabel')}
          data-testid="drummer-kit"
        >
          {KITS.some((k) => k.id === kitId) ? null : <option value={kitId}>{kitId}</option>}
          {KITS.map((k) => <option key={k.id} value={k.id}>{`${k.path[0]}: ${k.name}`}</option>)}
        </select>
      </label>
      {DRUMMER_GENRES.map((genre) => (
        <div key={genre}>
          <div className={styles.genreTitle}>{genre}</div>
          <div className={styles.drummers} role="listbox" aria-label={genre}>
            {DRUMMERS.filter((d) => d.genre === genre).map((d) => (
              <button key={d.id} role="option" aria-selected={d.id === drummerId} className={styles.drummerTile} data-drummer={d.id} title={d.description} onClick={() => setTrackDrummer(trackId, d.id)}>
                <span>{d.name}</span>
                <small>{d.description}</small>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

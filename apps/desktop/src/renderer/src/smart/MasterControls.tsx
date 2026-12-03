import { MASTER_PATCHES } from '@gbr/content';
import { effectPresets } from '@gbr/engine';
import { Icon } from '@gbr/ui-kit';
import { showContextMenu } from '../components/Menu';
import { t } from '../i18n';
import { MASTER_ID, loadMasterPatch } from '../state/patches';
import { edit, endGesture, useProject } from '../state/project';
import { MAX_EFFECT_SLOTS, addEffect, moveEffect, pluginMenu, pluginName, removeEffect, setMasterSendPreset, toggleBypass, usePluginEditor } from './plugins';
import { Face } from './SmartControls';
import styles from './Smart.module.css';

/** Smart Controls > Master: master patch, its knobs, master plug-ins, volume and pan, and the shared Echo and Reverb. */
export function MasterControls() {
  const master = useProject((s) => s.doc.master);
  const patch = master.patch;
  return (
    <div className={styles.body} data-testid="master-controls">
      <aside className={styles.inspector} aria-label={t('smart.inspector')}>
        <div className={styles.section}>
          <span className={styles.sectionTitle}>{t('smart.masterPatch')}</span>
          <select
            value={patch.patchId || MASTER_PATCHES[0]!.id}
            onChange={(e) => {
              const def = MASTER_PATCHES.find((p) => p.id === e.target.value);
              if (def) loadMasterPatch(def);
            }}
            aria-label={t('smart.masterPatch')}
            data-testid="master-patch"
          >
            {MASTER_PATCHES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className={styles.section}>
          <span className={styles.sectionTitle}>{t('smart.plugins')}</span>
          {patch.effects.map((fx, i) => (
            <div key={i} className={styles.slot} data-slot={i}>
              <button className={styles.power} aria-pressed={!fx.bypass} aria-label={pluginName(fx.typeId, 'effect')} onClick={() => toggleBypass(MASTER_ID, i)}>
                <Icon name="power" size={11} />
              </button>
              <button className={styles.slotName} onClick={() => usePluginEditor.setState({ trackId: MASTER_ID, target: i })} data-testid={`master-slot-${i}`}>
                {pluginName(fx.typeId, 'effect')}
              </button>
              <button className={styles.tiny} aria-label={t('smart.moveUp')} disabled={i === 0} onClick={() => moveEffect(MASTER_ID, i, -1)}>
                <Icon name="chevronDown" size={10} className="flipped" />
              </button>
              <button className={styles.tiny} aria-label={t('smart.moveDown')} disabled={i === patch.effects.length - 1} onClick={() => moveEffect(MASTER_ID, i, 1)}>
                <Icon name="chevronDown" size={10} />
              </button>
              <button className={styles.tiny} aria-label={t('smart.noPlugin')} onClick={() => removeEffect(MASTER_ID, i)}>
                <Icon name="close" size={10} />
              </button>
            </div>
          ))}
          {patch.effects.length < MAX_EFFECT_SLOTS ? (
            <button className={styles.addSlot} data-testid="master-add-plugin" onClick={(e) => showContextMenu(e, pluginMenu((id) => addEffect(MASTER_ID, id)))}>
              + {t('smart.addPlugin')}
            </button>
          ) : null}
        </div>
        <div className={styles.section}>
          <label className={styles.sliderRow}>
            {t('smart.masterVolume')}
            <input
              type="range"
              min={-60}
              max={6}
              step={0.5}
              value={Math.max(-60, master.volumeDb)}
              onChange={(e) => edit(t('undo.masterVolume'), (d) => {
                d.master.volumeDb = Number(e.target.value) <= -60 ? -96 : Number(e.target.value);
              }, { coalesce: 'master:volume' })}
              onPointerUp={endGesture}
              data-testid="master-tab-volume"
            />
          </label>
          <label className={styles.sliderRow}>
            {t('smart.masterPan')}
            <input
              type="range"
              min={-64}
              max={63}
              value={master.pan}
              onChange={(e) => edit(t('undo.masterPan'), (d) => {
                d.master.pan = Number(e.target.value);
              }, { coalesce: 'master:pan' })}
              onPointerUp={endGesture}
              onDoubleClick={() => edit(t('undo.masterPan'), (d) => {
                d.master.pan = 0;
              })}
              data-testid="master-tab-pan"
            />
          </label>
        </div>
        {(['echo', 'reverb'] as const).map((which) => (
          <div key={which} className={styles.section}>
            <span className={styles.sectionTitle}>{t(which === 'echo' ? 'smart.masterEcho' : 'smart.masterReverb')}</span>
            <div className={styles.sliderRow}>
              <select
                defaultValue=""
                aria-label={t('smart.presets')}
                onChange={(e) => {
                  const p = effectPresets(master[which].typeId).find((x) => x.name === e.target.value);
                  if (p) setMasterSendPreset(which, p.values, p.name);
                }}
                data-testid={`master-${which}-preset`}
              >
                <option value="" disabled>{t('smart.presets')}</option>
                {effectPresets(master[which].typeId).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
              <button className={styles.btn} onClick={() => usePluginEditor.setState({ trackId: MASTER_ID, target: which })} data-testid={`master-${which}-edit`}>
                {t('smart.edit')}
              </button>
            </div>
          </div>
        ))}
      </aside>
      <Face ownerId={MASTER_ID} patch={patch} type="master" />
    </div>
  );
}

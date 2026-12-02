import { LOOPS, LOOP_DESCRIPTORS, LOOP_GENRES, LOOP_INSTRUMENTS, LOOP_PACKS, type LoopDef } from '@gbr/content';
import { findRegion } from '@gbr/model';
import { useState } from 'react';
import { Dialog } from '../components/Dialog';
import dialogStyles from '../components/Dialogs.module.css';
import { t } from '../i18n';
import { useProject } from '../state/project';
import { useSelection } from '../state/selection';
import { useUi } from '../state/ui';
import { USER_PACK, saveRegionAsLoop, setPackInstalled, useUserLoops } from './actions';
import styles from './Loops.module.css';

/** Sound Library: the loop packs, each removable and installable again (spec 15.4). */
export function SoundPacksDialog() {
  const close = useUi((s) => s.closeDialog);
  const removed = useUi((s) => s.settings?.loops.removedPacks ?? []);
  const user = useUserLoops((s) => s.loops);
  const counts = new Map<string, number>();
  for (const l of LOOPS) counts.set(l.pack, (counts.get(l.pack) ?? 0) + 1);
  counts.set(USER_PACK, user.length);
  return (
    <Dialog title={t('loops.soundPacksTitle')} onClose={close} testId="sound-packs" footer={<button className={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={close}>{t('common.done')}</button>}>
      <div className={styles.packs}>
        <p>{t('loops.soundPacksHelp')}</p>
        {[...LOOP_PACKS, USER_PACK].map((pack) => {
          const installed = !removed.includes(pack);
          return (
            <div key={pack} className={styles.packRow} data-pack={pack}>
              <span>
                {pack} <small>{t('loops.packCount', { n: counts.get(pack) ?? 0 })}</small>
              </span>
              <small data-testid="pack-state">{installed ? t('loops.installed') : t('loops.notInstalled')}</small>
              <button className={dialogStyles.button} onClick={() => setPackInstalled(pack, !installed)} data-testid="pack-toggle">
                {installed ? t('loops.remove') : t('loops.install')}
              </button>
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}

/** Add Region to Loop Library: name, scale, genre, instrument and descriptors for a MIDI or drummer region. */
export function AddLoopDialog() {
  const close = useUi((s) => s.closeDialog);
  const doc = useProject((s) => s.doc);
  const selection = useSelection((s) => s.regions);
  const ref = selection.map((id) => findRegion(doc, id)).find((r) => r?.region.kind === 'midi' || r?.region.kind === 'drummer');
  const [name, setName] = useState(ref?.region.name || ref?.track.name || 'My Loop');
  const [scale, setScale] = useState<LoopDef['scale']>(ref?.region.kind === 'drummer' ? 'neither' : doc.key.mode);
  const [genre, setGenre] = useState<LoopDef['genre']>('Other Genre');
  const [instrument, setInstrument] = useState<LoopDef['instrument']>(ref?.region.kind === 'drummer' ? 'Kits' : 'Synths');
  const [descriptors, setDescriptors] = useState<LoopDef['descriptors']>(['Single', 'Clean', 'Electric', 'Relaxed', 'Cheerful', 'Dry', 'Grooving', 'Melodic', 'Part']);
  const save = async () => {
    if (!ref || !name.trim()) return;
    const ok = await saveRegionAsLoop(ref.region.id, { name: name.trim(), instrument, genre, descriptors, scale });
    if (ok) useUi.getState().toast(t('loops.saved', { name: name.trim() }), 'info');
    close();
  };
  return (
    <Dialog
      title={t('loops.addTitle')}
      onClose={close}
      testId="add-loop-dialog"
      footer={
        <>
          <button className={dialogStyles.button} onClick={close}>{t('common.cancel')}</button>
          <button className={`${dialogStyles.button} ${dialogStyles.primary}`} disabled={!ref || !name.trim()} onClick={() => void save()} data-testid="add-loop-save">{t('loops.addSave')}</button>
        </>
      }
    >
      {ref ? (
        <div className={styles.form}>
          <label htmlFor="loop-name">{t('loops.name')}</label>
          <input id="loop-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} data-testid="add-loop-name" data-autofocus="" />
          <label htmlFor="loop-scale">{t('loops.scale')}</label>
          <select id="loop-scale" value={scale} onChange={(e) => setScale(e.target.value as LoopDef['scale'])}>
            {(['major', 'minor', 'neither'] as const).map((s) => <option key={s} value={s}>{t(`loops.scales.${s}`)}</option>)}
          </select>
          <label htmlFor="loop-genre">{t('loops.genre')}</label>
          <select id="loop-genre" value={genre} onChange={(e) => setGenre(e.target.value as LoopDef['genre'])}>
            {LOOP_GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <label htmlFor="loop-instrument">{t('loops.instrument')}</label>
          <select id="loop-instrument" value={instrument} onChange={(e) => setInstrument(e.target.value as LoopDef['instrument'])} data-testid="add-loop-instrument">
            {LOOP_INSTRUMENTS.filter((i) => i !== 'All Drums').map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
          <span>{t('loops.descriptors')}</span>
          <div className={styles.descriptors}>
            {LOOP_DESCRIPTORS.map(([a, b]) => (
              <select key={a} value={descriptors.includes(b) ? b : a} onChange={(e) => setDescriptors((d) => [...d.filter((x) => x !== a && x !== b), e.target.value as LoopDef['descriptors'][number]])} aria-label={`${a} / ${b}`}>
                <option value={a}>{a}</option>
                <option value={b}>{b}</option>
              </select>
            ))}
          </div>
        </div>
      ) : (
        <p>{t('loops.addNeedsRegion')}</p>
      )}
    </Dialog>
  );
}

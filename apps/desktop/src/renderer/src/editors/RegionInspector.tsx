import { type MidiRegion, QUANTIZE_VALUES, type QuantizeValue, quantizeTick, setNotes, setRegions } from '@gbr/model';
import { useState } from 'react';
import { t } from '../i18n';
import { edit, endGesture } from '../state/project';
import styles from './Editor.module.css';
import { usePianoRoll } from './piano-roll-state';

function Slider({ label, value, min, max, onChange, testId, format }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; testId: string; format?: (v: number) => string }) {
  return (
    <label className={styles.field}>
      {label}
      <div className={styles.fieldRow}>
        <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={endGesture} onKeyUp={endGesture} data-testid={testId} aria-label={label} />
        <span className={styles.value}>{format ? format(value) : value}</span>
      </div>
    </label>
  );
}

/** Region and Notes tabs for MIDI regions (spec 10.1). */
export function RegionInspector({ region }: { region: MidiRegion }) {
  const selected = usePianoRoll((s) => s.selected);
  const [tab, setTab] = useState<'region' | 'notes'>('region');
  const ids = [region.id];
  const selectedNotes = region.notes.filter((n) => selected.includes(n.id));
  const showNotes = tab === 'notes' && selectedNotes.length > 0;
  const [noteGrid, setNoteGrid] = useState<QuantizeValue>('1/16');

  return (
    <aside className={styles.inspector} aria-label={t('editor.inspector')}>
      <div className={styles.inspectorTabs} role="tablist">
        <button role="tab" aria-selected={tab === 'region'} onClick={() => setTab('region')}>{t('editor.region')}</button>
        <button role="tab" aria-selected={tab === 'notes'} onClick={() => setTab('notes')} disabled={selectedNotes.length === 0} data-testid="inspector-notes-tab">{t('editor.notes')}</button>
      </div>
      {showNotes ? (
        <>
          <div className={styles.field}>{t('editor.noteCount', { count: selectedNotes.length })}</div>
          <label className={styles.field}>
            {t('editor.timeQuantize')}
            <div className={styles.fieldRow}>
              <select value={noteGrid} onChange={(e) => setNoteGrid(e.target.value as QuantizeValue)} aria-label={t('editor.timeQuantize')}>
                {QUANTIZE_VALUES.filter((v) => v !== 'off').map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
              <button
                className={styles.toolButton}
                data-testid="quantize-notes"
                onClick={() =>
                  edit(t('undo.quantizeNotes'), (d) =>
                    setNotes(d, region.id, region.notes.map((n) => (selected.includes(n.id) ? { ...n, tick: quantizeTick(n.tick - region.offset, { grid: noteGrid, strength: 100 }) + region.offset } : n))),
                  )
                }
              >
                Q
              </button>
            </div>
          </label>
          <Slider
            label={t('editor.velocity')}
            value={Math.round(selectedNotes.reduce((a, n) => a + n.velocity, 0) / selectedNotes.length)}
            min={1}
            max={127}
            testId="note-velocity"
            onChange={(v) => edit(t('undo.velocity'), (d) => setNotes(d, region.id, region.notes.map((n) => (selected.includes(n.id) ? { ...n, velocity: v } : n))), { coalesce: `vel:${region.id}` })}
          />
        </>
      ) : (
        <>
          <label className={styles.field}>
            {t('editor.name')}
            <input
              type="text"
              key={region.id}
              defaultValue={region.name}
              aria-label={t('editor.name')}
              onBlur={(e) => e.target.value !== region.name && edit(t('undo.renameRegion'), (d) => setRegions(d, ids, { name: e.target.value }))}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
            />
          </label>
          <label className={styles.field}>
            {t('editor.timeQuantize')}
            <select
              value={region.quantize.grid}
              aria-label={t('editor.timeQuantize')}
              data-testid="region-quantize"
              onChange={(e) => edit(t('undo.quantize'), (d) => setRegions(d, ids, { quantize: { grid: e.target.value as QuantizeValue, strength: region.quantize.strength } }))}
            >
              {QUANTIZE_VALUES.map((v) => <option key={v} value={v}>{v === 'off' ? t('editor.off') : v}</option>)}
            </select>
          </label>
          <Slider label={t('editor.strength')} value={region.quantize.strength} min={0} max={100} testId="region-strength" onChange={(v) => edit(t('undo.quantize'), (d) => setRegions(d, ids, { quantize: { grid: region.quantize.grid, strength: v } }), { coalesce: `qs:${region.id}` })} />
          <Slider label={t('editor.transpose')} value={region.transpose} min={-36} max={36} testId="region-transpose" format={(v) => (v > 0 ? `+${v}` : String(v))} onChange={(v) => edit(t('undo.transpose'), (d) => setRegions(d, ids, { transpose: v }), { coalesce: `tr:${region.id}` })} />
          <Slider label={t('editor.velocityOffset')} value={region.velocityOffset} min={-127} max={127} testId="region-velocity" format={(v) => (v > 0 ? `+${v}` : String(v))} onChange={(v) => edit(t('undo.velocity'), (d) => setRegions(d, ids, { velocityOffset: v }), { coalesce: `vo:${region.id}` })} />
        </>
      )}
    </aside>
  );
}

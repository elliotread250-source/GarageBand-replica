import { type MidiRegion, newId, setNotes } from '@gbr/model';
import { ticksPerBar } from '@gbr/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { edit, endGesture, useProject } from '../state/project';
import { type ClefMode, type ScoreNote, keyFifths, layoutScore, pitchAtStep } from './layout';
import { LS, locate, renderScore } from './render';
import { exportScorePdf } from './print';
import styles from './Score.module.css';

/** Score settings: clef choice and the note value new notes get. */
export const useScore = create<{ clef: ClefMode | 'auto'; value: number }>(() => ({ clef: 'auto', value: 4 }));

const VALUES = [16, 8, 4, 2, 1] as const;
const VALUE_LABEL: Record<number, string> = { 16: '𝅝', 8: '𝅗𝅥', 4: '♩', 2: '♪', 1: '𝅘𝅥𝅯' };

/** The notes of a region as the score shows them: inside the region, from its start, transposed. */
export function regionScoreNotes(region: MidiRegion): ScoreNote[] {
  return region.notes
    .filter((n) => n.tick >= region.offset && n.tick < region.offset + region.length)
    .map((n) => ({ id: n.id, tick: n.tick - region.offset, length: n.length, pitch: n.pitch + region.transpose, velocity: n.velocity }));
}

/** Treble, bass or a grand staff, from the notes' range (keyboards always get a grand staff). */
export function autoClef(notes: readonly ScoreNote[], keyboard: boolean): ClefMode {
  if (keyboard) return 'grand';
  if (notes.length === 0) return 'treble';
  const lo = Math.min(...notes.map((n) => n.pitch));
  const hi = Math.max(...notes.map((n) => n.pitch));
  if (lo < 55 && hi >= 65) return 'grand';
  return hi < 60 ? 'bass' : 'treble';
}

/** The Score editor (spec 21): notation for the region, note entry by clicking, drag to change pitch, print. */
export function ScoreView({ region, trackId }: { region: MidiRegion; trackId: string }) {
  const doc = useProject((s) => s.doc);
  const { clef: clefChoice, value } = useScore();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [width, setWidth] = useState(800);
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, el.clientWidth - 8)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const track = doc.tracks.find((tr) => tr.id === trackId);
  const keyboard = /piano|keys|organ|clav|harpsichord|keyboard/i.test(track?.patch.category ?? '') || /piano|keys|organ/i.test(track?.patch.name ?? '');
  const notes = useMemo(() => regionScoreNotes(region), [region]);
  const clef = clefChoice === 'auto' ? autoClef(notes, keyboard) : clefChoice;
  const fifths = keyFifths(doc.key.root, doc.key.mode);
  const barTicks = ticksPerBar(doc.timeSignature);
  const layout = useMemo(
    () => layoutScore(notes, { numerator: doc.timeSignature.numerator, denominator: doc.timeSignature.denominator, fifths, clef, bars: Math.ceil(region.length / barTicks) }),
    [notes, doc.timeSignature, fifths, clef, region.length, barTicks],
  );
  const view = useMemo(() => renderScore(layout, { width, selected, ink: 'var(--text-primary, #e8e8e8)', highlight: '#0a84ff' }), [layout, width, selected]);

  const write = (next: MidiRegion['notes'], label: string, coalesce?: string) => edit(label, (d) => setNotes(d, region.id, next), coalesce ? { coalesce } : undefined);
  // Coordinates on the drawn score (the page around it pads and scrolls).
  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const r = (sheet.current ?? (e.currentTarget as HTMLElement)).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).focus();
    const { x, y } = local(e);
    const hit = view.notes.find((n) => Math.abs(n.x - x) <= 7 && Math.abs(n.y - y) <= 5);
    if (hit) {
      const next = e.shiftKey ? new Set(selected) : new Set<string>();
      next.add(hit.id);
      setSelected(next);
      // Drag up or down: diatonic steps in the key.
      const y0 = e.clientY;
      const originals = region.notes.map((n) => ({ ...n }));
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const steps = Math.round((y0 - ev.clientY) / (LS / 2));
        if (steps === 0) return;
        write(
          originals.map((n) => {
            if (!next.has(n.id)) return n;
            const shifted = pitchAtStep(stepOf(n.pitch + region.transpose) + steps, fifths) - region.transpose;
            return { ...n, pitch: Math.max(0, Math.min(127, shifted)) };
          }),
          t('undo.transposeNotes'),
          `score-drag:${region.id}`,
        );
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        endGesture();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      return;
    }
    const at = locate(view, x, y);
    if (!at) {
      setSelected(new Set());
      return;
    }
    // A new note of the chosen value, on the grid of that value.
    const perBar = Math.round(barTicks / 240);
    const sixteenth = Math.floor(Math.min(at.sixteenth, perBar - 1) / Math.min(value, 4)) * Math.min(value, 4);
    const tick = at.bar * barTicks + sixteenth * 240;
    if (tick >= region.length) return;
    const pitch = Math.max(0, Math.min(127, pitchAtStep(at.step, fifths) - region.transpose));
    const id = newId('n');
    write([...region.notes, { id, tick: tick + region.offset, length: Math.max(1, Math.min(value * 240, region.length - tick) - 10), pitch, velocity: 96 }], t('undo.createNote'));
    setSelected(new Set([id]));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (selected.size === 0) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      write(region.notes.filter((n) => !selected.has(n.id)), t('undo.deleteNotes'));
      setSelected(new Set());
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const d = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
      write(region.notes.map((n) => (selected.has(n.id) ? { ...n, pitch: Math.max(0, Math.min(127, n.pitch + d)) } : n)), t('undo.transposeNotes'), `score-key:${region.id}`);
    }
  };

  return (
    <div className={styles.score} data-testid="score-view" data-qh="score">
      <div className={styles.toolbar}>
        <select value={clefChoice} onChange={(e) => useScore.setState({ clef: e.target.value as ClefMode | 'auto' })} aria-label={t('score.clef')} data-testid="score-clef">
          {(['auto', 'grand', 'treble', 'bass'] as const).map((c) => <option key={c} value={c}>{t(`score.clefs.${c}`)}</option>)}
        </select>
        <div className={styles.values} role="radiogroup" aria-label={t('score.noteValue')}>
          {VALUES.map((v) => (
            <button key={v} role="radio" aria-checked={value === v} aria-label={t(`score.values.${v}`)} title={t(`score.values.${v}`)} onClick={() => useScore.setState({ value: v })} data-value={v}>
              {VALUE_LABEL[v]}
            </button>
          ))}
        </div>
        <span className={styles.spacer} />
        <button className={styles.button} onClick={() => void exportScorePdf(region, track?.name ?? '')} data-testid="score-print">{t('score.print')}</button>
      </div>
      <div ref={box} className={styles.page} tabIndex={0} onPointerDown={onPointerDown} onKeyDown={onKeyDown} data-testid="score-page" data-clef={clef}>
        <div ref={sheet} style={{ width: view.width, height: view.height }} dangerouslySetInnerHTML={{ __html: view.svg }} />
      </div>
    </div>
  );
}

/** Diatonic step of a pitch (C4 = 28), ignoring accidentals: for moving notes by lines and spaces. */
function stepOf(pitch: number): number {
  const pc = ((pitch % 12) + 12) % 12;
  const letter = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][pc]!;
  return (Math.floor(pitch / 12) - 1) * 7 + letter;
}

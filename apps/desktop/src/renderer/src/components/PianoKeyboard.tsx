import { isBlackKey, midiNoteName } from '@gbr/shared';
import { useRef } from 'react';
import { liveNoteOff, liveNoteOn, useLiveNotes } from '../audio/live-notes';
import styles from './Floating.module.css';

interface PianoKeyboardProps {
  /** Lowest note shown (a C). */
  from: number;
  /** Number of octaves to draw. */
  octaves: number;
  /** When false the keyboard only displays held notes (used for overviews). */
  playable?: boolean;
  labels?: boolean;
}

/** On-screen piano. Click or drag to play; the lower you click on a key, the louder the note. */
export function PianoKeyboard({ from, octaves, playable = true, labels = true }: PianoKeyboardProps) {
  const held = useLiveNotes((s) => s.held);
  const current = useRef<number | null>(null);
  const whites: number[] = [];
  const blacks: { note: number; index: number }[] = [];
  const to = Math.min(127, from + octaves * 12);
  for (let n = from; n <= to; n++) {
    if (isBlackKey(n)) blacks.push({ note: n, index: whites.length });
    else whites.push(n);
  }
  const whiteWidth = 100 / whites.length;

  const noteAt = (e: React.PointerEvent): { note: number; velocity: number } | null => {
    const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-note]');
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const y = (e.clientY - rect.top) / rect.height;
    return { note: Number(el.dataset.note), velocity: Math.max(0.15, Math.min(1, 0.2 + y * 0.85)) };
  };
  const release = () => {
    if (current.current !== null) liveNoteOff(current.current);
    current.current = null;
  };

  return (
    <div
      className={styles.piano}
      data-testid="piano"
      onPointerDown={(e) => {
        if (!playable) return;
        const hit = noteAt(e);
        if (!hit) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        current.current = hit.note;
        liveNoteOn(hit.note, hit.velocity);
      }}
      onPointerMove={(e) => {
        if (!playable || current.current === null) return;
        const hit = noteAt(e);
        if (!hit || hit.note === current.current) return;
        liveNoteOff(current.current);
        current.current = hit.note;
        liveNoteOn(hit.note, hit.velocity);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      {whites.map((n) => (
        <div key={n} data-note={n} className={`${styles.white} ${held[n] ? styles.held : ''}`}>
          {labels && n % 12 === 0 ? midiNoteName(n) : ''}
        </div>
      ))}
      {blacks.map(({ note, index }) => (
        <div
          key={note}
          data-note={note}
          className={`${styles.black} ${held[note] ? styles.held : ''}`}
          style={{ left: `calc(${index * whiteWidth}% - ${whiteWidth * 0.3}%)`, width: `${whiteWidth * 0.6}%` }}
        />
      ))}
    </div>
  );
}

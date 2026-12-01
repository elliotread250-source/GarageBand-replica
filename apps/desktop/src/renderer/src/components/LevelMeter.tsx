import { useEffect, useRef } from 'react';
import { METER_RED_AT, METER_YELLOW_AT, meterHold, meterPosition, meterValue, watchMeter } from '../audio/meters';
import styles from './LevelMeter.module.css';

/** Horizontal stereo LED meter with peak-hold ticks. Drawn imperatively; it never re-renders React. */
export function LevelMeter({ slot, className }: { slot: number; className?: string }) {
  const coverL = useRef<HTMLDivElement>(null);
  const coverR = useRef<HTMLDivElement>(null);
  const holdL = useRef<HTMLDivElement>(null);
  const holdR = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      watchMeter(slot, () => {
        const covers = [coverL.current, coverR.current];
        const holds = [holdL.current, holdR.current];
        for (const c of [0, 1] as const) {
          const pos = meterPosition(meterValue(slot, c));
          const cover = covers[c];
          if (cover) cover.style.left = `${pos * 100}%`;
          const tick = holds[c];
          if (tick) {
            const h = meterPosition(meterHold(slot, c));
            tick.style.left = `${h * 100}%`;
            tick.style.opacity = h > 0.02 ? '1' : '0';
            tick.style.background = h >= METER_RED_AT ? 'var(--meter-red)' : h >= METER_YELLOW_AT ? 'var(--meter-yellow)' : 'var(--meter-green)';
          }
        }
      }),
    [slot],
  );

  return (
    <div className={`${styles.meter} ${className ?? ''}`} aria-hidden="true" data-meter-slot={slot}>
      <div className={styles.row}>
        <div ref={coverL} className={styles.cover} />
        <div ref={holdL} className={styles.hold} />
      </div>
      <div className={styles.row}>
        <div ref={coverR} className={styles.cover} />
        <div ref={holdR} className={styles.hold} />
      </div>
    </div>
  );
}

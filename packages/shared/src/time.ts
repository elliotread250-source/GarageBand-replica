import { PPQ, TICKS_PER_DIVISION } from './constants';

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export function ticksPerBeat(ts: TimeSignature): number {
  return (PPQ * 4) / ts.denominator;
}

export function ticksPerBar(ts: TimeSignature): number {
  return ticksPerBeat(ts) * ts.numerator;
}

export interface BarPosition {
  bar: number;
  beat: number;
  division: number;
  tick: number;
}

/** Converts absolute ticks to 1-based bar.beat.division.tick (ticks shown 1-240). */
export function ticksToBarPosition(ticks: number, ts: TimeSignature): BarPosition {
  const t = Math.max(0, Math.floor(ticks));
  const tpBar = ticksPerBar(ts);
  const tpBeat = ticksPerBeat(ts);
  const bar = Math.floor(t / tpBar);
  const inBar = t - bar * tpBar;
  const beat = Math.floor(inBar / tpBeat);
  const inBeat = inBar - beat * tpBeat;
  const division = Math.floor(inBeat / TICKS_PER_DIVISION);
  const tick = inBeat - division * TICKS_PER_DIVISION;
  return { bar: bar + 1, beat: beat + 1, division: division + 1, tick: tick + 1 };
}

export function barPositionToTicks(pos: BarPosition, ts: TimeSignature): number {
  return (
    (pos.bar - 1) * ticksPerBar(ts) +
    (pos.beat - 1) * ticksPerBeat(ts) +
    (pos.division - 1) * TICKS_PER_DIVISION +
    (pos.tick - 1)
  );
}

export function formatBarPosition(pos: BarPosition): string {
  return `${String(pos.bar).padStart(4, '0')} . ${pos.beat} . ${pos.division} . ${String(pos.tick).padStart(3, '0')}`;
}

export interface Timecode {
  hours: number;
  minutes: number;
  seconds: number;
  frames: number;
}

export function secondsToTimecode(seconds: number, fps = 30): Timecode {
  const s = Math.max(0, seconds);
  const whole = Math.floor(s);
  return {
    hours: Math.floor(whole / 3600),
    minutes: Math.floor((whole % 3600) / 60),
    seconds: whole % 60,
    frames: Math.min(fps - 1, Math.floor((s - whole) * fps)),
  };
}

export function formatTimecode(tc: Timecode): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(tc.hours)}:${p(tc.minutes)}:${p(tc.seconds)}.${p(tc.frames)}`;
}

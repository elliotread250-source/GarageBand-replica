import { PPQ } from '@gbr/shared';

/** One MIDI track's notes on one channel (type 1 files split by track and channel; type 0 by channel). */
export interface SmfPart {
  name: string;
  /** 0-15; 9 is the General MIDI drum channel. */
  channel: number;
  /** First program change, or null. */
  program: number | null;
  /** In this app's ticks (960 per quarter note). */
  notes: { tick: number; length: number; pitch: number; velocity: number }[];
  /** controller 0-127 = CC, -1 = pitch bend (0..16383), -2 = channel pressure. */
  controllers: { tick: number; controller: number; value: number }[];
}

export interface SmfFile {
  format: number;
  tempos: { tick: number; bpm: number }[];
  timeSignature: { numerator: number; denominator: number } | null;
  parts: SmfPart[];
}

export class SmfError extends Error {}

/** Parses a Standard MIDI File (type 0 or 1, ticks-per-quarter timing). */
export function parseSmf(bytes: Uint8Array): SmfFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
  if (bytes.length < 14 || tag(0) !== 'MThd') throw new SmfError('Not a Standard MIDI File');
  const headerLen = view.getUint32(4);
  const format = view.getUint16(8);
  const division = view.getUint16(12);
  if (format > 1) throw new SmfError('MIDI file type 2 is not supported');
  if (division & 0x8000) throw new SmfError('MIDI files with SMPTE timing are not supported');
  const scale = PPQ / Math.max(1, division);
  const tempos: SmfFile['tempos'] = [];
  let timeSignature: SmfFile['timeSignature'] = null;
  const parts: SmfPart[] = [];
  let o = 8 + headerLen;
  let trackIndex = 0;
  while (o + 8 <= bytes.length) {
    const id = tag(o);
    const len = view.getUint32(o + 4);
    const end = Math.min(bytes.length, o + 8 + len);
    if (id === 'MTrk') parseTrack(bytes, o + 8, end, scale, trackIndex++, tempos, (ts) => (timeSignature ??= ts), parts);
    o = end;
  }
  tempos.sort((a, b) => a.tick - b.tick);
  return { format, tempos, timeSignature, parts: parts.filter((p) => p.notes.length > 0) };
}

function parseTrack(
  b: Uint8Array,
  start: number,
  end: number,
  scale: number,
  trackIndex: number,
  tempos: SmfFile['tempos'],
  onTimeSig: (ts: { numerator: number; denominator: number }) => void,
  parts: SmfPart[],
): void {
  let o = start;
  let tick = 0;
  let status = 0;
  let trackName = '';
  const byChannel = new Map<number, SmfPart>();
  const held = new Map<number, { tick: number; velocity: number }[]>(); // channel*128+pitch -> stack
  const part = (ch: number): SmfPart => {
    let p = byChannel.get(ch);
    if (!p) {
      p = { name: '', channel: ch, program: null, notes: [], controllers: [] };
      byChannel.set(ch, p);
    }
    return p;
  };
  const readVar = (): number => {
    let v = 0;
    for (let i = 0; i < 4 && o < end; i++) {
      const c = b[o++]!;
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) break;
    }
    return v;
  };
  const noteOff = (ch: number, pitch: number, at: number) => {
    const stack = held.get(ch * 128 + pitch);
    const on = stack?.shift();
    if (!on) return;
    part(ch).notes.push({ tick: Math.round(on.tick * scale), length: Math.max(1, Math.round((at - on.tick) * scale)), pitch, velocity: Math.max(1, on.velocity) });
  };
  while (o < end) {
    tick += readVar();
    let s = b[o]!;
    if (s & 0x80) o++;
    else s = status; // running status
    if (s === 0xff) {
      const type = b[o++]!;
      const len = readVar();
      const d = o;
      o += len;
      if (type === 0x2f) break;
      if (type === 0x51 && len >= 3) {
        const us = (b[d]! << 16) | (b[d + 1]! << 8) | b[d + 2]!;
        if (us > 0) tempos.push({ tick: Math.round(tick * scale), bpm: Math.round((60_000_000 / us) * 1000) / 1000 });
      } else if (type === 0x58 && len >= 2) {
        onTimeSig({ numerator: b[d]!, denominator: 2 ** b[d + 1]! });
      } else if (type === 0x03 && !trackName) {
        trackName = new TextDecoder('latin1').decode(b.subarray(d, d + len)).trim();
      }
      continue;
    }
    if (s === 0xf0 || s === 0xf7) {
      o += readVar();
      continue;
    }
    status = s;
    const kind = s & 0xf0;
    const ch = s & 0x0f;
    const d1 = b[o++] ?? 0;
    const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : (b[o++] ?? 0);
    switch (kind) {
      case 0x90:
        if (d2 > 0) {
          const key = ch * 128 + d1;
          const stack = held.get(key) ?? [];
          stack.push({ tick, velocity: d2 });
          held.set(key, stack);
          part(ch);
          break;
        }
        noteOff(ch, d1, tick);
        break;
      case 0x80: noteOff(ch, d1, tick); break;
      case 0xb0: part(ch).controllers.push({ tick: Math.round(tick * scale), controller: d1, value: d2 }); break;
      case 0xc0: if (part(ch).program === null) part(ch).program = d1; break;
      case 0xd0: part(ch).controllers.push({ tick: Math.round(tick * scale), controller: -2, value: d1 }); break;
      case 0xe0: part(ch).controllers.push({ tick: Math.round(tick * scale), controller: -1, value: d1 | (d2 << 7) }); break;
      default:
    }
  }
  // Notes never released end with the track.
  for (const [key, stack] of held) for (const _ of stack) noteOff(Math.floor(key / 128), key % 128, tick);
  for (const p of byChannel.values()) {
    p.name = trackName;
    p.notes.sort((a, c) => a.tick - c.tick || a.pitch - c.pitch);
    parts.push(p);
  }
  void trackIndex;
}

/** Writes a type-1 Standard MIDI File (used by tests now and by Export MIDI File later). */
export function writeSmf(file: { bpm: number; numerator: number; denominator: number; tracks: { name: string; channel: number; program: number | null; notes: SmfPart['notes'] }[] }): Uint8Array {
  const out: number[] = [];
  const u32 = (v: number) => out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const u16 = (v: number) => out.push((v >> 8) & 255, v & 255);
  const varLen = (arr: number[], v: number) => {
    const bytes = [v & 0x7f];
    while ((v >>= 7)) bytes.unshift((v & 0x7f) | 0x80);
    arr.push(...bytes);
  };
  out.push(...'MThd'.split('').map((c) => c.charCodeAt(0)));
  u32(6);
  u16(1);
  u16(file.tracks.length + 1);
  u16(PPQ);
  const chunk = (events: { tick: number; data: number[] }[]) => {
    events.sort((a, c) => a.tick - c.tick);
    const body: number[] = [];
    let last = 0;
    for (const e of events) {
      varLen(body, e.tick - last);
      last = e.tick;
      body.push(...e.data);
    }
    varLen(body, 0);
    body.push(0xff, 0x2f, 0);
    out.push(...'MTrk'.split('').map((c) => c.charCodeAt(0)));
    u32(body.length);
    out.push(...body);
  };
  const us = Math.round(60_000_000 / file.bpm);
  chunk([
    { tick: 0, data: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] },
    { tick: 0, data: [0xff, 0x58, 4, file.numerator, Math.log2(file.denominator), 24, 8] },
  ]);
  for (const t of file.tracks) {
    const name = [...new TextEncoder().encode(t.name)].slice(0, 120);
    const events: { tick: number; data: number[] }[] = [{ tick: 0, data: [0xff, 0x03, name.length, ...name] }];
    if (t.program !== null) events.push({ tick: 0, data: [0xc0 | t.channel, t.program] });
    for (const n of t.notes) {
      events.push({ tick: n.tick + n.length, data: [0x80 | t.channel, n.pitch, 0] });
      events.push({ tick: n.tick, data: [0x90 | t.channel, n.pitch, n.velocity] });
    }
    // Note-offs before note-ons at the same tick.
    events.sort((a, c) => a.tick - c.tick || (a.data[0]! & 0xf0) - (c.data[0]! & 0xf0));
    chunk(events);
  }
  return new Uint8Array(out);
}

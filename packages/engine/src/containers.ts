/**
 * Containers for exports: Ogg (Opus), MPEG-4 audio (AAC in .m4a and .m4r) and ZIP (project archives). The
 * encoded audio comes from WebCodecs; these only package it.
 */

// ---------------------------------------------------------------- Ogg Opus

const OGG_CRC = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

function oggCrc(data: Uint8Array): number {
  let crc = 0;
  for (const b of data) crc = ((crc << 8) ^ OGG_CRC[((crc >>> 24) ^ b) & 0xff]!) >>> 0;
  return crc;
}

function oggPage(packets: Uint8Array[], granule: number, serial: number, seq: number, flags: number): Uint8Array {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const body = packets.reduce((a, p) => a + p.length, 0);
  const page = new Uint8Array(27 + lacing.length + body);
  const dv = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53], 0);
  page[4] = 0;
  page[5] = flags;
  dv.setUint32(6, granule % 2 ** 32, true);
  dv.setUint32(10, Math.floor(granule / 2 ** 32), true);
  dv.setUint32(14, serial, true);
  dv.setUint32(18, seq, true);
  page[26] = lacing.length;
  page.set(lacing, 27);
  let o = 27 + lacing.length;
  for (const p of packets) {
    page.set(p, o);
    o += p.length;
  }
  dv.setUint32(22, oggCrc(page), true);
  return page;
}

export interface OggOpusOptions {
  /** Original sample rate (informational, in OpusHead). */
  inputSampleRate: number;
  channels: number;
  /** Encoder delay at 48 kHz (decoders skip it). */
  preSkip: number;
  /** Length of the audio at 48 kHz, so the last page trims the padding. */
  totalSamples48k: number;
  tags?: Record<string, string>;
}

/** Packages Opus packets (20 ms each at 48 kHz unless `durations` says otherwise) as an Ogg Opus file. */
export function muxOggOpus(packets: readonly Uint8Array[], durations48k: readonly number[], o: OggOpusOptions): Uint8Array {
  const serial = 0x47425250;
  const enc = new TextEncoder();
  const head = new Uint8Array(19);
  head.set(enc.encode('OpusHead'), 0);
  head[8] = 1;
  head[9] = o.channels;
  new DataView(head.buffer).setUint16(10, o.preSkip, true);
  new DataView(head.buffer).setUint32(12, o.inputSampleRate, true);
  const vendor = enc.encode('GarageBand Replica');
  const comments = Object.entries(o.tags ?? {}).filter(([, v]) => v).map(([k, v]) => enc.encode(`${k}=${v}`));
  const tags = new Uint8Array(8 + 4 + vendor.length + 4 + comments.reduce((a, c) => a + 4 + c.length, 0));
  const tv = new DataView(tags.buffer);
  tags.set(enc.encode('OpusTags'), 0);
  tv.setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  let off = 12 + vendor.length;
  tv.setUint32(off, comments.length, true);
  off += 4;
  for (const c of comments) {
    tv.setUint32(off, c.length, true);
    tags.set(c, off + 4);
    off += 4 + c.length;
  }
  const pages: Uint8Array[] = [oggPage([head], 0, serial, 0, 0x02), oggPage([tags], 0, serial, 1, 0)];
  let seq = 2;
  let granule = 0;
  let pending: Uint8Array[] = [];
  let pendingSegments = 0;
  const end = o.preSkip + o.totalSamples48k;
  for (let i = 0; i < packets.length; i++) {
    const p = packets[i]!;
    const segs = Math.floor(p.length / 255) + 1;
    if (pendingSegments + segs > 255) {
      pages.push(oggPage(pending, Math.min(granule, end), serial, seq++, 0));
      pending = [];
      pendingSegments = 0;
    }
    pending.push(p);
    pendingSegments += segs;
    granule += durations48k[i] ?? 960;
    // About one second per page.
    if (pendingSegments >= 50 || i === packets.length - 1) {
      const last = i === packets.length - 1;
      pages.push(oggPage(pending, last ? end : Math.min(granule, end), serial, seq++, last ? 0x04 : 0));
      pending = [];
      pendingSegments = 0;
    }
  }
  if (packets.length === 0) pages.push(oggPage([], end, serial, seq, 0x04));
  const total = pages.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let o2 = 0;
  for (const p of pages) {
    out.set(p, o2);
    o2 += p.length;
  }
  return out;
}

// ---------------------------------------------------------------- MPEG-4 audio (AAC)

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const size = 8 + parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  // Box types are four single-byte characters (the iTunes ones start with 0xA9, ©).
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i) & 0xff;
  let o = 8;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
function bytes(...values: [number, 1 | 2 | 3 | 4][]): Uint8Array {
  const out = new Uint8Array(values.reduce((a, [, n]) => a + n, 0));
  let o = 0;
  for (const [v, n] of values) {
    for (let i = n - 1; i >= 0; i--) out[o + (n - 1 - i)] = Math.floor(v / 2 ** (8 * i)) & 0xff;
    o += n;
  }
  return out;
}
const full = (type: string, version: number, flags: number, ...parts: Uint8Array[]) => box(type, bytes([version, 1], [flags, 3]), ...parts);
function descriptor(tag: number, body: Uint8Array): Uint8Array {
  // Sizes as four 7-bit bytes, as most encoders write them.
  const n = body.length;
  return new Uint8Array([tag, 0x80 | ((n >> 21) & 0x7f), 0x80 | ((n >> 14) & 0x7f), 0x80 | ((n >> 7) & 0x7f), n & 0x7f, ...body]);
}

export interface M4aOptions {
  sampleRate: number;
  channels: number;
  /** AudioSpecificConfig from the encoder (decoderConfig.description). */
  audioSpecificConfig: Uint8Array;
  /** Encoder delay in samples, trimmed with an edit list. */
  priming: number;
  /** Length of the audio in samples (without priming). */
  totalSamples: number;
  bitrate: number;
  title?: string;
  artist?: string;
}

/** Packages raw AAC frames (1024 samples each) as an .m4a file. */
export function muxM4a(frames: readonly Uint8Array[], o: M4aOptions): Uint8Array {
  const sr = o.sampleRate;
  const duration = frames.length * 1024;
  const ftyp = box('ftyp', new TextEncoder().encode('M4A '), bytes([0, 4]), new TextEncoder().encode('M4A mp42isom'));
  const mvhd = full('mvhd', 0, 0, bytes([0, 4], [0, 4], [sr, 4], [o.totalSamples, 4], [0x00010000, 4], [0x0100, 2], [0, 2], [0, 4], [0, 4]),
    bytes([0x00010000, 4], [0, 4], [0, 4], [0, 4], [0x00010000, 4], [0, 4], [0, 4], [0, 4], [0x40000000, 4]), new Uint8Array(24), bytes([2, 4]));
  const tkhd = full('tkhd', 0, 7, bytes([0, 4], [0, 4], [1, 4], [0, 4], [o.totalSamples, 4], [0, 4], [0, 4], [0, 2], [0, 2], [0x0100, 2], [0, 2]),
    bytes([0x00010000, 4], [0, 4], [0, 4], [0, 4], [0x00010000, 4], [0, 4], [0, 4], [0, 4], [0x40000000, 4]), bytes([0, 4], [0, 4]));
  const elst = full('elst', 0, 0, bytes([1, 4], [o.totalSamples, 4], [o.priming, 4], [0x00010000, 4]));
  const edts = box('edts', elst);
  const mdhd = full('mdhd', 0, 0, bytes([0, 4], [0, 4], [sr, 4], [duration, 4], [0x55c4, 2], [0, 2]));
  const hdlr = full('hdlr', 0, 0, bytes([0, 4]), new TextEncoder().encode('soun'), new Uint8Array(12), new TextEncoder().encode('SoundHandler\0'));
  const smhd = full('smhd', 0, 0, bytes([0, 2], [0, 2]));
  const dinf = box('dinf', full('dref', 0, 0, bytes([1, 4]), full('url ', 0, 1)));
  const esds = full(
    'esds',
    0,
    0,
    descriptor(
      0x03,
      new Uint8Array([
        0, 1, 0,
        ...descriptor(0x04, new Uint8Array([0x40, 0x15, 0, 0, 0, ...bytes([o.bitrate, 4]), ...bytes([o.bitrate, 4]), ...descriptor(0x05, o.audioSpecificConfig)])),
        ...descriptor(0x06, new Uint8Array([2])),
      ]),
    ),
  );
  const mp4a = box('mp4a', new Uint8Array(6), bytes([1, 2]), new Uint8Array(8), bytes([o.channels, 2], [16, 2], [0, 2], [0, 2], [sr * 65536, 4]), esds);
  const stsd = full('stsd', 0, 0, bytes([1, 4]), mp4a);
  const stts = full('stts', 0, 0, bytes([1, 4], [frames.length, 4], [1024, 4]));
  const stsc = full('stsc', 0, 0, bytes([1, 4], [1, 4], [frames.length, 4], [1, 4]));
  const stsz = full('stsz', 0, 0, bytes([0, 4], [frames.length, 4]), ...frames.map((f) => bytes([f.length, 4])));
  const enc = new TextEncoder();
  const ilstItem = (type: string, text: string) => box(type, box('data', bytes([1, 4], [0, 4]), enc.encode(text)));
  const udta = o.title || o.artist
    ? box('udta', full('meta', 0, 0, full('hdlr', 0, 0, bytes([0, 4]), enc.encode('mdir'), enc.encode('appl'), new Uint8Array(9)), box('ilst', ...(o.title ? [ilstItem('©nam', o.title)] : []), ...(o.artist ? [ilstItem('©ART', o.artist)] : []))))
    : new Uint8Array(0);
  // stco needs the data offset, which depends on the moov size: build with a placeholder first.
  const build = (offset: number) => {
    const stco = full('stco', 0, 0, bytes([1, 4], [offset, 4]));
    const stbl = box('stbl', stsd, stts, stsc, stsz, stco);
    const minf = box('minf', smhd, dinf, stbl);
    const mdia = box('mdia', mdhd, hdlr, minf);
    const trak = box('trak', tkhd, edts, mdia);
    return box('moov', mvhd, trak, ...(udta.length ? [udta] : []));
  };
  const moovSize = build(0).length;
  const moov = build(ftyp.length + moovSize + 8);
  const dataSize = frames.reduce((a, f) => a + f.length, 0);
  const out = new Uint8Array(ftyp.length + moov.length + 8 + dataSize);
  out.set(ftyp, 0);
  out.set(moov, ftyp.length);
  let o2 = ftyp.length + moov.length;
  new DataView(out.buffer).setUint32(o2, 8 + dataSize);
  out.set(new TextEncoder().encode('mdat'), o2 + 4);
  o2 += 8;
  for (const f of frames) {
    out.set(f, o2);
    o2 += f.length;
  }
  return out;
}

// ZIP lives in @gbr/shared (the main process extracts archives too).
export { crc32, unzipStore, zipStore } from '@gbr/shared';

// ---------------------------------------------------------------- resampling

/** Windowed-sinc resampling (for 44.1 kHz songs going to 48 kHz Opus). */
export function resampleSinc(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = to / from;
  const n = Math.floor(input.length * ratio);
  const out = new Float32Array(n);
  const half = 16;
  const cutoff = Math.min(1, ratio) * 0.95;
  for (let i = 0; i < n; i++) {
    const center = i / ratio;
    const base = Math.floor(center);
    let sum = 0;
    let norm = 0;
    for (let k = base - half + 1; k <= base + half; k++) {
      if (k < 0 || k >= input.length) continue;
      const x = center - k;
      const s = x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / half);
      const c = s * w;
      sum += input[k]! * c;
      norm += c;
    }
    // Normalising the kernel per sample keeps DC (and the level) exact.
    out[i] = norm !== 0 ? sum / norm : 0;
  }
  return out;
}

/** Minimal WAV encoder and decoder (PCM 16/24-bit and 32-bit float). Pure functions, no I/O. */

export interface WavData {
  sampleRate: number;
  channels: Float32Array[];
  bitDepth: number;
}

export interface AudioMetadata {
  title?: string;
  artist?: string;
  composer?: string;
  album?: string;
}

export interface WavOptions {
  bitDepth?: 16 | 24 | 32;
  /** TPDF dither for 16-bit output. Seeded so exports are reproducible. */
  dither?: boolean;
  metadata?: AudioMetadata;
}

/** RIFF LIST/INFO chunk with title (INAM), artist (IART), composer (IMUS... stored as ICMT) and album (IPRD). */
function infoChunk(meta: AudioMetadata | undefined): Uint8Array {
  if (!meta) return new Uint8Array(0);
  const entries: [string, string][] = [];
  if (meta.title) entries.push(['INAM', meta.title]);
  if (meta.artist) entries.push(['IART', meta.artist]);
  if (meta.album) entries.push(['IPRD', meta.album]);
  if (meta.composer) entries.push(['ICMT', `Composer: ${meta.composer}`]);
  if (entries.length === 0) return new Uint8Array(0);
  const enc = new TextEncoder();
  const parts = entries.map(([id, text]) => {
    const body = enc.encode(`${text}\0`);
    const size = body.length + (body.length & 1);
    const out = new Uint8Array(8 + size);
    const v = new DataView(out.buffer);
    for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
    v.setUint32(4, body.length, true);
    out.set(body, 8);
    return out;
  });
  const bodyLength = 4 + parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(8 + bodyLength);
  const v = new DataView(out.buffer);
  out.set([76, 73, 83, 84], 0); // LIST
  v.setUint32(4, bodyLength, true);
  out.set([73, 78, 70, 79], 8); // INFO
  let o = 12;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function encodeWav(channels: readonly Float32Array[], sampleRate: number, options: WavOptions = {}): Uint8Array {
  const bitDepth = options.bitDepth ?? 24;
  const float = bitDepth === 32;
  const numChannels = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const dataBytes = frames * numChannels * bytesPerSample;
  const info = infoChunk(options.metadata);
  const out = new Uint8Array(44 + info.length + dataBytes);
  const view = new DataView(out.buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + info.length + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  // The INFO list goes before the audio data so players see the tags without reading the whole file.
  out.set(info, 36);
  const dataStart = 36 + info.length;
  text(dataStart, 'data');
  view.setUint32(dataStart + 4, dataBytes, true);

  let seed = 0x2545f491;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  let o = dataStart + 8;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const x = channels[c]![i]!;
      if (float) {
        view.setFloat32(o, x, true);
      } else if (bitDepth === 16) {
        const d = options.dither ? rand() - rand() : 0;
        const v = Math.round(x * 32767 + d);
        view.setInt16(o, v < -32768 ? -32768 : v > 32767 ? 32767 : v, true);
      } else {
        let v = Math.round(x * 8388607);
        v = v < -8388608 ? -8388608 : v > 8388607 ? 8388607 : v;
        view.setUint8(o, v & 0xff);
        view.setUint8(o + 1, (v >> 8) & 0xff);
        view.setUint8(o + 2, (v >> 16) & 0xff);
      }
      o += bytesPerSample;
    }
  }
  return out;
}

export function decodeWav(bytes: Uint8Array): WavData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let format = 1;
  let numChannels = 2;
  let sampleRate = 44100;
  let bitDepth = 16;
  let dataOffset = -1;
  let dataBytes = 0;
  for (let o = 12; o + 8 <= bytes.byteLength; ) {
    const id = tag(o);
    const size = view.getUint32(o + 4, true);
    if (id === 'fmt ') {
      format = view.getUint16(o + 8, true);
      numChannels = view.getUint16(o + 10, true);
      sampleRate = view.getUint32(o + 12, true);
      bitDepth = view.getUint16(o + 22, true);
      if (format === 0xfffe && size >= 26) format = view.getUint16(o + 32, true);
    } else if (id === 'data') {
      dataOffset = o + 8;
      dataBytes = Math.min(size, bytes.byteLength - dataOffset);
      break;
    }
    o += 8 + size + (size & 1);
  }
  if (dataOffset < 0) throw new Error('WAV file has no audio data');
  if (format !== 1 && format !== 3) throw new Error('Unsupported WAV encoding');
  const bytesPerSample = bitDepth / 8;
  const frames = Math.floor(dataBytes / (bytesPerSample * numChannels));
  const channels = Array.from({ length: numChannels }, () => new Float32Array(frames));
  let o = dataOffset;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let x = 0;
      if (format === 3) x = bitDepth === 64 ? view.getFloat64(o, true) : view.getFloat32(o, true);
      else if (bitDepth === 16) x = view.getInt16(o, true) / 32768;
      else if (bitDepth === 24) x = ((view.getUint8(o) | (view.getUint8(o + 1) << 8) | (view.getInt8(o + 2) << 16)) | 0) / 8388608;
      else if (bitDepth === 32) x = view.getInt32(o, true) / 2147483648;
      else if (bitDepth === 8) x = (view.getUint8(o) - 128) / 128;
      channels[c]![i] = x;
      o += bytesPerSample;
    }
  }
  return { sampleRate, channels, bitDepth };
}

/** Writes an 80-bit IEEE extended float (AIFF sample rate field). */
function writeExtended(view: DataView, offset: number, value: number): void {
  let exponent = 16383 + 63;
  let mantissa = value;
  while (mantissa < 2 ** 63 && exponent > 0) {
    mantissa *= 2;
    exponent--;
  }
  while (mantissa >= 2 ** 64) {
    mantissa /= 2;
    exponent++;
  }
  view.setUint16(offset, exponent, false);
  const hi = Math.floor(mantissa / 2 ** 32);
  const lo = mantissa - hi * 2 ** 32;
  view.setUint32(offset + 2, hi, false);
  view.setUint32(offset + 6, lo, false);
}

/** AIFF (big-endian PCM) writer, 16 or 24 bit, with optional TPDF dither at 16 bit. */
export function encodeAiff(channels: readonly Float32Array[], sampleRate: number, options: { bitDepth?: 16 | 24; dither?: boolean; metadata?: AudioMetadata } = {}): Uint8Array {
  const bitDepth = options.bitDepth ?? 24;
  const numChannels = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytes = bitDepth / 8;
  const dataBytes = frames * numChannels * bytes;
  const enc = new TextEncoder();
  const name = options.metadata?.title ? enc.encode(options.metadata.title) : new Uint8Array(0);
  const nameChunk = name.length ? 8 + name.length + (name.length & 1) : 0;
  const total = 12 + 26 + nameChunk + 16 + dataBytes;
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  const tag = (o: number, s: string) => {
    for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i);
  };
  tag(0, 'FORM');
  v.setUint32(4, total - 8, false);
  tag(8, 'AIFF');
  tag(12, 'COMM');
  v.setUint32(16, 18, false);
  v.setUint16(20, numChannels, false);
  v.setUint32(22, frames, false);
  v.setUint16(26, bitDepth, false);
  writeExtended(v, 28, sampleRate);
  let o = 38;
  if (nameChunk) {
    tag(o, 'NAME');
    v.setUint32(o + 4, name.length, false);
    out.set(name, o + 8);
    o += nameChunk;
  }
  tag(o, 'SSND');
  v.setUint32(o + 4, 8 + dataBytes, false);
  v.setUint32(o + 8, 0, false);
  v.setUint32(o + 12, 0, false);
  o += 16;
  let seed = 0x2545f491;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const x = channels[c]![i]!;
      if (bitDepth === 16) {
        const d = options.dither ? rand() - rand() : 0;
        const s = Math.max(-32768, Math.min(32767, Math.round(x * 32767 + d)));
        v.setInt16(o, s, false);
      } else {
        const s = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607)));
        out[o] = (s >> 16) & 0xff;
        out[o + 1] = (s >> 8) & 0xff;
        out[o + 2] = s & 0xff;
      }
      o += bytes;
    }
  }
  return out;
}

/** Reads an 80-bit IEEE extended float (AIFF sample rate field). */
function readExtended(view: DataView, offset: number): number {
  const exponent = view.getUint16(offset, false) & 0x7fff;
  const hi = view.getUint32(offset + 2, false);
  const lo = view.getUint32(offset + 6, false);
  if (exponent === 0 && hi === 0 && lo === 0) return 0;
  return (hi * 2 ** 32 + lo) * 2 ** (exponent - 16383 - 63);
}

/** AIFF and uncompressed AIFF-C ("NONE"/"sowt"/"fl32") reader. */
export function decodeAiff(bytes: Uint8Array): WavData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));
  if (bytes.byteLength < 12 || tag(0) !== 'FORM' || (tag(8) !== 'AIFF' && tag(8) !== 'AIFC')) throw new Error('Not an AIFF file');
  let numChannels = 0;
  let frames = 0;
  let bitDepth = 16;
  let sampleRate = 44100;
  let compression = 'NONE';
  let dataOffset = -1;
  for (let o = 12; o + 8 <= bytes.byteLength; ) {
    const id = tag(o);
    const size = view.getUint32(o + 4, false);
    if (id === 'COMM') {
      numChannels = view.getUint16(o + 8, false);
      frames = view.getUint32(o + 10, false);
      bitDepth = view.getUint16(o + 14, false);
      sampleRate = readExtended(view, o + 16);
      if (tag(8) === 'AIFC' && size >= 22) compression = tag(o + 26);
    } else if (id === 'SSND') {
      dataOffset = o + 16 + view.getUint32(o + 8, false);
    }
    o += 8 + size + (size & 1);
  }
  if (numChannels < 1 || dataOffset < 0) throw new Error('AIFF file has no audio data');
  const little = compression === 'sowt';
  const float = compression === 'fl32' || compression === 'FL32';
  if (!['NONE', 'none', 'sowt', 'fl32', 'FL32', 'twos'].includes(compression)) throw new Error(`Unsupported AIFF-C compression ${compression}`);
  const bytesPerSample = float ? 4 : Math.ceil(bitDepth / 8);
  frames = Math.min(frames, Math.floor((bytes.byteLength - dataOffset) / (bytesPerSample * numChannels)));
  const channels = Array.from({ length: numChannels }, () => new Float32Array(frames));
  let o = dataOffset;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let x: number;
      if (float) x = view.getFloat32(o, little);
      else if (bytesPerSample === 1) x = view.getInt8(o) / 128;
      else if (bytesPerSample === 2) x = view.getInt16(o, little) / 32768;
      else if (bytesPerSample === 3) {
        const b0 = view.getUint8(o), b1 = view.getUint8(o + 1), b2 = view.getUint8(o + 2);
        x = (little ? (b0 | (b1 << 8) | (b2 << 16)) << 8 : ((b0 << 24) | (b1 << 16) | (b2 << 8))) / 2147483648;
      } else x = view.getInt32(o, little) / 2147483648;
      channels[c]![i] = x;
      o += bytesPerSample;
    }
  }
  return { sampleRate: Math.round(sampleRate), channels, bitDepth: float ? 32 : bitDepth };
}

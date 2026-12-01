/** Minimal WAV encoder and decoder (PCM 16/24-bit and 32-bit float). Pure functions, no I/O. */

export interface WavData {
  sampleRate: number;
  channels: Float32Array[];
  bitDepth: number;
}

export interface WavOptions {
  bitDepth?: 16 | 24 | 32;
  /** TPDF dither for 16-bit output. Seeded so exports are reproducible. */
  dither?: boolean;
}

export function encodeWav(channels: readonly Float32Array[], sampleRate: number, options: WavOptions = {}): Uint8Array {
  const bitDepth = options.bitDepth ?? 24;
  const float = bitDepth === 32;
  const numChannels = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const dataBytes = frames * numChannels * bytesPerSample;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);

  let seed = 0x2545f491;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  let o = 44;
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

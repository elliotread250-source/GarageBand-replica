import type { AudioMetadata } from '@gbr/engine';

/** ID3v2.3 tag with title, artist, composer and album (UTF-16 text frames). Prepended to MP3 exports. */
export function id3Tag(meta: AudioMetadata): Uint8Array {
  const frames: Uint8Array[] = [];
  const add = (id: string, text: string | undefined) => {
    if (!text) return;
    // Encoding byte 1 = UTF-16 with BOM.
    const body = new Uint8Array(1 + 2 + text.length * 2);
    body[0] = 1;
    body[1] = 0xff;
    body[2] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      body[3 + i * 2] = c & 0xff;
      body[4 + i * 2] = c >> 8;
    }
    const frame = new Uint8Array(10 + body.length);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    new DataView(frame.buffer).setUint32(4, body.length, false);
    frame.set(body, 10);
    frames.push(frame);
  };
  add('TIT2', meta.title);
  add('TPE1', meta.artist);
  add('TCOM', meta.composer);
  add('TALB', meta.album);
  add('TSSE', 'GarageBand Replica');
  const size = frames.reduce((a, f) => a + f.length, 0);
  const out = new Uint8Array(10 + size);
  out.set([0x49, 0x44, 0x33, 3, 0, 0], 0);
  // Synchsafe size (7 bits per byte).
  out[6] = (size >> 21) & 0x7f;
  out[7] = (size >> 14) & 0x7f;
  out[8] = (size >> 7) & 0x7f;
  out[9] = size & 0x7f;
  let o = 10;
  for (const f of frames) {
    out.set(f, o);
    o += f.length;
  }
  return out;
}

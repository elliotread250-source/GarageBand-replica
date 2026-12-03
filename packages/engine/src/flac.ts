/**
 * FLAC encoder (lossless): fixed linear predictors (orders 0-4) chosen per subframe, partitioned Rice coding of
 * the residual, 4096-sample blocks, 16- or 24-bit. Streams carry STREAMINFO and a Vorbis comment block with the
 * song's metadata. Plain TypeScript, so exports need no native code.
 */

class BitWriter {
  private buf: Uint8Array;
  private pos = 0;
  private acc = 0;
  private bits = 0;
  constructor(size = 1 << 16) {
    this.buf = new Uint8Array(size);
  }
  private ensure(n: number): void {
    if (this.pos + n < this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.pos + n + 1024));
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  }
  /** Writes the low `n` bits of `value` (n <= 32), most significant first. */
  write(value: number, n: number): void {
    if (n === 0) return;
    if (n > 24) {
      this.write(Math.floor(value / 0x1000000) & ((1 << (n - 24)) - 1), n - 24);
      this.write(value & 0xffffff, 24);
      return;
    }
    this.acc = (this.acc * (1 << n)) + (value & ((1 << n) - 1));
    this.bits += n;
    this.ensure(4);
    while (this.bits >= 8) {
      this.bits -= 8;
      this.buf[this.pos++] = Math.floor(this.acc / (1 << this.bits)) & 0xff;
      this.acc &= (1 << this.bits) - 1;
    }
  }
  /** `n` zero bits then a one: the unary part of a Rice code. */
  unary(n: number): void {
    while (n >= 24) {
      this.write(0, 24);
      n -= 24;
    }
    this.write(1, n + 1);
  }
  align(): void {
    if (this.bits > 0) this.write(0, 8 - this.bits);
  }
  get length(): number {
    return this.pos;
  }
  bytes(from = 0, to = this.pos): Uint8Array {
    return this.buf.subarray(from, to);
  }
  appendBytes(b: Uint8Array): void {
    this.align();
    this.ensure(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
  result(): Uint8Array {
    this.align();
    return this.buf.slice(0, this.pos);
  }
}

function crc8(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
  }
  return crc;
}
function crc16(data: Uint8Array): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** The frame number as FLAC's UTF-8-like variable-length code. */
function utf8Number(n: number): number[] {
  if (n < 0x80) return [n];
  if (n < 0x800) return [0xc0 | (n >> 6), 0x80 | (n & 0x3f)];
  if (n < 0x10000) return [0xe0 | (n >> 12), 0x80 | ((n >> 6) & 0x3f), 0x80 | (n & 0x3f)];
  if (n < 0x200000) return [0xf0 | (n >> 18), 0x80 | ((n >> 12) & 0x3f), 0x80 | ((n >> 6) & 0x3f), 0x80 | (n & 0x3f)];
  return [0xf8 | (n >> 24), 0x80 | ((n >> 18) & 0x3f), 0x80 | ((n >> 12) & 0x3f), 0x80 | ((n >> 6) & 0x3f), 0x80 | (n & 0x3f)];
}

/** Residual of the fixed predictor of `order` (0..4) for x[order..n). */
function fixedResidual(x: Int32Array, n: number, order: number, out: Int32Array): void {
  for (let i = order; i < n; i++) {
    let p = 0;
    switch (order) {
      case 1: p = x[i - 1]!; break;
      case 2: p = 2 * x[i - 1]! - x[i - 2]!; break;
      case 3: p = 3 * x[i - 1]! - 3 * x[i - 2]! + x[i - 3]!; break;
      case 4: p = 4 * x[i - 1]! - 6 * x[i - 2]! + 4 * x[i - 3]! - x[i - 4]!; break;
    }
    out[i] = x[i]! - p;
  }
}

const zig = (r: number) => (r >= 0 ? 2 * r : -2 * r - 1);

interface Plan {
  order: number;
  partitionOrder: number;
  params: number[];
  bits: number;
}

/** Estimated bits of a Rice code with parameter k for `count` values summing to `sum` (zig-zag mapped). */
const riceEstimate = (count: number, sum: number, k: number) => count * (k + 1) + sum / (1 << k);

/**
 * Chooses the partition order and Rice parameters from sums over 16-sample chunks (the smallest partitions), so a
 * block costs one pass over its residual whatever the number of partition orders tried.
 */
function planResidual(res: Int32Array, n: number, order: number, maxParam: number, chunks: Float64Array): Plan {
  const CH = 16;
  const nChunks = Math.ceil(n / CH);
  for (let c = 0; c < nChunks; c++) {
    let sum = 0;
    const to = Math.min(n, (c + 1) * CH);
    for (let i = Math.max(order, c * CH); i < to; i++) sum += zig(res[i]!);
    chunks[c] = sum;
  }
  // Partition orders whose partitions are whole chunks and longer than the warm-up.
  let maxPo = 0;
  while (maxPo < 8 && n % (1 << (maxPo + 1)) === 0 && (n >> (maxPo + 1)) % CH === 0 && n >> (maxPo + 1) > order) maxPo++;
  let best: Plan | null = null;
  for (let po = 0; po <= maxPo; po++) {
    const parts = 1 << po;
    const size = n >> po;
    const perPart = po === 0 ? nChunks : size / CH;
    let bits = 0;
    const params: number[] = [];
    for (let p = 0; p < parts; p++) {
      let sum = 0;
      for (let c = p * perPart; c < (p + 1) * perPart; c++) sum += chunks[c]!;
      const count = size - (p === 0 ? order : 0);
      const mean = sum / Math.max(1, count);
      let k = mean > 1 ? Math.min(maxParam, Math.max(0, Math.floor(Math.log2(mean)))) : 0;
      let b = riceEstimate(count, sum, k);
      for (const alt of [k - 1, k + 1]) {
        if (alt < 0 || alt > maxParam) continue;
        const ab = riceEstimate(count, sum, alt);
        if (ab < b) {
          b = ab;
          k = alt;
        }
      }
      params.push(k);
      bits += b + (maxParam > 14 ? 5 : 4);
    }
    if (!best || bits < best.bits) best = { order, partitionOrder: po, params, bits };
  }
  return best!;
}

function writeSubframe(w: BitWriter, x: Int32Array, n: number, bps: number, scratch: Int32Array, chunks: Float64Array): void {
  // Silence or a held value: a constant subframe.
  let constant = true;
  for (let i = 1; i < n && constant; i++) if (x[i] !== x[0]) constant = false;
  if (constant) {
    w.write(0, 1);
    w.write(0, 6);
    w.write(0, 1);
    w.write(x[0]! & ((1 << bps) - 1 || 0xffffffff), bps);
    return;
  }
  const maxParam = bps > 16 ? 30 : 14;
  let best: Plan | null = null;
  let bestRes: Int32Array | null = null;
  for (let order = 0; order <= Math.min(4, n - 1); order++) {
    const res = order === 0 ? x : scratch;
    if (order > 0) fixedResidual(x, n, order, scratch);
    const plan = planResidual(res, n, order, maxParam, chunks);
    plan.bits += order * bps;
    if (!best || plan.bits < best.bits) {
      best = plan;
      bestRes = order === 0 ? x : new Int32Array(scratch.subarray(0, n));
    }
  }
  if (!best || best.bits >= n * bps) {
    // Verbatim is smaller (noise).
    w.write(0, 1);
    w.write(1, 6);
    w.write(0, 1);
    for (let i = 0; i < n; i++) w.write(x[i]! < 0 ? x[i]! + 2 ** bps : x[i]!, bps);
    return;
  }
  const res = bestRes!;
  const rice2 = best.params.some((k) => k > 14);
  w.write(0, 1);
  w.write(8 | best.order, 6);
  w.write(0, 1);
  for (let i = 0; i < best.order; i++) w.write(x[i]! < 0 ? x[i]! + 2 ** bps : x[i]!, bps);
  w.write(rice2 ? 1 : 0, 2);
  w.write(best.partitionOrder, 4);
  const size = n >> best.partitionOrder;
  best.params.forEach((k, p) => {
    w.write(k, rice2 ? 5 : 4);
    const from = p === 0 ? best!.order : p * size;
    const to = (p + 1) * size;
    for (let i = from; i < to; i++) {
      const u = zig(res[i]!);
      w.unary(Math.floor(u / (1 << k)));
      if (k > 0) w.write(u % (1 << k), k);
    }
  });
}

export interface FlacOptions {
  bitDepth: 16 | 24;
  metadata?: { title?: string; artist?: string; album?: string; composer?: string };
}

function vorbisComment(meta: FlacOptions['metadata']): Uint8Array {
  const enc = new TextEncoder();
  const vendor = enc.encode('GarageBand Replica');
  const fields = Object.entries({ TITLE: meta?.title, ARTIST: meta?.artist, ALBUM: meta?.album, COMPOSER: meta?.composer })
    .filter(([, v]) => v)
    .map(([k, v]) => enc.encode(`${k}=${v}`));
  const size = 4 + vendor.length + 4 + fields.reduce((a, f) => a + 4 + f.length, 0);
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  let o = 0;
  dv.setUint32(o, vendor.length, true);
  out.set(vendor, (o += 4));
  o += vendor.length;
  dv.setUint32(o, fields.length, true);
  o += 4;
  for (const f of fields) {
    dv.setUint32(o, f.length, true);
    out.set(f, o + 4);
    o += 4 + f.length;
  }
  return out;
}

/** Encodes channels (-1..1 floats) as a FLAC file. */
export function encodeFlac(channels: readonly Float32Array[], sampleRate: number, options: FlacOptions): Uint8Array {
  const bps = options.bitDepth;
  const nch = channels.length;
  const total = channels[0]?.length ?? 0;
  const block = 4096;
  const scale = bps === 16 ? 32767 : 8388607;
  const w = new BitWriter(Math.max(1 << 16, total * nch * (bps / 8)));
  w.appendBytes(new TextEncoder().encode('fLaC'));
  // STREAMINFO.
  w.write(0, 1);
  w.write(0, 7);
  w.write(34, 24);
  w.write(block, 16);
  w.write(block, 16);
  w.write(0, 24);
  w.write(0, 24);
  w.write(sampleRate, 20);
  w.write(nch - 1, 3);
  w.write(bps - 1, 5);
  w.write(Math.floor(total / 2 ** 32), 4);
  w.write(total >>> 0, 32);
  for (let i = 0; i < 16; i++) w.write(0, 8);
  // VORBIS_COMMENT (last metadata block).
  const comment = vorbisComment(options.metadata);
  w.write(1, 1);
  w.write(4, 7);
  w.write(comment.length, 24);
  w.appendBytes(comment);

  const x = new Int32Array(block);
  const scratch = new Int32Array(block);
  const chunks = new Float64Array(block / 16 + 1);
  const rateCode = sampleRate === 44100 ? 9 : sampleRate === 48000 ? 10 : sampleRate === 96000 ? 11 : 0;
  for (let start = 0, frame = 0; start < total; start += block, frame++) {
    const n = Math.min(block, total - start);
    const frameStart = w.length;
    w.write(0x3ffe, 14);
    w.write(0, 1);
    w.write(0, 1);
    const sizeCode = n === 4096 ? 12 : n <= 256 ? 6 : 7;
    w.write(sizeCode, 4);
    w.write(rateCode, 4);
    w.write(nch - 1, 4);
    w.write(bps === 16 ? 4 : 6, 3);
    w.write(0, 1);
    for (const b of utf8Number(frame)) w.write(b, 8);
    if (sizeCode === 6) w.write(n - 1, 8);
    else if (sizeCode === 7) w.write(n - 1, 16);
    w.write(crc8(w.bytes(frameStart)), 8);
    for (let c = 0; c < nch; c++) {
      const src = channels[c]!;
      for (let i = 0; i < n; i++) {
        const v = src[start + i]!;
        x[i] = Math.max(-scale - 1, Math.min(scale, Math.round((v > 1 ? 1 : v < -1 ? -1 : v) * scale)));
      }
      writeSubframe(w, x, n, bps, scratch, chunks);
    }
    w.align();
    w.write(crc16(w.bytes(frameStart)), 16);
  }
  return w.result();
}

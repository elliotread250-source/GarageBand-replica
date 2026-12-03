/**
 * Writes a minimal SoundFont 2 file. Used by tests to exercise the parser and
 * sampler without the 148 MB General MIDI SoundFont.
 */
export interface TestSample {
  name: string;
  data: Int16Array;
  sampleRate: number;
  originalPitch: number;
  loopStart: number;
  loopEnd: number;
}

export interface TestZone {
  sample: number;
  keyLo?: number;
  keyHi?: number;
  velLo?: number;
  velHi?: number;
  /** Extra instrument generators [oper, amount]. */
  gens?: [number, number][];
}

export interface TestPreset {
  name: string;
  bank: number;
  program: number;
  zones: TestZone[];
  /** Preset-level generators added to every zone [oper, amount]. */
  presetGens?: [number, number][];
}

class Writer {
  private parts: Uint8Array[] = [];
  u8(v: number) {
    this.parts.push(Uint8Array.of(v & 0xff));
  }
  u16(v: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    this.parts.push(b);
  }
  i16(v: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, v, true);
    this.parts.push(b);
  }
  u32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    this.parts.push(b);
  }
  str(s: string, len: number) {
    const b = new Uint8Array(len);
    for (let i = 0; i < Math.min(len, s.length); i++) b[i] = s.charCodeAt(i);
    this.parts.push(b);
  }
  bytes(b: Uint8Array) {
    this.parts.push(b);
  }
  done(): Uint8Array {
    const total = this.parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

function chunk(id: string, body: Uint8Array): Uint8Array {
  const w = new Writer();
  w.str(id, 4);
  w.u32(body.length);
  w.bytes(body);
  if (body.length & 1) w.u8(0);
  return w.done();
}

function list(type: string, ...items: Uint8Array[]): Uint8Array {
  const w = new Writer();
  w.str(type, 4);
  for (const i of items) w.bytes(i);
  return chunk('LIST', w.done());
}

export function buildSf2(samples: TestSample[], presets: TestPreset[], name = 'Test Font'): Uint8Array {
  // Sample data, each followed by 46 zero samples as the spec requires.
  const sm = new Writer();
  const headers: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const s of samples) {
    headers.push({ start: cursor, end: cursor + s.data.length });
    sm.bytes(new Uint8Array(s.data.buffer, s.data.byteOffset, s.data.byteLength));
    sm.bytes(new Uint8Array(46 * 2));
    cursor += s.data.length + 46;
  }
  const inst = new Writer();
  const ibag = new Writer();
  const igen = new Writer();
  const phdr = new Writer();
  const pbag = new Writer();
  const pgen = new Writer();
  let ibagIndex = 0;
  let igenIndex = 0;
  let pbagIndex = 0;
  let pgenIndex = 0;
  presets.forEach((p, pi) => {
    inst.str(p.name, 20);
    inst.u16(ibagIndex);
    for (const z of p.zones) {
      ibag.u16(igenIndex);
      ibag.u16(0);
      ibagIndex++;
      const gens: [number, number][] = [];
      if (z.keyLo !== undefined) gens.push([43, (z.keyLo & 0xff) | ((z.keyHi ?? 127) << 8)]);
      if (z.velLo !== undefined) gens.push([44, (z.velLo & 0xff) | ((z.velHi ?? 127) << 8)]);
      for (const g of z.gens ?? []) gens.push(g);
      gens.push([53, z.sample]);
      for (const [oper, amount] of gens) {
        igen.u16(oper);
        if (oper === 43 || oper === 44) igen.u16(amount);
        else igen.i16(amount);
        igenIndex++;
      }
    }
    phdr.str(p.name, 20);
    phdr.u16(p.program);
    phdr.u16(p.bank);
    phdr.u16(pbagIndex);
    phdr.u32(0);
    phdr.u32(0);
    phdr.u32(0);
    pbag.u16(pgenIndex);
    pbag.u16(0);
    pbagIndex++;
    for (const [oper, amount] of p.presetGens ?? []) {
      pgen.u16(oper);
      pgen.i16(amount);
      pgenIndex++;
    }
    pgen.u16(41);
    pgen.u16(pi);
    pgenIndex++;
  });
  // Terminal records.
  inst.str('EOI', 20);
  inst.u16(ibagIndex);
  ibag.u16(igenIndex);
  ibag.u16(0);
  igen.u32(0);
  phdr.str('EOP', 20);
  for (let i = 0; i < 3; i++) phdr.u16(i === 2 ? pbagIndex : 0);
  for (let i = 0; i < 3; i++) phdr.u32(0);
  pbag.u16(pgenIndex);
  pbag.u16(0);
  pgen.u32(0);
  const pmod = new Uint8Array(10);
  const imod = new Uint8Array(10);
  const shdr = new Writer();
  samples.forEach((s, i) => {
    const h = headers[i]!;
    shdr.str(s.name, 20);
    shdr.u32(h.start);
    shdr.u32(h.end);
    shdr.u32(h.start + s.loopStart);
    shdr.u32(h.start + s.loopEnd);
    shdr.u32(s.sampleRate);
    shdr.u8(s.originalPitch);
    shdr.u8(0);
    shdr.u16(0);
    shdr.u16(1);
  });
  shdr.str('EOS', 20);
  shdr.bytes(new Uint8Array(26));

  const info = list('INFO', chunk('ifil', Uint8Array.of(2, 0, 1, 0)), chunk('INAM', new TextEncoder().encode(`${name}\0`)));
  const sdta = list('sdta', chunk('smpl', sm.done()));
  const pdta = list('pdta', chunk('phdr', phdr.done()), chunk('pbag', pbag.done()), chunk('pmod', pmod), chunk('pgen', pgen.done()), chunk('inst', inst.done()), chunk('ibag', ibag.done()), chunk('imod', imod), chunk('igen', igen.done()), chunk('shdr', shdr.done()));
  const body = new Writer();
  body.str('sfbk', 4);
  body.bytes(info);
  body.bytes(sdta);
  body.bytes(pdta);
  return chunk('RIFF', body.done());
}

/** A looped sine wave sample: one exact period repeated, so the loop is seamless. */
export function sineSample(name: string, hz: number, originalPitch: number, seconds = 0.5, sampleRate = 44100): TestSample {
  // Choose a whole number of periods that fits an integer number of samples closely.
  const period = sampleRate / hz;
  const periods = Math.max(1, Math.round(2000 / period));
  const loopLen = Math.round(period * periods);
  const total = Math.max(loopLen * 2, Math.round(seconds * sampleRate));
  const data = new Int16Array(total);
  for (let i = 0; i < total; i++) data[i] = Math.round(Math.sin((2 * Math.PI * periods * (i % loopLen)) / loopLen) * 30000);
  return { name, data, sampleRate, originalPitch, loopStart: total - loopLen, loopEnd: total };
}

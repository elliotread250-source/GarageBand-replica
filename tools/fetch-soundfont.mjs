// Fetches the General MIDI SoundFont bundled with the app: FluidR3_GM.sf2 (MIT, Frank Wen and Toby Smithe),
// from Debian's original source tarball, pinned by SHA-256. Writes it, with its licence, to
// apps/desktop/resources/content/soundfonts/. Usage:
//   node tools/fetch-soundfont.mjs                 download from the Debian mirror
//   node tools/fetch-soundfont.mjs --from <file>   use an already downloaded tarball
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'apps', 'desktop', 'resources', 'content', 'soundfonts');
export const SOURCE = {
  url: 'http://deb.debian.org/debian/pool/main/f/fluid-soundfont/fluid-soundfont_3.1.orig.tar.gz',
  sha256: '2621acaa1c78e4abdb24bdd163230cc577e61276936d6aa6e3180582142f0343',
};
export const FILES = {
  'fluid-soundfont-3.1/FluidR3_GM.sf2': { name: 'FluidR3_GM.sf2', sha256: '74594e8f4250680adf590507a306655a299935343583256f3b722c48a1bc1cb0' },
  'fluid-soundfont-3.1/COPYING': { name: 'FluidR3_GM-COPYING.txt', sha256: null },
};

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

function upToDate() {
  const sf2 = join(outDir, 'FluidR3_GM.sf2');
  if (!existsSync(sf2) || !existsSync(join(outDir, 'FluidR3_GM-COPYING.txt'))) return false;
  return sha(readFileSync(sf2)) === FILES['fluid-soundfont-3.1/FluidR3_GM.sf2'].sha256;
}

/** Minimal ustar reader over a stream of decompressed bytes. Calls onFile(name, Buffer) for wanted entries. */
async function untar(stream, wanted, onFile) {
  let buffer = Buffer.alloc(0);
  let current = null; // { name, size, remaining, chunks }
  let skip = 0;
  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (skip > 0) {
        const n = Math.min(skip, buffer.length);
        buffer = buffer.subarray(n);
        skip -= n;
        if (skip > 0) break;
      }
      if (current) {
        const n = Math.min(current.remaining, buffer.length);
        if (current.chunks) current.chunks.push(buffer.subarray(0, n));
        buffer = buffer.subarray(n);
        current.remaining -= n;
        if (current.remaining > 0) break;
        if (current.chunks) onFile(current.name, Buffer.concat(current.chunks));
        skip = (512 - (current.size % 512)) % 512;
        current = null;
        continue;
      }
      if (buffer.length < 512) break;
      const header = buffer.subarray(0, 512);
      buffer = buffer.subarray(512);
      if (header.every((b) => b === 0)) continue;
      const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
      const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '');
      const size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
      const full = prefix ? `${prefix}/${name}` : name;
      current = { name: full, size, remaining: size, chunks: wanted.has(full) ? [] : null };
      if (size === 0) {
        if (current.chunks) onFile(full, Buffer.alloc(0));
        current = null;
      }
    }
  }
}

async function main() {
  if (upToDate()) {
    console.log('SoundFont already present and verified.');
    return;
  }
  const fromIndex = process.argv.indexOf('--from');
  let source;
  const hash = createHash('sha256');
  if (fromIndex > 0) {
    source = createReadStream(process.argv[fromIndex + 1]);
  } else {
    console.log(`Downloading ${SOURCE.url}`);
    const res = await fetch(SOURCE.url);
    if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
    source = Readable.fromWeb(res.body);
  }
  source.on('data', (c) => hash.update(c));
  mkdirSync(outDir, { recursive: true });
  const found = new Set();
  await untar(source.pipe(createGunzip()), new Set(Object.keys(FILES)), (name, data) => {
    const spec = FILES[name];
    if (spec.sha256 && sha(data) !== spec.sha256) throw new Error(`${spec.name} checksum mismatch`);
    const target = join(outDir, spec.name);
    writeFileSync(`${target}.part`, data);
    renameSync(`${target}.part`, target);
    found.add(name);
  });
  const archiveHash = hash.digest('hex');
  if (archiveHash !== SOURCE.sha256) throw new Error(`Archive checksum mismatch: ${archiveHash}`);
  for (const name of Object.keys(FILES)) if (!found.has(name)) throw new Error(`${name} not found in the archive`);
  console.log(`SoundFont written to ${outDir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

// Renders the original app icon to build/icon.ico (16-256 px) and build/icon.png (512 px).
// Run with: pnpm icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'apps', 'desktop', 'build');

// Same geometry as apps/desktop/src/renderer/src/components/AppIcon.tsx.
export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3a3d"/><stop offset="1" stop-color="#1f1f21"/></linearGradient>
    <linearGradient id="pick" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b9bff"/><stop offset="1" stop-color="#0a6fd6"/></linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <path d="M32 55c-4 0-17-17-19-28C11 16 20 9 32 9s21 7 19 18c-2 11-15 28-19 28z" fill="url(#pick)"/>
  <g fill="#f2f2f7">
    <rect x="19" y="22" width="3.6" height="10" rx="1.8"/>
    <rect x="24.6" y="17" width="3.6" height="20" rx="1.8"/>
    <rect x="30.2" y="14" width="3.6" height="28" rx="1.8"/>
    <rect x="35.8" y="18" width="3.6" height="19" rx="1.8"/>
    <rect x="41.4" y="22" width="3.6" height="10" rx="1.8"/>
  </g>
</svg>`;

function renderPng(size) {
  return new Resvg(ICON_SVG, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

/** Builds an .ico whose entries are PNG-compressed images (valid on Windows Vista and later). */
export function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + 16 * images.length;
  for (const { size, png } of images) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(outDir, { recursive: true });
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  writeFileSync(join(outDir, 'icon.ico'), buildIco(sizes.map((size) => ({ size, png: renderPng(size) }))));
  writeFileSync(join(outDir, 'icon.png'), renderPng(512));
  console.log(`Wrote icon.ico (${sizes.join(', ')} px) and icon.png to ${outDir}`);
}

// Prints the CHANGELOG.md section for a tag (e.g. v0.1.0), plus install notes.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const tag = (process.argv[2] ?? '').replace(/^v/, '');
const changelog = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'CHANGELOG.md'), 'utf8');
const lines = changelog.split(/\r?\n/);
const start = lines.findIndex((l) => l.startsWith(`## ${tag}`) || l.startsWith(`## [${tag}]`));
let body = `Release ${tag}.`;
if (start >= 0) {
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  body = rest.slice(0, end < 0 ? rest.length : end).join('\n').trim();
}
console.log(`${body}

### Install

Download \`GarageBand-Replica-Setup-${tag}.exe\` and run it. It installs for the current user only and needs no administrator rights.
The installer is not code-signed, so Windows SmartScreen may show "Windows protected your PC". Choose "More info", then "Run anyway".
Checksums are in \`SHA256SUMS.txt\`.

GarageBand Replica is an independent, unofficial project. It is not affiliated with, endorsed by or sponsored by Apple Inc. GarageBand is a trademark of Apple Inc.`);

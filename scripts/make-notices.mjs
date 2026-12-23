// Writes THIRD-PARTY-NOTICES.txt (licences of everything shipped inside the app).
//   node scripts/make-notices.mjs <output file>
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/make-notices.mjs <output file>');
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages;
const read = (file) => fs.readFileSync(file, 'utf8').trim();

const parts = [
  `ENTRELIGNES - LICENCES
======================

Entrelignes is open source under the MIT licence. It is based on AozoraVoice
(https://github.com/sukesan666/AozoraVoice), also under the MIT licence.

${read('LICENSE')}`,
  `FFMPEG (audio converter)
------------------------
This app contains an unmodified ffmpeg 8.0 program, run as a separate process.
ffmpeg is free software under the GNU General Public License, version 2 or
later; the text of version 3 is at the end of this file. It comes with no warranty.
Built by Martin Riedl: https://ffmpeg.martin-riedl.de
Source code: https://ffmpeg.org/releases/ffmpeg-8.0.tar.xz
Build scripts and the libraries it includes: https://git.martin-riedl.de/ffmpeg/build-script
If you cannot get the source there, ask the person who gave you this app.`,
  `DICTIONARIES
------------
${read('resources/dictionaries/ATTRIBUTION.md')}`,
  `ELECTRON AND CHROMIUM
---------------------
See LICENSE.electron.txt and LICENSES.chromium.html in the app's Resources folder.`,
];
for (const file of ['LICENSE-SUDACHI.txt', 'LEGAL-SUDACHIDICT.txt']) {
  parts.push(`${file}\n${'-'.repeat(file.length)}\n${read(`resources/sudachi/${file}`)}`);
}

const missing = [];
for (const [key, info] of Object.entries(lock)) {
  if (!key || info.dev || info.optional || !fs.existsSync(key)) continue;
  const name = key.replace(/^.*node_modules\//, '');
  if (name === 'ffmpeg-static') continue; // its program is replaced, see above
  const files = fs
    .readdirSync(key)
    .filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(key, f)).isFile());
  if (files.length === 0) missing.push(name);
  const title = `${name} ${info.version} (${info.license ?? 'see its page'})`;
  parts.push(
    `${title}\n${'-'.repeat(title.length)}\n${
      files.map((f) => read(path.join(key, f))).join('\n\n') ||
      `Licence named by its author: ${info.license ?? 'not stated'}. https://www.npmjs.com/package/${name}`
    }`,
  );
}
parts.push(`GNU GENERAL PUBLIC LICENSE, VERSION 3 (for ffmpeg)\n${read('node_modules/ffmpeg-static/LICENSE')}`);
fs.writeFileSync(out, `${parts.join('\n\n\n')}\n`);
console.log(`${parts.length} notices; without a licence file: ${missing.join(', ') || 'none'}`);

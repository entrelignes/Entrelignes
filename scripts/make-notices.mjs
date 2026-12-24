// Writes THIRD-PARTY-NOTICES.txt (licences of everything shipped inside the app).
//   node scripts/make-notices.mjs <output file>
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/make-notices.mjs <output file>');
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages;
const read = (file) => fs.readFileSync(file, 'utf8').trim();
const buildScript = read('scripts/build-ffmpeg.sh');
const ffmpegVersion = /FFMPEG_VERSION=(\S+)/.exec(buildScript)[1];
const lameVersion = /LAME_VERSION=(\S+)/.exec(buildScript)[1];

const parts = [
  `ENTRELIGNES - LICENCES
======================

Entrelignes is open source under the MIT licence. It is based on AozoraVoice
(https://github.com/sukesan666/AozoraVoice), also under the MIT licence.

${read('LICENSE')}`,
  `FFMPEG AND LAME (audio converter)
---------------------------------
This app contains a small ffmpeg ${ffmpegVersion} program with LAME ${lameVersion}, for sound only. It is run as a
separate program. Both are free software under the GNU Lesser General Public License, version 2.1
or later; the text is at the end of this file. They come with no warranty, and were not modified.
You may replace the program by your own: Entrelignes.app/Contents/Resources/ffmpeg/ffmpeg
Source code: the packages ffmpeg-${ffmpegVersion}.tar.xz and lame-${lameVersion}.tar.gz are published beside the app at
https://github.com/benoitcollins/Entrelignes/releases
and come from https://ffmpeg.org and https://lame.sourceforge.io
How it was built: scripts/build-ffmpeg.sh in https://github.com/benoitcollins/Entrelignes`,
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

// Packages without a licence file: the usual text of the licence they name, with their author.
const ISC = `Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
function packageLicence(name, info, dir) {
  const pkg = JSON.parse(read(`${dir}/package.json`));
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
  const page = `https://www.npmjs.com/package/${name}`;
  if (info.license === 'ISC' && author) return `Copyright (c) ${author}\n\n${ISC}\n\n${page}`;
  // Some authors put the whole licence at the end of their README.
  const readme = fs.readdirSync(dir).find((f) => /^readme/i.test(f));
  const inReadme = readme && /^#*\s*licen[cs]e\s*\n[\s\S]*Permission is hereby granted[\s\S]*/im.exec(read(path.join(dir, readme)));
  if (inReadme) return `${inReadme[0]}\n\n${page}`;
  missing.push(name);
  return `Licence named by its author: ${info.license ?? 'not stated'}. ${page}`;
}

const missing = [];
for (const [key, info] of Object.entries(lock)) {
  const name = key.replace(/^.*node_modules\//, '');
  // Tailwind is a build tool, but its style sheet ends up in the app.
  const shipped = key && (!info.dev || name === 'tailwindcss');
  if (!shipped || info.optional || !fs.existsSync(key)) continue;
  const files = fs
    .readdirSync(key)
    .filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(key, f)).isFile());
  const title = `${name} ${info.version} (${info.license ?? 'see its page'})`;
  parts.push(
    `${title}\n${'-'.repeat(title.length)}\n${
      files.map((f) => read(path.join(key, f))).join('\n\n') ||
      packageLicence(name, info, key)
    }`,
  );
}
parts.push(`GNU LESSER GENERAL PUBLIC LICENSE, VERSION 2.1 (for ffmpeg and LAME)\n${read('resources/ffmpeg/COPYING.LGPLv2.1.txt')}`);
fs.writeFileSync(out, `${parts.join('\n\n\n')}\n`);
console.log(`${parts.length} notices; without a licence file: ${missing.join(', ') || 'none'}`);

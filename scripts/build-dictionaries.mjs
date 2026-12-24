#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  addKaikkiEntry,
  parseEjdictLine,
} from './dictBuildLib.mjs';

const DEFAULT_SRC = process.env.DICT_SOURCES_DIR || './dict-sources';
const DEFAULT_OUT = 'resources/dictionaries';

const KAIKKI_DICTS = [
  { id: 'fr-en', src: 'fr', gloss: 'en', file: 'kaikki-French.jsonl.gz' },
  { id: 'de-en', src: 'de', gloss: 'en', file: 'kaikki-German.jsonl.gz' },
  { id: 'es-en', src: 'es', gloss: 'en', file: 'kaikki-Spanish.jsonl.gz' },
];

function expandHome(value) {
  if (value === '~') return os.homedir();
  if (value.startsWith('~/')) return path.join(os.homedir(), value.slice(2));
  return value;
}

function parseArgs(argv) {
  let src = DEFAULT_SRC;
  let out = DEFAULT_OUT;
  let only = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const takeValue = () => {
      if (eq >= 0) return arg.slice(eq + 1);
      i += 1;
      if (i >= argv.length) throw new Error(`Missing value for ${key}`);
      return argv[i];
    };
    if (key === '--src') src = takeValue();
    else if (key === '--out') out = takeValue();
    else if (key === '--only') only = takeValue();
    else if (key === '--help' || key === '-h') {
      console.log('Usage: node scripts/build-dictionaries.mjs [--src ./dict-sources] [--out resources/dictionaries] [--only fr] (or set DICT_SOURCES_DIR)');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  const onlySet = only
    ? new Set(
        only
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => {
            if (s === 'fr' || s === 'fr-en') return 'fr-en';
            if (s === 'de' || s === 'de-en') return 'de-en';
            if (s === 'es' || s === 'es-en') return 'es-en';
            if (s === 'en-ja' || s === 'ejdict' || s === 'ja') return 'en-ja';
            throw new Error(`Unknown --only dictionary: ${s}`);
          })
      )
    : null;
  return {
    src: path.resolve(expandHome(src)),
    out: path.resolve(expandHome(out)),
    onlySet,
  };
}

async function* readLines(filePath) {
  const stream = fs.createReadStream(filePath);
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    yield line;
  }
}

async function writeDictionary(outPath, header, entries, forms) {
  async function* jsonChunks() {
    let buffer = '';
    const push = (chunk) => {
      buffer += chunk;
      if (buffer.length >= 65536) {
        const out = buffer;
        buffer = '';
        return out;
      }
      return null;
    };

    const headerJson = JSON.stringify(header).slice(0, -1);
    let ready = push(headerJson);
    if (ready) yield ready;

    ready = push(',"entries":{');
    if (ready) yield ready;
    let first = true;
    for (const [key, value] of Object.entries(entries)) {
      const entry = `${first ? '' : ','}${JSON.stringify(key)}:${JSON.stringify(value)}`;
      first = false;
      ready = push(entry);
      if (ready) yield ready;
    }

    ready = push('},"forms":{');
    if (ready) yield ready;
    first = true;
    for (const [key, value] of Object.entries(forms)) {
      const entry = `${first ? '' : ','}${JSON.stringify(key)}:${JSON.stringify(value)}`;
      first = false;
      ready = push(entry);
      if (ready) yield ready;
    }

    ready = push('}}');
    if (ready) yield ready;
    if (buffer) yield buffer;
  }

  await pipeline(
    Readable.from(jsonChunks(), { objectMode: false }),
    zlib.createGzip({ level: 9 }),
    fs.createWriteStream(outPath)
  );
}

async function buildEjdict(srcDir, outDir) {
  const started = Date.now();
  const ejDir = path.join(srcDir, 'ejdict', 'src');
  if (!fs.existsSync(ejDir)) throw new Error(`EJDict source directory not found: ${ejDir}`);
  const files = fs
    .readdirSync(ejDir)
    .filter((f) => f.endsWith('.txt'))
    .sort();

  const entries = Object.create(null); // no prototype: words like "constructor" must not collide with built-ins
  const forms = Object.create(null);
  for (const file of files) {
    for await (const line of readLines(path.join(ejDir, file))) {
      const parsed = parseEjdictLine(line);
      if (!parsed) continue;
      if (parsed.gloss) {
        entries[parsed.headword] = [[parsed.pos, parsed.gloss]];
      }
      if (parsed.forms.length > 0) {
        forms[parsed.headword] = [parsed.forms[0]];
      }
    }
  }

  const outPath = path.join(outDir, 'en-ja.json.gz');
  await writeDictionary(
    outPath,
    {
      v: 1,
      src: 'en',
      gloss: 'ja',
      source: 'EJDict',
      license: 'CC0',
    },
    entries,
    forms
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(2);
  const bytes = fs.statSync(outPath).size;
  console.log(
    `en-ja: ${Object.keys(entries).length} lemmas, ${Object.keys(forms).length} forms, ${bytes} bytes, ${seconds}s`
  );
}

async function buildKaikki(srcDir, outDir, config) {
  const started = Date.now();
  const sourcePath = path.join(srcDir, config.file);
  if (!fs.existsSync(sourcePath)) throw new Error(`Kaikki source not found: ${sourcePath}`);

  const entries = Object.create(null); // no prototype: words like "constructor" must not collide with built-ins
  const forms = Object.create(null);
  const input = fs.createReadStream(sourcePath).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (!obj || obj.lang_code !== config.src) continue;
    addKaikkiEntry(entries, forms, obj);
  }

  const outPath = path.join(outDir, `${config.id}.json.gz`);
  await writeDictionary(
    outPath,
    {
      v: 1,
      src: config.src,
      gloss: config.gloss,
      source: 'Wiktionary via kaikki.org',
      license: 'CC BY-SA 4.0',
    },
    entries,
    forms
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(2);
  const bytes = fs.statSync(outPath).size;
  console.log(
    `${config.id}: ${Object.keys(entries).length} lemmas, ${Object.keys(forms).length} forms, ${bytes} bytes, ${seconds}s`
  );
}

function writeAttribution(outDir) {
  const content = `# Dictionary attribution

This directory contains compact offline hover dictionaries derived from open data.

## en-ja.json.gz

Derived from **EJDict** (English-Japanese dictionary), released under CC0 1.0 Universal.
- Source: https://github.com/kujirahand/EJDict
- License: CC0 1.0 Universal

## fr-en.json.gz, de-en.json.gz, es-en.json.gz

Derived from Wiktionary content via **kaikki.org**.
- Source: https://kaikki.org
- License: CC BY-SA 4.0 (Wiktionary content is also available under GFDL)
- The derived data in this directory is shared under CC BY-SA 4.0.

Changes were made: entries were reduced to short glosses, inflected forms were extracted, and the data was converted to a compact JSON format.
`;
  fs.writeFileSync(path.join(outDir, 'ATTRIBUTION.md'), content, 'utf8');
}

async function main() {
  const { src, out, onlySet } = parseArgs(process.argv.slice(2));
  fs.mkdirSync(out, { recursive: true });
  writeAttribution(out);

  if (!onlySet || onlySet.has('en-ja')) {
    await buildEjdict(src, out);
  }
  for (const config of KAIKKI_DICTS) {
    if (onlySet && !onlySet.has(config.id)) continue;
    await buildKaikki(src, out, config);
  }
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});

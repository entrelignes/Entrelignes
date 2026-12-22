#!/usr/bin/env node
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import AdmZip from 'adm-zip';
import {
  DEFAULT_ENGINE,
  MAX_NOTE_BYTES,
  backupFileName,
  buildReadingNotesPrompt,
  buildReadingSample,
  collectTranslatedLangs,
  defaultSettingsPath,
  expandHome,
  finalizeNotes,
  lookupWikipediaSources,
  matchBooksByTitle,
  normalizeLanguageTag,
  notesLanguageName,
  parseAppSettingsLibraryFolder,
  parseArgs,
  readLibraryBooks,
  selectTargetLanguages,
  usageText,
  validateNotesAnswer,
  withNotesPackagePath,
  writeNoteWithPolicy,
} from './lib/notesLib.mjs';

const CLAUDE_TIMEOUT_MS = 10 * 60 * 1000;
const OLLAMA_TIMEOUT_MS = 15 * 60 * 1000;

function formatElapsed(ms) {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function log(message) {
  process.stdout.write(`${message}\n`);
}

function warn(message) {
  process.stderr.write(`Warning: ${message}\n`);
}

async function resolveLibraryDir(opts) {
  if (opts.library) return path.resolve(expandHome(opts.library));
  let raw;
  try {
    raw = await fs.readFile(defaultSettingsPath(), 'utf8');
  } catch {
    return null;
  }
  const folder = parseAppSettingsLibraryFolder(raw);
  if (!folder) return null;
  return path.resolve(expandHome(folder));
}

function claudeErrorMessage(err) {
  const detail = String(err?.message ?? err ?? '').trim();
  const hint = 'Try --engine ollama:<model> instead.';
  if (/ENOENT/i.test(detail)) {
    return `The \`claude\` command was not found. Install Claude Code, or ${hint}`;
  }
  if (/not logged in|please log in|login required|authentication|unauthorized|invalid api key|claude login/i.test(detail)) {
    return `Claude is not logged in (${detail}). Log in with \`claude\`, or ${hint}`;
  }
  return `Claude failed: ${detail || 'unknown error'}. ${hint}`;
}

async function callClaude(prompt, opts) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'entrelignes-notes-'));
  const args = ['-p', '--output-format', 'text'];
  if (!opts.noWeb) args.push('--allowedTools', 'WebSearch,WebFetch');
  try {
    return await new Promise((resolve, reject) => {
      let settled = false;
      let stdout = '';
      let stderr = '';
      const child = spawn('claude', args, {
        cwd: tempDir,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      const timer = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        finish(reject, new Error('Claude timed out after 10 minutes.'));
      }, CLAUDE_TIMEOUT_MS);
      child.on('error', (err) => finish(reject, new Error(err?.code === 'ENOENT' ? 'ENOENT' : err?.message ?? String(err))));
      child.stdin.on('error', () => undefined);
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
      child.on('close', (code) => {
        if (code === 0) {
          finish(resolve, stdout);
        } else {
          const message = (stderr || stdout).trim() || `exit code ${code}`;
          finish(reject, new Error(message));
        }
      });
      child.stdin.write(prompt);
      child.stdin.end();
    });
  } catch (err) {
    const message = claudeErrorMessage(err);
    const error = new Error(message);
    error.isEngineError = true;
    throw error;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function callOllama(prompt, opts) {
  const model = opts.engine.slice('ollama:'.length).trim();
  if (!model) throw new Error('Missing model name in --engine ollama:<model>.');
  const url = `${opts.ollamaUrl.replace(/\/+$/, '')}/api/chat`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        stream: false,
        messages: [{ role: 'user', content: prompt }],
        options: { temperature: 0.3, num_ctx: 32768 },
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Ollama returned HTTP ${response.status}${body ? `: ${body.slice(0, 300)}` : ''}`);
    }
    const json = await response.json();
    const content = json?.message?.content;
    if (typeof content !== 'string') throw new Error('Ollama response has no message content.');
    return content;
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Ollama timed out after 15 minutes.');
    }
    if (err instanceof Error && /fetch failed|ECONNREFUSED/i.test(err.message)) {
      throw new Error(`Could not reach Ollama at ${url}. Is Ollama running? (${err.message})`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callEngine(prompt, opts) {
  if (opts.engine === 'claude' || opts.engine === DEFAULT_ENGINE) {
    return callClaude(prompt, opts);
  }
  if (opts.engine.startsWith('ollama:')) {
    return callOllama(prompt, opts);
  }
  throw new Error(`Unknown engine: ${opts.engine}`);
}

async function generateValidatedNotes(prompt, lang, opts) {
  let lastReason = 'unknown error';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = await callEngine(prompt, opts);
    const validation = validateNotesAnswer(raw, lang);
    if (validation.ok) return validation.text;
    lastReason = validation.reason;
    if (attempt === 0) {
      warn(`The answer in ${lang} was rejected (${validation.reason}); asking again once.`);
    }
  }
  throw new Error(`The AI answer in ${lang} could not be used after two attempts (${lastReason}). Nothing was written for ${lang}.`);
}

async function lookupSources(project, langs, opts) {
  const doc = project.document ?? {};
  if (opts.noWeb) {
    log('Web lookup skipped (--no-web).');
    return [];
  }
  const sources = await lookupWikipediaSources({
    title: doc.title ?? '',
    author: doc.author ?? '',
    langs: { bookLang: normalizeLanguageTag(doc.language) ?? 'ja', targetLangs: langs },
    fetchImpl: globalThis.fetch,
    warn,
  });
  if (sources.length === 0) {
    log('No Wikipedia sources found.');
  } else {
    log(`Found ${sources.length} Wikipedia source${sources.length === 1 ? '' : 's'}:`);
    for (const source of sources) log(`  - ${source.title} (${source.lang}) ${source.url}`);
  }
  return sources;
}

function makePromptForLang({ sample, sources, lang, bookLang, firstText, firstLang }) {
  return buildReadingNotesPrompt({
    sample,
    sources,
    targetLang: lang,
    bookLang,
    firstText,
    firstLang,
  });
}

async function runDryRun({ sample, sources, langs, existingLangs, opts }) {
  const pending = langs.filter((lang) => !existingLangs.has(lang) || opts.replace);
  for (const lang of langs) {
    if (existingLangs.has(lang) && !opts.replace) {
      log(`Existing notes/${lang}.md would be kept (use --replace to overwrite).`);
    }
  }
  if (pending.length === 0) {
    log('Nothing to write: all requested notes already exist (use --replace to overwrite).');
    return;
  }
  const lang = pending[0];
  const prompt = makePromptForLang({
    sample,
    sources,
    lang,
    bookLang: sample.language,
    firstText: null,
    firstLang: null,
  });
  log(`--- Prompt for ${lang} (${notesLanguageName(lang)}) ---`);
  log(prompt);
  log('--- End of prompt ---');
  if (pending.length > 1) {
    log(`Further languages (${pending.slice(1).join(', ')}) would reuse the first answer and ask for a natural rewrite in each language.`);
  }
}

async function generateAllLanguages({ sample, sources, langs, opts, existingLangs, readExisting, writeFn, date }) {
  let firstLang = null;
  let firstText = null;
  const startAll = Date.now();
  for (const lang of langs) {
    if (existingLangs.has(lang) && !opts.replace) {
      log(`Keeping existing notes/${lang}.md (use --replace to overwrite).`);
      // The other languages must tell the same facts as the notes that already exist.
      if (firstLang === null) {
        const existing = await readExisting(lang);
        if (existing?.trim()) {
          firstLang = lang;
          firstText = existing;
        }
      }
      continue;
    }
    const start = Date.now();
    const prompt = makePromptForLang({
      sample,
      sources,
      lang,
      bookLang: sample.language,
      firstText: lang === firstLang ? null : firstText,
      firstLang: firstLang,
    });
    const body = await generateValidatedNotes(prompt, lang, opts);
    if (firstLang === null) {
      firstLang = lang;
      firstText = body;
    }
    const text = finalizeNotes({ answer: body, lang, sources, engine: opts.engine, date });
    if (Buffer.byteLength(text, 'utf8') > MAX_NOTE_BYTES) {
      throw new Error(`Notes for ${lang} exceed the ${MAX_NOTE_BYTES} byte limit.`);
    }
    const writtenPath = await writeFn(lang, text);
    log(`Wrote ${writtenPath} (${formatElapsed(Date.now() - start)})`);
  }
  if (firstLang !== null) {
    log(`Done in ${formatElapsed(Date.now() - startAll)}.`);
  }
}

async function listNotesInDir(notesDir) {
  let entries;
  try {
    entries = await fs.readdir(notesDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const langs = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const match = /^([a-z]{2,3})\.md$/.exec(entry.name);
    if (match) langs.push(match[1]);
  }
  langs.sort();
  return langs;
}

async function handleList(opts) {
  const libraryDir = await resolveLibraryDir(opts);
  if (!libraryDir) {
    throw new Error('No library folder configured. Pass --library <folder> or set a folder in the app settings.');
  }
  const books = await readLibraryBooks(libraryDir);
  if (books.length === 0) {
    log(`No books found in ${libraryDir}.`);
    return;
  }
  for (const { folder, project } of books) {
    const doc = project.document ?? {};
    const notes = await listNotesInDir(path.join(folder, 'notes'));
    const lang = normalizeLanguageTag(doc.language) ?? 'ja';
    log(`${doc.title ?? '(untitled)'} — ${doc.author ?? ''} [${lang}] notes: ${notes.length > 0 ? notes.join(', ') : 'none'}`);
  }
}

async function handleLibraryTarget(target, opts) {
  const libraryDir = await resolveLibraryDir(opts);
  if (!libraryDir) {
    throw new Error('No library folder configured. Pass --library <folder> or set a folder in the app settings.');
  }
  const books = await readLibraryBooks(libraryDir);
  const matches = matchBooksByTitle(books, target);
  if (matches.length === 0) {
    throw new Error(`No book matching "${target}" found in ${libraryDir}.`);
  }
  if (matches.length > 1) {
    log(`Several books match "${target}":`);
    matches.forEach(({ project }, index) => {
      const doc = project.document ?? {};
      log(`  ${index + 1}. ${doc.title ?? '(untitled)'} — ${doc.author ?? ''}`);
    });
    log('Please give a more precise title.');
    process.exitCode = 2;
    return;
  }
  const { folder, project } = matches[0];
  const doc = project.document ?? {};
  const bookLang = normalizeLanguageTag(doc.language) ?? 'ja';
  const translatedLangs = collectTranslatedLangs(project);
  const langs = selectTargetLanguages({
    explicitLangs: opts.langs,
    bookLang,
    translatedLangs,
  });
  const notesDir = path.join(folder, 'notes');
  const existing = await listNotesInDir(notesDir);
  const existingLangs = new Set(existing);
  log(`Book: ${doc.title ?? '(untitled)'} — ${doc.author ?? ''}`);
  log(`Notes languages: ${langs.join(', ')}`);
  const sample = buildReadingSample(project);
  const sources = await lookupSources(project, langs, opts);
  if (opts.dryRun) {
    await runDryRun({ sample, sources, langs, existingLangs, opts });
    return;
  }
  const date = new Date().toISOString().slice(0, 10);
  await generateAllLanguages({
    sample,
    sources,
    langs,
    opts,
    existingLangs,
    date,
    readExisting: (lang) => fs.readFile(path.join(notesDir, `${lang}.md`), 'utf8').catch(() => ''),
    writeFn: async (lang, text) => {
      const result = await writeNoteWithPolicy({
        notesDir,
        lang,
        text,
        replace: opts.replace,
        timestamp: new Date().toISOString(),
      });
      if (result.backupPath) log(`Backed up old notes to ${result.backupPath}`);
      return result.path;
    },
  });
}

async function handlePackageTarget(target, opts) {
  let zip;
  try {
    zip = new AdmZip(target);
  } catch {
    throw new Error(`Could not open package file: ${target}`);
  }
  const bookEntry = zip.getEntry('book.json');
  if (!bookEntry) throw new Error('The package has no book.json.');
  let project;
  try {
    project = JSON.parse(bookEntry.getData().toString('utf8'));
  } catch {
    throw new Error('Could not read book.json inside the package.');
  }
  if (!project?.document || !Array.isArray(project.document.lines)) {
    throw new Error('The package book.json has an unexpected format.');
  }
  const manifestEntry = zip.getEntry('manifest.json');
  let manifestTranslated = [];
  if (manifestEntry) {
    try {
      const manifest = JSON.parse(manifestEntry.getData().toString('utf8'));
      if (Array.isArray(manifest.translatedLangs)) {
        manifestTranslated = manifest.translatedLangs;
      }
    } catch {
      // ignore broken manifest
    }
  }
  const existingNotes = {};
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const match = /^notes\/([a-z]{2,3})\.md$/.exec(entry.entryName);
    if (!match) continue;
    try {
      existingNotes[match[1]] = entry.getData().toString('utf8');
    } catch {
      // ignore unreadable notes
    }
  }
  const doc = project.document;
  const bookLang = normalizeLanguageTag(doc.language) ?? 'ja';
  const translatedLangs = Array.from(
    new Set([
      ...collectTranslatedLangs(project),
      ...manifestTranslated.map((lang) => normalizeLanguageTag(lang)).filter(Boolean),
    ]),
  );
  const langs = selectTargetLanguages({
    explicitLangs: opts.langs,
    bookLang,
    translatedLangs,
  });
  const existingLangs = new Set(Object.keys(existingNotes));
  log(`Package: ${doc.title ?? '(untitled)'} — ${doc.author ?? ''}`);
  log(`Notes languages: ${langs.join(', ')}`);
  const sample = buildReadingSample(project);
  const sources = await lookupSources(project, langs, opts);
  if (opts.dryRun) {
    await runDryRun({ sample, sources, langs, existingLangs, opts });
    return;
  }
  const written = new Map();
  const backups = [];
  const date = new Date().toISOString().slice(0, 10);
  await generateAllLanguages({
    sample,
    sources,
    langs,
    opts,
    existingLangs,
    date,
    readExisting: async (lang) => existingNotes[lang] ?? '',
    writeFn: async (lang, text) => {
      if (existingNotes[lang]) {
        backups.push({
          name: `notes/.old/${backupFileName(lang, new Date().toISOString())}`,
          text: existingNotes[lang],
        });
      }
      written.set(lang, text);
      return `${target} → notes/${lang}.md`;
    },
  });
  if (written.size === 0) {
    log('No new notes to write; no package created.');
    return;
  }
  const outPath = withNotesPackagePath(target, (candidate) => fsSync.existsSync(candidate));
  const outZip = new AdmZip();
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const match = /^notes\/([a-z]{2,3})\.md$/.exec(entry.entryName);
    if (match && written.has(match[1])) continue;
    outZip.addFile(entry.entryName, entry.getData());
  }
  for (const backup of backups) {
    outZip.addFile(backup.name, Buffer.from(backup.text, 'utf8'));
  }
  for (const [lang, text] of written.entries()) {
    outZip.addFile(`notes/${lang}.md`, Buffer.from(text, 'utf8'));
  }
  const buffer = outZip.toBuffer();
  await fs.mkdir(path.dirname(path.resolve(outPath)), { recursive: true });
  const tmpPath = `${outPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, buffer);
  try {
    await fs.rename(tmpPath, outPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
  log(`Wrote ${outPath}`);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n\n`);
    process.stderr.write(`${usageText()}\n`);
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    log(usageText());
    return;
  }
  try {
    if (opts.list) {
      await handleList(opts);
      return;
    }
    if (!opts.target) {
      process.stderr.write('Missing book title or .elbook path.\n\n');
      process.stderr.write(`${usageText()}\n`);
      process.exitCode = 1;
      return;
    }
    const target = opts.target;
    let isPackage = /\.elbook$/i.test(target);
    if (!isPackage) {
      try {
        const stat = await fs.stat(expandHome(target));
        if (stat.isFile()) isPackage = true;
      } catch {
        // title lookup
      }
    }
    if (isPackage) {
      await handlePackageTarget(path.resolve(expandHome(target)), opts);
    } else {
      await handleLibraryTarget(target, opts);
    }
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}

void main();

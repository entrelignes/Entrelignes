import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeId } from './libraryService';

export const MAX_NOTE_BYTES = 200 * 1024;
export const MAX_NOTE_FILES = 6;
export const NOTES_DIR_NAME = 'notes';
export const NOTES_TRASH_DIR_NAME = '.trash';

const NOTE_LANG_RE = /^[a-z]{2,3}$/;
const NOTE_CONFLICT_RE = /^([a-z]{2,3})(?: \d+|\.sync-conflict-.*)\.md$/;

export interface WriteNoteOptions {
  /** Content last seen on disk before editing; if disk differs now, back up disk version first. */
  expectedContent?: string;
  /** Root directory that holds `.trash/changed-on-two-macs` (library folder or internal notes root). */
  trashRoot?: string;
  /** Label for the book used in backup filenames. */
  bookLabel?: string;
}

export function isValidNoteLang(value: unknown): value is string {
  return typeof value === 'string' && NOTE_LANG_RE.test(value);
}

export function getInternalNotesDir(userData: string, bookId: string): string {
  return path.join(userData, 'library-notes', sanitizeId(bookId));
}

export function getFolderBookNotesDir(bookFolder: string): string {
  return path.join(bookFolder, NOTES_DIR_NAME);
}

async function listNoteEntries(
  dir: string,
): Promise<Array<{ lang: string; file: string }>> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: Array<{ lang: string; file: string }> = [];
  for (const entry of entries) {
    if (!entry.name.endsWith('.md')) continue;
    const lang = entry.name.slice(0, -3);
    if (!isValidNoteLang(lang)) continue;
    const file = path.join(dir, entry.name);
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > MAX_NOTE_BYTES) continue;
    } catch {
      continue;
    }
    found.push({ lang, file });
  }
  found.sort((a, b) => a.lang.localeCompare(b.lang));
  return found.slice(0, MAX_NOTE_FILES);
}

export async function listNoteConflictFiles(dir: string): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    if (!NOTE_CONFLICT_RE.test(entry.name)) continue;
    const file = path.join(dir, entry.name);
    try {
      const stat = await fs.stat(file);
      if (stat.isFile()) found.push(entry.name);
    } catch {
      continue;
    }
  }
  found.sort((a, b) => a.localeCompare(b));
  return found;
}

export async function listNotes(dir: string): Promise<string[]> {
  const entries = await listNoteEntries(dir);
  return entries.map((entry) => entry.lang);
}

export async function readNotes(dir: string): Promise<Record<string, string>> {
  const entries = await listNoteEntries(dir);
  const result: Record<string, string> = {};
  for (const { lang, file } of entries) {
    try {
      const data = await fs.readFile(file);
      if (data.byteLength > MAX_NOTE_BYTES) continue;
      result[lang] = data.toString('utf8');
    } catch {
      // Ignore unreadable note files.
    }
  }
  return result;
}

async function backupChangedNote(
  trashRoot: string,
  bookLabel: string,
  lang: string,
  diskContent: string,
): Promise<string> {
  const asideDir = path.join(trashRoot, NOTES_TRASH_DIR_NAME, 'changed-on-two-macs');
  await fs.mkdir(asideDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = (bookLabel || 'notes').replace(/[/\\:*?"<>|]/g, '_').trim() || 'notes';
  let target = path.join(asideDir, `${safeLabel} — ${lang} — ${stamp}.md`);
  let counter = 2;
  while (await pathExists(target)) {
    target = path.join(asideDir, `${safeLabel} — ${lang} — ${stamp}-${counter}.md`);
    counter += 1;
  }
  await fs.writeFile(target, diskContent, 'utf8');
  return target;
}

export async function writeNote(
  dir: string,
  lang: string,
  text: string,
  opts?: WriteNoteOptions,
): Promise<void> {
  if (!isValidNoteLang(lang)) {
    throw new Error(`Invalid notes language: ${String(lang)}`);
  }
  if (typeof text !== 'string') {
    throw new Error('Invalid notes text.');
  }
  const targetPath = path.join(dir, `${lang}.md`);
  if (opts?.expectedContent !== undefined) {
    let diskContent = '';
    try {
      diskContent = await fs.readFile(targetPath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }
    if (diskContent !== '' && diskContent !== opts.expectedContent && diskContent !== text) {
      await backupChangedNote(
        opts.trashRoot ?? dir,
        opts.bookLabel ?? path.basename(path.dirname(dir)),
        lang,
        diskContent,
      );
    }
  }
  if (text === '') {
    try {
      await fs.unlink(targetPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') throw err;
    }
    return;
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_NOTE_BYTES) {
    throw new Error('Notes are too large.');
  }
  const existing = await listNotes(dir);
  if (!existing.includes(lang) && existing.length >= MAX_NOTE_FILES) {
    throw new Error('Too many notes files.');
  }
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 8)}.tmp`;
  await fs.writeFile(tmpPath, text, 'utf8');
  try {
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

export async function copyMissingNotes(
  sourceDir: string,
  targetDir: string,
): Promise<string[]> {
  const sourceNotes = await readNotes(sourceDir);
  const copied: string[] = [];
  for (const [lang, text] of Object.entries(sourceNotes)) {
    if (!isValidNoteLang(lang) || !text) continue;
    const targetPath = path.join(targetDir, `${lang}.md`);
    if (await pathExists(targetPath)) continue;
    await writeNote(targetDir, lang, text);
    copied.push(lang);
  }
  return copied;
}

export async function deleteInternalNotes(
  userData: string,
  bookId: string,
): Promise<boolean> {
  const notesRoot = path.join(userData, 'library-notes');
  const source = getInternalNotesDir(userData, bookId);
  try {
    const stat = await fs.stat(source);
    if (!stat.isDirectory()) return false;
  } catch {
    return false;
  }
  const trashDir = path.join(notesRoot, NOTES_TRASH_DIR_NAME);
  await fs.mkdir(trashDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = path.basename(source);
  let target = path.join(trashDir, `${base} — ${stamp}`);
  let counter = 2;
  while (await pathExists(target)) {
    target = path.join(trashDir, `${base} — ${stamp}-${counter}`);
    counter += 1;
  }
  await fs.rename(source, target);
  return true;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

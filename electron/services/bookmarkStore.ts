import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BOOKMARKS_VERSION,
  isValidBookmark,
  mergeActiveBookmarks,
  mergeBookmarkRecords,
  normalizeBookmarkForMachine,
  type Bookmark,
} from '../../src/shared/bookmarks';
import {
  BOOKMARKS_DIR_NAME,
  sanitizeMachineName,
  serializeFolderWrite,
  writeFileAtomic,
} from './bookFolderStore';
import { getMachineName } from './machineName';
import { sanitizeId } from './libraryService';

export interface BookmarkStoreOptions {
  libraryFolder?: string | null;
  userDataDir: string;
  machine?: string;
}

interface ParsedBookmarkFile {
  exists: boolean;
  corrupt: boolean;
  records: Bookmark[];
}

function parseBookmarkRecords(raw: string): Bookmark[] | null {
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; bookmarks?: unknown };
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version !== BOOKMARKS_VERSION || !Array.isArray(parsed.bookmarks)) return null;
    return parsed.bookmarks.filter(isValidBookmark);
  } catch {
    return null;
  }
}

function bookmarksDir(opts: BookmarkStoreOptions): string {
  const root = opts.libraryFolder || opts.userDataDir;
  return path.join(root, BOOKMARKS_DIR_NAME);
}

function machineFileName(machine: string): string {
  return sanitizeMachineName(machine);
}

function conflictName(name: string): boolean {
  return name.includes('.sync-conflict-');
}

async function readOwnFile(filePath: string): Promise<ParsedBookmarkFile> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { exists: false, corrupt: false, records: [] };
    }
    return { exists: true, corrupt: true, records: [] };
  }
  const records = parseBookmarkRecords(raw);
  if (records === null) return { exists: true, corrupt: true, records: [] };
  return { exists: true, corrupt: false, records };
}

async function readAllBookmarkRecords(
  dir: string,
): Promise<{ name: string; path: string; records: Bookmark[] }[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  names.sort();
  const results: { name: string; path: string; records: Bookmark[] }[] = [];
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('.') || conflictName(name)) continue;
    const filePath = path.join(dir, name);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      const raw = await fs.readFile(filePath, 'utf-8');
      const records = parseBookmarkRecords(raw);
      if (records === null) continue;
      results.push({ name, path: filePath, records });
    } catch {
      // ignore unreadable files
    }
  }
  return results;
}

function nextTimestamp(previous?: string): string {
  const now = Date.now();
  const previousTime = previous ? Date.parse(previous) : NaN;
  const ms = Number.isFinite(previousTime) && now <= previousTime ? previousTime + 1 : now;
  return new Date(ms).toISOString();
}

function safeSanitizeId(id: string): string {
  try {
    return sanitizeId(id);
  } catch {
    return id;
  }
}

export async function listBookmarks(
  opts: BookmarkStoreOptions & { bookId?: string },
): Promise<Bookmark[]> {
  const files = await readAllBookmarkRecords(bookmarksDir(opts));
  if (!opts.bookId) {
    return mergeActiveBookmarks(files.map((file) => file.records));
  }
  const targetId = opts.bookId;
  const targetSafeId = safeSanitizeId(targetId);
  return mergeActiveBookmarks(files.map((file) => file.records)).filter(
    (bookmark) =>
      bookmark.bookId === targetId || safeSanitizeId(bookmark.bookId) === targetSafeId,
  );
}

export async function saveBookmark(
  opts: BookmarkStoreOptions,
  input: unknown,
): Promise<Bookmark> {
  const machine = machineFileName(opts.machine ?? getMachineName());
  const dir = bookmarksDir(opts);
  return serializeFolderWrite(async () => {
    await fs.mkdir(dir, { recursive: true });
    const ownPath = path.join(dir, `${machine}.json`);
    const own = await readOwnFile(ownPath);
    if (own.exists && own.corrupt) throw new Error('Bookmark file is unreadable.');
    const base = normalizeBookmarkForMachine(input, machine);
    if (!base || base.deleted) throw new Error('Invalid bookmark.');
    const files = await readAllBookmarkRecords(dir);
    const existing = mergeBookmarkRecords(files.map((file) => file.records)).find(
      (bookmark) => bookmark.id === base.id,
    );
    const now = nextTimestamp(existing?.updatedAt);
    const entry: Bookmark = {
      id: base.id,
      bookId: base.bookId,
      bookTitle: base.bookTitle,
      bookAuthor: base.bookAuthor,
      lineIndex: base.lineIndex,
      excerpt: base.excerpt,
      color: base.color,
      createdAt: existing?.createdAt ?? base.createdAt ?? now,
      updatedAt: now,
      machine,
    };
    if (base.note !== undefined && base.note !== '') entry.note = base.note;
    const ownRecords = mergeBookmarkRecords([own.records]);
    const index = ownRecords.findIndex((bookmark) => bookmark.id === entry.id);
    if (index >= 0) ownRecords[index] = entry;
    else ownRecords.push(entry);
    await writeFileAtomic(
      ownPath,
      JSON.stringify({ version: BOOKMARKS_VERSION, bookmarks: ownRecords }, null, 2),
    );
    return entry;
  });
}

export async function deleteBookmark(
  opts: BookmarkStoreOptions,
  id: string,
): Promise<void> {
  if (typeof id !== 'string' || !id) return;
  const machine = machineFileName(opts.machine ?? getMachineName());
  const dir = bookmarksDir(opts);
  return serializeFolderWrite(async () => {
    await fs.mkdir(dir, { recursive: true });
    const ownPath = path.join(dir, `${machine}.json`);
    const own = await readOwnFile(ownPath);
    if (own.exists && own.corrupt) throw new Error('Bookmark file is unreadable.');
    const files = await readAllBookmarkRecords(dir);
    const existing = mergeBookmarkRecords(files.map((file) => file.records)).find(
      (bookmark) => bookmark.id === id,
    );
    if (!existing || existing.deleted) return;
    const tombstone: Bookmark = {
      ...existing,
      deleted: true,
      updatedAt: nextTimestamp(existing.updatedAt),
      machine,
    };
    const ownRecords = mergeBookmarkRecords([own.records]);
    const index = ownRecords.findIndex((bookmark) => bookmark.id === id);
    if (index >= 0) ownRecords[index] = tombstone;
    else ownRecords.push(tombstone);
    await writeFileAtomic(
      ownPath,
      JSON.stringify({ version: BOOKMARKS_VERSION, bookmarks: ownRecords }, null, 2),
    );
  });
}

export async function saveImportedBookmarks(
  opts: BookmarkStoreOptions,
  bookmarks: readonly unknown[],
): Promise<Bookmark[]> {
  const saved: Bookmark[] = [];
  for (const raw of bookmarks) {
    if (!raw || typeof raw !== 'object') continue;
    if (!isValidBookmark({ ...(raw as Record<string, unknown>), machine: '' })) continue;
    try {
      saved.push(await saveBookmark(opts, raw));
    } catch {
      // skip entries that cannot be saved
    }
  }
  return saved;
}

export async function copyBookmarksBetweenRoots(
  sourceRoot: string,
  targetRoot: string,
): Promise<number> {
  if (!sourceRoot || !targetRoot) return 0;
  if (path.resolve(sourceRoot) === path.resolve(targetRoot)) return 0;
  const sourceDir = path.join(sourceRoot, BOOKMARKS_DIR_NAME);
  const targetDir = path.join(targetRoot, BOOKMARKS_DIR_NAME);
  let names: string[];
  try {
    names = await fs.readdir(sourceDir);
  } catch {
    return 0;
  }
  let copied = 0;
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('.') || conflictName(name)) continue;
    const sourcePath = path.join(sourceDir, name);
    try {
      const stat = await fs.stat(sourcePath);
      if (!stat.isFile()) continue;
      const sourceRecords = parseBookmarkRecords(await fs.readFile(sourcePath, 'utf-8'));
      if (sourceRecords === null) continue;
      await serializeFolderWrite(async () => {
        await fs.mkdir(targetDir, { recursive: true });
        const targetPath = path.join(targetDir, name);
        const target = await readOwnFile(targetPath);
        if (target.exists && target.corrupt) return;
        const records = target.exists
          ? mergeBookmarkRecords([target.records, sourceRecords])
          : sourceRecords;
        await writeFileAtomic(
          targetPath,
          JSON.stringify({ version: BOOKMARKS_VERSION, bookmarks: records }, null, 2),
        );
        copied += 1;
      });
    } catch {
      // ignore broken source files
    }
  }
  return copied;
}

export async function copyBookmarksFromUserData(
  libraryFolder: string,
  userDataDir: string,
): Promise<number> {
  return copyBookmarksBetweenRoots(userDataDir, libraryFolder);
}

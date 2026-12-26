import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  LibraryBookSummary,
  BookRefresh,
  ManifestVoice,
  SavedBookProject,
  SavedBookResult,
} from '../../src/shared/types';
import type { ReadingPosition } from '../../src/shared/bookmarks';
import { isReplacedByRetake, mp3FileSeconds, wavFileSeconds } from './speechQuality';
import { lookupCatalogRomaji } from './aozoraCatalogService';
import {
  buildLibrarySummary,
  listLibraryBooks,
  loadLibraryBook,
  normalizeSavedBookProject,
  sanitizeId,
} from './libraryService';
import {
  buildPackageManifest,
  decodeMp3ToWav,
  encodeWavToMp3,
  isSafeCacheKey,
  isSafeZipEntryName,
  isValidPackageManifest,
  PACKAGE_FORMAT,
  PACKAGE_VERSION,
  type PackageAudioItem,
  type PackageManifest,
} from './bookPackageService';
import { speechCacheKey } from './speechCache';
import { sameBookContent } from '../../src/shared/bookMerge';
import {
  BookHistory,
  combine,
  extendHistory,
  fingerprint,
  newRevision,
  type AskConflict,
  type DiskBook,
} from './bookHistory';
import { getMachineName as resolveMachineName } from './machineName';

export { sanitizeMachineName, resetMachineNameCache } from './machineName';
import { getInternalNotesDir, readNotes, writeNote } from './bookNotesService';
import {
  bookImagesDirFor,
  copyBookImages,
  folderBookImagesDir,
} from './bookImageStore';

const TRASH_DIR_NAME = '.trash';
const POSITIONS_DIR_NAME = 'positions';
export const BOOKMARKS_DIR_NAME = 'bookmarks';
const AUDIO_DIR_NAME = 'audio';

function sanitizeTitleForFolder(title: string): string {
  const safe = title
    .replace(/[/:]/g, '_')
    .replace(/[\x00-\x1F]/g, '')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80);
  return safe || 'book';
}

export function buildBookFolderName(project: SavedBookProject): string {
  return `${sanitizeTitleForFolder(project.document.title)} — ${sanitizeId(project.id)}`;
}

export function getMachineName(): string {
  return resolveMachineName();
}

function isConflictName(name: string): boolean {
  return name.includes('.sync-conflict-');
}

function isIgnoredEntryName(name: string): boolean {
  return (
    name === TRASH_DIR_NAME ||
    name === BOOKMARKS_DIR_NAME ||
    name.startsWith('.') ||
    isConflictName(name)
  );
}

let folderWriteChain: Promise<unknown> = Promise.resolve();
export function serializeFolderWrite<T>(task: () => Promise<T>): Promise<T> {
  const result = folderWriteChain.then(task, task);
  folderWriteChain = result.catch(() => undefined);
  return result;
}

export async function writeFileAtomic(targetPath: string, data: string | Buffer): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 8)}.tmp`;
  await fs.writeFile(tmpPath, data);
  try {
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile();
  } catch {
    return false;
  }
}

const bookFolderCache = new Map<string, Map<string, string>>();

interface ScannedBookFolder {
  folder: string;
  project: SavedBookProject;
  /** Subfolder the book is in ("Kids/Read"), '' at the top of the library. */
  shelf: string;
}

const MAX_SHELF_DEPTH = 4;

/** A book whose book.json has not arrived yet (iCloud, Syncthing) is not a shelf. */
function looksLikeBookFolder(name: string, contents: string[]): boolean {
  return (
    / — \S*\d{4,}\S*$/.test(name) ||
    contents.some((item) =>
      ['book.json', '.book.json.icloud', 'manifest.json', POSITIONS_DIR_NAME, AUDIO_DIR_NAME].includes(
        item,
      ),
    )
  );
}

/** Books of the library and the subfolders ("shelves") the person sorts them in. */
async function scanLibrary(
  root: string,
): Promise<{ books: ScannedBookFolder[]; shelves: string[] }> {
  const books: ScannedBookFolder[] = [];
  const shelves: string[] = [];
  const visit = async (dir: string, shelf: string, depth: number): Promise<void> => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const inside: Array<{ dir: string; shelf: string }> = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || isIgnoredEntryName(entry.name)) continue;
      const folder = path.join(dir, entry.name);
      const contents = await fs.readdir(folder).catch(() => null);
      if (!contents) continue;
      if (contents.includes('book.json')) {
        try {
          const raw = await fs.readFile(path.join(folder, 'book.json'), 'utf-8');
          const parsed = parseBookProject(raw);
          if (parsed) books.push({ folder, project: parsed, shelf });
        } catch {
          // 壊れた book.json は無視
        }
      } else if (depth < MAX_SHELF_DEPTH && !looksLikeBookFolder(entry.name, contents)) {
        inside.push({ dir: folder, shelf: shelf ? `${shelf}/${entry.name}` : entry.name });
      }
    }
    for (const sub of inside) {
      shelves.push(sub.shelf);
      await visit(sub.dir, sub.shelf, depth + 1);
    }
  };
  await visit(root, '', 0);
  shelves.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { books, shelves };
}

function setRootFolderCache(root: string, entries: ScannedBookFolder[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const { folder, project } of entries) {
    const key = sanitizeId(project.id);
    if (!map.has(key)) map.set(key, folder);
  }
  bookFolderCache.set(path.resolve(root), map);
  return map;
}

function setCachedBookFolder(root: string, id: string, folder: string): void {
  const key = path.resolve(root);
  let map = bookFolderCache.get(key);
  if (!map) {
    map = new Map();
    bookFolderCache.set(key, map);
  }
  map.set(sanitizeId(id), folder);
}

function removeCachedBookFolder(root: string, id: string): void {
  bookFolderCache.get(path.resolve(root))?.delete(sanitizeId(id));
}

export async function findBookFolder(root: string, id: string): Promise<string | null> {
  const safeId = sanitizeId(id);
  const cache = bookFolderCache.get(path.resolve(root));
  const cached = cache?.get(safeId);
  if (cached) {
    try {
      const raw = await fs.readFile(path.join(cached, 'book.json'), 'utf-8');
      const parsed = parseBookProject(raw);
      if (parsed && (sanitizeId(parsed.id) === safeId || parsed.id === id)) {
        return cached;
      }
    } catch {
      // 消えた・読めないキャッシュは捨ててスキャンし直す
    }
    cache?.delete(safeId);
  }
  const map = setRootFolderCache(root, (await scanLibrary(root)).books);
  return map.get(safeId) ?? null;
}

async function ensureBookFolder(
  root: string,
  project: SavedBookProject,
  shelf = '',
): Promise<string> {
  await fs.mkdir(root, { recursive: true });
  const existing = await findBookFolder(root, project.id);
  if (existing) return existing;
  const folder = path.join(root, ...shelf.split('/').filter(Boolean), buildBookFolderName(project));
  await fs.mkdir(folder, { recursive: true });
  setCachedBookFolder(root, project.id, folder);
  return folder;
}

function defaultVoiceFromProject(project: SavedBookProject): ManifestVoice {
  return {
    engine: project.engine,
    voiceId: project.voiceId,
    speedScale: 1,
    pitchScale: 0,
    intonationScale: 1,
    volumeScale: 1,
    styleWeight: 1,
  };
}

function parseBookProject(raw: string): SavedBookProject | null {
  try {
    const parsed = JSON.parse(raw) as SavedBookProject;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.id ||
      !parsed.document ||
      !Array.isArray(parsed.document.lines) ||
      !Array.isArray(parsed.document.chapters) ||
      !Array.isArray(parsed.characters)
    ) {
      return null;
    }
    if (typeof parsed.id === 'string' && parsed.document.id !== parsed.id) {
      return { ...parsed, document: { ...parsed.document, id: parsed.id } };
    }
    return parsed;
  } catch {
    return null;
  }
}

async function readManifest(folder: string): Promise<PackageManifest | null> {
  try {
    const raw = await fs.readFile(path.join(folder, 'manifest.json'), 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidPackageManifest(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function readNewestPosition(folder: string): Promise<number | undefined> {
  const positionsDir = path.join(folder, POSITIONS_DIR_NAME);
  let names: string[];
  try {
    names = await fs.readdir(positionsDir);
  } catch {
    return undefined;
  }
  let bestIndex: number | undefined;
  let bestTime = -Infinity;
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('.') || isConflictName(name)) continue;
    try {
      const filePath = path.join(positionsDir, name);
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf-8')) as {
        lastLineIndex?: unknown;
        updatedAt?: unknown;
      };
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Number.isInteger(parsed.lastLineIndex) ||
        (parsed.lastLineIndex as number) < 0
      ) {
        continue;
      }
      const parsedTime =
        typeof parsed.updatedAt === 'string' ? Date.parse(parsed.updatedAt) : NaN;
      const time = Number.isFinite(parsedTime) ? parsedTime : stat.mtimeMs;
      if (time > bestTime) {
        bestTime = time;
        bestIndex = parsed.lastLineIndex as number;
      }
    } catch {
      // 壊れた位置ファイルは無視
    }
  }
  return bestIndex;
}

async function writePositionFile(
  folder: string,
  lastLineIndex: number,
  machine = getMachineName(),
): Promise<void> {
  const filePath = path.join(folder, POSITIONS_DIR_NAME, `${machine}.json`);
  try {
    const existing = JSON.parse(await fs.readFile(filePath, 'utf-8')) as {
      lastLineIndex?: unknown;
    };
    if (existing && existing.lastLineIndex === lastLineIndex) return;
  } catch {
    // ファイルが無い・壊れている場合は書き直す
  }
  await writeFileAtomic(
    filePath,
    JSON.stringify({ lastLineIndex, updatedAt: new Date().toISOString() }, null, 2),
  );
}

const HISTORY_DIR_NAME = 'book-history';

function historyFor(userDataDir: string, id: string): BookHistory {
  return new BookHistory(path.join(userDataDir, HISTORY_DIR_NAME, sanitizeId(id)));
}

async function readDiskBook(file: string, history: BookHistory): Promise<DiskBook | null> {
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf-8');
  } catch {
    return null;
  }
  const project = parseBookProject(raw);
  return project ? history.identify(raw, project) : null;
}

/** Writes book.json as a new revision and remembers it. */
async function writeRevision(
  folder: string,
  history: BookHistory,
  project: SavedBookProject,
  ancestors: string[],
): Promise<string> {
  const { lastLineIndex: _position, ...rest } = project;
  const book = { ...rest, revision: newRevision(), history: ancestors };
  const raw = JSON.stringify(book, null, 2);
  await writeFileAtomic(path.join(folder, 'book.json'), raw);
  await history.remember(book.revision, fingerprint(raw), book, true);
  return book.revision;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function uniqueTrashPath(dir: string, stem: string, ext = ''): Promise<string> {
  let target = path.join(dir, `${stem}${ext}`);
  let counter = 2;
  while (await pathExists(target)) {
    target = path.join(dir, `${stem}-${counter}${ext}`);
    counter += 1;
  }
  return target;
}

/** When both Macs changed the same lines, the version that was not chosen is kept aside. */
async function keepLostVersion(folderRoot: string, project: SavedBookProject): Promise<void> {
  const dir = path.join(folderRoot, TRASH_DIR_NAME, 'changed-on-two-macs');
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = await uniqueTrashPath(
    dir,
    `${sanitizeTitleForFolder(project.document.title)} — ${stamp}`,
    '.json',
  );
  await writeFileAtomic(target, JSON.stringify(project, null, 2));
}

async function reconcile(
  folderRoot: string,
  history: BookHistory,
  mine: SavedBookProject,
  mineRev: string,
  disk: DiskBook,
  ask?: AskConflict,
): Promise<{ merged: SavedBookProject; ancestors: string[] }> {
  const { base } = await history.commonStart(mineRev, disk);
  const { merged, lost } = await combine(base, mine, disk.project, ask);
  if (lost) await keepLostVersion(folderRoot, lost);
  const mineCopy = await history.copy(mineRev);
  return {
    merged,
    ancestors: extendHistory(mineCopy?.history, disk.ancestors, mineRev, disk.rev),
  };
}

/** iCloud ("book 2.json") and Syncthing put a second file beside book.json when both Macs saved. */
async function listConflictCopies(folder: string): Promise<string[]> {
  try {
    return (await fs.readdir(folder))
      .filter((name) => /^book(?: \d+|\.sync-conflict-.*)\.json$/.test(name))
      .map((name) => path.join(folder, name));
  } catch {
    return [];
  }
}

/** Opening a book: puts back what this Mac saved if the other one wrote over it. */
async function openBookFile(
  folderRoot: string,
  folder: string,
  id: string,
  userDataDir: string,
  ask?: AskConflict,
): Promise<SavedBookProject | null> {
  const history = historyFor(userDataDir, id);
  let disk = await readDiskBook(path.join(folder, 'book.json'), history);
  if (!disk) return null;

  const settle = async (mine: SavedBookProject, mineRev: string): Promise<void> => {
    const current = disk as DiskBook;
    const { diskIsOlder } = await history.commonStart(mineRev, current);
    // An older version on purpose (restored from a backup): leave it.
    if (diskIsOlder) return;
    const { merged, ancestors } = await reconcile(
      folderRoot,
      history,
      mine,
      mineRev,
      current,
      ask,
    );
    if (sameBookContent(merged, current.project)) return;
    await writeRevision(folder, history, merged, ancestors);
    disk = await readDiskBook(path.join(folder, 'book.json'), history);
  };

  const lastSaved = await history.lastSaved();
  if (
    lastSaved &&
    disk.project.revision &&
    lastSaved !== disk.rev &&
    !disk.ancestors.includes(lastSaved)
  ) {
    const mine = await history.copy(lastSaved);
    if (mine) await settle(mine, lastSaved);
  }
  for (const file of await listConflictCopies(folder)) {
    const copy = await readDiskBook(file, history);
    if (!copy || copy.project.id !== disk.project.id) continue;
    if (copy.rev !== disk.rev && !disk.ancestors.includes(copy.rev)) {
      await history.remember(copy.rev, copy.hash, copy.project, false);
      await settle(copy.project, copy.rev);
    }
    const aside = path.join(folderRoot, TRASH_DIR_NAME, 'changed-on-two-macs');
    await fs.mkdir(aside, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const parsedName = path.parse(file);
    const target = await uniqueTrashPath(
      aside,
      `${path.basename(folder)} — ${parsedName.name} — ${stamp}`,
      parsedName.ext || '.json',
    );
    await fs.rename(file, target);
  }
  await history.remember(disk.rev, disk.hash, disk.project, false);
  return { ...disk.project, revision: disk.rev };
}

const seenFiles = new Map<string, { stamp: string; rev: string }>();

/** Quick check, made every few seconds while a book is open. */
export async function isBookChangedInFolder(
  folderRoot: string,
  id: string,
  revision: string,
  userDataDir: string,
): Promise<boolean> {
  const folder = await findBookFolder(folderRoot, id);
  if (!folder) return false;
  const file = path.join(folder, 'book.json');
  try {
    const stat = await fs.stat(file);
    const stamp = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
    const seen = seenFiles.get(file);
    if (seen?.stamp === stamp) return seen.rev !== revision;
    const disk = await readDiskBook(file, historyFor(userDataDir, id));
    if (!disk) return false;
    seenFiles.set(file, { stamp, rev: disk.rev });
    return disk.rev !== revision;
  } catch {
    return false;
  }
}

/** Looks whether another Mac changed the open book. Never writes in the shared folder. */
export async function refreshBookFromFolder(
  folderRoot: string,
  project: SavedBookProject,
  opts: { userDataDir: string; ask?: AskConflict },
): Promise<BookRefresh | null> {
  const mineRev = project.revision;
  if (!mineRev) return null;
  return serializeFolderWrite(async () => {
    const folder = await findBookFolder(folderRoot, project.id);
    if (!folder) return null;
    const history = historyFor(opts.userDataDir, project.id);
    const disk = await readDiskBook(path.join(folder, 'book.json'), history);
    if (!disk || disk.rev === mineRev) return null;
    const { diskIsOlder } = await history.commonStart(mineRev, disk);
    if (diskIsOlder) return null;
    const { merged } = await reconcile(folderRoot, history, project, mineRev, disk, opts.ask);
    await history.remember(disk.rev, disk.hash, disk.project, false);
    return { revision: disk.rev, merged, needsSave: !sameBookContent(merged, disk.project) };
  });
}

async function saveBookToFolderUnlocked(
  folderRoot: string,
  project: SavedBookProject,
  opts?: {
    catalogCacheDir?: string;
    voice?: ManifestVoice;
    appVersion?: string;
    userDataDir?: string;
    ask?: AskConflict;
  },
): Promise<SavedBookResult> {
  let normalized = await normalizeSavedBookProject(project, opts?.catalogCacheDir);
  const folder = await ensureBookFolder(folderRoot, normalized);
  const history = opts?.userDataDir ? historyFor(opts.userDataDir, normalized.id) : null;
  let ancestors: string[] = [];
  let changedElsewhere = false;
  if (history) {
    const mineRev = project.revision;
    const disk = await readDiskBook(path.join(folder, 'book.json'), history);
    ancestors = extendHistory(disk?.ancestors, mineRev, disk?.rev);
    if (disk && (!mineRev || disk.rev !== mineRev)) {
      const result = await reconcile(
        folderRoot,
        history,
        normalized,
        mineRev ?? '',
        disk,
        opts?.ask,
      );
      normalized = { ...result.merged, savedAt: normalized.savedAt };
      ancestors = result.ancestors;
      changedElsewhere = true;
    }
  }
  const existingManifest = await readManifest(folder);
  const voice = opts?.voice ?? existingManifest?.voice ?? defaultVoiceFromProject(normalized);
  const audio = existingManifest?.audio ?? [];
  const manifest = buildPackageManifest({
    project: normalized,
    voice,
    audio,
    appVersion: opts?.appVersion ?? existingManifest?.appVersion ?? '0.0.0',
    createdAt: existingManifest?.createdAt,
  });

  const { lastLineIndex, ...bookWithoutPosition } = normalized;
  let revision: string | undefined;
  if (history) {
    revision = await writeRevision(folder, history, normalized, ancestors);
  } else {
    await writeFileAtomic(
      path.join(folder, 'book.json'),
      JSON.stringify(bookWithoutPosition, null, 2),
    );
  }
  await writeFileAtomic(
    path.join(folder, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
  );
  if (Number.isInteger(lastLineIndex) && (lastLineIndex as number) >= 0) {
    await writePositionFile(folder, lastLineIndex as number);
  }
  if (opts?.userDataDir && normalized.document.images?.length) {
    try {
      await copyBookImages(
        bookImagesDirFor(opts.userDataDir, normalized.id),
        folderBookImagesDir(folder),
        normalized.document.images.map((image) => image.file),
      );
    } catch {
      // Picture copying must not prevent saving the book.
    }
  }
  setCachedBookFolder(folderRoot, normalized.id, folder);
  return {
    ...buildLibrarySummary({ ...normalized, lastLineIndex }),
    ...(revision ? { revision } : {}),
    ...(changedElsewhere ? { merged: normalized } : {}),
  };
}

export async function saveBookToFolder(
  folderRoot: string,
  project: SavedBookProject,
  opts?: {
    catalogCacheDir?: string;
    voice?: ManifestVoice;
    appVersion?: string;
    userDataDir?: string;
    ask?: AskConflict;
  },
): Promise<SavedBookResult> {
  return serializeFolderWrite(() => saveBookToFolderUnlocked(folderRoot, project, opts));
}

export async function listBooksInFolder(
  folderRoot: string,
  catalogCacheDir?: string,
): Promise<LibraryBookSummary[]> {
  try {
    await fs.mkdir(folderRoot, { recursive: true });
  } catch {
    return [];
  }
  const { books: found } = await scanLibrary(folderRoot);
  const byId = setRootFolderCache(folderRoot, found);
  const summaries: LibraryBookSummary[] = [];
  for (const { folder, project: parsed, shelf } of found) {
    // A second copy of the same book (duplicated in the Finder) would open the first one.
    if (byId.get(sanitizeId(parsed.id)) !== folder) continue;
    try {
      const newest = await readNewestPosition(folder);
      const project =
        newest !== undefined ? { ...parsed, lastLineIndex: newest } : parsed;
      const summary = buildLibrarySummary(project);
      if (shelf) summary.shelf = shelf;
      if (catalogCacheDir && (!summary.titleRomaji || !summary.authorRomaji)) {
        const looked = await lookupCatalogRomaji(catalogCacheDir, {
          title: project.document.title,
          author: project.document.author,
          sourceUrl: project.document.sourceUrl,
        });
        summary.titleRomaji = summary.titleRomaji ?? looked.titleRomaji;
        summary.authorRomaji = summary.authorRomaji ?? looked.authorRomaji;
      }
      summaries.push(summary);
    } catch {
      // 本ではないフォルダ・壊れた book.json は無視
    }
  }
  summaries.sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime());
  return summaries;
}

export async function loadBookFromFolder(
  folderRoot: string,
  id: string,
  opts?: { userDataDir?: string; ask?: AskConflict },
): Promise<SavedBookProject> {
  const folder = await findBookFolder(folderRoot, id);
  if (!folder) {
    throw new Error('ライブラリの本が見つかりません。');
  }
  if (opts?.userDataDir) {
    const userDataDir = opts.userDataDir;
    const opened = await serializeFolderWrite(() =>
      openBookFile(folderRoot, folder, id, userDataDir, opts.ask),
    );
    if (opened) {
      const position = await readNewestPosition(folder);
      return position !== undefined ? { ...opened, lastLineIndex: position } : opened;
    }
  }
  let raw: string;
  try {
    raw = await fs.readFile(path.join(folder, 'book.json'), 'utf-8');
  } catch {
    throw new Error('ライブラリの本が見つかりません。');
  }
  const parsed = parseBookProject(raw);
  if (!parsed) {
    throw new Error('ライブラリの本データの形式が正しくありません。');
  }
  const newest = await readNewestPosition(folder);
  if (newest !== undefined) {
    return { ...parsed, lastLineIndex: newest };
  }
  return parsed;
}

export async function listPositionsInFolder(
  folderRoot: string,
  id: string,
): Promise<ReadingPosition[]> {
  const folder = await findBookFolder(folderRoot, id);
  if (!folder) return [];
  const positionsDir = path.join(folder, POSITIONS_DIR_NAME);
  let names: string[];
  try {
    names = await fs.readdir(positionsDir);
  } catch {
    return [];
  }
  const currentMachine = getMachineName();
  const positions: ReadingPosition[] = [];
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('.') || isConflictName(name)) continue;
    try {
      const filePath = path.join(positionsDir, name);
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf-8')) as {
        lastLineIndex?: unknown;
        updatedAt?: unknown;
      };
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Number.isInteger(parsed.lastLineIndex) ||
        (parsed.lastLineIndex as number) < 0
      ) {
        continue;
      }
      const parsedTime =
        typeof parsed.updatedAt === 'string' ? Date.parse(parsed.updatedAt) : NaN;
      const updatedAt = Number.isFinite(parsedTime)
        ? new Date(parsedTime).toISOString()
        : stat.mtime.toISOString();
      const machine = name.slice(0, -'.json'.length);
      positions.push({
        machine,
        lastLineIndex: parsed.lastLineIndex as number,
        updatedAt,
        isThisMac: machine === currentMachine,
      });
    } catch {
      // Broken position files are ignored.
    }
  }
  positions.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return positions;
}

/** Subfolders of the library in which books are sorted, empty ones included. */
export async function listShelvesInFolder(folderRoot: string): Promise<string[]> {
  return (await scanLibrary(folderRoot)).shelves;
}

/** A shelf name that is safe as a folder: "Kids: read" → "Kids - read". '' = no shelf. */
export function cleanShelfName(shelf: string): string {
  return shelf
    .split('/')
    .map((part) =>
      part
        .replace(/\s*[\\:]\s*/g, ' - ')
        .replace(/[\x00-\x1F]/g, '')
        .trim()
        .replace(/^\.+/, '')
        .replace(/[. ]+$/, '')
        .slice(0, 60)
        .trim(),
    )
    .filter(Boolean)
    .slice(0, MAX_SHELF_DEPTH)
    .join('/');
}

/** Moves the folder of a book into a shelf ('' = back to the top). Nothing in the book changes. */
export async function moveBookToShelf(
  folderRoot: string,
  id: string,
  shelf: string,
): Promise<string> {
  const clean = cleanShelfName(shelf);
  if (shelf.trim() && !clean) throw new Error('This name cannot be used for a folder.');
  const parts = clean.split('/').filter(Boolean);
  if (parts.some((part) => isIgnoredEntryName(part) || looksLikeBookFolder(part, []))) {
    throw new Error('This name cannot be used for a folder.');
  }
  return serializeFolderWrite(async () => {
    const folder = await findBookFolder(folderRoot, id);
    if (!folder) throw new Error('ライブラリの本が見つかりません。');
    const parent = path.join(folderRoot, ...parts);
    if (await fileExists(path.join(parent, 'book.json'))) {
      throw new Error('This name cannot be used for a folder.');
    }
    await fs.mkdir(parent, { recursive: true });
    if (path.resolve(parent) === path.resolve(path.dirname(folder))) return clean;
    const target = await uniqueTrashPath(parent, path.basename(folder));
    await fs.rename(folder, target);
    setCachedBookFolder(folderRoot, id, target);
    return clean;
  });
}

export async function deleteBookFromFolder(folderRoot: string, id: string): Promise<void> {
  return serializeFolderWrite(async () => {
    const folder = await findBookFolder(folderRoot, id);
    if (!folder) return;
    const trashDir = path.join(folderRoot, TRASH_DIR_NAME);
    await fs.mkdir(trashDir, { recursive: true });
    const base = path.basename(folder);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = await uniqueTrashPath(trashDir, `${base} — ${stamp}`);
    await fs.rename(folder, target);
    removeCachedBookFolder(folderRoot, id);
  });
}

export async function updatePositionInFolder(
  folderRoot: string,
  id: string,
  lastLineIndex: number,
): Promise<void> {
  if (!Number.isInteger(lastLineIndex) || lastLineIndex < 0) return;
  return serializeFolderWrite(async () => {
    const folder = await findBookFolder(folderRoot, id);
    if (!folder) return;
    await writePositionFile(folder, lastLineIndex);
  });
}

async function exportAudioUnlocked(
  folderRoot: string,
  id: string,
  opts: {
    audio: PackageAudioItem[];
    voice?: ManifestVoice;
    cacheDir: string;
    appVersion: string;
  },
): Promise<{ exported: number; missing: number; skipped: number }> {
  const folder = await findBookFolder(folderRoot, id);
  if (!folder) return { exported: 0, missing: 0, skipped: 0 };
  let project: SavedBookProject;
  try {
    const parsed = parseBookProject(
      await fs.readFile(path.join(folder, 'book.json'), 'utf-8'),
    );
    if (!parsed) return { exported: 0, missing: 0, skipped: 0 };
    project = parsed;
  } catch {
    return { exported: 0, missing: 0, skipped: 0 };
  }

  const existingManifest = await readManifest(folder);
  const manifest =
    existingManifest ??
    buildPackageManifest({
      project,
      voice: opts.voice ?? defaultVoiceFromProject(project),
      audio: [],
      appVersion: opts.appVersion,
    });
  if (opts.voice) manifest.voice = opts.voice;

  const entries = Array.isArray(manifest.audio) ? [...manifest.audio] : [];
  const entryKeys = new Set(entries.map((entry) => entry?.key).filter(Boolean));
  const seenKeys = new Set<string>();
  const audioDir = path.join(folder, AUDIO_DIR_NAME);
  let exported = 0;
  let missing = 0;
  let skipped = 0;
  let changed = false;

  for (const item of opts.audio) {
    if (!item || !item.request) continue;
    const key = speechCacheKey(item.request);
    if (!isSafeCacheKey(key)) continue;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const mp3Path = path.join(audioDir, `${key}.mp3`);
    const cachedWavPath = path.join(opts.cacheDir, `${key}.wav`);
    // A faulty recording that was made again here replaces the one in the shared folder.
    const outdated = isReplacedByRetake(
      await mp3FileSeconds(mp3Path),
      await wavFileSeconds(cachedWavPath),
    );
    if (!outdated && (await fileExists(mp3Path))) {
      if (!entryKeys.has(key)) {
        entries.push({ lineIndex: item.lineIndex, key, file: `${AUDIO_DIR_NAME}/${key}.mp3` });
        entryKeys.add(key);
        changed = true;
      }
      skipped += 1;
      continue;
    }

    const wavPath = path.join(opts.cacheDir, `${key}.wav`);
    if (!(await fileExists(wavPath))) {
      missing += 1;
      continue;
    }

    await fs.mkdir(audioDir, { recursive: true });
    const tmpMp3 = path.join(
      audioDir,
      `.${key}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp.mp3`,
    );
    try {
      await encodeWavToMp3(wavPath, tmpMp3);
      await fs.rename(tmpMp3, mp3Path);
    } catch (err) {
      await fs.unlink(tmpMp3).catch(() => undefined);
      console.warn('Failed to export audio to book folder:', key, err);
      continue;
    }
    if (!entryKeys.has(key)) {
      entries.push({ lineIndex: item.lineIndex, key, file: `${AUDIO_DIR_NAME}/${key}.mp3` });
      entryKeys.add(key);
    }
    exported += 1;
    changed = true;
  }

  if (changed) {
    manifest.audio = entries;
    await writeFileAtomic(
      path.join(folder, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
    );
  }
  return { exported, missing, skipped };
}

export async function exportAudioForBookInFolder(
  folderRoot: string,
  id: string,
  opts: {
    audio: PackageAudioItem[];
    voice?: ManifestVoice;
    cacheDir: string;
    appVersion: string;
  },
): Promise<{ exported: number; missing: number; skipped: number }> {
  return serializeFolderWrite(() => exportAudioUnlocked(folderRoot, id, opts));
}

export async function importAudioFromBookFolder(
  folderRoot: string,
  id: string,
  opts: {
    cacheDir: string;
    onProgress?: (progress: { done: number; total: number; key: string }) => void;
  },
): Promise<{ imported: number; cached: number; missing: number }> {
  const folder = await findBookFolder(folderRoot, id);
  if (!folder) return { imported: 0, cached: 0, missing: 0 };
  const manifest = await readManifest(folder);
  if (!manifest) return { imported: 0, cached: 0, missing: 0 };
  const folderResolved = path.resolve(folder);
  const listed = Array.isArray(manifest.audio) ? manifest.audio : [];
  // Two Macs preparing audio can overwrite each other's list: the recordings themselves are there.
  const listedKeys = new Set(listed.map((item) => item?.key));
  const unlisted = (await fs.readdir(path.join(folder, AUDIO_DIR_NAME)).catch(() => []))
    .filter((name) => /^[0-9a-f]{32}\.mp3$/.test(name) && !listedKeys.has(name.slice(0, -4)))
    .map((name) => ({
      lineIndex: -1,
      key: name.slice(0, -4),
      file: `${AUDIO_DIR_NAME}/${name}`,
    }));
  const audio = [...listed, ...unlisted];
  const seenKeys = new Set<string>();
  let imported = 0;
  let cached = 0;
  let missing = 0;
  let done = 0;

  for (const item of audio) {
    if (!item || typeof item.key !== 'string' || !isSafeCacheKey(item.key)) continue;
    if (seenKeys.has(item.key)) continue;
    seenKeys.add(item.key);
    done += 1;

    const wavPath = path.join(opts.cacheDir, `${item.key}.wav`);
    const sharedMp3 =
      typeof item.file === 'string' && isSafeZipEntryName(item.file)
        ? path.resolve(folder, ...item.file.split('/'))
        : null;
    // The other Mac may have made a faulty recording again: take its version.
    const outdated =
      sharedMp3 !== null &&
      sharedMp3.startsWith(folderResolved + path.sep) &&
      isReplacedByRetake(await wavFileSeconds(wavPath), await mp3FileSeconds(sharedMp3));
    if (!outdated && (await fileExists(wavPath))) {
      cached += 1;
      opts.onProgress?.({ done, total: audio.length, key: item.key });
      continue;
    }
    if (typeof item.file !== 'string' || !isSafeZipEntryName(item.file)) {
      missing += 1;
      continue;
    }
    const mp3Path = path.resolve(folder, ...item.file.split('/'));
    if (!mp3Path.startsWith(folderResolved + path.sep)) {
      missing += 1;
      continue;
    }
    if (!(await fileExists(mp3Path))) {
      missing += 1;
      continue;
    }

    await fs.mkdir(opts.cacheDir, { recursive: true });
    const tmpWav = path.join(
      opts.cacheDir,
      `.${item.key}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp.wav`,
    );
    try {
      await decodeMp3ToWav(mp3Path, tmpWav);
      await fs.rename(tmpWav, wavPath);
      imported += 1;
    } catch (err) {
      await fs.unlink(tmpWav).catch(() => undefined);
      console.warn('Failed to import audio from book folder:', item.key, err);
      missing += 1;
      continue;
    }
    opts.onProgress?.({ done, total: audio.length, key: item.key });
  }
  return { imported, cached, missing };
}

export interface CopyBooksAudioByBook {
  audio: PackageAudioItem[];
  voice?: ManifestVoice;
}

export interface CopyBooksToFolderOptions {
  sourceFolderRoot?: string | null;
  sourceLibraryDir: string;
  cacheDir: string;
  appVersion: string;
  catalogCacheDir?: string;
  audioByBook?: Record<string, CopyBooksAudioByBook>;
  userDataDir?: string;
}

async function copyFolderAudioAndPositions(
  sourceFolder: string,
  targetFolder: string,
  sourceManifest: PackageManifest | null,
  lastLineIndex: number | undefined,
): Promise<PackageManifest | null> {
  const copiedEntries: PackageManifest['audio'] = [];
  const sourceResolved = path.resolve(sourceFolder);
  const seenKeys = new Set<string>();
  if (sourceManifest) {
    for (const entry of sourceManifest.audio ?? []) {
      if (!entry || typeof entry.key !== 'string' || !isSafeCacheKey(entry.key)) continue;
      if (seenKeys.has(entry.key)) continue;
      if (typeof entry.file !== 'string' || !isSafeZipEntryName(entry.file)) continue;
      const sourcePath = path.resolve(sourceFolder, ...entry.file.split('/'));
      if (!sourcePath.startsWith(sourceResolved + path.sep)) continue;
      if (!(await fileExists(sourcePath))) continue;
      seenKeys.add(entry.key);
      const file = `${AUDIO_DIR_NAME}/${entry.key}.mp3`;
      const targetPath = path.join(targetFolder, AUDIO_DIR_NAME, `${entry.key}.mp3`);
      const data = await fs.readFile(sourcePath);
      await writeFileAtomic(targetPath, data);
      copiedEntries.push({ lineIndex: entry.lineIndex, key: entry.key, file });
    }
  }

  const sourcePositionsDir = path.join(sourceFolder, POSITIONS_DIR_NAME);
  let positionNames: string[] = [];
  try {
    positionNames = await fs.readdir(sourcePositionsDir);
  } catch {
    positionNames = [];
  }
  const machine = getMachineName();
  for (const name of positionNames) {
    if (!name.endsWith('.json') || name.startsWith('.') || isConflictName(name)) continue;
    if (name === `${machine}.json`) continue;
    try {
      const data = await fs.readFile(path.join(sourcePositionsDir, name));
      await writeFileAtomic(path.join(targetFolder, POSITIONS_DIR_NAME, name), data);
    } catch {
      // 読めない位置ファイルは skip
    }
  }
  if (Number.isInteger(lastLineIndex) && (lastLineIndex as number) >= 0) {
    await writePositionFile(targetFolder, lastLineIndex as number, machine);
  }
  return sourceManifest ? { ...sourceManifest, audio: copiedEntries } : null;
}

async function copyNotesBetweenDirs(sourceDir: string, targetDir: string): Promise<void> {
  let notes: Record<string, string>;
  try {
    notes = await readNotes(sourceDir);
  } catch {
    return;
  }
  for (const [lang, text] of Object.entries(notes)) {
    try {
      await writeNote(targetDir, lang, text);
    } catch {
      // Skip notes that cannot be copied.
    }
  }
}

function internalNotesDirForLibraryDir(libraryDir: string, id: string): string {
  if (path.basename(libraryDir) === 'library') {
    return getInternalNotesDir(path.dirname(libraryDir), id);
  }
  return path.join(libraryDir, 'library-notes', sanitizeId(id));
}

export async function copyBooksToFolder(
  targetRoot: string,
  opts: CopyBooksToFolderOptions,
): Promise<{ copied: number; skipped: number }> {
  await fs.mkdir(targetRoot, { recursive: true });
  const existingTarget = await listBooksInFolder(targetRoot, opts.catalogCacheDir);
  const existingIds = new Set(existingTarget.map((book) => book.id));

  const sourceFolderRoot = opts.sourceFolderRoot ?? null;
  const summaries = sourceFolderRoot
    ? await listBooksInFolder(sourceFolderRoot, opts.catalogCacheDir)
    : await listLibraryBooks(opts.sourceLibraryDir, opts.catalogCacheDir);

  let copied = 0;
  let skipped = 0;
  for (const summary of summaries) {
    const id = summary.id;
    if (existingIds.has(id)) {
      skipped += 1;
      continue;
    }
    const audioInfo = opts.audioByBook?.[id];
    const project = sourceFolderRoot
      ? await loadBookFromFolder(sourceFolderRoot, id)
      : await loadLibraryBook(opts.sourceLibraryDir, id);

    await serializeFolderWrite(async () => {
      if (sourceFolderRoot) {
        const sourceFolder = await findBookFolder(sourceFolderRoot, id);
        if (sourceFolder) {
          const normalized = await normalizeSavedBookProject(project, opts.catalogCacheDir);
          const targetFolder = await ensureBookFolder(targetRoot, normalized, summary.shelf);
          const sourceManifest = await readManifest(sourceFolder);
          const voice =
            sourceManifest?.voice ??
            audioInfo?.voice ??
            defaultVoiceFromProject(normalized);
          const manifest =
            buildPackageManifest({
              project: normalized,
              voice,
              audio: sourceManifest?.audio ?? [],
              appVersion: opts.appVersion,
              createdAt: sourceManifest?.createdAt,
            });
          const { lastLineIndex, ...bookWithoutPosition } = normalized;
          await writeFileAtomic(
            path.join(targetFolder, 'book.json'),
            JSON.stringify(bookWithoutPosition, null, 2),
          );
          const copiedManifest = await copyFolderAudioAndPositions(
            sourceFolder,
            targetFolder,
            sourceManifest,
            lastLineIndex,
          );
          await writeFileAtomic(
            path.join(targetFolder, 'manifest.json'),
            JSON.stringify(copiedManifest ?? manifest, null, 2),
          );
          await copyNotesBetweenDirs(
            path.join(sourceFolder, 'notes'),
            path.join(targetFolder, 'notes'),
          );
          try {
            await copyBookImages(
              folderBookImagesDir(sourceFolder),
              folderBookImagesDir(targetFolder),
            );
          } catch {
            // Picture copying must not fail copying books.
          }
          if (audioInfo?.audio.length) {
            await exportAudioUnlocked(targetRoot, id, {
              audio: audioInfo.audio,
              voice: audioInfo.voice ?? voice,
              cacheDir: opts.cacheDir,
              appVersion: opts.appVersion,
            });
          }
          return;
        }
      }
      await saveBookToFolderUnlocked(targetRoot, project, {
        catalogCacheDir: opts.catalogCacheDir,
        voice: audioInfo?.voice,
        appVersion: opts.appVersion,
        userDataDir: opts.userDataDir,
      });
      const savedTargetFolder = await findBookFolder(targetRoot, id);
      if (savedTargetFolder) {
        await copyNotesBetweenDirs(
          internalNotesDirForLibraryDir(opts.sourceLibraryDir, id),
          path.join(savedTargetFolder, 'notes'),
        );
        if (opts.userDataDir && project.document.images?.length) {
          try {
            await copyBookImages(
              bookImagesDirFor(opts.userDataDir, id),
              folderBookImagesDir(savedTargetFolder),
              project.document.images.map((image) => image.file),
            );
          } catch {
            // Picture copying must not fail copying books.
          }
        }
      }
      if (audioInfo?.audio.length) {
        await exportAudioUnlocked(targetRoot, id, {
          audio: audioInfo.audio,
          voice: audioInfo.voice,
          cacheDir: opts.cacheDir,
          appVersion: opts.appVersion,
        });
      }
    });

    existingIds.add(id);
    copied += 1;
  }
  return { copied, skipped };
}

export const BOOK_FOLDER_MANIFEST_FORMAT = PACKAGE_FORMAT;
export const BOOK_FOLDER_MANIFEST_VERSION = PACKAGE_VERSION;

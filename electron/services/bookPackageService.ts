import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import {
  BOOKMARKS_VERSION,
  MAX_PACKAGE_BOOKMARKS,
  MAX_PACKAGE_BOOKMARKS_BYTES,
  isValidBookmark,
  makeExcerpt,
  resolveBookmarkLine,
  type Bookmark,
} from '../../src/shared/bookmarks';
import type {
  AozoraDocument,
  BookAudioEstimate,
  BookPackageExportResult,
  BookPackageImportResult,
  ManifestVoice,
  SavedBookProject,
  SynthesizeRequest,
} from '../../src/shared/types';
import { runFfmpeg } from './audiobookExporter';
import {
  getInternalNotesDir,
  isValidNoteLang,
  MAX_NOTE_BYTES,
  MAX_NOTE_FILES,
  readNotes,
  writeNote,
} from './bookNotesService';
import { sanitizeId } from './libraryService';
import { speechCacheKey } from './speechCache';
import { isReplacedByRetake, mp3FileSeconds, wavFileSeconds } from './speechQuality';
import {
  MAX_BOOK_IMAGE_BYTES,
  MAX_BOOK_IMAGES_TOTAL_BYTES,
  bookImagesDirFor,
  isValidBookImageFile,
  isValidImageBytesForFile,
} from './bookImageStore';
import {
  SafeZipReader,
  ZipEntryTooLargeError,
  readZipEntrySync,
} from './safeZipReader';

export const PACKAGE_FORMAT = 'entrelignes-book-package';
export const LEGACY_PACKAGE_FORMAT = 'aozoravoice-book-package';
export const ACCEPTED_PACKAGE_FORMATS: readonly string[] = [
  PACKAGE_FORMAT,
  LEGACY_PACKAGE_FORMAT,
];
export const PACKAGE_VERSION = 1;
export const MAX_PACKAGE_MANIFEST_BYTES = 32 * 1024 * 1024;
export const MAX_PACKAGE_BOOK_BYTES = 200 * 1024 * 1024;
export const MAX_PACKAGE_AUDIO_ENTRY_BYTES = 50 * 1024 * 1024;
export const MAX_PACKAGE_AUDIO_ENTRIES = 50_000;
export const MAX_PACKAGE_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;

export interface PackageAudioItem {
  lineIndex: number;
  request: SynthesizeRequest;
}

export interface PackageManifest {
  format: typeof PACKAGE_FORMAT | typeof LEGACY_PACKAGE_FORMAT;
  version: typeof PACKAGE_VERSION;
  createdAt: string;
  appVersion: string;
  title: string;
  author: string;
  language: string;
  translatedLangs: string[];
  voice: ManifestVoice;
  audio: Array<{ lineIndex: number; key: string; file: string }>;
}

export function collectTranslatedLangs(doc: AozoraDocument): string[] {
  const langs = new Set<string>();
  for (const line of doc.lines) {
    if (!line.translations) continue;
    for (const [lang, text] of Object.entries(line.translations)) {
      if (text && text.trim()) langs.add(lang);
    }
  }
  return Array.from(langs);
}

function filterLanguageRecord<T>(
  record: Record<string, T> | undefined,
  allowed: Set<string>,
): Record<string, T> | undefined {
  if (!record) return record;
  return Object.fromEntries(Object.entries(record).filter(([lang]) => allowed.has(lang)));
}

/**
 * Return a copy of the project with only the selected translation languages kept.
 * The original text and book language are always preserved; the library copy is never modified.
 */
export function filterProjectForPackage(
  project: SavedBookProject,
  selectedLanguages?: string[],
): SavedBookProject {
  if (!selectedLanguages) return project;
  const allowed = new Set(selectedLanguages);
  const doc = project.document;
  const lines = doc.lines.map((line) => {
    if (!line.translations) return line;
    const translations = Object.fromEntries(
      Object.entries(line.translations).filter(([lang]) => allowed.has(lang)),
    );
    return { ...line, translations };
  });
  const nextDoc: AozoraDocument = { ...doc, lines };
  if (doc.translationVersions) {
    nextDoc.translationVersions = filterLanguageRecord(doc.translationVersions, allowed);
  }
  if (doc.activeTranslationInfo) {
    nextDoc.activeTranslationInfo = filterLanguageRecord(doc.activeTranslationInfo, allowed);
  }
  return { ...project, document: nextDoc };
}

export function isSafeZipEntryName(name: string): boolean {
  if (!name) return false;
  if (name.includes('..')) return false;
  if (name.startsWith('/') || name.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(name)) return false;
  return !path.posix.isAbsolute(name) && !path.win32.isAbsolute(name);
}

export function isSafeCacheKey(key: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(key);
}

const SINGLE_CLIP_FFMPEG_TIMEOUT_MS = 60_000;

export async function encodeWavToMp3(wavPath: string, mp3Path: string): Promise<void> {
  await runFfmpeg(
    [
      '-y',
      '-i',
      wavPath,
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '64k',
      '-ac',
      '1',
      mp3Path,
    ],
    { timeoutMs: SINGLE_CLIP_FFMPEG_TIMEOUT_MS },
  );
}

export async function decodeMp3ToWav(mp3Path: string, wavPath: string): Promise<void> {
  await runFfmpeg(
    [
      '-y',
      '-i',
      mp3Path,
      '-ar',
      '24000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      wavPath,
    ],
    { timeoutMs: SINGLE_CLIP_FFMPEG_TIMEOUT_MS },
  );
}

export function buildPackageManifest(opts: {
  project: SavedBookProject;
  voice: ManifestVoice;
  audio: PackageManifest['audio'];
  appVersion: string;
  createdAt?: string;
}): PackageManifest {
  const { project, voice, audio, appVersion, createdAt } = opts;
  return {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    createdAt: createdAt ?? new Date().toISOString(),
    appVersion,
    title: project.document.title,
    author: project.document.author,
    language: project.document.language ?? 'ja',
    translatedLangs: collectTranslatedLangs(project.document),
    voice,
    audio,
  };
}

export function isValidPackageManifest(value: unknown): value is PackageManifest {
  if (!value || typeof value !== 'object') return false;
  const manifest = value as Partial<PackageManifest>;
  return (
    typeof manifest.format === 'string' &&
    ACCEPTED_PACKAGE_FORMATS.includes(manifest.format) &&
    manifest.version === PACKAGE_VERSION &&
    Array.isArray(manifest.audio)
  );
}

/** Rough MP3 package audio size (cached WAV is about 6x larger than the 64 kbps MP3). */
export async function estimatePackageAudioSize(opts: {
  cacheDir: string;
  /** The book folder's audio/ directory: MP3 files synced from another Mac count too. */
  bookAudioDir?: string;
  audio: PackageAudioItem[];
}): Promise<BookAudioEstimate> {
  const seen = new Set<string>();
  let bytes = 0;
  let files = 0;
  for (const item of opts.audio) {
    const key = speechCacheKey(item.request);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const stat = await fs.stat(path.join(opts.cacheDir, `${key}.wav`));
      if (!stat.isFile()) continue;
      files += 1;
      bytes += Math.round(stat.size / 6);
      continue;
    } catch {
      // Not in the local cache: look in the book folder below.
    }
    if (!opts.bookAudioDir) continue;
    try {
      const stat = await fs.stat(path.join(opts.bookAudioDir, `${key}.mp3`));
      if (!stat.isFile()) continue;
      files += 1;
      bytes += stat.size;
    } catch {
      // Audio not prepared yet: not counted in the estimate.
    }
  }
  return { bytes, files };
}

async function isNonEmptyFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

/** The MP3 already in the book folder, unless this Mac has since made that recording again. */
async function readSharedMp3(
  bookAudioDir: string | undefined,
  key: string,
  wavPath: string,
): Promise<Buffer | null> {
  if (!bookAudioDir) return null;
  const mp3Path = path.join(bookAudioDir, `${key}.mp3`);
  if (!(await isNonEmptyFile(mp3Path))) return null;
  if (isReplacedByRetake(await mp3FileSeconds(mp3Path), await wavFileSeconds(wavPath))) return null;
  return fs.readFile(mp3Path);
}

export async function exportBookPackage(opts: {
  project: SavedBookProject;
  audio: PackageAudioItem[];
  voice: ManifestVoice;
  cacheDir: string;
  outPath: string;
  appVersion: string;
  notes?: Record<string, string>;
  notesDir?: string;
  /** When provided, only these translation languages are written to the exported copy. */
  languages?: string[];
  includeNotes?: boolean;
  includeBookmarks?: boolean;
  bookmarks?: Bookmark[];
  /** The book folder's audio/ directory: its MP3 files go into the package as they are. */
  bookAudioDir?: string;
  onProgress?: (progress: { done: number; total: number }) => void;
  /** Directories searched for referenced picture files (book folder first, then userData). */
  imageDirs?: string[];
  /** Extra single-directory aliases for callers/tests. */
  imageDir?: string;
  imagesDir?: string;
  bookImageDir?: string;
}): Promise<BookPackageExportResult> {
  const { audio, voice, cacheDir, outPath, appVersion } = opts;
  const project = filterProjectForPackage(opts.project, opts.languages);
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-package-'));

  try {
    const zip = new AdmZip();
    const audioEntries: PackageManifest['audio'] = [];
    const packedKeys = new Set<string>();
    const total = new Set(audio.map((item) => speechCacheKey(item.request))).size;
    const missingKeys = new Set<string>();
    let audioFiles = 0;
    let missingAudio = 0;

    for (const item of audio) {
      const key = speechCacheKey(item.request);
      if (packedKeys.has(key)) continue;
      if (missingKeys.has(key)) {
        missingAudio += 1;
        continue;
      }
      const wavPath = path.join(cacheDir, `${key}.wav`);
      let mp3 = await readSharedMp3(opts.bookAudioDir, key, wavPath);
      if (!mp3 && (await isNonEmptyFile(wavPath))) {
        const mp3Path = path.join(tempDir, `${key}.mp3`);
        await encodeWavToMp3(wavPath, mp3Path);
        mp3 = await fs.readFile(mp3Path);
        await fs.unlink(mp3Path).catch(() => undefined);
      }
      if (mp3) {
        packedKeys.add(key);
        const file = `audio/${key}.mp3`;
        zip.addFile(file, mp3);
        audioEntries.push({ lineIndex: item.lineIndex, key, file });
        audioFiles += 1;
      } else {
        missingKeys.add(key);
        missingAudio += 1;
      }
      opts.onProgress?.({ done: packedKeys.size + missingKeys.size, total });
    }

    const notes =
      opts.includeNotes === false
        ? {}
        : opts.notes ?? (opts.notesDir ? await readNotes(opts.notesDir) : {});
    const allowedNoteLangs = opts.languages
      ? new Set([...opts.languages, project.document.language ?? 'ja'])
      : null;
    let noteFiles = 0;
    for (const lang of Object.keys(notes).sort()) {
      if (!isValidNoteLang(lang)) continue;
      if (allowedNoteLangs && !allowedNoteLangs.has(lang)) continue;
      const text = notes[lang];
      if (typeof text !== 'string' || text === '') continue;
      if (Buffer.byteLength(text, 'utf8') > MAX_NOTE_BYTES) continue;
      if (noteFiles >= MAX_NOTE_FILES) break;
      zip.addFile(`notes/${lang}.md`, Buffer.from(text, 'utf8'));
      noteFiles += 1;
    }

    if (opts.includeBookmarks) {
      let bookmarkRecords = (opts.bookmarks ?? [])
        .filter(
          (bookmark): bookmark is Bookmark =>
            isValidBookmark(bookmark) &&
            !bookmark.deleted &&
            bookmark.bookId === project.id,
        )
        .slice(0, MAX_PACKAGE_BOOKMARKS)
        .map(({ deleted: _deleted, machine: _machine, ...bookmark }) => ({
          ...bookmark,
          machine: '',
        }));
      while (bookmarkRecords.length > 0) {
        const payload = JSON.stringify(
          { version: BOOKMARKS_VERSION, bookmarks: bookmarkRecords },
          null,
          2,
        );
        if (Buffer.byteLength(payload, 'utf8') <= MAX_PACKAGE_BOOKMARKS_BYTES) {
          zip.addFile('bookmarks.json', Buffer.from(payload, 'utf8'));
          break;
        }
        bookmarkRecords = bookmarkRecords.slice(0, -1);
      }
    }

    const imageDirs = [
      ...(opts.imageDirs ?? []),
      opts.imageDir,
      opts.imagesDir,
      opts.bookImageDir,
    ].filter((dir): dir is string => typeof dir === 'string' && dir.length > 0);
    if (imageDirs.length === 0 && opts.project?.id) {
      imageDirs.push(bookImagesDirFor(path.dirname(cacheDir), opts.project.id));
    }
    const referencedImageFiles = Array.from(
      new Set(
        (project.document.images ?? [])
          .map((image) => image?.file)
          .filter((file): file is string => isValidBookImageFile(file)),
      ),
    );
    let totalImageBytes = 0;
    for (const file of referencedImageFiles) {
      if (totalImageBytes >= MAX_BOOK_IMAGES_TOTAL_BYTES) break;
      for (const dir of imageDirs) {
        let data: Buffer;
        try {
          const stat = await fs.stat(path.join(dir, file));
          if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_BOOK_IMAGE_BYTES) continue;
          data = await fs.readFile(path.join(dir, file));
        } catch {
          continue;
        }
        if (
          data.byteLength > MAX_BOOK_IMAGE_BYTES ||
          totalImageBytes + data.byteLength > MAX_BOOK_IMAGES_TOTAL_BYTES ||
          !isValidImageBytesForFile(data, file)
        ) {
          break;
        }
        zip.addFile(`images/${file}`, data);
        totalImageBytes += data.byteLength;
        break;
      }
    }

    const manifest = buildPackageManifest({
      project,
      voice,
      audio: audioEntries,
      appVersion,
    });

    const bookForPackage = { ...project };
    delete bookForPackage.lastLineIndex;
    delete bookForPackage.revision;
    delete bookForPackage.history;
    // The file a book was opened from says where it was on this Mac, user name included.
    if (!/^https?:/i.test(project.document.sourceUrl ?? '')) {
      bookForPackage.document = { ...project.document };
      delete bookForPackage.document.sourceUrl;
    }
    zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
    zip.addFile('book.json', Buffer.from(JSON.stringify(bookForPackage, null, 2), 'utf8'));

    const buffer = zip.toBuffer();
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    const tmpPath = `${outPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, buffer);
    try {
      await fs.rename(tmpPath, outPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw err;
    }

    return { outPath, audioFiles, missingAudio, bytes: buffer.length };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidImportedProject(value: unknown): value is SavedBookProject {
  if (!isPlainObject(value)) return false;
  if (typeof value.id !== 'string' || !value.id.trim()) return false;
  if (!Array.isArray(value.characters)) return false;
  const doc = value.document;
  if (!isPlainObject(doc)) return false;
  if (typeof doc.title !== 'string') return false;
  if (!Array.isArray(doc.chapters)) return false;
  if (!Array.isArray(doc.lines)) return false;
  for (const line of doc.lines) {
    if (!isPlainObject(line)) return false;
    if (typeof line.displayText !== 'string') return false;
    if (line.readingText !== undefined && typeof line.readingText !== 'string') return false;
  }
  return true;
}

export async function importBookPackage(opts: {
  filePath: string;
  libraryDir: string;
  cacheDir: string;
  existingIds: string[];
  save: (project: SavedBookProject) => Promise<unknown>;
  notesDir?: string;
  notesDirFor?: (id: string) => string | Promise<string>;
  saveBookmarks?: (bookmarks: Bookmark[]) => Promise<void> | void;
  /** Directory where imported pictures are stored. Defaults beside the internal library. */
  imagesDirFor?: (id: string) => string | Promise<string>;
  userDataDir?: string;
  imagesDir?: string;
}): Promise<BookPackageImportResult> {
  const { filePath, cacheDir, existingIds, save } = opts;

  let zip: SafeZipReader;
  try {
    zip = await SafeZipReader.open(filePath);
  } catch {
    throw new Error('パッケージファイルを開けませんでした。');
  }

  let tempDir: string | null = null;
  try {
    let declaredTotalBytes = 0;
    for (const entry of zip.entries) {
      if (!isSafeZipEntryName(entry.entryName)) {
        throw new Error(`不正なパスを含むパッケージです: ${entry.entryName}`);
      }
      declaredTotalBytes += entry.uncompressedSize;
      if (declaredTotalBytes > MAX_PACKAGE_TOTAL_BYTES) {
        throw new Error('パッケージの合計サイズが大きすぎます（上限 4 GB）。');
      }
    }

    let totalExtractedBytes = 0;
    const addExtractedBytes = (bytes: number) => {
      totalExtractedBytes += bytes;
      if (totalExtractedBytes > MAX_PACKAGE_TOTAL_BYTES) {
        throw new Error('パッケージの合計サイズが大きすぎます（上限 4 GB）。');
      }
    };

    const manifestEntry = zip.getEntry('manifest.json');
    if (!manifestEntry || manifestEntry.isDirectory) {
      throw new Error('パッケージに manifest.json が含まれていません。');
    }
    let manifestBuf: Buffer;
    try {
      manifestBuf = await zip.readEntryBuffer(manifestEntry, MAX_PACKAGE_MANIFEST_BYTES);
    } catch (err) {
      if (err instanceof ZipEntryTooLargeError) {
        throw new Error('パッケージの manifest.json が大きすぎます。');
      }
      throw new Error('パッケージの manifest.json を読み込めませんでした。');
    }
    addExtractedBytes(manifestBuf.byteLength);
    let manifest: PackageManifest;
    try {
      manifest = JSON.parse(manifestBuf.toString('utf8')) as PackageManifest;
    } catch {
      throw new Error('パッケージの manifest.json を読み込めませんでした。');
    }
    if (!isValidPackageManifest(manifest)) {
      throw new Error('対応していないパッケージ形式またはバージョンです。');
    }

    const bookEntry = zip.getEntry('book.json');
    if (!bookEntry || bookEntry.isDirectory) {
      throw new Error('パッケージに book.json が含まれていません。');
    }
    let bookBuf: Buffer;
    try {
      bookBuf = await zip.readEntryBuffer(bookEntry, MAX_PACKAGE_BOOK_BYTES);
    } catch (err) {
      if (err instanceof ZipEntryTooLargeError) {
        throw new Error('パッケージの book.json が大きすぎます。');
      }
      throw new Error('パッケージの book.json を読み込めませんでした。');
    }
    addExtractedBytes(bookBuf.byteLength);
    let project: SavedBookProject;
    try {
      project = JSON.parse(bookBuf.toString('utf8')) as SavedBookProject;
    } catch {
      throw new Error('パッケージの book.json を読み込めませんでした。');
    }
    if (!isValidImportedProject(project)) {
      throw new Error('パッケージの本データの形式が正しくありません。');
    }

    const safeBaseId = sanitizeId(project.id);
    const existingSafeIds = new Set(
      existingIds.map((item) => {
        try {
          return sanitizeId(item);
        } catch {
          return item;
        }
      }),
    );
    const renamed = existingIds.includes(project.id) || existingSafeIds.has(safeBaseId);
    const id = renamed ? `${safeBaseId}-import-${Date.now()}` : safeBaseId;

    const importedImages = new Map<string, Buffer>();
    let totalImageBytes = 0;
    for (const entry of zip.entries) {
      if (entry.isDirectory) continue;
      const match = /^images\/([^/]+)$/.exec(entry.entryName);
      if (!match) continue;
      const file = match[1];
      if (!isValidBookImageFile(file)) continue;
      if (entry.uncompressedSize > MAX_BOOK_IMAGE_BYTES) continue;
      let data: Buffer;
      try {
        data = await zip.readEntryBuffer(entry, MAX_BOOK_IMAGE_BYTES);
      } catch {
        continue;
      }
      if (data.byteLength === 0 || data.byteLength > MAX_BOOK_IMAGE_BYTES) continue;
      if (totalImageBytes + data.byteLength > MAX_BOOK_IMAGES_TOTAL_BYTES) break;
      if (!isValidImageBytesForFile(data, file)) continue;
      addExtractedBytes(data.byteLength);
      totalImageBytes += data.byteLength;
      importedImages.set(file, data);
    }

    if (importedImages.size > 0) {
      let imagesDir: string;
      if (opts.imagesDirFor) {
        imagesDir = await opts.imagesDirFor(id);
      } else if (opts.userDataDir) {
        imagesDir = path.join(opts.userDataDir, 'book-images', sanitizeId(id));
      } else if (opts.imagesDir) {
        imagesDir = path.join(opts.imagesDir, sanitizeId(id));
      } else if (path.basename(opts.libraryDir) === 'library') {
        imagesDir = bookImagesDirFor(path.dirname(opts.libraryDir), id);
      } else {
        imagesDir = path.join(opts.libraryDir, 'book-images', sanitizeId(id));
      }
      try {
        await fs.mkdir(imagesDir, { recursive: true });
        for (const [file, data] of importedImages) {
          await fs.writeFile(path.join(imagesDir, file), data);
        }
      } catch {
        // Picture storage failures must not fail the import.
      }
    }

    const sourceImages = Array.isArray(project.document.images) ? project.document.images : undefined;
    const keptImages = sourceImages?.filter(
      (image) =>
        image &&
        isValidBookImageFile(image.file) &&
        Number.isInteger(image.beforeLine) &&
        image.beforeLine >= 0 &&
        importedImages.has(image.file),
    );
    const nextDocument: AozoraDocument = {
      ...project.document,
      id,
    };
    if (sourceImages) {
      if (keptImages && keptImages.length > 0) nextDocument.images = keptImages;
      else delete nextDocument.images;
    }
    // Always align both project.id and document.id with the safe imported id so saving later
    // can never overwrite another book with a mismatched document.id.
    const nextProject: SavedBookProject = {
      ...project,
      id,
      document: nextDocument,
    };
    delete nextProject.lastLineIndex;
    delete nextProject.revision;
    delete nextProject.history;
    await save(nextProject);

    const noteEntries: Array<{ lang: string; text: string }> = [];
    for (const entry of zip.entries) {
      if (entry.isDirectory) continue;
      const match = /^notes\/([a-z]{2,3})\.md$/.exec(entry.entryName);
      if (!match) continue;
      const lang = match[1];
      if (!isValidNoteLang(lang)) continue;
      if (entry.uncompressedSize > MAX_NOTE_BYTES) continue;
      let data: Buffer;
      try {
        data = await zip.readEntryBuffer(entry, MAX_NOTE_BYTES);
      } catch {
        continue;
      }
      if (data.byteLength > MAX_NOTE_BYTES) continue;
      addExtractedBytes(data.byteLength);
      const text = data.toString('utf8');
      if (!text) continue;
      noteEntries.push({ lang, text });
    }
    noteEntries.sort((a, b) => a.lang.localeCompare(b.lang));
    if (noteEntries.length > 0) {
      let notesDir: string;
      if (opts.notesDirFor) {
        notesDir = await opts.notesDirFor(id);
      } else if (opts.notesDir) {
        notesDir = opts.notesDir;
      } else if (path.basename(opts.libraryDir) === 'library') {
        notesDir = getInternalNotesDir(path.dirname(opts.libraryDir), id);
      } else {
        notesDir = path.join(opts.libraryDir, 'library-notes', sanitizeId(id));
      }
      for (const { lang, text } of noteEntries.slice(0, MAX_NOTE_FILES)) {
        try {
          await writeNote(notesDir, lang, text);
        } catch {
          // Ignore notes that cannot be stored.
        }
      }
    }

    if (opts.saveBookmarks) {
      try {
        const bookmarksEntry = zip.getEntry('bookmarks.json');
        if (
          bookmarksEntry &&
          !bookmarksEntry.isDirectory &&
          bookmarksEntry.uncompressedSize > 0 &&
          bookmarksEntry.uncompressedSize <= MAX_PACKAGE_BOOKMARKS_BYTES
        ) {
          const data = await zip.readEntryBuffer(bookmarksEntry, MAX_PACKAGE_BOOKMARKS_BYTES);
          if (data.byteLength > 0 && data.byteLength <= MAX_PACKAGE_BOOKMARKS_BYTES) {
            addExtractedBytes(data.byteLength);
            const parsed = JSON.parse(data.toString('utf8')) as {
              version?: unknown;
              bookmarks?: unknown;
            };
            if (
              parsed &&
              typeof parsed === 'object' &&
              parsed.version === BOOKMARKS_VERSION &&
              Array.isArray(parsed.bookmarks)
            ) {
              const now = new Date().toISOString();
              const imported: Bookmark[] = [];
              for (const raw of parsed.bookmarks.slice(0, MAX_PACKAGE_BOOKMARKS)) {
                if (!raw || typeof raw !== 'object') continue;
                const candidateInput = {
                  ...(raw as Record<string, unknown>),
                  machine:
                    typeof (raw as Record<string, unknown>).machine === 'string'
                      ? ((raw as Record<string, unknown>).machine as string)
                      : '',
                };
                if (!isValidBookmark(candidateInput) || candidateInput.deleted) continue;
                imported.push({
                  id: randomUUID(),
                  bookId: id,
                  bookTitle: project.document.title ?? '',
                  bookAuthor: project.document.author ?? '',
                  lineIndex: resolveBookmarkLine(candidateInput, project.document.lines),
                  excerpt: makeExcerpt(candidateInput.excerpt),
                  color: candidateInput.color,
                  ...(candidateInput.note ? { note: candidateInput.note } : {}),
                  createdAt: now,
                  updatedAt: now,
                  machine: '',
                });
              }
              if (imported.length > 0) await opts.saveBookmarks(imported);
            }
          }
        }
      } catch {
        // Ignore unreadable or invalid bookmarks payloads.
      }
    }

    const audio = Array.isArray(manifest.audio) ? manifest.audio : [];
    if (audio.length > MAX_PACKAGE_AUDIO_ENTRIES) {
      throw new Error('パッケージの音声ファイル数が上限を超えています。');
    }
    const seenKeys = new Set<string>();
    let audioFiles = 0;

    for (const item of audio) {
      if (!item || typeof item.key !== 'string' || !isSafeCacheKey(item.key)) {
        throw new Error('パッケージの音声キーが不正です。');
      }
      if (seenKeys.has(item.key)) continue;
      seenKeys.add(item.key);

      const wavPath = path.join(cacheDir, `${item.key}.wav`);
      let alreadyCached = false;
      try {
        const stat = await fs.stat(wavPath);
        alreadyCached = stat.isFile();
      } catch {
        alreadyCached = false;
      }
      if (alreadyCached) {
        audioFiles += 1;
        continue;
      }

      if (typeof item.file !== 'string' || !isSafeZipEntryName(item.file)) {
        throw new Error('パッケージの音声ファイルパスが不正です。');
      }
      const audioEntry = zip.getEntry(item.file);
      if (!audioEntry || audioEntry.isDirectory) {
        throw new Error(`パッケージに音声ファイルが含まれていません: ${item.file}`);
      }
      if (audioEntry.uncompressedSize > MAX_PACKAGE_AUDIO_ENTRY_BYTES) {
        throw new Error(`パッケージの音声ファイルが大きすぎます: ${item.file}`);
      }

      if (!tempDir) {
        tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-package-import-'));
        await fs.mkdir(cacheDir, { recursive: true });
      }
      const mp3Path = path.join(tempDir, `${item.key}.mp3`);
      const wavOutPath = path.join(tempDir, `${item.key}.wav`);
      try {
        const extractedBytes = await zip.extractEntryToFile(
          audioEntry,
          mp3Path,
          MAX_PACKAGE_AUDIO_ENTRY_BYTES,
        );
        addExtractedBytes(extractedBytes);
      } catch (err) {
        if (err instanceof ZipEntryTooLargeError) {
          throw new Error(`パッケージの音声ファイルが大きすぎます: ${item.file}`);
        }
        throw err;
      }
      try {
        await decodeMp3ToWav(mp3Path, wavOutPath);
        const tmpWav = `${wavPath}.${process.pid}.${Date.now()}.tmp`;
        await fs.copyFile(wavOutPath, tmpWav);
        try {
          await fs.rename(tmpWav, wavPath);
        } catch (err) {
          await fs.unlink(tmpWav).catch(() => undefined);
          throw err;
        }
      } finally {
        await fs.unlink(mp3Path).catch(() => undefined);
        await fs.unlink(wavOutPath).catch(() => undefined);
      }
      audioFiles += 1;
    }

    return { id, title: project.document.title, audioFiles, renamed };
  } finally {
    await zip.close();
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

/** Id and title of the book inside a package, without importing it. Null when unreadable. */
export function readPackageIdentity(filePath: string): { id: string; title: string } | null {
  try {
    const data = readZipEntrySync(filePath, 'book.json', MAX_PACKAGE_BOOK_BYTES);
    if (!data) return null;
    const project = JSON.parse(data.toString('utf8')) as SavedBookProject;
    if (typeof project?.id !== 'string' || !project.id) return null;
    return { id: project.id, title: project.document?.title ?? '' };
  } catch {
    return null;
  }
}

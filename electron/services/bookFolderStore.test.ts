import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ManifestVoice,
  SavedBookProject,
  SynthesizeRequest,
} from '../../src/shared/types';
import { createSilenceWavBuffer } from './audiobookExporter';
import {
  buildBookFolderName,
  cleanShelfName,
  copyBooksToFolder,
  deleteBookFromFolder,
  exportAudioForBookInFolder,
  getMachineName,
  importAudioFromBookFolder,
  listBooksInFolder,
  listShelvesInFolder,
  moveBookToShelf,
  listPositionsInFolder,
  loadBookFromFolder,
  saveBookToFolder,
  updatePositionInFolder,
} from './bookFolderStore';
import { sanitizeId, saveLibraryBook } from './libraryService';
import { speechCacheKey } from './speechCache';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'book-folder-test-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(overrides: Partial<SavedBookProject> = {}): SavedBookProject {
  const id = overrides.id ?? 'book-test';
  return {
    id,
    savedAt: '2026-01-01T00:00:00.000Z',
    document: {
      id,
      title: 'Folder Test',
      author: 'Tester',
      sourceType: 'sample',
      language: 'ja',
      chapters: [{ index: 1, title: 'Chapter 1', startLineIndex: 0 }],
      lines: [
        {
          id: 'line-0',
          index: 0,
          type: 'narration',
          chapterIndex: 1,
          character: '',
          displayText: '一行目',
          readingText: 'いちぎょうめ',
          translations: { en: 'First line' },
          isParagraphEnd: true,
        },
      ],
    },
    characters: [],
    characterVoiceMap: {},
    dictionary: [],
    engine: 'voicevox',
    voiceId: 'voice-default',
    dialogueVoiceId: null,
    ...overrides,
  };
}

const voice: ManifestVoice = {
  engine: 'voicevox',
  voiceId: 'voice-default',
  speedScale: 1,
  pitchScale: 0,
  intonationScale: 1,
  volumeScale: 1,
  styleWeight: 1,
};

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('bookFolderStore', () => {
  it('saves, lists and loads a book folder round trip', async () => {
    const root = await makeTempDir();
    const project = makeProject({ lastLineIndex: 5 });
    const summary = await saveBookToFolder(root, project, { appVersion: '1.2.3' });
    expect(summary.title).toBe('Folder Test');
    expect(summary.translatedLangs).toEqual(['en']);

    const folderName = buildBookFolderName(project);
    expect(folderName).toBe('Folder Test — book-test');
    const folder = path.join(root, folderName);
    const bookJson = JSON.parse(await fs.readFile(path.join(folder, 'book.json'), 'utf-8'));
    expect('lastLineIndex' in bookJson).toBe(false);
    expect(bookJson.id).toBe('book-test');
    const manifest = JSON.parse(await fs.readFile(path.join(folder, 'manifest.json'), 'utf-8'));
    expect(manifest.format).toBe('entrelignes-book-package');
    expect(manifest.version).toBe(1);
    expect(manifest.audio).toEqual([]);
    expect(manifest.appVersion).toBe('1.2.3');

    const positions = await fs.readdir(path.join(folder, 'positions'));
    expect(positions).toEqual([`${getMachineName()}.json`]);
    const pos = JSON.parse(
      await fs.readFile(path.join(folder, 'positions', `${getMachineName()}.json`), 'utf-8'),
    );
    expect(pos.lastLineIndex).toBe(5);
    expect(typeof pos.updatedAt).toBe('string');

    const list = await listBooksInFolder(root);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('book-test');
    expect(list[0].lastLineIndex).toBe(5);

    const loaded = await loadBookFromFolder(root, 'book-test');
    expect(loaded.document.title).toBe('Folder Test');
    expect(loaded.lastLineIndex).toBe(5);
    expect(loaded.voiceId).toBe('voice-default');
  });

  it('writes positions to this machine file and loads the newest position', async () => {
    const root = await makeTempDir();
    const project = makeProject({ id: 'book-pos' });
    await saveBookToFolder(root, project);
    const folder = path.join(root, buildBookFolderName(project));

    await updatePositionInFolder(root, 'book-pos', 12);
    const machinePath = path.join(folder, 'positions', `${getMachineName()}.json`);
    const machinePos = JSON.parse(await fs.readFile(machinePath, 'utf-8'));
    expect(machinePos.lastLineIndex).toBe(12);

    const otherPath = path.join(folder, 'positions', 'other-mac.json');
    await fs.writeFile(
      otherPath,
      JSON.stringify({ lastLineIndex: 99, updatedAt: '2000-01-01T00:00:00.000Z' }),
      'utf-8',
    );
    expect((await loadBookFromFolder(root, 'book-pos')).lastLineIndex).toBe(12);

    await fs.writeFile(
      otherPath,
      JSON.stringify({ lastLineIndex: 20, updatedAt: '2999-01-01T00:00:00.000Z' }),
      'utf-8',
    );
    expect((await loadBookFromFolder(root, 'book-pos')).lastLineIndex).toBe(20);

    await updatePositionInFolder(root, 'book-pos', -1);
    expect((await loadBookFromFolder(root, 'book-pos')).lastLineIndex).toBe(20);
  });

  it('keeps one folder when the title changes, found by id', async () => {
    const root = await makeTempDir();
    await saveBookToFolder(root, makeProject({ id: 'book-rename' }));
    const before = (await fs.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(before).toHaveLength(1);

    const renamed = makeProject({ id: 'book-rename' });
    renamed.document = { ...renamed.document, title: 'Brand New Title' };
    await saveBookToFolder(root, renamed);

    const after = (await fs.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(after).toEqual(before);
    const list = await listBooksInFolder(root);
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('Brand New Title');
    const loaded = await loadBookFromFolder(root, 'book-rename');
    expect(loaded.document.title).toBe('Brand New Title');
  });

  it('moves deleted books into .trash instead of deleting them', async () => {
    const root = await makeTempDir();
    const project = makeProject({ id: 'book-trash' });
    await saveBookToFolder(root, project);
    const folderName = buildBookFolderName(project);

    await deleteBookFromFolder(root, 'book-trash');
    expect(await listBooksInFolder(root)).toHaveLength(0);
    expect(await fs.readdir(root)).toContain('.trash');
    const trashed = await fs.readdir(path.join(root, '.trash'));
    expect(trashed.some((name) => name.startsWith(folderName))).toBe(true);
    const trashedDir = path.join(root, '.trash', trashed[0]);
    const bookJson = JSON.parse(await fs.readFile(path.join(trashedDir, 'book.json'), 'utf-8'));
    expect(bookJson.id).toBe('book-trash');

    await deleteBookFromFolder(root, 'does-not-exist');
  });

  it('ignores Syncthing conflict files and folders', async () => {
    const root = await makeTempDir();
    const project = makeProject({ id: 'book-conflict' });
    await saveBookToFolder(root, project);
    const folder = path.join(root, buildBookFolderName(project));

    const conflictProject = makeProject({ id: 'book-conflict-copy' });
    const conflictDir = path.join(root, 'Conflict.sync-conflict-20260101-000000');
    await fs.mkdir(conflictDir, { recursive: true });
    await fs.writeFile(
      path.join(conflictDir, 'book.json'),
      JSON.stringify(conflictProject),
      'utf-8',
    );

    await fs.mkdir(path.join(folder, 'positions'), { recursive: true });
    const conflictPos = path.join(
      folder,
      'positions',
      `${getMachineName()}.sync-conflict-20260101-000000.json`,
    );
    await fs.writeFile(
      conflictPos,
      JSON.stringify({ lastLineIndex: 999, updatedAt: '2999-01-01T00:00:00.000Z' }),
      'utf-8',
    );

    const list = await listBooksInFolder(root);
    expect(list.map((book) => book.id)).toEqual(['book-conflict']);
    expect((await loadBookFromFolder(root, 'book-conflict')).lastLineIndex).toBeUndefined();
  });

  it('exports prepared audio as MP3 and imports it back into a fresh cache', async () => {
    const root = await makeTempDir();
    const cacheDir = await makeTempDir('book-folder-cache-');
    const freshCache = await makeTempDir('book-folder-fresh-cache-');
    const project = makeProject({ id: 'book-audio' });
    await saveBookToFolder(root, project, { voice, appVersion: '1.2.3' });

    const request: SynthesizeRequest = {
      engine: 'voicevox',
      baseUrl: 'http://127.0.0.1:50021',
      text: '一行目',
      voiceId: 'voice-default',
      speedScale: 1,
      pitchScale: 0,
      intonationScale: 1,
      volumeScale: 1,
      styleWeight: 1,
    };
    const key = speechCacheKey(request);
    await fs.writeFile(
      path.join(cacheDir, `${key}.wav`),
      createSilenceWavBuffer(40, 24000, 1, 16),
    );

    const exported = await exportAudioForBookInFolder(root, 'book-audio', {
      audio: [{ lineIndex: 0, request }],
      voice,
      cacheDir,
      appVersion: '1.2.3',
    });
    expect(exported).toEqual({ exported: 1, missing: 0, skipped: 0 });

    const folder = path.join(root, buildBookFolderName(project));
    const mp3Path = path.join(folder, 'audio', `${key}.mp3`);
    expect((await fs.stat(mp3Path)).isFile()).toBe(true);
    const manifest = JSON.parse(await fs.readFile(path.join(folder, 'manifest.json'), 'utf-8'));
    expect(manifest.audio).toEqual([
      { lineIndex: 0, key, file: `audio/${key}.mp3` },
    ]);

    const again = await exportAudioForBookInFolder(root, 'book-audio', {
      audio: [{ lineIndex: 0, request }],
      voice,
      cacheDir,
      appVersion: '1.2.3',
    });
    expect(again).toEqual({ exported: 0, missing: 0, skipped: 1 });

    const imported = await importAudioFromBookFolder(root, 'book-audio', {
      cacheDir: freshCache,
    });
    expect(imported).toEqual({ imported: 1, cached: 0, missing: 0 });
    expect((await fs.stat(path.join(freshCache, `${key}.wav`))).isFile()).toBe(true);

    const importedAgain = await importAudioFromBookFolder(root, 'book-audio', {
      cacheDir: freshCache,
    });
    expect(importedAgain).toEqual({ imported: 0, cached: 1, missing: 0 });
  });

  it('caches folder lookups and does not re-read other books for a second id', async () => {
    const root = await makeTempDir();
    for (const id of ['book-a', 'book-b']) {
      const folder = path.join(root, `Folder — ${id}`);
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(
        path.join(folder, 'book.json'),
        JSON.stringify(makeProject({ id })),
        'utf-8',
      );
    }

    const first = await loadBookFromFolder(root, 'book-a');
    expect(first.id).toBe('book-a');

    const readSpy = vi.spyOn(fs, 'readFile');
    const second = await loadBookFromFolder(root, 'book-b');
    expect(second.id).toBe('book-b');
    const readPaths = readSpy.mock.calls.map(([file]) => String(file));
    expect(readPaths.some((file) => file.includes('book-a'))).toBe(false);
    expect(readPaths.some((file) => file.includes('book-b'))).toBe(true);
  });

  it('copies books to a new folder and skips existing ids from an internal library', async () => {
    const sourceDir = await makeTempDir('book-folder-source-');
    const targetDir = await makeTempDir('book-folder-target-');
    const cacheDir = await makeTempDir('book-folder-empty-cache-');
    await saveLibraryBook(sourceDir, makeProject({ id: 'book-one' }));
    await saveLibraryBook(sourceDir, makeProject({ id: 'book-two' }));
    await saveBookToFolder(targetDir, makeProject({ id: 'book-one' }));

    const result = await copyBooksToFolder(targetDir, {
      sourceLibraryDir: sourceDir,
      cacheDir,
      appVersion: '1.2.3',
    });
    expect(result).toEqual({ copied: 1, skipped: 1 });
    const targetBooks = await listBooksInFolder(targetDir);
    expect(targetBooks.map((book) => book.id).sort()).toEqual(['book-one', 'book-two']);
    expect(await listBooksInFolder(sourceDir)).toHaveLength(0);
    expect(await fs.readdir(sourceDir)).toContain('book-one.json');
    expect(await fs.readdir(sourceDir)).toContain('book-two.json');
  });

  it('never treats the bookmarks directory as a book when listing or copying', async () => {
    const sourceRoot = await makeTempDir('book-folder-src-bm-');
    const targetRoot = await makeTempDir('book-folder-dst-bm-');
    const cacheDir = await makeTempDir('book-folder-empty-cache-');
    await saveBookToFolder(sourceRoot, makeProject({ id: 'book-one' }));

    const bookmarksDir = path.join(sourceRoot, 'bookmarks');
    await fs.mkdir(bookmarksDir, { recursive: true });
    await fs.writeFile(
      path.join(bookmarksDir, 'book.json'),
      JSON.stringify(makeProject({ id: 'not-a-book' })),
      'utf-8',
    );
    await fs.writeFile(
      path.join(bookmarksDir, `${getMachineName()}.json`),
      JSON.stringify({ version: 1, bookmarks: [] }),
      'utf-8',
    );

    expect((await listBooksInFolder(sourceRoot)).map((book) => book.id)).toEqual(['book-one']);
    const copied = await copyBooksToFolder(targetRoot, {
      sourceFolderRoot: sourceRoot,
      sourceLibraryDir: sourceRoot,
      cacheDir,
      appVersion: '1.2.3',
    });
    expect(copied).toEqual({ copied: 1, skipped: 0 });
    expect((await listBooksInFolder(targetRoot)).map((book) => book.id)).toEqual(['book-one']);
    expect(await fs.stat(path.join(targetRoot, 'bookmarks')).catch(() => null)).toBeNull();
  });

  it('lists per-Mac positions newest first and marks this Mac', async () => {
    const root = await makeTempDir();
    const project = makeProject({ id: 'book-positions' });
    await saveBookToFolder(root, project);
    const folder = path.join(root, buildBookFolderName(project));
    const positionsDir = path.join(folder, 'positions');
    await fs.mkdir(positionsDir, { recursive: true });
    await fs.writeFile(
      path.join(positionsDir, 'other-mac_local.json'),
      JSON.stringify({ lastLineIndex: 42, updatedAt: '2026-01-02T00:00:00.000Z' }),
      'utf-8',
    );
    await fs.writeFile(
      path.join(positionsDir, `${getMachineName()}.json`),
      JSON.stringify({ lastLineIndex: 7, updatedAt: '2026-01-01T00:00:00.000Z' }),
      'utf-8',
    );
    await fs.writeFile(
      path.join(positionsDir, 'broken.sync-conflict-20260101.json'),
      JSON.stringify({ lastLineIndex: 99, updatedAt: '2999-01-01T00:00:00.000Z' }),
      'utf-8',
    );
    await fs.writeFile(path.join(positionsDir, 'broken.json'), '{bad', 'utf-8');

    const positions = await listPositionsInFolder(root, 'book-positions');
    expect(positions.map((position) => position.machine)).toEqual([
      'other-mac_local',
      getMachineName(),
    ]);
    expect(positions[0]).toMatchObject({
      lastLineIndex: 42,
      isThisMac: false,
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(positions[1]).toMatchObject({
      lastLineIndex: 7,
      isThisMac: true,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('copies books from another folder library without deleting the source', async () => {
    const sourceRoot = await makeTempDir('book-folder-src-root-');
    const targetRoot = await makeTempDir('book-folder-dst-root-');
    const cacheDir = await makeTempDir('book-folder-empty-cache-');
    await saveBookToFolder(sourceRoot, makeProject({ id: 'book-one' }));
    await saveBookToFolder(sourceRoot, makeProject({ id: 'book-two' }));
    await saveBookToFolder(targetRoot, makeProject({ id: 'book-one' }));

    const result = await copyBooksToFolder(targetRoot, {
      sourceFolderRoot: sourceRoot,
      sourceLibraryDir: sourceRoot,
      cacheDir,
      appVersion: '1.2.3',
    });
    expect(result).toEqual({ copied: 1, skipped: 1 });
    expect(await listBooksInFolder(targetRoot)).toHaveLength(2);
    expect(await listBooksInFolder(sourceRoot)).toHaveLength(2);
  });

  it('aligns document.id when opening an existing folder book whose document.id was unsanitized', async () => {
    const root = await makeTempDir('book-folder-legacy-id-');
    const project = makeProject({ id: 'my.book', lastLineIndex: 7 });
    const saved = await saveBookToFolder(root, project);
    const safeId = sanitizeId('my.book');
    expect(saved.id).toBe(safeId);

    // Simulate an existing book saved before this fix (project.id sanitized, document.id raw).
    const folder = path.join(root, (await fs.readdir(root))[0]);
    const raw = JSON.parse(await fs.readFile(path.join(folder, 'book.json'), 'utf-8'));
    raw.document.id = 'my.book';
    await fs.writeFile(path.join(folder, 'book.json'), JSON.stringify(raw, null, 2), 'utf-8');

    const loaded = await loadBookFromFolder(root, safeId);
    expect(loaded.id).toBe(safeId);
    expect(loaded.document.id).toBe(safeId);
    expect(loaded.lastLineIndex).toBe(7);
  });

  it('does not duplicate manifest.audio entries when re-encoding a retake', async () => {
    const root = await makeTempDir('book-folder-retake-');
    const cacheDir = await makeTempDir('book-folder-retake-cache-');
    const project = makeProject({ id: 'book-retake' });
    await saveBookToFolder(root, project);

    const req: SynthesizeRequest = {
      engine: 'voicevox',
      text: '一行目',
      voiceId: 'voice-default',
      speedScale: 1,
      pitchScale: 0,
      intonationScale: 1,
      volumeScale: 1,
      styleWeight: 1,
    };
    const key = speechCacheKey(req);
    const wavPath = path.join(cacheDir, `${key}.wav`);
    // Initial long recording (3.0 s)
    await fs.writeFile(wavPath, createSilenceWavBuffer(3000));
    const first = await exportAudioForBookInFolder(root, 'book-retake', {
      audio: [{ lineIndex: 0, request: req }],
      voice,
      cacheDir,
      appVersion: '1.0.0',
    });
    expect(first.exported).toBe(1);

    // Shorter retake (0.5 s) triggers re-encoding
    await fs.writeFile(wavPath, createSilenceWavBuffer(500));
    const retake = await exportAudioForBookInFolder(root, 'book-retake', {
      audio: [{ lineIndex: 0, request: req }],
      voice,
      cacheDir,
      appVersion: '1.0.0',
    });
    expect(retake.exported).toBe(1);

    const folder = path.join(root, buildBookFolderName(project));
    const manifest = JSON.parse(await fs.readFile(path.join(folder, 'manifest.json'), 'utf-8'));
    expect(manifest.audio).toHaveLength(1);
  });
});

describe('shelves (subfolders of the library)', () => {
  const book = (id: string, title = 'Folder Test') => {
    const project = makeProject({ id });
    project.document.title = title;
    return project;
  };

  it('finds the books that were moved into subfolders, and lists empty subfolders', async () => {
    const root = await makeTempDir();
    await saveBookToFolder(root, book('book-a', 'A'), { appVersion: '1' });
    await saveBookToFolder(root, book('book-b', 'B'), { appVersion: '1' });
    await fs.mkdir(path.join(root, 'Kids', 'Read'), { recursive: true });
    await fs.mkdir(path.join(root, 'Empty'));
    await fs.rename(path.join(root, 'A — book-a'), path.join(root, 'Kids', 'Read', 'A — book-a'));
    const list = await listBooksInFolder(root);
    expect(list.map((b) => [b.id, b.shelf]).sort()).toEqual([
      ['book-a', 'Kids/Read'],
      ['book-b', undefined],
    ]);
    expect(await listShelvesInFolder(root)).toEqual(['Empty', 'Kids', 'Kids/Read']);
  });

  it('moves a book, then saves, remembers the place and deletes where it is', async () => {
    const root = await makeTempDir();
    await saveBookToFolder(root, book('book-a', 'A'), { appVersion: '1' });
    expect(await moveBookToShelf(root, 'book-a', ' Kids: to prepare ')).toBe('Kids - to prepare');
    const folder = path.join(root, 'Kids - to prepare', 'A — book-a');
    await saveBookToFolder(root, book('book-a', 'A changed'), { appVersion: '1' });
    await updatePositionInFolder(root, 'book-a', 0);
    expect((await fs.readdir(root)).filter((name) => !name.startsWith('.'))).toEqual(['Kids - to prepare']);
    expect(JSON.parse(await fs.readFile(path.join(folder, 'book.json'), 'utf-8')).document.title).toBe('A changed');
    expect((await listPositionsInFolder(root, 'book-a')).length).toBe(1);

    await moveBookToShelf(root, 'book-a', '');
    expect((await listBooksInFolder(root))[0].shelf).toBeUndefined();
    await moveBookToShelf(root, 'book-a', 'Read');
    await deleteBookFromFolder(root, 'book-a');
    expect(await listBooksInFolder(root)).toEqual([]);
    expect((await fs.readdir(path.join(root, '.trash'))).length).toBe(1);
  });

  it('keeps a book found again after it was moved in the Finder while open', async () => {
    const root = await makeTempDir();
    await saveBookToFolder(root, book('book-a', 'A'), { appVersion: '1' });
    await fs.mkdir(path.join(root, 'Reading'));
    await fs.rename(path.join(root, 'A — book-a'), path.join(root, 'Reading', 'A — book-a'));
    await saveBookToFolder(root, book('book-a', 'A'), { appVersion: '1' });
    expect(await fs.readdir(root)).toEqual(['Reading']);
  });

  it('refuses names that would hide the book or leave the library', async () => {
    const root = await makeTempDir();
    await saveBookToFolder(root, book('book-a', 'A'), { appVersion: '1' });
    expect(cleanShelfName('../../etc')).toBe('etc');
    await expect(moveBookToShelf(root, 'book-a', '..')).rejects.toThrow();
    await expect(moveBookToShelf(root, 'book-a', 'bookmarks')).rejects.toThrow();
    await expect(moveBookToShelf(root, 'book-a', 'A — book-a')).rejects.toThrow();
    expect((await listBooksInFolder(root)).length).toBe(1);
  });

  it('does not take a book that is still arriving for a shelf', async () => {
    const root = await makeTempDir();
    await fs.mkdir(path.join(root, 'Oz — doc-1798283802951', 'audio'), { recursive: true });
    expect(await listShelvesInFolder(root)).toEqual([]);
  });

  it('keeps the shelves when the library is copied to another folder', async () => {
    const root = await makeTempDir();
    const target = await makeTempDir();
    await saveBookToFolder(root, book('book-a', 'A'), { appVersion: '1' });
    await moveBookToShelf(root, 'book-a', 'Kids/Read');
    await copyBooksToFolder(target, {
      sourceFolderRoot: root,
      sourceLibraryDir: await makeTempDir(),
      cacheDir: await makeTempDir(),
      appVersion: '1',
    });
    expect((await listBooksInFolder(target))[0].shelf).toBe('Kids/Read');
  });
});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Bookmark } from '../../src/shared/bookmarks';
import { sanitizeId } from './libraryService';
import {
  copyBookmarksBetweenRoots,
  copyBookmarksFromUserData,
  deleteBookmark,
  listBookmarks,
  saveBookmark,
  saveImportedBookmarks,
} from './bookmarkStore';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'bookmark-store-test-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeBookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    id: 'bm-1',
    bookId: 'book-1',
    bookTitle: 'Title',
    bookAuthor: 'Author',
    lineIndex: 2,
    excerpt: 'line',
    color: 'orange',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    machine: 'MacA_local',
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('bookmarkStore', () => {
  it('writes one file per machine in the library bookmarks folder', async () => {
    const libraryFolder = await makeTempDir();
    const userDataDir = await makeTempDir();
    const opts = { libraryFolder, userDataDir, machine: 'MacA_local' };

    const saved = await saveBookmark(opts, makeBookmark());
    expect(saved.machine).toBe('MacA_local');
    expect(saved.updatedAt >= saved.createdAt).toBe(true);

    const dirFiles = await fs.readdir(path.join(libraryFolder, 'bookmarks'));
    expect(dirFiles).toEqual(['MacA_local.json']);
    const raw = JSON.parse(
      await fs.readFile(path.join(libraryFolder, 'bookmarks', 'MacA_local.json'), 'utf-8'),
    );
    expect(raw.version).toBe(1);
    expect(raw.bookmarks).toHaveLength(1);
    expect(await fs.readdir(`${userDataDir}/bookmarks`).catch(() => [])).not.toContain(
      'MacA_local.json',
    );

    expect(await listBookmarks(opts)).toHaveLength(1);
    expect(await listBookmarks({ ...opts, bookId: 'other' })).toEqual([]);
  });

  it('merges bookmark files from all Macs and uses newest updatedAt per id', async () => {
    const libraryFolder = await makeTempDir();
    const opts = { libraryFolder, userDataDir: libraryFolder };
    const otherDir = path.join(libraryFolder, 'bookmarks');
    await fs.mkdir(otherDir, { recursive: true });
    await fs.writeFile(
      path.join(otherDir, 'MacB_local.json'),
      JSON.stringify({
        version: 1,
        bookmarks: [
          makeBookmark({
            id: 'shared',
            color: 'blue',
            updatedAt: '2999-01-03T00:00:00.000Z',
            machine: 'MacB_local',
          }),
          makeBookmark({ id: 'other-only', lineIndex: 9, machine: 'MacB_local' }),
        ],
      }),
      'utf-8',
    );

    // Before the local edit, the MacB copy is the newest one even if its date is far ahead.
    const before = await listBookmarks({ ...opts, machine: 'MacA_local' });
    expect(before.find((bookmark) => bookmark.id === 'shared')?.color).toBe('blue');

    const saved = await saveBookmark(
      { ...opts, machine: 'MacA_local' },
      makeBookmark({ id: 'shared', color: 'red', updatedAt: '2026-01-02T00:00:00.000Z' }),
    );
    expect(saved.color).toBe('red');
    expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse('2999-01-03T00:00:00.000Z'));
    const ownPath = path.join(otherDir, 'MacA_local.json');
    const own = JSON.parse(await fs.readFile(ownPath, 'utf-8'));
    expect(own.bookmarks).toHaveLength(1);
    expect(own.bookmarks[0].color).toBe('red');

    const merged = await listBookmarks({ ...opts, machine: 'MacA_local' });
    expect(merged.map((bookmark) => bookmark.id).sort()).toEqual(['other-only', 'shared']);
    expect(merged.find((bookmark) => bookmark.id === 'shared')?.color).toBe('red');

    // Editing a bookmark created on another Mac copies it into this Mac's file with the same id.
    await saveBookmark(
      { ...opts, machine: 'MacA_local' },
      makeBookmark({
        id: 'other-only',
        lineIndex: 9,
        color: 'purple',
        updatedAt: '2030-01-01T00:00:00.000Z',
      }),
    );
    const ownAfter = JSON.parse(await fs.readFile(ownPath, 'utf-8'));
    expect(ownAfter.bookmarks.map((bookmark: Bookmark) => bookmark.id).sort()).toEqual([
      'other-only',
      'shared',
    ]);
    const mergedAfter = await listBookmarks({ ...opts, machine: 'MacA_local' });
    expect(mergedAfter.find((bookmark) => bookmark.id === 'other-only')?.color).toBe('purple');
  });

  it('keeps deleted bookmarks as hidden tombstones in the own file', async () => {
    const libraryFolder = await makeTempDir();
    const opts = { libraryFolder, userDataDir: libraryFolder, machine: 'MacA_local' };
    await saveBookmark(opts, makeBookmark({ id: 'gone' }));

    await deleteBookmark(opts, 'gone');
    expect(await listBookmarks(opts)).toEqual([]);
    const raw = JSON.parse(
      await fs.readFile(path.join(libraryFolder, 'bookmarks', 'MacA_local.json'), 'utf-8'),
    );
    expect(raw.bookmarks[0].deleted).toBe(true);

    const recreated = await saveBookmark(opts, makeBookmark({ id: 'gone', color: 'green' }));
    expect(recreated.deleted).toBeUndefined();
    expect((await listBookmarks(opts))[0].color).toBe('green');
  });

  it('ignores broken files and never overwrites a corrupt own file', async () => {
    const libraryFolder = await makeTempDir();
    const dir = path.join(libraryFolder, 'bookmarks');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'Broken.json'), '{not json', 'utf-8');
    await fs.writeFile(
      path.join(dir, 'Bad.json'),
      JSON.stringify({ version: 1, bookmarks: [{ id: 'bad' }] }),
      'utf-8',
    );
    await fs.writeFile(path.join(dir, 'MacA_local.json'), '{"half":', 'utf-8');

    const opts = { libraryFolder, userDataDir: libraryFolder, machine: 'MacA_local' };
    await expect(saveBookmark(opts, makeBookmark())).rejects.toThrow();
    expect(await fs.readFile(path.join(dir, 'MacA_local.json'), 'utf-8')).toBe('{"half":');
    expect(await fs.readFile(path.join(dir, 'Broken.json'), 'utf-8')).toBe('{not json');
    expect(await listBookmarks({ ...opts, machine: 'MacOther_local' })).toEqual([]);
  });

  it('uses userData when no library folder is chosen, and copies bookmarks later', async () => {
    const userDataDir = await makeTempDir();
    const libraryFolder = await makeTempDir();
    const fallbackOpts = { libraryFolder: null, userDataDir, machine: 'MacA_local' };
    await saveBookmark(fallbackOpts, makeBookmark({ id: 'fallback' }));

    const copied = await copyBookmarksFromUserData(libraryFolder, userDataDir);
    expect(copied).toBe(1);
    const libraryOpts = { libraryFolder, userDataDir, machine: 'MacA_local' };
    expect((await listBookmarks(libraryOpts)).map((bookmark) => bookmark.id)).toEqual([
      'fallback',
    ]);

    // Copying again merges without duplicating, and leaves an existing corrupt target untouched.
    expect(await copyBookmarksFromUserData(libraryFolder, userDataDir)).toBe(1);
    expect(await listBookmarks(libraryOpts)).toHaveLength(1);
  });

  it('saves imported bookmarks and normalizes their machine', async () => {
    const libraryFolder = await makeTempDir();
    const opts = { libraryFolder, userDataDir: libraryFolder, machine: 'MacA_local' };
    const saved = await saveImportedBookmarks(opts, [
      makeBookmark({ id: 'imported', machine: 'Other_local' }),
      { ...makeBookmark({ id: 'bad' }), color: 'yellow' },
    ]);
    expect(saved.map((bookmark) => bookmark.id)).toEqual(['imported']);
    expect(saved[0].machine).toBe('MacA_local');
  });

  it('finds existing bookmarks saved under an unsanitized bookId when queried by sanitized id', async () => {
    const libraryFolder = await makeTempDir();
    const opts = { libraryFolder, userDataDir: libraryFolder, machine: 'MacA_local' };
    await saveBookmark(opts, makeBookmark({ id: 'legacy-bm', bookId: 'my.book' }));
    const safeId = sanitizeId('my.book');
    const found = await listBookmarks({ ...opts, bookId: safeId });
    expect(found.map((b) => b.id)).toEqual(['legacy-bm']);
  });

  it('copies bookmarks between two library folders and back to internal storage without deleting source', async () => {
    const userDataDir = await makeTempDir();
    const folderA = await makeTempDir();
    const folderB = await makeTempDir();

    await saveBookmark(
      { libraryFolder: folderA, userDataDir, machine: 'MacA_local' },
      makeBookmark({ id: 'from-a', note: 'in A' }),
    );

    expect(await copyBookmarksBetweenRoots(folderA, folderB)).toBe(1);
    expect(
      (await listBookmarks({ libraryFolder: folderB, userDataDir })).map((b) => b.id),
    ).toEqual(['from-a']);
    // Source Folder A still keeps its bookmarks intact.
    expect(
      (await listBookmarks({ libraryFolder: folderA, userDataDir })).map((b) => b.id),
    ).toEqual(['from-a']);

    // Switching from Folder B back to internal (userDataDir) copies bookmarks too.
    expect(await copyBookmarksBetweenRoots(folderB, userDataDir)).toBe(1);
    expect(
      (await listBookmarks({ libraryFolder: null, userDataDir })).map((b) => b.id),
    ).toEqual(['from-a']);
    // Folder B still keeps its bookmarks intact.
    expect(
      (await listBookmarks({ libraryFolder: folderB, userDataDir })).map((b) => b.id),
    ).toEqual(['from-a']);

    // Same root is a no-op.
    expect(await copyBookmarksBetweenRoots(folderA, folderA)).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  BOOKMARK_COLORS,
  BOOKMARK_EXCERPT_MAX,
  BOOKMARK_NOTE_MAX,
  displayMachineName,
  findFurtherPosition,
  isValidBookmark,
  makeExcerpt,
  mergeActiveBookmarks,
  mergeBookmarkRecords,
  resolveBookmarkLine,
  shouldOfferFurtherPosition,
  type Bookmark,
  type ReadingPosition,
} from './bookmarks';

function makeBookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    id: 'bm-1',
    bookId: 'book-1',
    bookTitle: 'Title',
    bookAuthor: 'Author',
    lineIndex: 3,
    excerpt: 'line text',
    color: 'orange',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    machine: 'Mac_local',
    ...overrides,
  };
}

function makePosition(overrides: Partial<ReadingPosition> = {}): ReadingPosition {
  return {
    machine: 'MacA_local',
    lastLineIndex: 5,
    updatedAt: '2026-01-01T00:00:00.000Z',
    isThisMac: true,
    ...overrides,
  };
}

describe('bookmark model', () => {
  it('makes excerpts of the first 80 characters, including multibyte characters', () => {
    expect(makeExcerpt('あ'.repeat(100))).toHaveLength(BOOKMARK_EXCERPT_MAX);
    expect(Array.from(makeExcerpt('あ'.repeat(100)))).toHaveLength(BOOKMARK_EXCERPT_MAX);
    expect(makeExcerpt('short')).toBe('short');
  });

  it('validates bookmarks and their limits', () => {
    expect(isValidBookmark(makeBookmark())).toBe(true);
    expect(isValidBookmark(makeBookmark({ color: 'blue' as const }))).toBe(true);
    for (const color of BOOKMARK_COLORS) {
      expect(isValidBookmark(makeBookmark({ color }))).toBe(true);
    }
    expect(isValidBookmark(makeBookmark({ color: 'yellow' as never }))).toBe(false);
    expect(isValidBookmark(makeBookmark({ lineIndex: -1 }))).toBe(false);
    expect(isValidBookmark(makeBookmark({ lineIndex: 1.5 }))).toBe(false);
    expect(isValidBookmark(makeBookmark({ excerpt: 'x'.repeat(BOOKMARK_EXCERPT_MAX + 1) }))).toBe(
      false,
    );
    expect(isValidBookmark(makeBookmark({ note: 'x'.repeat(BOOKMARK_NOTE_MAX) }))).toBe(true);
    expect(isValidBookmark(makeBookmark({ note: 'x'.repeat(BOOKMARK_NOTE_MAX + 1) }))).toBe(
      false,
    );
    expect(isValidBookmark(makeBookmark({ deleted: true }))).toBe(true);
    expect(isValidBookmark({ ...makeBookmark(), deleted: false } as never)).toBe(false);
  });

  it('merges by id with the newest updatedAt winning, including tombstones', () => {
    const older = makeBookmark({ id: 'a', color: 'red', updatedAt: '2026-01-01T00:00:00.000Z' });
    const newer = makeBookmark({ id: 'a', color: 'green', updatedAt: '2026-01-02T00:00:00.000Z' });
    const tombstone = makeBookmark({
      id: 'b',
      deleted: true,
      updatedAt: '2026-01-03T00:00:00.000Z',
    });
    const active = makeBookmark({ id: 'b', updatedAt: '2026-01-02T00:00:00.000Z' });

    const merged = mergeBookmarkRecords([[older, active], [newer, tombstone]]);
    const byId = new Map(merged.map((bookmark) => [bookmark.id, bookmark]));
    expect(byId.get('a')?.color).toBe('green');
    expect(byId.get('b')?.deleted).toBe(true);

    const activeOnly = mergeActiveBookmarks([[older, active], [newer, tombstone]], 'book-1');
    expect(activeOnly.map((bookmark) => bookmark.id)).toEqual(['a']);
    expect(activeOnly[0].color).toBe('green');
    expect(mergeActiveBookmarks([[newer]], 'another-book')).toEqual([]);
  });

  it('sorts active bookmarks by line, book and id', () => {
    const result = mergeActiveBookmarks([
      [
        makeBookmark({ id: 'c', lineIndex: 4 }),
        makeBookmark({ id: 'a', lineIndex: 2 }),
        makeBookmark({ id: 'b', lineIndex: 2 }),
      ],
    ]);
    expect(result.map((bookmark) => bookmark.id)).toEqual(['a', 'b', 'c']);
  });

  it('resolves stale line numbers to the nearest matching excerpt', () => {
    const lines = [
      'first line',
      'second line',
      'third line',
      'second line again',
    ];
    expect(resolveBookmarkLine({ lineIndex: 2, excerpt: 'third' }, lines)).toBe(2);
    expect(resolveBookmarkLine({ lineIndex: 1, excerpt: 'second line' }, lines)).toBe(1);
    expect(resolveBookmarkLine({ lineIndex: 2, excerpt: 'second line' }, lines)).toBe(1);
    expect(resolveBookmarkLine({ lineIndex: 0, excerpt: 'second line' }, lines)).toBe(1);
    expect(resolveBookmarkLine({ lineIndex: 0, excerpt: 'second line' }, lines)).toBe(1);
    expect(resolveBookmarkLine({ lineIndex: 3, excerpt: 'second line' }, lines)).toBe(3);
    expect(resolveBookmarkLine({ lineIndex: 4, excerpt: 'missing' }, lines)).toBe(4);
    expect(resolveBookmarkLine({ lineIndex: 1, excerpt: '' }, lines)).toBe(1);
  });

  it('offers another position only when it is more than 10 lines further', () => {
    expect(shouldOfferFurtherPosition([makePosition({ lastLineIndex: 5 })])).toBe(false);
    expect(
      findFurtherPosition([
        makePosition({ machine: 'MacA_local', lastLineIndex: 5, isThisMac: true }),
        makePosition({
          machine: 'MacB_local',
          lastLineIndex: 908,
          updatedAt: '2026-01-02T00:00:00.000Z',
          isThisMac: false,
        }),
      ])?.lastLineIndex,
    ).toBe(908);
    expect(
      findFurtherPosition([
        makePosition({ lastLineIndex: 908 }),
        makePosition({ machine: 'MacB_local', lastLineIndex: 5 }),
      ]),
    ).toBeNull();
    expect(
      findFurtherPosition([
        makePosition({ lastLineIndex: 5 }),
        makePosition({ machine: 'MacB_local', lastLineIndex: 15 }),
      ]),
    ).toBeNull();
    expect(
      findFurtherPosition([
        makePosition({ lastLineIndex: 5 }),
        makePosition({ machine: 'MacB_local', lastLineIndex: 16 }),
      ])?.lastLineIndex,
    ).toBe(16);
    expect(
      findFurtherPosition([
        makePosition({ lastLineIndex: 5, machine: 'MacA_local' }),
        makePosition({ machine: 'MacA_local', lastLineIndex: 900 }),
      ]),
    ).toBeNull();
  });

  it('displays machine names without the local suffix', () => {
    expect(displayMachineName('Benoits-MacBook-Pro-M4-2_local')).toBe(
      'Benoits-MacBook-Pro-M4-2',
    );
    expect(displayMachineName('Other')).toBe('Other');
  });
});

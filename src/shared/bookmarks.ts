export const BOOKMARK_COLORS = ['red', 'orange', 'green', 'blue', 'purple'] as const;

export type BookmarkColor = (typeof BOOKMARK_COLORS)[number];

export interface Bookmark {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  lineIndex: number;
  excerpt: string;
  color: BookmarkColor;
  note?: string;
  createdAt: string;
  updatedAt: string;
  deleted?: true;
  machine: string;
}

export interface BookmarkFile {
  version: 1;
  bookmarks: Bookmark[];
}

export interface ReadingPosition {
  machine: string;
  lastLineIndex: number;
  updatedAt: string;
  isThisMac: boolean;
}

export const BOOKMARKS_VERSION = 1 as const;
export const BOOKMARK_EXCERPT_MAX = 80;
export const BOOKMARK_NOTE_MAX = 500;
export const MAX_PACKAGE_BOOKMARKS = 1000;
export const MAX_PACKAGE_BOOKMARKS_BYTES = 1024 * 1024;

export const BOOKMARK_COLOR_HEX: Record<BookmarkColor, string> = {
  red: '#ef4444',
  orange: '#f97316',
  green: '#22c55e',
  blue: '#3b82f6',
  purple: '#a855f7',
};

export function isBookmarkColor(value: unknown): value is BookmarkColor {
  return typeof value === 'string' && (BOOKMARK_COLORS as readonly string[]).includes(value);
}

export function makeExcerpt(text: string): string {
  return Array.from(String(text ?? ''))
    .slice(0, BOOKMARK_EXCERPT_MAX)
    .join('');
}

function textLength(value: string): number {
  return Array.from(value).length;
}

export function isValidBookmark(value: unknown): value is Bookmark {
  if (!value || typeof value !== 'object') return false;
  const bookmark = value as Partial<Bookmark>;
  if (typeof bookmark.id !== 'string' || !bookmark.id || bookmark.id.length > 256) return false;
  if (
    typeof bookmark.bookId !== 'string' ||
    !bookmark.bookId ||
    bookmark.bookId.length > 256
  ) {
    return false;
  }
  if (typeof bookmark.bookTitle !== 'string' || bookmark.bookTitle.length > 500) return false;
  if (typeof bookmark.bookAuthor !== 'string' || bookmark.bookAuthor.length > 500) return false;
  if (
    !Number.isInteger(bookmark.lineIndex) ||
    (bookmark.lineIndex as number) < 0 ||
    (bookmark.lineIndex as number) > Number.MAX_SAFE_INTEGER
  ) {
    return false;
  }
  if (
    typeof bookmark.excerpt !== 'string' ||
    textLength(bookmark.excerpt) > BOOKMARK_EXCERPT_MAX
  ) {
    return false;
  }
  if (!isBookmarkColor(bookmark.color)) return false;
  if (bookmark.note !== undefined) {
    if (typeof bookmark.note !== 'string' || textLength(bookmark.note) > BOOKMARK_NOTE_MAX) {
      return false;
    }
  }
  if (
    typeof bookmark.createdAt !== 'string' ||
    !bookmark.createdAt ||
    bookmark.createdAt.length > 64
  ) {
    return false;
  }
  if (
    typeof bookmark.updatedAt !== 'string' ||
    !bookmark.updatedAt ||
    bookmark.updatedAt.length > 64
  ) {
    return false;
  }
  if (bookmark.deleted !== undefined && bookmark.deleted !== true) return false;
  if (typeof bookmark.machine !== 'string' || bookmark.machine.length > 256) return false;
  return true;
}

export function normalizeBookmarkForMachine(
  value: unknown,
  machine: string,
): Bookmark | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = { ...(value as Record<string, unknown>), machine };
  return isValidBookmark(candidate) ? candidate : null;
}

function timestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeBookmarkRecords(lists: readonly (readonly Bookmark[])[]): Bookmark[] {
  const byId = new Map<string, Bookmark>();
  for (const list of lists) {
    for (const bookmark of list) {
      if (!isValidBookmark(bookmark)) continue;
      const previous = byId.get(bookmark.id);
      if (!previous || timestamp(bookmark.updatedAt) >= timestamp(previous.updatedAt)) {
        byId.set(bookmark.id, bookmark);
      }
    }
  }
  return Array.from(byId.values());
}

export function mergeActiveBookmarks(
  lists: readonly (readonly Bookmark[])[],
  bookId?: string,
): Bookmark[] {
  const merged = mergeBookmarkRecords(lists).filter(
    (bookmark) => !bookmark.deleted && (!bookId || bookmark.bookId === bookId),
  );
  merged.sort(
    (a, b) =>
      a.lineIndex - b.lineIndex ||
      a.bookId.localeCompare(b.bookId) ||
      a.id.localeCompare(b.id),
  );
  return merged;
}

export function resolveBookmarkLine(
  bookmark: Pick<Bookmark, 'lineIndex' | 'excerpt'>,
  lines: readonly (string | { displayText?: string; readingText?: string })[],
): number {
  const original = bookmark.lineIndex;
  if (!Number.isInteger(original) || original < 0) return original;
  const texts = lines.map((line) =>
    typeof line === 'string' ? line : String(line?.displayText ?? line?.readingText ?? ''),
  );
  const excerpt = bookmark.excerpt ?? '';
  if (original < texts.length && texts[original].startsWith(excerpt)) return original;
  if (!excerpt) return original;
  let bestIndex = -1;
  let bestDistance = Infinity;
  for (let index = 0; index < texts.length; index += 1) {
    const text = texts[index];
    if (!text.startsWith(excerpt) && !text.includes(excerpt)) continue;
    const distance = Math.abs(index - original);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex >= 0 ? bestIndex : original;
}

export function findFurtherPosition(
  positions: readonly ReadingPosition[],
  threshold = 10,
): ReadingPosition | null {
  if (!Array.isArray(positions) || positions.length < 2) return null;
  const newest = positions[0];
  if (
    !newest ||
    !Number.isInteger(newest.lastLineIndex) ||
    newest.lastLineIndex < 0
  ) {
    return null;
  }
  let best: ReadingPosition | null = null;
  let bestTime = -Infinity;
  for (const position of positions.slice(1)) {
    if (!position || !Number.isInteger(position.lastLineIndex)) continue;
    if (position.lastLineIndex < 0) continue;
    if (newest.machine && position.machine === newest.machine) continue;
    if (position.lastLineIndex <= newest.lastLineIndex + threshold) continue;
    const time = timestamp(position.updatedAt);
    if (
      !best ||
      position.lastLineIndex > best.lastLineIndex ||
      (position.lastLineIndex === best.lastLineIndex && time > bestTime)
    ) {
      best = position;
      bestTime = time;
    }
  }
  return best;
}

export function shouldOfferFurtherPosition(
  positions: readonly ReadingPosition[],
  threshold = 10,
): boolean {
  return findFurtherPosition(positions, threshold) !== null;
}

export function displayMachineName(machine: string): string {
  return String(machine ?? '').replace(/_local$/, '');
}

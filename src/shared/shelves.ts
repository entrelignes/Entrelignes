export interface ShelfTab {
  /** null = all the books, '' = the books on no shelf */
  shelf: string | null;
  count: number;
}

/** Tabs above the books of the Library; none as long as no subfolder was made. */
export function shelfTabs(books: Array<{ shelf?: string }>, shelves: string[]): ShelfTab[] {
  const count = (shelf: string) => books.filter((book) => (book.shelf ?? '') === shelf).length;
  const names = Array.from(new Set([...shelves, ...books.map((book) => book.shelf ?? '')])).filter(
    Boolean,
  );
  if (names.length === 0) return [];
  // "Kids" that only holds "Kids/Read" would be a tab that is always empty.
  const useful = names.filter(
    (name) => count(name) > 0 || !names.some((other) => other.startsWith(`${name}/`)),
  );
  useful.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const loose = count('');
  return [
    { shelf: null, count: books.length },
    ...useful.map((shelf) => ({ shelf, count: count(shelf) })),
    ...(loose > 0 ? [{ shelf: '', count: loose }] : []),
  ];
}

/** "/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Books" → "iCloud Drive/Books" */
export function friendlyFolder(folder: string): string {
  return folder
    .replace(/^\/Users\/[^/]+\/Library\/Mobile Documents\/com~apple~CloudDocs(?=\/|$)/, 'iCloud Drive')
    .replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
}

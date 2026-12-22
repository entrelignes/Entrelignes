export function normalizeLanguageTag(tag: string | undefined | null): string | undefined {
  if (!tag) return undefined;
  const trimmed = tag.trim().toLowerCase();
  if (!trimmed) return undefined;
  const primary = trimmed.split(/[-_]/)[0];
  return primary || undefined;
}

export function bookLanguage(doc: { language?: string } | null | undefined): string {
  return normalizeLanguageTag(doc?.language) ?? 'ja';
}

export function isJapaneseBook(doc: { language?: string } | null | undefined): boolean {
  return bookLanguage(doc) === 'ja';
}

/**
 * Which translations to show when a book is opened. Keeps the reader's choice when the book has at
 * least one of the chosen languages; otherwise shows the languages the book does have (up to two).
 * Returns null when nothing needs to change.
 */
export function pickShownTranslations(
  available: readonly string[],
  first: string,
  second: string,
): { first: string; second: string } | null {
  if (available.length === 0) return null;
  if (available.includes(first) || (second !== '' && available.includes(second))) return null;
  return { first: available[0], second: available[1] ?? '' };
}

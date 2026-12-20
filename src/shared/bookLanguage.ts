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

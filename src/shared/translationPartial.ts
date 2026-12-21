import type { AozoraDocument } from './types';

export function mergePartialTranslations(
  doc: AozoraDocument,
  lang: string,
  partial: Record<number, string>,
): AozoraDocument {
  const entries = Object.entries(partial ?? {});
  if (entries.length === 0) return doc;
  const byIndex = new Map<number, string>();
  for (const [key, value] of entries) {
    const index = Number(key);
    if (!Number.isFinite(index)) continue;
    if (typeof value !== 'string' || !value.trim()) continue;
    byIndex.set(index, value);
  }
  if (byIndex.size === 0) return doc;

  let changed = false;
  const lines = doc.lines.map((line) => {
    const text = byIndex.get(line.index);
    if (text === undefined) return line;
    if (line.translations?.[lang] === text) return line;
    changed = true;
    return {
      ...line,
      translations: {
        ...(line.translations ?? {}),
        [lang]: text,
      },
    };
  });
  return changed ? { ...doc, lines } : doc;
}

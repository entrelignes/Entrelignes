import type { AozoraDocument } from './types';

export function isProgressForBook(
  eventBookId: string | undefined,
  currentBookId: string | null | undefined,
): boolean {
  if (!currentBookId) return false;
  if (!eventBookId) return true;
  return eventBookId === currentBookId;
}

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

export function mergePartialTranslationsForBook(
  doc: AozoraDocument | null,
  eventBookId: string | undefined,
  lang: string,
  partial: Record<number, string>,
): AozoraDocument | null {
  if (!doc || !isProgressForBook(eventBookId, doc.id)) return doc;
  return mergePartialTranslations(doc, lang, partial);
}

export function shouldPublishPrepareAudio(
  docIdAtStart: string | null,
  currentBookId: string | null | undefined,
): boolean {
  if (!currentBookId) return false;
  if (!docIdAtStart) return true;
  return docIdAtStart === currentBookId;
}

export type BookLeaveJobAction = 'none' | 'translation' | 'audio' | 'both';

export function bookLeaveJobAction(state: {
  translationActive: boolean;
  audioActive: boolean;
}): BookLeaveJobAction {
  if (state.translationActive && state.audioActive) return 'both';
  if (state.translationActive) return 'translation';
  if (state.audioActive) return 'audio';
  return 'none';
}

import type { AozoraDocument, DisplaySettings } from './types';

export type ShownTranslationSettings = Pick<
  DisplaySettings,
  'shownTranslations' | 'translationLang' | 'translationLang2'
>;

type TranslationDoc =
  | Pick<AozoraDocument, 'lines'>
  | { lines?: Array<{ translations?: Record<string, string> }> }
  | null
  | undefined;

function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const lang = value?.trim();
    if (!lang || seen.has(lang)) continue;
    seen.add(lang);
    out.push(lang);
  }
  return out;
}

/** Languages that actually have at least one non-empty translated line in the book. */
export function availableTranslations(doc: TranslationDoc): string[] {
  const langs: string[] = [];
  const seen = new Set<string>();
  for (const line of doc?.lines ?? []) {
    for (const [lang, text] of Object.entries(line.translations ?? {})) {
      if (!seen.has(lang) && typeof text === 'string' && text.trim() !== '') {
        seen.add(lang);
        langs.push(lang);
      }
    }
  }
  return langs;
}

/**
 * The translations to show for this book, in order. An explicit empty list means the reader hid
 * them all. When none of the chosen languages exists in the book, show the first two available.
 */
export function resolveShown(
  settings: ShownTranslationSettings,
  available: readonly string[],
): string[] {
  const availableSet = new Set(available);
  const hasExplicit = Array.isArray(settings.shownTranslations);
  if (hasExplicit && settings.shownTranslations!.length === 0) return [];
  const requested = hasExplicit
    ? settings.shownTranslations!
    : [settings.translationLang, settings.translationLang2 ?? ''];
  const chosen = unique(requested).filter((lang) => availableSet.has(lang));
  if (chosen.length > 0) return chosen;
  return unique(available).slice(0, 2);
}

export function toggleShown(list: readonly string[], lang: string): string[] {
  if (!lang) return unique(list);
  if (list.includes(lang)) return list.filter((item) => item !== lang);
  return [...unique(list), lang];
}

export function moveShown(
  list: readonly string[],
  lang: string,
  direction: -1 | 1,
): string[] {
  const index = list.indexOf(lang);
  if (index < 0) return [...list];
  const target = index + direction;
  if (target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

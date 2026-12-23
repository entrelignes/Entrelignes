/**
 * Languages in which a word may be explained, best first. Without a choice, the first
 * translation shown under the text decides, then the language of the app.
 */
export function hoverGlossPreference(
  chosen: string | undefined,
  shownTranslations: string[],
  uiLocale: string,
): string[] {
  const list = [chosen ?? '', ...shownTranslations, uiLocale, 'en', 'ja'];
  return Array.from(new Set(list.map((lang) => lang.toLowerCase()).filter(Boolean)));
}

const POS_JA: Record<string, string> = {
  noun: '名',
  verb: '動',
  adj: '形',
  adv: '副',
  prep: '前',
  conj: '接',
  pron: '代',
  det: '限',
  article: '冠',
  intj: '間',
  num: '数',
  name: '固名',
};

const POS_FR: Record<string, string> = {
  noun: 'n.',
  verb: 'v.',
  adj: 'adj.',
  adv: 'adv.',
  prep: 'prép.',
  conj: 'conj.',
  pron: 'pron.',
  det: 'dét.',
  article: 'art.',
  intj: 'interj.',
  num: 'num.',
  name: 'n. pr.',
};

/** Part of speech as written beside a meaning in the given language. */
export function posLabel(pos: string, gloss: string): string {
  if (gloss === 'ja') return POS_JA[pos] ?? '';
  if (gloss === 'fr') return POS_FR[pos] ?? '';
  return pos;
}

const EJ_POS_MAP = {
  名: 'noun',
  動: 'verb',
  自: 'verb',
  他: 'verb',
  形: 'adj',
  副: 'adv',
  前: 'prep',
  接: 'conj',
  代: 'pron',
  間: 'interj',
  C: '',
};

const EJDICT_FORM_RE =
  /^(?:《[^》]*》\s*)*(?:【[^】]*】\s*)?([A-Za-z][A-Za-z'-]*)の(?:過去分詞|過去|複数形|現在分詞|比較級|最上級|三人称単数現在|3人称単数現在)/;

const KAIKKI_IGNORE_FORM_TAGS = new Set(['table-tags', 'inflection-template', 'romanization']);
const KAIKKI_DROP_SENSE_TAGS = new Set(['obsolete', 'archaic', 'rare']);

export const MAX_LEMMAS_PER_FORM = 4;
export const MAX_POS_ROWS_PER_LEMMA = 3;
export const MAX_EJDICT_SENSES = 2;
export const MAX_EJDICT_GLOSS_CHARS = 120;
export const MAX_KAIKKI_SENSES = 3;
export const MAX_KAIKKI_GLOSS_CHARS = 80;

export function mapEjdictPos(mark) {
  if (typeof mark !== 'string') return '';
  const key = mark.trim();
  return Object.prototype.hasOwnProperty.call(EJ_POS_MAP, key) ? EJ_POS_MAP[key] : '';
}

export function cleanEjdictGloss(definition) {
  if (typeof definition !== 'string') return '';
  const gloss = definition
    .split(' / ')
    .slice(0, MAX_EJDICT_SENSES)
    .map((sense) =>
      sense
        .replace(/【[^】]*】/g, '')
        .replace(/[『』]/g, '')
        .trim()
    )
    .filter(Boolean)
    .join('; ')
    .slice(0, MAX_EJDICT_GLOSS_CHARS)
    .trim();
  return gloss;
}

export function ejdictFormsFrom(definition) {
  if (typeof definition !== 'string') return [];
  const match = definition.match(EJDICT_FORM_RE);
  if (!match) return [];
  const lemma = match[1].trim();
  return lemma ? [lemma] : [];
}

export function parseEjdictLine(line) {
  if (typeof line !== 'string') return null;
  const raw = line.replace(/\r$/, '');
  const tab = raw.indexOf('\t');
  if (tab <= 0) return null;
  const headword = raw.slice(0, tab).trim();
  if (!headword) return null;
  const definition = raw.slice(tab + 1).trim();
  const posMatch = definition.match(/《([^》]*)》/);
  const posMark = posMatch ? posMatch[1] : '';
  return {
    headword,
    pos: mapEjdictPos(posMark),
    gloss: cleanEjdictGloss(definition),
    forms: ejdictFormsFrom(definition),
  };
}

function senseHasFormOf(sense) {
  if (!sense || typeof sense !== 'object') return false;
  if (Array.isArray(sense.form_of)) return sense.form_of.length > 0;
  return Boolean(sense.form_of);
}

function senseTags(sense) {
  return Array.isArray(sense?.tags) ? sense.tags : [];
}

function firstGloss(sense) {
  if (!Array.isArray(sense?.glosses) || sense.glosses.length === 0) return '';
  const g = sense.glosses[0];
  if (typeof g !== 'string') return '';
  return g.trim().slice(0, MAX_KAIKKI_GLOSS_CHARS).trim();
}

export function glossFromKaikki(senses) {
  if (!Array.isArray(senses)) return '';
  const nonFormOf = senses.filter((s) => s && typeof s === 'object' && !senseHasFormOf(s));
  if (nonFormOf.length === 0) return '';
  const notDropped = nonFormOf.filter((s) => !senseTags(s).some((t) => KAIKKI_DROP_SENSE_TAGS.has(t)));
  const chosen = notDropped.length > 0 ? notDropped : nonFormOf;
  return chosen
    .map(firstGloss)
    .filter(Boolean)
    .slice(0, MAX_KAIKKI_SENSES)
    .join('; ');
}

export function formOfLemmasFromKaikki(senses) {
  if (!Array.isArray(senses)) return [];
  const lemmas = [];
  for (const sense of senses) {
    if (!sense || typeof sense !== 'object') continue;
    const formOf = Array.isArray(sense.form_of) ? sense.form_of : sense.form_of ? [sense.form_of] : [];
    for (const item of formOf) {
      const word = typeof item === 'string' ? item : item?.word;
      if (typeof word === 'string' && word && !lemmas.includes(word)) lemmas.push(word);
    }
  }
  return lemmas;
}

export function formsFromKaikki(entry) {
  if (!entry || typeof entry !== 'object') return [];
  const rawForms = Array.isArray(entry.forms) ? entry.forms : [];
  const out = [];
  for (const item of rawForms) {
    if (!item || typeof item !== 'object') continue;
    const form = item.form;
    if (typeof form !== 'string' || !form) continue;
    const tags = Array.isArray(item.tags) ? item.tags : [];
    if (tags.some((t) => KAIKKI_IGNORE_FORM_TAGS.has(t))) continue;
    if (/\s/.test(form) || form.includes('+')) continue;
    if (!out.includes(form)) out.push(form);
  }
  return out;
}

export function addFormMapping(forms, form, lemma, max = MAX_LEMMAS_PER_FORM) {
  if (typeof form !== 'string' || !form) return;
  if (typeof lemma !== 'string' || !lemma) return;
  if (form === lemma) return;
  const list = forms[form] ?? (forms[form] = []);
  if (list.length >= max || list.includes(lemma)) return;
  list.push(lemma);
}

export function addKaikkiEntry(entries, forms, entry) {
  if (!entry || typeof entry !== 'object') return;
  const word = entry.word;
  if (typeof word !== 'string' || !word) return;
  const senses = Array.isArray(entry.senses) ? entry.senses : [];

  for (const lemma of formOfLemmasFromKaikki(senses)) {
    addFormMapping(forms, word, lemma);
  }

  const gloss = glossFromKaikki(senses);
  if (!gloss) return;

  const rows = entries[word] ?? (entries[word] = []);
  if (rows.length < MAX_POS_ROWS_PER_LEMMA) {
    rows.push([typeof entry.pos === 'string' ? entry.pos : '', gloss]);
  }

  for (const form of formsFromKaikki(entry)) {
    addFormMapping(forms, form, word);
  }
}

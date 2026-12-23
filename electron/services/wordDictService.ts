import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { WordDictionaryInfo, WordLookupResult } from '../../src/shared/types';

interface DictionaryData {
  v?: number;
  src?: string;
  gloss?: string;
  /** Same words as this other dictionary of the language, which holds the inflected forms. */
  formsFrom?: string;
  entries?: Record<string, Array<[string, string]>>;
  forms?: Record<string, string[]>;
}

interface DiscoveredDictionary extends WordDictionaryInfo {
  filePath: string;
}

const MAX_CACHED_DICTIONARIES = 4;
const MAX_ROWS = 3;
const MAX_ALSO = 2;
const DEFAULT_GLOSS_PREF = ['ja', 'en', 'fr'];
const ELISION_PREFIXES = [
  "lorsqu'",
  "puisqu'",
  "jusqu'",
  "qu'",
  "l'",
  "d'",
  "j'",
  "n'",
  "s'",
  "c'",
  "m'",
  "t'",
];

let dictionaryDirs: string[] = [];
const dictionaryCache = new Map<string, DictionaryData>();

export function setDictionaryDirs(dirs: string[]) {
  dictionaryDirs = Array.isArray(dirs) ? dirs.slice() : [];
  dictionaryCache.clear();
}

function parseDictionaryFileName(name: string): WordDictionaryInfo | null {
  if (!name.endsWith('.json.gz')) return null;
  const base = name.slice(0, -'.json.gz'.length);
  const dash = base.indexOf('-');
  if (dash <= 0 || dash === base.length - 1) return null;
  const src = base.slice(0, dash);
  const gloss = base.slice(dash + 1);
  if (!src || !gloss) return null;
  return { src, gloss };
}

async function discoverDictionaries(): Promise<DiscoveredDictionary[]> {
  const found: DiscoveredDictionary[] = [];
  const seen = new Set<string>();
  for (const dir of dictionaryDirs) {
    let names: string[];
    try {
      names = await fs.promises.readdir(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (seen.has(name)) continue;
      const info = parseDictionaryFileName(name);
      if (!info) continue;
      const filePath = path.join(dir, name);
      try {
        const stat = await fs.promises.stat(filePath);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
      seen.add(name);
      found.push({ ...info, filePath });
    }
  }
  found.sort((a, b) => a.src.localeCompare(b.src) || a.gloss.localeCompare(b.gloss));
  return found;
}

export async function listDictionaries(): Promise<WordDictionaryInfo[]> {
  const discovered = await discoverDictionaries();
  return discovered.map(({ src, gloss }) => ({ src, gloss }));
}

function touchCache(filePath: string, data: DictionaryData) {
  dictionaryCache.delete(filePath);
  dictionaryCache.set(filePath, data);
  while (dictionaryCache.size > MAX_CACHED_DICTIONARIES) {
    const oldest = dictionaryCache.keys().next().value;
    if (oldest === undefined) break;
    dictionaryCache.delete(oldest);
  }
}

async function loadDictionary(filePath: string): Promise<DictionaryData | null> {
  const cached = dictionaryCache.get(filePath);
  if (cached) {
    touchCache(filePath, cached);
    return cached;
  }
  try {
    const compressed = await fs.promises.readFile(filePath);
    const raw = zlib.gunzipSync(compressed).toString('utf8');
    const parsed = JSON.parse(raw) as DictionaryData;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.entries || typeof parsed.entries !== 'object') parsed.entries = {};
    if (!parsed.forms || typeof parsed.forms !== 'object') parsed.forms = {};
    touchCache(filePath, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function trimPunctuation(value: string): string {
  return value
    .trim()
    .replace(/^[^\p{L}\p{M}]+/u, '')
    .replace(/[^\p{L}\p{M}]+$/u, '');
}

function normalizeWord(raw: string): string {
  let word = raw.replace(/’/g, "'");
  word = trimPunctuation(word);
  if (!word) return '';
  const lower = word.toLowerCase();
  for (const prefix of ELISION_PREFIXES) {
    if (lower.startsWith(prefix)) {
      word = word.slice(prefix.length);
      break;
    }
  }
  return trimPunctuation(word);
}

function capitalize(word: string): string {
  if (!word) return word;
  return word[0].toUpperCase() + word.slice(1);
}

function buildCandidates(word: string): string[] {
  const candidates: string[] = [];
  const add = (value: string) => {
    if (value && !candidates.includes(value)) candidates.push(value);
  };
  add(word);
  add(word.toLowerCase());
  add(capitalize(word.toLowerCase()));
  return candidates;
}

function hasEntries(dict: DictionaryData, key: string): boolean {
  const entries = dict.entries;
  if (!entries || !Object.prototype.hasOwnProperty.call(entries, key)) return false;
  const rows = entries[key];
  return Array.isArray(rows) && rows.length > 0;
}

function directResult(
  dict: DictionaryData,
  lemmaKey: string,
  query: string,
  extra?: { viaForm?: string; alsoLemmas?: string[] },
): WordLookupResult | null {
  const rows = dict.entries?.[lemmaKey];
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const result: WordLookupResult = {
    query,
    lemma: lemmaKey,
    gloss: dict.gloss ?? '',
    rows: rows.slice(0, MAX_ROWS),
  };
  if (extra?.viaForm) result.viaForm = extra.viaForm;
  if (extra?.alsoLemmas && extra.alsoLemmas.length > 0) result.alsoLemmas = extra.alsoLemmas;
  return result;
}

/** Words of which this headword is also an inflected form. */
function otherLemmas(dict: DictionaryData, headword: string): string[] {
  const lemmas = Object.prototype.hasOwnProperty.call(dict.forms ?? {}, headword)
    ? dict.forms?.[headword]
    : undefined;
  if (!Array.isArray(lemmas)) return [];
  return lemmas.filter(
    (lemma) => typeof lemma === 'string' && lemma !== headword && hasEntries(dict, lemma),
  );
}

/** Adds the meanings of the other words, in the first of these dictionaries that has them. */
function withOtherWords(result: WordLookupResult, dicts: DictionaryData[]): WordLookupResult {
  const also: NonNullable<WordLookupResult['also']> = [];
  for (const lemma of result.alsoLemmas ?? []) {
    const dict = dicts.find((d) => hasEntries(d, lemma));
    if (!dict || also.length >= MAX_ALSO) continue;
    also.push({
      lemma,
      gloss: dict.gloss ?? '',
      rows: (dict.entries?.[lemma] ?? []).slice(0, MAX_ROWS),
    });
  }
  return also.length > 0 ? { ...result, also } : result;
}

function englishLemmaCandidates(word: string): string[] {
  const wl = word.toLowerCase();
  const out: string[] = [];
  const add = (value: string) => {
    if (value && value !== wl && !out.includes(value)) out.push(value);
  };

  if (wl.endsWith('ies') && wl.length > 3) add(`${wl.slice(0, -3)}y`);
  if (wl.endsWith('ied') && wl.length > 3) add(`${wl.slice(0, -3)}y`);
  if (wl.endsWith('es') && wl.length > 2) add(wl.slice(0, -2));
  if (wl.endsWith('s') && !wl.endsWith('ss') && wl.length > 1) add(wl.slice(0, -1));
  if (wl.endsWith('ed') && wl.length > 2) {
    add(wl.slice(0, -2));
    add(wl.slice(0, -1));
  }
  if (wl.endsWith('ing') && wl.length > 3) {
    add(wl.slice(0, -3));
    add(`${wl.slice(0, -3)}e`);
  }
  const doubled = /^(.*)([bcdfghjklmnpqrstvwxz])\2(ed|ing)$/.exec(wl);
  if (doubled) add(`${doubled[1]}${doubled[2]}`);
  if (wl.endsWith('er') && wl.length > 2) {
    add(wl.slice(0, -2));
    add(wl.slice(0, -1));
  }
  if (wl.endsWith('est') && wl.length > 3) {
    add(wl.slice(0, -3));
    add(wl.slice(0, -2));
  }
  if (wl.endsWith('ier') && wl.length > 3) add(`${wl.slice(0, -3)}y`);
  if (wl.endsWith('iest') && wl.length > 4) add(`${wl.slice(0, -4)}y`);

  return out;
}

function lookupInDictionary(
  dict: DictionaryData,
  src: string,
  query: string,
  word: string,
): WordLookupResult | null {
  const candidates = buildCandidates(word);

  for (const candidate of candidates) {
    if (hasEntries(dict, candidate)) {
      // A capitalised word at the start of a sentence or in a title ("Le Rossignol") would otherwise hit a
      // proper-name entry (the surname Rossignol) instead of the common word (rossignol = nightingale).
      const lower = candidate.toLowerCase();
      const rows = dict.entries?.[candidate];
      const onlyNames =
        Array.isArray(rows) && rows.length > 0 && rows.every((row) => Array.isArray(row) && row[0] === 'name');
      if (onlyNames && lower !== candidate && hasEntries(dict, lower)) {
        return directResult(dict, lower, query, { alsoLemmas: otherLemmas(dict, lower) });
      }
      return directResult(dict, candidate, query, { alsoLemmas: otherLemmas(dict, candidate) });
    }
    const lemmas = dict.forms?.[candidate];
    if (Array.isArray(lemmas)) {
      let chosen: string | null = null;
      for (const lemma of lemmas) {
        if (typeof lemma === 'string' && hasEntries(dict, lemma)) {
          chosen = lemma;
          break;
        }
      }
      if (chosen) {
        const alsoLemmas = lemmas.filter(
          (lemma): lemma is string => typeof lemma === 'string' && lemma !== chosen,
        );
        return directResult(dict, chosen, query, { viaForm: candidate, alsoLemmas });
      }
    }
  }

  if (src === 'en') {
    for (const base of [word, word.toLowerCase()]) {
      for (const lemma of englishLemmaCandidates(base)) {
        if (hasEntries(dict, lemma)) {
          return directResult(dict, lemma, query);
        }
        const lowerLemma = lemma.toLowerCase();
        if (hasEntries(dict, lowerLemma)) {
          return directResult(dict, lowerLemma, query);
        }
        const capLemma = capitalize(lowerLemma);
        if (hasEntries(dict, capLemma)) {
          return directResult(dict, capLemma, query);
        }
      }
    }
  }

  return null;
}

/** All the meanings of one dictionary, one per headword (Japanese books look words up themselves). */
export async function loadGlosses(src: string, gloss: string): Promise<Record<string, string>> {
  const info = (await discoverDictionaries()).find((d) => d.src === src && d.gloss === gloss);
  const dict = info ? await loadDictionary(info.filePath) : null;
  const result: Record<string, string> = {};
  for (const [word, rows] of Object.entries(dict?.entries ?? {})) {
    if (rows[0]?.[1]) result[word] = rows[0][1];
  }
  return result;
}

export async function lookupWord(
  src: string,
  word: string,
  glossPref: string[] = DEFAULT_GLOSS_PREF,
): Promise<WordLookupResult | null> {
  if (typeof src !== 'string' || typeof word !== 'string') return null;
  const normalized = normalizeWord(word);
  if (!normalized) return null;

  const discovered = await discoverDictionaries();
  const available = discovered.filter((d) => d.src === src);
  if (available.length === 0) return null;

  const pref = glossPref.length > 0 ? glossPref : DEFAULT_GLOSS_PREF;
  const rank = (gloss: string) => {
    const idx = pref.indexOf(gloss);
    return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
  };
  available.sort((a, b) => rank(a.gloss) - rank(b.gloss));

  // The preferred language first; a word missing there is still explained in another one.
  for (const info of available) {
    const dict = await loadDictionary(info.filePath);
    if (!dict) continue;
    if (!dict.formsFrom) {
      const found = lookupInDictionary(dict, src, word, normalized);
      if (found) return withOtherWords(found, [dict]);
      continue;
    }
    const baseInfo = available.find((d) => d.gloss === dict.formsFrom && d !== info);
    const base = baseInfo ? await loadDictionary(baseInfo.filePath) : null;
    const found = base ? lookupInDictionary(base, src, word, normalized) : null;
    if (found && hasEntries(dict, found.lemma)) {
      return withOtherWords(
        {
          ...found,
          gloss: dict.gloss ?? info.gloss,
          rows: (dict.entries?.[found.lemma] ?? []).slice(0, MAX_ROWS),
        },
        base ? [dict, base] : [dict],
      );
    }
  }
  return null;
}

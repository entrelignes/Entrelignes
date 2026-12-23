import type { AozoraDocument, SavedBookProject, ScriptLine } from './types';

/**
 * Combines two versions of a book that both come from the same earlier version (`base`),
 * the way git does: what only one side changed is taken from that side; what both sides
 * changed differently is a conflict, settled by `prefer`.
 */
export type MergeSide = 'mine' | 'theirs';

export interface MergeConflicts {
  /** Indices of the lines changed differently on both sides. */
  lines: number[];
  /** Other settings changed differently on both sides (voice, dictionary, title…). */
  other: string[];
}

export interface MergeResult {
  merged: SavedBookProject;
  conflicts: MergeConflicts;
}

/** Same JSON for the same content, whatever the order of the keys; undefined = absent. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

export function sameContent(a: unknown, b: unknown): boolean {
  return a === b || stableJson(a) === stableJson(b);
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {};
}

function pick(
  base: unknown,
  mine: unknown,
  theirs: unknown,
  prefer: MergeSide,
  onConflict: () => void,
): unknown {
  if (sameContent(mine, theirs)) return mine;
  if (sameContent(mine, base)) return theirs;
  if (sameContent(theirs, base)) return mine;
  onConflict();
  return prefer === 'mine' ? mine : theirs;
}

function mergeRecord(
  base: unknown,
  mine: unknown,
  theirs: unknown,
  prefer: MergeSide,
  onConflict: (key: string) => void,
  special: Record<string, (b: unknown, m: unknown, t: unknown) => unknown> = {},
): Dict {
  const [b, m, t] = [asDict(base), asDict(mine), asDict(theirs)];
  const out: Dict = {};
  for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
    const value = special[key]
      ? special[key](b[key], m[key], t[key])
      : pick(b[key], m[key], t[key], prefer, () => onConflict(key));
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Lists of things with an id: additions and removals of both sides are kept. */
function mergeById(
  base: unknown,
  mine: unknown,
  theirs: unknown,
  prefer: MergeSide,
  onConflict: () => void,
): unknown {
  if (mine === undefined && theirs === undefined) return undefined;
  const list = (value: unknown) =>
    (Array.isArray(value) ? value : []).filter(
      (item): item is { id: string } => Boolean(item) && typeof item.id === 'string',
    );
  const [b, m, t] = [list(base), list(mine), list(theirs)];
  const find = (items: { id: string }[], id: string) => items.find((item) => item.id === id);
  const out: unknown[] = [];
  for (const id of new Set([...m, ...t].map((item) => item.id))) {
    const value = pick(find(b, id), find(m, id), find(t, id), prefer, onConflict);
    if (value !== undefined) out.push(value);
  }
  return out;
}

function sameStructure(a: ScriptLine[], b: ScriptLine[]): boolean {
  return (
    a.length === b.length &&
    a.every((line, i) => line.id === b[i].id && line.displayText === b[i].displayText)
  );
}

function mergeLines(
  base: ScriptLine[],
  mine: ScriptLine[],
  theirs: ScriptLine[],
  prefer: MergeSide,
  conflicts: MergeConflicts,
): ScriptLine[] {
  if (!sameStructure(mine, theirs)) {
    // The text itself was replaced on one side: lines cannot be compared one by one.
    return pick(base, mine, theirs, prefer, () => conflicts.other.push('text')) as ScriptLine[];
  }
  const baseFits = sameStructure(mine, base);
  return mine.map((line, i) => {
    const other = theirs[i];
    if (sameContent(line, other)) return line;
    const before = baseFits ? base[i] : undefined;
    let clash = false;
    const mark = () => {
      clash = true;
    };
    const merged = mergeRecord(before, line, other, prefer, mark, {
      translations: (b, m, t) =>
        m === undefined && t === undefined ? undefined : mergeRecord(b, m, t, prefer, mark),
    }) as unknown as ScriptLine;
    if (clash) conflicts.lines.push(i);
    return sameContent(merged, line) ? line : merged;
  });
}

const VOICE_KEYS = ['engine', 'voiceId', 'dialogueVoiceId', 'speedScale'] as const;
const voiceOf = (project: SavedBookProject | null) =>
  project && {
    engine: project.engine,
    voiceId: project.voiceId,
    dialogueVoiceId: project.dialogueVoiceId ?? null,
    speedScale: project.speedScale ?? 1,
  };

export function mergeProjects(
  base: SavedBookProject | null,
  mine: SavedBookProject,
  theirs: SavedBookProject,
  prefer: MergeSide = 'mine',
): MergeResult {
  const conflicts: MergeConflicts = { lines: [], other: [] };
  const clash = (key: string) => {
    if (!conflicts.other.includes(key)) conflicts.other.push(key);
  };
  const quiet = () => undefined;
  const keepEither = (_b: unknown, m: unknown, t: unknown) => m ?? t;
  const baseDoc = base?.document;

  const lines = mergeLines(
    baseDoc?.lines ?? [],
    mine.document.lines,
    theirs.document.lines,
    prefer,
    conflicts,
  );
  const document = {
    ...mergeRecord(baseDoc, mine.document, theirs.document, prefer, clash, {
      lines: () => undefined,
      // Filled in by the app from the catalogue: never a loss.
      titleRomaji: keepEither,
      authorRomaji: keepEither,
      // Says which engine made a translation: follows the lines, not worth a question.
      activeTranslationInfo: (b, m, t) =>
        m === undefined && t === undefined ? undefined : mergeRecord(b, m, t, prefer, quiet),
      audioVersions: (b, m, t) => mergeById(b, m, t, prefer, quiet),
      translationVersions: (b, m, t) => {
        if (m === undefined && t === undefined) return undefined;
        const [bb, mm, tt] = [asDict(b), asDict(m), asDict(t)];
        const out: Dict = {};
        for (const lang of new Set([...Object.keys(mm), ...Object.keys(tt)])) {
          const list = mergeById(bb[lang], mm[lang], tt[lang], prefer, quiet) as unknown[];
          if (list.length > 0) out[lang] = list;
        }
        return out;
      },
    }),
    lines,
  } as unknown as AozoraDocument;

  const voice = pick(voiceOf(base), voiceOf(mine), voiceOf(theirs), prefer, () => clash('voice'));
  const merged = {
    ...mine,
    ...(voice as Dict),
    document: sameContent(document, mine.document) ? mine.document : document,
    characters: pick(base?.characters, mine.characters, theirs.characters, prefer, () =>
      clash('characters'),
    ),
    characterVoiceMap: mergeRecord(
      base?.characterVoiceMap,
      mine.characterVoiceMap,
      theirs.characterVoiceMap,
      prefer,
      () => clash('characters'),
    ),
    dictionary: mergeById(base?.dictionary, mine.dictionary, theirs.dictionary, prefer, () =>
      clash('dictionary'),
    ),
  } as SavedBookProject;
  return { merged, conflicts };
}

/** The parts that a reader can see or that take work to make (not the voice). */
export function sameBookContent(a: SavedBookProject, b: SavedBookProject): boolean {
  return (
    sameContent(a.document, b.document) &&
    sameContent(a.characters, b.characters) &&
    sameContent(a.dictionary ?? [], b.dictionary ?? [])
  );
}

export const MERGE_VOICE_KEYS = VOICE_KEYS;

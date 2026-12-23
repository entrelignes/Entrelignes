import type {
  ActiveTranslationInfo,
  AozoraDocument,
  BookImage,
  ChapterInfo,
  TranslationVersion,
} from './types';

export const LONG_BOOK_LINES = 6000;
export const TARGET_PART_LINES = 3000;

export function suggestedParts(lineCount: number): number {
  if (lineCount < 2) return 1;
  return Math.max(2, Math.round(lineCount / TARGET_PART_LINES));
}

function chooseCut(doc: AozoraDocument, k: number, count: number, prevCut: number): number {
  const n = doc.lines.length;
  const partLength = n / count;
  const target = (k * n) / count;
  const minCut = prevCut + 1;
  const maxCut = n - (count - k);

  const nearest = (candidates: number[]): number | null => {
    let best: number | null = null;
    for (const candidate of candidates) {
      if (!Number.isInteger(candidate)) continue;
      if (candidate < minCut || candidate > maxCut) continue;
      if (
        best === null ||
        Math.abs(candidate - target) < Math.abs(best - target) ||
        (Math.abs(candidate - target) === Math.abs(best - target) && candidate < best)
      ) {
        best = candidate;
      }
    }
    return best;
  };

  const chapterWindow = partLength * 0.2;
  const chapterCandidates = (doc.chapters ?? [])
    .map((chapter) => chapter.startLineIndex)
    .filter((lineIndex) => Math.abs(lineIndex - target) <= chapterWindow);
  const fromChapter = nearest(chapterCandidates);
  if (fromChapter !== null) return fromChapter;

  const paragraphCandidates: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    if (doc.lines[i].isParagraphEnd && Math.abs(i + 1 - target) <= 50) {
      paragraphCandidates.push(i + 1);
    }
  }
  const fromParagraph = nearest(paragraphCandidates);
  if (fromParagraph !== null) return fromParagraph;

  const rounded = Math.round(target);
  return Math.max(minCut, Math.min(maxCut, rounded));
}

function cloneActiveTranslationInfo(
  info: Record<string, ActiveTranslationInfo>,
): Record<string, ActiveTranslationInfo> {
  const copy: Record<string, ActiveTranslationInfo> = {};
  for (const [lang, value] of Object.entries(info)) {
    copy[lang] = { ...value };
  }
  return copy;
}

function splitVersionTexts(
  texts: Record<number, string>,
  start: number,
  end: number,
): Record<number, string> {
  const copy: Record<number, string> = {};
  for (const [key, text] of Object.entries(texts ?? {})) {
    const lineIndex = Number(key);
    if (!Number.isInteger(lineIndex)) continue;
    if (lineIndex >= start && lineIndex < end) {
      copy[lineIndex - start] = text;
    }
  }
  return copy;
}

export function splitBook(doc: AozoraDocument, parts: number): AozoraDocument[] {
  const n = doc.lines.length;
  if (n === 0) return [];
  const requested = Number.isFinite(parts) ? Math.trunc(parts) : 2;
  const count = n === 1 ? 1 : Math.max(2, Math.min(50, n, requested));

  const cuts = [0];
  for (let k = 1; k < count; k += 1) {
    cuts.push(chooseCut(doc, k, count, cuts[cuts.length - 1]));
  }
  cuts.push(n);

  const hasChapters = (doc.chapters ?? []).length > 0;
  const result: AozoraDocument[] = [];

  for (let partIndex = 0; partIndex < count; partIndex += 1) {
    const start = cuts[partIndex];
    const end = cuts[partIndex + 1];
    const isLast = partIndex === count - 1;
    const number = partIndex + 1;

    let chapters: ChapterInfo[] = [];
    const chapterMap = new Map<number, number>();
    if (hasChapters) {
      const sourceChapters = [...(doc.chapters ?? [])].sort(
        (a, b) => a.startLineIndex - b.startLineIndex,
      );
      const included = sourceChapters.filter(
        (chapter) => chapter.startLineIndex >= start && chapter.startLineIndex < end,
      );
      const entries: Array<{ originalIndex: number | null; title: string; startLineIndex: number }> =
        [];
      const startChapterIndex = doc.lines[start]?.chapterIndex ?? 0;
      if (startChapterIndex > 0) {
        const startsHere = included.some(
          (chapter) => chapter.index === startChapterIndex && chapter.startLineIndex === start,
        );
        if (!startsHere) {
          const original =
            sourceChapters.find((chapter) => chapter.index === startChapterIndex) ??
            [...sourceChapters].reverse().find((chapter) => chapter.startLineIndex <= start);
          if (original) {
            entries.push({
              originalIndex: original.index,
              title: original.title,
              startLineIndex: 0,
            });
          }
        }
      }
      for (const chapter of included) {
        entries.push({
          originalIndex: chapter.index,
          title: chapter.title,
          startLineIndex: chapter.startLineIndex - start,
        });
      }
      chapters = entries.map((entry, i) => {
        const newIndex = i + 1;
        if (entry.originalIndex !== null) chapterMap.set(entry.originalIndex, newIndex);
        return { index: newIndex, title: entry.title, startLineIndex: entry.startLineIndex };
      });
    }

    const lines = doc.lines.slice(start, end).map((line, localIndex) => {
      let chapterIndex = line.chapterIndex;
      if (hasChapters && chapterIndex !== 0) {
        chapterIndex = chapterMap.get(chapterIndex) ?? chapterIndex;
      }
      return { ...line, index: localIndex, chapterIndex };
    });

    const part: AozoraDocument = {
      id: `${doc.id}-part${number}`,
      title: `${doc.title} (${number}/${count})`,
      ...(doc.titleRomaji !== undefined
        ? { titleRomaji: `${doc.titleRomaji} (${number}/${count})` }
        : {}),
      author: doc.author,
      ...(doc.authorRomaji !== undefined ? { authorRomaji: doc.authorRomaji } : {}),
      ...(doc.sourceUrl !== undefined ? { sourceUrl: doc.sourceUrl } : {}),
      sourceType: doc.sourceType,
      ...(doc.language !== undefined ? { language: doc.language } : {}),
      ...(doc.colophon !== undefined ? { colophon: doc.colophon } : {}),
      ...(doc.activeTranslationInfo !== undefined
        ? { activeTranslationInfo: cloneActiveTranslationInfo(doc.activeTranslationInfo) }
        : {}),
      ...(doc.audioVersions !== undefined
        ? { audioVersions: doc.audioVersions.map((version) => ({ ...version })) }
        : {}),
      lines,
      chapters,
    };

    if (doc.images !== undefined) {
      const images: BookImage[] = [];
      for (const image of doc.images) {
        const belongs =
          image.beforeLine >= start &&
          (image.beforeLine < end || (isLast && image.beforeLine === n));
        if (belongs) images.push({ ...image, beforeLine: image.beforeLine - start });
      }
      part.images = images;
    }

    if (doc.translationVersions !== undefined) {
      const versionsByLang: Record<string, TranslationVersion[]> = {};
      for (const [lang, versions] of Object.entries(doc.translationVersions)) {
        const kept: TranslationVersion[] = [];
        for (const version of versions) {
          const texts = splitVersionTexts(version.texts, start, end);
          if (Object.keys(texts).length > 0) kept.push({ ...version, texts });
        }
        if (kept.length > 0) versionsByLang[lang] = kept;
      }
      if (Object.keys(versionsByLang).length > 0) part.translationVersions = versionsByLang;
    }

    result.push(part);
  }

  return result;
}

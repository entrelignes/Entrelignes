import * as cheerio from 'cheerio';
import type { AozoraDocument, BookImage, ChapterInfo, ScriptLine } from '../../src/shared/types';
import { MIN_PICTURE_SIZE } from './bookImageStore';

type CheerioAPI = ReturnType<typeof cheerio.load>;
type CheerioSelection = ReturnType<CheerioAPI>;

export const BOOK_IMAGE_PLACEHOLDER_RE = /\uE000(\d+)\uE001/g;
const BOOK_IMAGE_PLACEHOLDER_SPLIT_RE = /(\uE000\d+\uE001)/g;

export interface ContentImageInfo {
  element: unknown;
  tag: 'img' | 'image';
  src: string;
  alt?: string;
  widthAttr?: number;
  heightAttr?: number;
  isGaiji: boolean;
  smallByAttributes: boolean;
}

export interface ResolvedBookImage {
  file: string;
  data?: Buffer;
  alt?: string;
  width?: number;
  height?: number;
}

export interface PlaceholderImageCandidate extends ResolvedBookImage {
  id: number;
}

function tagNameOf(element: unknown): string {
  const el = element as { tagName?: string; name?: string };
  return (el.tagName ?? el.name ?? '').toLowerCase();
}

function parseDimension(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(value);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

export function collectContentImages($: CheerioAPI, root: CheerioSelection): ContentImageInfo[] {
  const out: ContentImageInfo[] = [];
  root.find('img, image').each((_, element) => {
    const $el = $(element);
    const tag = tagNameOf(element) === 'image' ? 'image' : 'img';
    const src = (
      $el.attr('src') ??
      $el.attr('href') ??
      $el.attr('xlink:href') ??
      ''
    ).trim();
    const alt = ($el.attr('alt') ?? $el.attr('title') ?? '').trim();
    const widthAttr = parseDimension($el.attr('width'));
    const heightAttr = parseDimension($el.attr('height'));
    const isGaiji = tag === 'img' && ($el.hasClass('gaiji') || alt.startsWith('※'));
    const smallByAttributes =
      (widthAttr !== undefined && widthAttr < MIN_PICTURE_SIZE) ||
      (heightAttr !== undefined && heightAttr < MIN_PICTURE_SIZE);
    out.push({
      element,
      tag,
      src,
      ...(alt ? { alt } : {}),
      ...(widthAttr !== undefined ? { widthAttr } : {}),
      ...(heightAttr !== undefined ? { heightAttr } : {}),
      isGaiji,
      smallByAttributes,
    });
  });
  return out;
}

export function applyResolvedImages(
  $: CheerioAPI,
  images: ContentImageInfo[],
  resolvedByElement: Map<unknown, ResolvedBookImage | null>,
  startId = 0,
): PlaceholderImageCandidate[] {
  const candidates: PlaceholderImageCandidate[] = [];
  for (const info of images) {
    if (info.isGaiji) continue;
    const $el = $(info.element as never);
    const resolved = resolvedByElement.get(info.element) ?? null;
    if (!resolved) {
      $el.remove();
      continue;
    }
    const width = resolved.width ?? info.widthAttr;
    const height = resolved.height ?? info.heightAttr;
    if (
      (width !== undefined && width < MIN_PICTURE_SIZE) ||
      (height !== undefined && height < MIN_PICTURE_SIZE)
    ) {
      $el.remove();
      continue;
    }
    const id = startId + candidates.length;
    const token = `\uE000${id}\uE001`;
    candidates.push({
      id,
      ...resolved,
      ...(resolved.alt || info.alt ? { alt: resolved.alt || info.alt } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
    });

    const $heading = $el.closest('h1, h2, h3, h4, h5, h6');
    if ($heading.length > 0) {
      $heading.before($('<p></p>').text(token));
      $el.remove();
      continue;
    }

    const $parent = $el.parent();
    if ($parent.is('p, blockquote, pre, li, td, th, dd, dt, figcaption')) {
      $el.replaceWith($('<span></span>').text(token));
    } else {
      $el.replaceWith($('<p></p>').text(token));
    }
  }
  return candidates;
}

function filterHints(line: ScriptLine, displayText: string) {
  if (!line.rubyHints?.length) return undefined;
  const hints = line.rubyHints.filter((h) => displayText.includes(h.surface));
  return hints.length > 0 ? hints : undefined;
}

/**
 * Remove picture placeholders from parser lines, renumber lines, repair chapter
 * offsets and attach the BookImage metadata in reading order.
 */
export function finalizeBookImages(
  doc: AozoraDocument,
  candidates: PlaceholderImageCandidate[],
): AozoraDocument {
  if (candidates.length === 0) return doc;
  const byId = new Map<number, PlaceholderImageCandidate>();
  for (const candidate of candidates) byId.set(candidate.id, candidate);

  const stripMissingPlaceholders = (text: string): string =>
    text.replace(BOOK_IMAGE_PLACEHOLDER_RE, (match, rawId: string) =>
      byId.has(Number(rawId)) ? match : '',
    );

  const lines: ScriptLine[] = [];
  const images: BookImage[] = [];
  const oldToNewLine = new Map<number, number>();

  for (const oldLine of doc.lines) {
    const displaySource = stripMissingPlaceholders(oldLine.displayText);
    const readingSource = stripMissingPlaceholders(oldLine.readingText);
    const displayParts = displaySource.split(BOOK_IMAGE_PLACEHOLDER_SPLIT_RE);
    const readingParts = readingSource.split(BOOK_IMAGE_PLACEHOLDER_SPLIT_RE);
    const readingAligned = readingParts.length === displayParts.length;

    let firstNewIndex: number | undefined;
    for (let i = 0; i < displayParts.length; i += 1) {
      const part = displayParts[i];
      const tokenMatch = /^\uE000(\d+)\uE001$/.exec(part);
      if (tokenMatch) {
        const candidate = byId.get(Number(tokenMatch[1]));
        if (candidate) {
          images.push({
            file: candidate.file,
            beforeLine: lines.length,
            ...(candidate.alt ? { alt: candidate.alt } : {}),
            ...(candidate.width ? { width: candidate.width } : {}),
            ...(candidate.height ? { height: candidate.height } : {}),
          });
        }
        continue;
      }
      const displayText = part.trim();
      if (!displayText) continue;
      const readingText = (readingAligned ? readingParts[i] : part).trim() || displayText;
      const isLastTextPart = !displayParts
        .slice(i + 1)
        .some((rest) => rest.trim().length > 0);
      const rubyHints = filterHints(oldLine, displayText);
      if (firstNewIndex === undefined) firstNewIndex = lines.length;
      lines.push({
        id: `line-${lines.length}`,
        index: lines.length,
        type: oldLine.type,
        chapterIndex: oldLine.chapterIndex,
        character: oldLine.character,
        displayText,
        readingText,
        ...(rubyHints ? { rubyHints } : {}),
        ...(oldLine.customReadingText ? { customReadingText: oldLine.customReadingText } : {}),
        ...(oldLine.translations ? { translations: oldLine.translations } : {}),
        ...(oldLine.voiceIdOverride ? { voiceIdOverride: oldLine.voiceIdOverride } : {}),
        isParagraphEnd: isLastTextPart ? oldLine.isParagraphEnd : false,
      });
    }
    if (firstNewIndex !== undefined) oldToNewLine.set(oldLine.index, firstNewIndex);
  }

  lines.forEach((line, index) => {
    line.index = index;
    line.id = `line-${index}`;
  });

  const chapters: ChapterInfo[] = doc.chapters.map((chapter) => {
    const mapped = oldToNewLine.get(chapter.startLineIndex);
    if (mapped !== undefined) return { ...chapter, startLineIndex: mapped };
    const nextLine = lines.find((line) => line.chapterIndex === chapter.index);
    return { ...chapter, startLineIndex: nextLine ? nextLine.index : lines.length };
  });

  return {
    ...doc,
    lines,
    chapters,
    ...(images.length > 0 ? { images } : {}),
  };
}

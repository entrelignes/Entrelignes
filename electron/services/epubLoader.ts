import path from 'node:path';
import AdmZip from 'adm-zip';
import * as cheerio from 'cheerio';
import { assertSafeHtmlDepth } from '../../src/shared/htmlDepthGuard';
import iconv from 'iconv-lite';
import { parseAozoraXhtml } from '../../src/shared/aozoraParser';
import type { AozoraDocument } from '../../src/shared/types';
import {
  MAX_BOOK_IMAGE_BYTES,
  MAX_BOOK_IMAGES_TOTAL_BYTES,
  MIN_PICTURE_SIZE,
  bookImageFileName,
  decodeImageDataUrl,
} from './bookImageStore';
import {
  applyResolvedImages,
  collectContentImages,
  finalizeBookImages,
  type PlaceholderImageCandidate,
  type ResolvedBookImage,
} from './bookImageProcessing';

/** 本文の暗号化ではなく、フォントの難読化にだけ使われる方式（読み込みは妨げない） */
const FONT_OBFUSCATION_ALGORITHMS = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
]);

const DRM_ERROR_MESSAGE = '著作権保護（DRM）がかかった EPUB は読み込めません。';

interface ManifestItem {
  href: string;
  mediaType: string;
  properties: string;
}

// 1エントリの解凍後サイズ上限（細工されたEPUBでメモリを使い切らないため）
const MAX_EPUB_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_EPUB_TOTAL_BYTES = 1024 * 1024 * 1024;

function readText(zip: AdmZip, entryPath: string): string | null {
  const entry = zip.getEntry(entryPath);
  if (!entry) return null;
  if (entry.header.size > MAX_EPUB_ENTRY_BYTES) return null;
  const buf = entry.getData();
  // EPUB仕様では UTF-16 も許容されるため、BOM があればそれに従う
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return iconv.decode(buf, 'utf-16le');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return iconv.decode(buf, 'utf-16be');
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf-8');
  }
  return buf.toString('utf-8');
}

/** 名前空間の接頭辞（dc:title など）を除いた要素名を返す */
function nameOf(el: unknown): string {
  const name = (el as { name?: string }).name ?? '';
  return name.split(':').pop() ?? '';
}

function attribsOf(el: unknown): Record<string, string> {
  return (el as { attribs?: Record<string, string> }).attribs ?? {};
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Google Docs exports bold as a CSS class: write it as <b>, which chapter detection understands. */
function markBoldClasses($: cheerio.CheerioAPI): void {
  const css = $('style').text();
  const bold = [...css.matchAll(/\.([\w-]+)\{([^}]*)\}/g)]
    .filter((m) => /font-weight\s*:\s*(?:bold|[6-9]00)/i.test(m[2]))
    .map((m) => m[1]);
  if (bold.length === 0) return;
  $(bold.map((name) => `span.${name}`).join(', ')).each((_, el) => {
    $(el).html(`<b>${$(el).html() ?? ''}</b>`);
  });
}

/** 目次ファイルからの相対パスを、ZIP 内のパスに変換する */
function resolveInZip(baseDir: string, href: string): string {
  let decoded = href.split('#')[0];
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // 不正なエスケープはそのまま使う
  }
  const joined = baseDir ? path.posix.join(baseDir, decoded) : decoded;
  // "/OEBPS/chapter.xhtml" のようなルート絶対形式の href は、先頭の / を
  // 落とさないとZIP内エントリ名と一致せず章が黙って欠落する
  return path.posix.normalize(joined).replace(/^\/+/, '');
}

/**
 * DRM（著作権保護）の有無を確認する。保護されている場合は例外を投げる。
 * 保護の解除は行わない。
 */
function assertNoDrm(zip: AdmZip): void {
  if (zip.getEntry('META-INF/rights.xml') || zip.getEntry('META-INF/license.lcpl')) {
    throw new Error(DRM_ERROR_MESSAGE);
  }

  const encXml = readText(zip, 'META-INF/encryption.xml');
  if (!encXml) return;

  const encryptedCount = (encXml.match(/<(?:[\w-]+:)?EncryptedData\b/g) ?? []).length;
  const algorithms = [
    ...encXml.matchAll(/<(?:[\w-]+:)?EncryptionMethod\b[^>]*\bAlgorithm="([^"]+)"/g),
  ].map((m) => m[1]);

  const hasUnknownEncryption = algorithms.some((a) => !FONT_OBFUSCATION_ALGORITHMS.has(a));
  const hasUncountedEncryption = encryptedCount > algorithms.length;
  if (hasUnknownEncryption || hasUncountedEncryption) {
    throw new Error(DRM_ERROR_MESSAGE);
  }
}

/**
 * EPUB（ZIP の中に XHTML が入った電子書籍）を読み込んで AozoraDocument を生成する。
 * 読書順は OPF の spine に従い、見出し（h1〜h6）は章として扱う。
 */
export interface EpubParseOptions {
  sourceType?: AozoraDocument['sourceType'];
}

export interface EpubParseResult {
  document: AozoraDocument;
  imageFiles: Array<{ file: string; data: Buffer }>;
}

export function parseEpubBuffer(
  buf: Buffer,
  sourceUrl?: string,
  options?: EpubParseOptions,
): AozoraDocument {
  return parseEpubBufferDetailed(buf, sourceUrl, options).document;
}

export function parseEpubBufferDetailed(
  buf: Buffer,
  sourceUrl?: string,
  options?: EpubParseOptions,
): EpubParseResult {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buf);
  } catch {
    throw new Error('EPUB（ZIP）として開けませんでした。');
  }

  const totalEntrySize = zip
    .getEntries()
    .reduce((sum, entry) => sum + (entry.header.size || 0), 0);
  if (totalEntrySize > MAX_EPUB_TOTAL_BYTES) {
    throw new Error('EPUBの展開後サイズが大きすぎます。');
  }

  assertNoDrm(zip);

  const containerXml = readText(zip, 'META-INF/container.xml');
  const opfPath = containerXml?.match(/full-path\s*=\s*["']([^"']+)["']/)?.[1];
  if (!opfPath) {
    throw new Error('EPUB の構成ファイル（container.xml）が見つかりませんでした。');
  }

  const opfXml = readText(zip, opfPath);
  if (!opfXml) {
    throw new Error('EPUB の目次データ（OPF）が見つかりませんでした。');
  }
  const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);

  assertSafeHtmlDepth(opfXml);
  const $opf = cheerio.load(opfXml, { xmlMode: true });
  const elements = $opf('*').toArray();

  const titleEl = elements.find((el) => nameOf(el) === 'title');
  const creatorEl = elements.find((el) => nameOf(el) === 'creator');
  const languageEl = elements.find((el) => nameOf(el) === 'language');
  const title = titleEl ? $opf(titleEl).text().trim() : '';
  const author = creatorEl ? $opf(creatorEl).text().trim() : '';
  const language = languageEl ? $opf(languageEl).text().trim() || undefined : undefined;

  const manifest = new Map<string, ManifestItem>();
  for (const el of elements) {
    if (nameOf(el) !== 'item') continue;
    const attribs = attribsOf(el);
    if (!attribs.id) continue;
    manifest.set(attribs.id, {
      href: attribs.href ?? '',
      mediaType: attribs['media-type'] ?? '',
      properties: attribs.properties ?? '',
    });
  }

  // 読書順（spine）。linear="no" は補助ページなので除外する
  const spineIds = elements
    .filter((el) => nameOf(el) === 'itemref' && attribsOf(el).linear !== 'no')
    .map((el) => attribsOf(el).idref)
    .filter((id): id is string => Boolean(id));

  const sections: string[] = [];
  const allCandidates: PlaceholderImageCandidate[] = [];
  const imageFilesByHash = new Map<string, Buffer>();
  let nextImageId = 0;
  let totalImageBytes = 0;

  const resolveEpubImage = (
    info: ReturnType<typeof collectContentImages>[number],
    contentPath: string,
  ): ResolvedBookImage | null => {
    if (!info.src) return null;
    let data: Buffer | null = null;
    if (/^data:/i.test(info.src)) {
      data = decodeImageDataUrl(info.src);
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(info.src)) {
      const cleanSrc = info.src.split('#')[0].split('?')[0];
      const contentDir = path.posix.dirname(contentPath);
      const entryPath = resolveInZip(contentDir === '.' ? '' : contentDir, cleanSrc);
      const entry = zip.getEntry(entryPath);
      if (!entry || entry.isDirectory) return null;
      if (entry.header.size > MAX_BOOK_IMAGE_BYTES) return null;
      data = entry.getData();
    }
    if (!data || data.byteLength === 0 || data.byteLength > MAX_BOOK_IMAGE_BYTES) return null;
    const detected = bookImageFileName(data);
    if (!detected) return null;
    const width = detected.image.width ?? info.widthAttr;
    const height = detected.image.height ?? info.heightAttr;
    if (
      (width !== undefined && width < MIN_PICTURE_SIZE) ||
      (height !== undefined && height < MIN_PICTURE_SIZE)
    ) {
      return null;
    }
    if (!imageFilesByHash.has(detected.file)) {
      if (totalImageBytes + data.byteLength > MAX_BOOK_IMAGES_TOTAL_BYTES) return null;
      totalImageBytes += data.byteLength;
      imageFilesByHash.set(detected.file, data);
    }
    return {
      file: detected.file,
      data,
      ...(info.alt ? { alt: info.alt } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
    };
  };

  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item) continue;
    if (item.properties.split(/\s+/).includes('nav')) continue;
    if (!/x?html/i.test(item.mediaType)) continue;

    const contentPath = resolveInZip(opfDir, item.href);
    const content = readText(zip, contentPath);
    if (!content) continue;

    assertSafeHtmlDepth(content);
    const $c = cheerio.load(content);
    $c('#pg-header, #pg-footer, .pg-boilerplate, section.pgheader, section.pgfooter').remove();
    if (contentPath.startsWith('GoogleDoc/')) {
      // Google writes each piece of a paragraph on its own line; these line breaks are not spaces.
      $c('p > span, h1 > span, h2 > span, h3 > span, li > span').each((_, el) => {
        for (const node of [el.prev, el.next]) {
          if (node && node.type === 'text' && /^\s*\n\s*$/.test(node.data)) $c(node).remove();
        }
      });
    }
    markBoldClasses($c);
    $c('script, style, title').remove();

    const imageInfos = collectContentImages($c, $c('body'));
    const resolvedByElement = new Map<unknown, ResolvedBookImage | null>();
    for (const info of imageInfos) {
      if (info.isGaiji) continue;
      if (info.smallByAttributes || !info.src) {
        resolvedByElement.set(info.element, null);
        continue;
      }
      resolvedByElement.set(info.element, resolveEpubImage(info, contentPath));
    }
    const sectionCandidates = applyResolvedImages(
      $c,
      imageInfos,
      resolvedByElement,
      nextImageId,
    );
    nextImageId += sectionCandidates.length;
    allCandidates.push(...sectionCandidates);

    // 見出しはすべて h3 にそろえる（parseAozoraXhtml が h3 を章見出しとして扱うため）
    $c('h1, h2, h3, h4, h5, h6').each((_, el) => {
      const inner = $c(el).html() ?? '';
      $c(el).replaceWith(`<h3>${inner}</h3>`);
    });

    const body = $c('body').html();
    if (body && body.trim()) {
      sections.push(body);
    }
  }

  if (sections.length === 0) {
    throw new Error('EPUB に本文が見つかりませんでした。');
  }

  // 青空文庫 XHTML と同じ構造に組み直して、既存のパーサで処理する
  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head>
<body>
<h1 class="title">${escapeHtml(title)}</h1>
<h2 class="author">${escapeHtml(author)}</h2>
<div class="main_text">
${sections.join('\n')}
</div>
</body>
</html>`;

  const sourceType: AozoraDocument['sourceType'] =
    options?.sourceType ??
    (sourceUrl && /^https?:\/\//i.test(sourceUrl) ? 'aozora-url' : 'local-file');
  const parsed = parseAozoraXhtml(html, { sourceUrl, sourceType, language });
  const doc = finalizeBookImages(parsed, allCandidates);
  const document: AozoraDocument = {
    ...doc,
    title: title || doc.title,
    author: author || doc.author,
  };
  return {
    document,
    imageFiles: Array.from(imageFilesByHash, ([file, data]) => ({ file, data })),
  };
}

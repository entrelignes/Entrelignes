import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import AdmZip from 'adm-zip';
import * as cheerio from 'cheerio';
import { assertSafeHtmlDepth } from '../../src/shared/htmlDepthGuard';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { parseAozoraPlainText, parseAozoraXhtml } from '../../src/shared/aozoraParser';
import { normalizeLanguageTag } from '../../src/shared/bookLanguage';
import type { AozoraDocument } from '../../src/shared/types';
import {
  MAX_BOOK_IMAGE_BYTES,
  MAX_BOOK_IMAGES_TOTAL_BYTES,
  MIN_PICTURE_SIZE,
  bookImageFileName,
  decodeImageDataUrl,
  writeBookImages,
  writeConfiguredBookImages,
} from './bookImageStore';
import {
  applyResolvedImages,
  collectContentImages,
  finalizeBookImages,
  type ContentImageInfo,
  type PlaceholderImageCandidate,
  type ResolvedBookImage,
} from './bookImageProcessing';
import { parseEpubBufferDetailed } from './epubLoader';
import { decodeWebBuffer } from './textDecoding';

export type WebImportErrorCode = 'GOOGLE_DOC_PRIVATE' | 'NO_READABLE_TEXT';

export interface WebImportError extends Error {
  code: WebImportErrorCode;
}

export interface WebPageLoadOptions {
  /** Injectable fetch for tests. When omitted the global fetch is used. */
  fetch?: typeof fetch;
  /** Injectable DNS lookup for tests. */
  lookup?: (hostname: string) => Promise<string[]>;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Optional explicit userData directory for picture storage; main configures it globally. */
  userDataDir?: string;
}

const PAGE_TIMEOUT_MS = 60_000;
const MAX_PAGE_BYTES = 20 * 1024 * 1024;
const MAX_EPUB_BYTES = 60 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const IMAGE_CONCURRENCY = 4;
export const MAX_WEB_IMAGES = 100;
const USER_AGENT = 'Entrelignes/1.0 (+https://github.com/benoitcollins/Entrelignes)';

export const GOOGLE_DOC_PRIVATE_MESSAGE =
  'This Google Doc is private. In Google Docs choose File → Download → EPUB, then add that file here.';
export const NO_READABLE_TEXT_MESSAGE =
  'No readable text was found on this page. Copy the text and paste it instead.';

function importError(code: WebImportErrorCode, message: string): WebImportError {
  const err = new Error(message) as WebImportError;
  err.code = code;
  return err;
}

function isPrivateIPv4(host: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  const parts = host.split('.').map(Number);
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIPv6(host: string): boolean {
  const lower = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower.includes(':')) return false;
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (isPrivateIPv4(mapped)) return true;
    const dotted = mapped.match(/^0*(\d+)\.0*(\d+)\.0*(\d+)\.0*(\d+)$/);
    if (dotted) return isPrivateIPv4(`${Number(dotted[1])}.${Number(dotted[2])}.${Number(dotted[3])}.${Number(dotted[4])}`);
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
    if (hex) {
      const high = parseInt(hex[1], 16);
      const low = parseInt(hex[2], 16);
      const v4 = `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
      return isPrivateIPv4(v4);
    }
  }
  if (/^f[cd][0-9a-f]{0,2}:/.test(lower)) return true;
  if (/^fe[89ab][0-9a-f]?:/.test(lower)) return true;
  if (/^ff[0-9a-f]{2}:/.test(lower)) return true;
  return false;
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (isIP(host) === 4) return isPrivateIPv4(host);
  if (isIP(host) === 6) return isPrivateIPv6(host);
  return isPrivateIPv4(host);
}

async function lookupHostnames(hostname: string, opts: WebPageLoadOptions): Promise<string[] | null> {
  if (opts.lookup) {
    const results = await opts.lookup(hostname);
    return (results as Array<string | { address?: string }>)
      .map((entry) => (typeof entry === 'string' ? entry : entry?.address ?? ''))
      .filter(Boolean);
  }
  if (opts.fetch) return null;
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => entry.address).filter(Boolean);
}

async function assertPublicHttpUrl(rawUrl: string, opts: WebPageLoadOptions): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('有効な http:// または https:// のURLを入力してください。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('http:// または https:// のURLだけを読み込めます。');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateHostname(host)) {
    throw new Error('ローカルまたはプライベートネットワークのURLは読み込めません。');
  }
  if (isIP(host) === 0 && !isPrivateHostname(host)) {
    let addresses: string[] | null;
    try {
      addresses = await lookupHostnames(host, opts);
    } catch {
      throw new Error(`ホスト名を解決できませんでした: ${host}`);
    }
    if (addresses !== null) {
      if (addresses.length === 0) {
        throw new Error(`ホスト名を解決できませんでした: ${host}`);
      }
      for (const address of addresses) {
        if (isPrivateHostname(address)) {
          throw new Error('ローカルまたはプライベートネットワークのURLは読み込めません。');
        }
      }
    }
  }
  return url;
}

function getHeader(res: Response, name: string): string | null {
  try {
    return res.headers?.get?.(name) ?? null;
  } catch {
    return null;
  }
}

interface FetchResourceResult {
  status: number;
  ok: boolean;
  buffer: Buffer;
  finalUrl: string;
  contentType: string;
}

export async function readLimitedResponse(
  res: Response,
  maxBytes: number,
  url: string,
): Promise<Buffer> {
  const declared = Number(getHeader(res, 'content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`ファイルが大きすぎます (${Math.round(declared / 1024 / 1024)}MB): ${url}`);
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`ファイルが大きすぎます (${maxBytes / 1024 / 1024}MB超): ${url}`);
        }
        chunks.push(value);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    return Buffer.concat(chunks);
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw new Error(`ファイルが大きすぎます (${maxBytes / 1024 / 1024}MB超): ${url}`);
  }
  return Buffer.from(ab);
}

export async function safeFetchResource(
  rawUrl: string,
  opts: WebPageLoadOptions,
  maxBytes: number,
  fetchOptions: { googleDocPrivateRedirect?: boolean } = {},
): Promise<FetchResourceResult> {
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  if (!fetchImpl) throw new Error('HTTP取得機能が利用できません。');
  const timeoutMs = opts.timeoutMs ?? PAGE_TIMEOUT_MS;
  const maxRedirects = opts.maxRedirects ?? MAX_REDIRECTS;
  let currentUrl = rawUrl;
  let redirects = 0;

  for (;;) {
    const parsed = await assertPublicHttpUrl(currentUrl, opts);
    currentUrl = parsed.toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetchImpl(currentUrl, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      const status = res.status;
      const location = getHeader(res, 'location');
      if (
        status >= 300 &&
        status < 400 &&
        location &&
        redirects < maxRedirects
      ) {
        let nextUrl: string;
        try {
          nextUrl = new URL(location, currentUrl).toString();
        } catch {
          throw new Error(`リダイレクト先が不正です: ${location}`);
        }
        const nextParsed = new URL(nextUrl);
        if (
          fetchOptions.googleDocPrivateRedirect &&
          nextParsed.hostname.toLowerCase() === 'accounts.google.com'
        ) {
          throw importError('GOOGLE_DOC_PRIVATE', GOOGLE_DOC_PRIVATE_MESSAGE);
        }
        await res.body?.cancel?.().catch(() => undefined);
        redirects += 1;
        currentUrl = nextUrl;
        clearTimeout(timer);
        continue;
      }
      if (status >= 300 && status < 400 && location) {
        throw new Error('リダイレクトが多すぎます。');
      }
      const finalUrl = res.url || currentUrl;
      if (finalUrl && finalUrl !== currentUrl) {
        const finalParsed = await assertPublicHttpUrl(finalUrl, opts);
        if (
          fetchOptions.googleDocPrivateRedirect &&
          finalParsed.hostname.toLowerCase() === 'accounts.google.com'
        ) {
          throw importError('GOOGLE_DOC_PRIVATE', GOOGLE_DOC_PRIVATE_MESSAGE);
        }
        currentUrl = finalParsed.toString();
      }
      const contentType = (getHeader(res, 'content-type') ?? '').toLowerCase();
      const buffer = await readLimitedResponse(res, maxBytes, currentUrl);
      return {
        status,
        ok: status >= 200 && status < 300,
        buffer,
        finalUrl: currentUrl,
        contentType,
      };
    } catch (err) {
      if (err instanceof Error && (err as { code?: string }).code?.startsWith('GOOGLE_')) {
        throw err;
      }
      if (controller.signal.aborted) {
        throw new Error(`取得がタイムアウトしました (${timeoutMs / 1000}秒): ${currentUrl}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

function charsetFromContentType(contentType: string): string | null {
  const match = /charset\s*=\s*["']?\s*([^;\s"']+)/i.exec(contentType);
  return match?.[1] ?? null;
}

export function isEpubZipBuffer(buf: Buffer): boolean {
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) return false;
  try {
    const zip = new AdmZip(buf);
    const entry = zip.getEntry('mimetype');
    if (!entry || entry.isDirectory || entry.header.size > 256) return false;
    const data = entry.getData();
    if (data.byteLength > 256) return false;
    return data.toString('utf8').trim() === 'application/epub+zip';
  } catch {
    return false;
  }
}

function looksLikeHtml(body: Buffer, contentType: string): boolean {
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) return true;
  const head = body.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<head');
}

function googleDocId(url: URL): string | null {
  if (url.hostname.toLowerCase() !== 'docs.google.com') return null;
  const match = /^\/document\/d\/([^/]+)/.exec(url.pathname);
  return match?.[1] ?? null;
}

const LANGUAGE_STOP_WORDS: Record<string, string[]> = {
  fr: [
    'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'et', 'est', 'sont', 'dans', 'pour',
    'que', 'qui', 'ne', 'pas', 'ce', 'cette', 'il', 'elle', 'ils', 'elles', 'avec', 'sur',
    'au', 'aux', 'en', 'se', 'sa', 'son', 'ses', 'mais', 'ou', 'par', 'plus', 'comme',
  ],
  en: [
    'the', 'and', 'of', 'to', 'in', 'is', 'that', 'it', 'for', 'was', 'with', 'as', 'on',
    'are', 'this', 'be', 'or', 'by', 'not', 'you', 'we', 'they', 'he', 'she', 'at', 'from',
    'have', 'has', 'had', 'will', 'would', 'his', 'her', 'their', 'but', 'an', 'which',
  ],
  de: [
    'der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du', 'er', 'sie', 'es', 'mit',
    'auf', 'für', 'von', 'zu', 'den', 'dem', 'ein', 'eine', 'einen', 'im', 'am', 'auch',
    'als', 'bei', 'aus', 'noch', 'nur', 'oder', 'aber', 'wie', 'wir', 'ihr', 'sind', 'war',
  ],
  es: [
    'el', 'la', 'los', 'las', 'de', 'del', 'que', 'y', 'en', 'un', 'una', 'es', 'son',
    'por', 'para', 'con', 'no', 'se', 'su', 'sus', 'al', 'lo', 'como', 'más', 'pero',
    'este', 'esta', 'entre', 'cuando', 'muy', 'sin', 'sobre', 'también', 'hay',
  ],
  it: [
    'il', 'lo', 'la', 'i', 'gli', 'le', 'di', 'del', 'della', 'dei', 'degli', 'delle',
    'che', 'e', 'è', 'un', 'uno', 'una', 'per', 'con', 'non', 'si', 'da', 'in', 'su',
    'come', 'ma', 'anche', 'più', 'questo', 'questa', 'sono', 'essere', 'ha', 'nel',
  ],
  pt: [
    'o', 'a', 'os', 'as', 'de', 'do', 'da', 'dos', 'das', 'que', 'e', 'é', 'em', 'um',
    'uma', 'para', 'por', 'com', 'não', 'se', 'no', 'na', 'nos', 'nas', 'como', 'mas',
    'mais', 'este', 'esta', 'são', 'foi', 'ser', 'tem', 'ao', 'aos', 'pelo', 'pela',
  ],
};

export function detectLanguage(text: string): string {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const share = (pattern: RegExp) => (text.match(pattern)?.length ?? 0) / Math.max(1, letters);
  if (share(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g) > 0.2) return 'ja';
  if (share(/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g) > 0.2) return 'ko';
  const tokens = text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const counts: Record<string, number> = { fr: 0, en: 0, de: 0, es: 0, it: 0, pt: 0 };
  const sets: Record<string, Set<string>> = {};
  for (const [lang, words] of Object.entries(LANGUAGE_STOP_WORDS)) {
    sets[lang] = new Set(words);
  }
  for (const token of tokens) {
    for (const lang of Object.keys(counts)) {
      if (sets[lang].has(token)) counts[lang] += 1;
    }
  }
  let best = 'en';
  let bestCount = 0;
  for (const lang of ['fr', 'en', 'de', 'es', 'it', 'pt']) {
    if (counts[lang] > bestCount) {
      best = lang;
      bestCount = counts[lang];
    }
  }
  return best;
}

interface ExtractedWebContent {
  title: string;
  author: string;
  language: string;
  contentHtml: string;
}

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function metaAuthorOf($: cheerio.CheerioAPI): string {
  const selectors = [
    'meta[name="author"]',
    'meta[name="Author"]',
    'meta[property="article:author"]',
    'meta[name="twitter:creator"]',
    'meta[itemprop="author"]',
  ];
  for (const selector of selectors) {
    const content = $(selector).first().attr('content')?.trim();
    if (content) return content;
  }
  return '';
}

function bylineOf($: cheerio.CheerioAPI): string {
  const selectors = [
    '[rel="author"]',
    '[itemprop="author"] [itemprop="name"]',
    '[itemprop="author"]',
    '.byline',
    '.author',
  ];
  for (const selector of selectors) {
    const text = normalizeSpace($(selector).first().text());
    if (text && text.length <= 120) return text;
  }
  return '';
}

function structuredTextLength($: cheerio.CheerioAPI, body: cheerio.Cheerio<any>): number {
  let total = 0;
  body.find('p, blockquote, pre, h1, h2, h3, h4, h5, h6').each((_, el) => {
    const $clone = $(el).clone();
    $clone.find('a').remove();
    total += normalizeSpace($clone.text()).length;
  });
  return total;
}

function removeLinkDenseBlocks($: cheerio.CheerioAPI, body: cheerio.Cheerio<any>): void {
  const elements = body.find('*').toArray();
  for (const el of elements) {
    const tag = ((el as { tagName?: string }).tagName ?? '').toLowerCase();
    if (tag === 'body' || tag === 'html') continue;
    const $el = $(el);
    const textLength = normalizeSpace($el.text()).length;
    if (textLength === 0) continue;
    const $links = $el.find('a');
    if ($links.length < 3) continue;
    let linkTextLength = 0;
    $links.each((_, a) => {
      linkTextLength += normalizeSpace($(a).text()).length;
    });
    if (linkTextLength / textLength > 0.7) {
      $el.remove();
    }
  }
}

/** "Le Petit Prince By Antoine de Saint-Exupéry" → title and author (only when no author is known). */
export function splitTitleByline(title: string, author: string): { title: string; author: string } {
  if (author) return { title, author };
  const match = /^(.{2,}?)[,\s]+by\s+(\p{Lu}[^\d|:]{2,60})$/iu.exec(title);
  if (!match || match[2].split(/\s+/).length > 6 || !/^\p{Lu}/u.test(match[2])) return { title, author };
  return { title: match[1].trim(), author: match[2].trim() };
}

/** Site banner and footer of Project Gutenberg Australia pages. */
function removeSiteBanner($: cheerio.CheerioAPI, body: cheerio.Cheerio<any>): void {
  if (!/Project Gutenberg Australia/i.test(body.text())) return;
  const $title = body.find('h1, h2').filter((_, el) => {
    const text = normalizeSpace($(el).text());
    return text.length > 1 && !/Gutenberg|treasure|BROWSE/i.test(text);
  }).first();
  if ($title.length) {
    let $node = $title;
    while ($node.length && !$node.is(body)) {
      $node.prevAll().remove();
      $node = $node.parent();
    }
  }
  body
    .children()
    .slice(-6)
    .filter((_, el) => /Project Gutenberg Australia|FREE ebooks/i.test($(el).text()) && $(el).text().length < 400)
    .remove();
}

function extractWebContent(html: string): ExtractedWebContent {
  assertSafeHtmlDepth(html);
  const $orig = cheerio.load(html);
  // Sites with menus and an article area are read with Readability first; bare book pages are not.
  const hasSiteLayout = $orig('nav, article, main, [role="main"], [role="navigation"]').length > 0;
  const htmlLang = normalizeLanguageTag($orig('html').attr('lang'));
  const h1Text = normalizeSpace($orig('h1').first().text());
  const titleTag = normalizeSpace($orig('title').first().text());
  const metaAuthor = metaAuthorOf($orig);
  const domByline = bylineOf($orig);

  const $clean = cheerio.load(html);
  $clean('script, style, nav, header, footer, form, noscript, iframe, template, svg').remove();
  const $body = $clean('body');
  removeSiteBanner($clean, $body);
  removeLinkDenseBlocks($clean, $body);

  const bodyText = normalizeSpace($body.text());
  const totalLength = bodyText.length;
  const structuredLength = structuredTextLength($clean, $body);
  const isPlainBookPage = totalLength > 0 && structuredLength / totalLength >= 0.6;

  const plainContent = (): ExtractedWebContent => {
    const contentHtml = $body.html() ?? '';
    const language = htmlLang ?? detectLanguage(bodyText);
    return {
      ...splitTitleByline(h1Text || titleTag, domByline || metaAuthor),
      language,
      contentHtml,
    };
  };
  if (isPlainBookPage && !hasSiteLayout) return plainContent();

  let article: ReturnType<Readability['parse']> = null;
  try {
    // A heading alone in its own box (Wikipedia and others) would be thrown away with the box.
    const $pre = cheerio.load(html);
    $pre('.mw-editsection').remove();
    $pre('div').each((_, el) => {
      const $children = $pre(el).children();
      if ($children.length === 1 && $children.is('h1, h2, h3, h4, h5, h6')) {
        if (normalizeSpace($pre(el).text()) === normalizeSpace($children.text())) $pre(el).replaceWith($children);
      }
    });
    const { document } = parseHTML($pre.html());
    article = new Readability(document as unknown as Document).parse();
  } catch {
    article = null;
  }
  const articleText = normalizeSpace(article?.textContent ?? '');
  // Readability keeps one block: on a long text cut into many blocks it can lose chapters.
  if (isPlainBookPage && articleText.length < structuredLength * 0.6) return plainContent();
  if (!article || !article.content || articleText.length < 200) {
    throw importError('NO_READABLE_TEXT', NO_READABLE_TEXT_MESSAGE);
  }
  const language = htmlLang ?? detectLanguage(articleText);
  return {
    title: normalizeSpace(article.title ?? '') || h1Text || titleTag,
    author: normalizeSpace(article.byline ?? '') || metaAuthor || domByline,
    language,
    contentHtml: article.content,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface ImageBudget {
  totalBytes: number;
  files: Map<string, Buffer>;
}

async function resolveWebImage(
  info: ContentImageInfo,
  baseUrl: string,
  opts: WebPageLoadOptions,
  budget: ImageBudget,
): Promise<ResolvedBookImage | null> {
  if (!info.src || info.smallByAttributes) return null;
  let data: Buffer | null = null;
  if (/^data:/i.test(info.src)) {
    data = decodeImageDataUrl(info.src);
  } else {
    let imageUrl: string;
    try {
      imageUrl = new URL(info.src, baseUrl).toString();
    } catch {
      return null;
    }
    if (!/^https?:/i.test(imageUrl)) return null;
    try {
      const res = await safeFetchResource(imageUrl, opts, MAX_BOOK_IMAGE_BYTES);
      if (!res.ok) return null;
      data = res.buffer;
    } catch {
      return null;
    }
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
  if (!budget.files.has(detected.file)) {
    if (budget.totalBytes + data.byteLength > MAX_BOOK_IMAGES_TOTAL_BYTES) return null;
    budget.totalBytes += data.byteLength;
    budget.files.set(detected.file, data);
  }
  return {
    file: detected.file,
    data,
    ...(info.alt ? { alt: info.alt } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}

async function resolveWebImages(
  infos: ContentImageInfo[],
  baseUrl: string,
  opts: WebPageLoadOptions,
  budget: ImageBudget,
): Promise<Map<unknown, ResolvedBookImage | null>> {
  const resolved = new Map<unknown, ResolvedBookImage | null>();
  let cursor = 0;
  let remoteAttempts = 0;
  const workers = Array.from(
    { length: Math.min(IMAGE_CONCURRENCY, Math.max(1, infos.length)) },
    async () => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        if (index >= infos.length) break;
        const info = infos[index];
        if (info.isGaiji) continue;
        if (info.smallByAttributes) {
          resolved.set(info.element, null);
          continue;
        }
        if (!/^data:/i.test(info.src)) {
          if (remoteAttempts >= MAX_WEB_IMAGES) {
            resolved.set(info.element, null);
            continue;
          }
          remoteAttempts += 1;
        }
        resolved.set(info.element, await resolveWebImage(info, baseUrl, opts, budget));
      }
    },
  );
  await Promise.all(workers);
  return resolved;
}

async function storeBookImages(
  bookId: string,
  files: Array<{ file: string; data: Buffer }>,
  opts: WebPageLoadOptions,
): Promise<void> {
  if (!files.length) return;
  if (opts.userDataDir) {
    try {
      await writeBookImages(opts.userDataDir, bookId, files);
    } catch {
      // Picture storage failures must not fail the import.
    }
    return;
  }
  await writeConfiguredBookImages(bookId, files);
}

async function parseWebHtml(
  html: string,
  sourceUrl: string,
  opts: WebPageLoadOptions,
  baseUrl = sourceUrl,
): Promise<AozoraDocument> {
  const extracted = extractWebContent(html);
  const $c = cheerio.load(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escapeHtml(extracted.title)}</title></head>
<body>
<h1 class="title">${escapeHtml(extracted.title)}</h1>
<h2 class="author">${escapeHtml(extracted.author)}</h2>
<div class="main_text" id="web-main">
${extracted.contentHtml}
</div>
</body>
</html>`);
  const $main = $c('#web-main');
  const imageInfos = collectContentImages($c, $main);
  const budget: ImageBudget = { totalBytes: 0, files: new Map() };
  const resolvedByElement = await resolveWebImages(imageInfos, baseUrl, opts, budget);
  const candidates: PlaceholderImageCandidate[] = applyResolvedImages(
    $c,
    imageInfos,
    resolvedByElement,
  );
  $main.find('h1, h2, h3, h4, h5, h6').each((_, el) => {
    const inner = $c(el).html() ?? '';
    $c(el).replaceWith(`<h3>${inner}</h3>`);
  });
  const contentHtml = $main.html() ?? '';
  const finalHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escapeHtml(extracted.title)}</title></head>
<body>
<h1 class="title">${escapeHtml(extracted.title)}</h1>
<h2 class="author">${escapeHtml(extracted.author)}</h2>
<div class="main_text">
${contentHtml}
</div>
</body>
</html>`;
  const parsed = parseAozoraXhtml(finalHtml, {
    sourceUrl,
    sourceType: 'aozora-url',
    language: extracted.language,
  });
  const doc = finalizeBookImages(parsed, candidates);
  const document: AozoraDocument = {
    ...doc,
    title: extracted.title || doc.title,
    author: extracted.author || '',
  };
  await storeBookImages(
    document.id,
    Array.from(budget.files, ([file, data]) => ({ file, data })),
    opts,
  );
  return document;
}

function parseTextPlainWeb(
  text: string,
  sourceUrl: string,
): AozoraDocument {
  const language = detectLanguage(text);
  const doc = parseAozoraPlainText(text, {
    sourceUrl,
    sourceType: 'aozora-url',
    language,
  });
  return { ...doc, author: doc.author === '著者不明' ? '' : doc.author };
}

async function loadGoogleDoc(
  originalUrl: string,
  id: string,
  opts: WebPageLoadOptions,
): Promise<AozoraDocument> {
  const exportUrl = `https://docs.google.com/document/d/${encodeURIComponent(id)}/export?format=epub`;
  const res = await safeFetchResource(exportUrl, opts, MAX_EPUB_BYTES, {
    googleDocPrivateRedirect: true,
  });
  let finalHost = '';
  try {
    finalHost = new URL(res.finalUrl).hostname.toLowerCase();
  } catch {
    finalHost = '';
  }
  if (
    finalHost === 'accounts.google.com' ||
    res.status === 401 ||
    res.status === 403 ||
    res.status === 404 ||
    looksLikeHtml(res.buffer, res.contentType)
  ) {
    throw importError('GOOGLE_DOC_PRIVATE', GOOGLE_DOC_PRIVATE_MESSAGE);
  }
  if (!res.ok) {
    throw new Error(`取得に失敗しました (HTTP ${res.status}): ${originalUrl}`);
  }
  const { document, imageFiles } = parseEpubBufferDetailed(res.buffer, originalUrl, {
    sourceType: 'aozora-url',
  });
  await storeBookImages(document.id, imageFiles, opts);
  // Google writes "en" in every exported file, whatever the text is.
  return {
    ...document,
    author: document.author === '著者不明' ? '' : document.author,
    language: detectLanguage(document.lines.map((line) => line.displayText).join('\n')),
  };
}

export async function loadWebPage(
  inputUrl: string,
  opts: WebPageLoadOptions = {},
): Promise<AozoraDocument> {
  const trimmed = inputUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('有効な http:// または https:// のURLを入力してください。');
  }
  const parsedInput = await assertPublicHttpUrl(trimmed, opts);
  const googleId = googleDocId(parsedInput);
  if (googleId) return loadGoogleDoc(trimmed, googleId, opts);

  const res = await safeFetchResource(trimmed, opts, MAX_PAGE_BYTES);
  if (!res.ok) {
    throw new Error(`取得に失敗しました (HTTP ${res.status}): ${trimmed}`);
  }
  const isEpub =
    res.contentType.includes('application/epub+zip') || isEpubZipBuffer(res.buffer);
  if (isEpub) {
    const { document, imageFiles } = parseEpubBufferDetailed(res.buffer, trimmed, {
      sourceType: 'aozora-url',
    });
    await storeBookImages(document.id, imageFiles, opts);
    return document;
  }
  const charset = charsetFromContentType(res.contentType);
  if (res.contentType.startsWith('text/plain')) {
    const text = decodeWebBuffer(res.buffer, charset);
    return parseTextPlainWeb(text, trimmed);
  }
  if (res.contentType && !res.contentType.includes('html') && !res.contentType.includes('xml')) {
    const head = res.buffer.subarray(0, 1024).toString('utf8').trimStart().toLowerCase();
    if (!head.startsWith('<!doctype html') && !head.startsWith('<html')) {
      throw importError('NO_READABLE_TEXT', NO_READABLE_TEXT_MESSAGE);
    }
  }
  const html = decodeWebBuffer(res.buffer, charset);
  return parseWebHtml(html, trimmed, opts, res.finalUrl || trimmed);
}

export const loadWebPageUrl = loadWebPage;

export function parsePastedText(input: string): AozoraDocument {
  const normalized = input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const allLines = normalized.split('\n');
  let title: string | undefined;
  let bodyLines = allLines;
  const firstNonEmpty = allLines.findIndex((line) => line.trim().length > 0);
  if (firstNonEmpty >= 0) {
    const firstLine = allLines[firstNonEmpty].trim();
    if (firstLine.length > 0 && firstLine.length < 80) {
      title = firstLine;
      bodyLines = allLines.slice(firstNonEmpty + 1);
    } else {
      bodyLines = allLines.slice(firstNonEmpty);
    }
  }
  const body = bodyLines.join('\n');
  const language = detectLanguage(`${title ?? ''}\n${body}`);
  const doc = parseAozoraPlainText(body, {
    ...(title ? { title } : {}),
    language,
  });
  return { ...doc, author: doc.author === '著者不明' ? '' : doc.author };
}

export const loadPastedText = parsePastedText;

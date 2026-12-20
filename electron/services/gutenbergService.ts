import type {
  AozoraDocument,
  GutenbergBook,
  GutenbergSearchQuery,
  GutenbergSearchResult,
} from '../../src/shared/types';
import { parseEpubBuffer } from './epubLoader';

const SEARCH_TIMEOUT_MS = 20_000;
const EPUB_TIMEOUT_MS = 60_000;
const MAX_EPUB_BYTES = 60 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60 * 1000;
const USER_AGENT = 'AozoraVoice/0.1 (+https://github.com/aozora-voice)';

interface CacheEntry {
  fetchedAt: number;
  result: GutenbergSearchResult;
}

const searchCache = new Map<string, CacheEntry>();

interface GutendexAuthor {
  name?: string;
}

interface GutendexBook {
  id?: number;
  title?: string;
  authors?: GutendexAuthor[];
  languages?: string[];
  download_count?: number;
  formats?: Record<string, string | undefined>;
}

interface GutendexResponse {
  count?: number;
  next?: string | null;
  results?: GutendexBook[];
}

function normalizeAuthorName(name: string): string {
  const trimmed = name.trim();
  const parts = trimmed.split(',');
  if (parts.length === 2) {
    return `${parts[1].trim()} ${parts[0].trim()}`;
  }
  return trimmed;
}

export function parseGutendexResponse(json: unknown): GutenbergSearchResult {
  const data = (json ?? {}) as GutendexResponse;
  const results = Array.isArray(data.results) ? data.results : [];
  const books: GutenbergBook[] = [];

  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const epubUrl = item.formats?.['application/epub+zip'] ?? null;
    if (!epubUrl) continue;
    books.push({
      id: typeof item.id === 'number' ? item.id : 0,
      title: typeof item.title === 'string' ? item.title : '',
      authors: Array.isArray(item.authors)
        ? item.authors
            .map((author) => author?.name)
            .filter((name): name is string => typeof name === 'string')
            .map(normalizeAuthorName)
        : [],
      languages: Array.isArray(item.languages)
        ? item.languages.filter((lang): lang is string => typeof lang === 'string')
        : [],
      downloadCount: typeof item.download_count === 'number' ? item.download_count : 0,
      epubUrl,
    });
  }

  return {
    count: typeof data.count === 'number' ? data.count : 0,
    next: typeof data.next === 'string' ? data.next : null,
    books,
  };
}

function buildSearchUrl(opts: GutenbergSearchQuery): string {
  const params = new URLSearchParams();
  const query = opts.query.trim();
  if (query) params.set('search', query);
  if (opts.languages && opts.languages.length > 0) {
    params.set('languages', opts.languages.join(','));
  }
  if (typeof opts.page === 'number' && opts.page > 0) {
    params.set('page', String(opts.page));
  }
  const qs = params.toString();
  return `https://gutendex.com/books/${qs ? `?${qs}` : ''}`;
}

export async function searchGutenberg(opts: GutenbergSearchQuery): Promise<GutenbergSearchResult> {
  const url = buildSearchUrl(opts);
  const cached = searchCache.get(url);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Project Gutenberg の検索に失敗しました (HTTP ${res.status})`);
    }
    const json: unknown = await res.json();
    const result = parseGutendexResponse(json);
    searchCache.set(url, { fetchedAt: Date.now(), result });
    return result;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`Project Gutenberg の検索がタイムアウトしました (${SEARCH_TIMEOUT_MS / 1000}秒)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function gutenbergEpubUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (host !== 'gutenberg.org' && host !== 'www.gutenberg.org') return null;

  const pathName = url.pathname;
  const ebooksMatch = /^\/ebooks\/(\d+)(?:\.[A-Za-z0-9._-]+)?\/?$/.exec(pathName);
  if (ebooksMatch) {
    return `https://www.gutenberg.org/ebooks/${ebooksMatch[1]}.epub3.images`;
  }

  const cacheMatch = /^\/cache\/epub\/(\d+)\/pg(\d+)(?:-[A-Za-z0-9._-]+)?\.epub$/.exec(pathName);
  if (cacheMatch && cacheMatch[1] === cacheMatch[2]) {
    return `https://www.gutenberg.org/ebooks/${cacheMatch[1]}.epub3.images`;
  }

  return null;
}

export async function loadGutenbergEpub(url: string): Promise<AozoraDocument> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EPUB_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`EPUB の取得に失敗しました (HTTP ${res.status}): ${url}`);
    }
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_EPUB_BYTES) {
      throw new Error(`EPUB ファイルが大きすぎます (${Math.round(declared / 1024 / 1024)}MB): ${url}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_EPUB_BYTES) {
      throw new Error(`EPUB ファイルが大きすぎます (${MAX_EPUB_BYTES / 1024 / 1024}MB超): ${url}`);
    }
    return parseEpubBuffer(Buffer.from(arrayBuffer), url);
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`EPUB の取得がタイムアウトしました (${EPUB_TIMEOUT_MS / 1000}秒): ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

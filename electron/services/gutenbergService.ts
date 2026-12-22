import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type {
  AozoraDocument,
  GutenbergBook,
  GutenbergSearchQuery,
  GutenbergSearchResult,
} from '../../src/shared/types';
import { parseEpubBufferDetailed } from './epubLoader';
import { writeConfiguredBookImages } from './bookImageStore';

const SEARCH_TIMEOUT_MS = 12_000;
const EPUB_TIMEOUT_MS = 60_000;
const MAX_EPUB_BYTES = 60 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60 * 1000;
const USER_AGENT = 'Entrelignes/1.0 (+https://github.com/benoitcollins/Entrelignes)';
const CATALOG_URL = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz';
const CATALOG_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CATALOG_DOWNLOAD_TIMEOUT_MS = 60_000;
const PAGE_SIZE = 32;
const gunzipAsync = promisify(gunzip);

export interface CatalogRow {
  id: number;
  title: string;
  authors: string[];
  languages: string[];
}

export interface CatalogSearchOptions {
  query: string;
  languages?: string[];
  page?: number;
}

interface CatalogRowState {
  id: number;
  title: string;
  authors: string[];
  languages: string[];
}

let catalogDir: string | null = null;
let catalogRows: CatalogRowState[] | null = null;
let catalogLoadPromise: Promise<CatalogRowState[] | null> | null = null;

export function setGutenbergCatalogDir(dir: string): void {
  catalogDir = dir;
}

export function __setCatalogRowsForTest(rows: CatalogRow[]): void {
  const copied = rows.map((row) => ({
    id: row.id,
    title: row.title,
    authors: [...row.authors],
    languages: [...row.languages],
  }));
  catalogRows = copied;
  catalogLoadPromise = Promise.resolve(copied);
}

function normalizeCatalogText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function parseCsvRows(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function parseCatalogAuthor(raw: string): string {
  let name = raw.trim();
  if (!name) return '';
  name = name.replace(/\s*\[[^\]]*\]/g, '').trim();
  name = name.replace(/,\s*(?:\d{0,4}\s*[-–]\s*\d{0,4}|\d{4})\s*$/, '').trim();
  const parts = name
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts.slice(1).join(' ')} ${parts[0]}`.trim();
  }
  return name;
}

export function parseCatalogCsv(text: string): CatalogRow[] {
  const rows = parseCsvRows(text);
  if (rows.length === 0) return [];

  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const colIndex = (name: string): number => header.indexOf(name.toLowerCase());
  const textCol = colIndex('Text#');
  const typeCol = colIndex('Type');
  const titleCol = colIndex('Title');
  const languageCol = colIndex('Language');
  const authorsCol = colIndex('Authors');
  if (textCol < 0 || typeCol < 0 || titleCol < 0 || languageCol < 0 || authorsCol < 0) {
    return [];
  }

  const result: CatalogRow[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.length === 0) continue;
    if ((row[typeCol] ?? '').trim() !== 'Text') continue;
    const id = Number((row[textCol] ?? '').trim());
    if (!Number.isInteger(id) || id <= 0) continue;
    const title = (row[titleCol] ?? '').trim();
    const languages = (row[languageCol] ?? '')
      .split(/[;,]/)
      .map((lang) => lang.trim().toLowerCase())
      .filter(Boolean);
    const authors = (row[authorsCol] ?? '')
      .split(';')
      .map(parseCatalogAuthor)
      .filter(Boolean);
    result.push({ id, title, authors, languages });
  }
  return result;
}

export function searchCatalog(
  rows: CatalogRow[],
  opts: CatalogSearchOptions,
): GutenbergSearchResult {
  const languages = (opts.languages ?? [])
    .map((lang) => lang.trim().toLowerCase())
    .filter(Boolean);
  const page =
    typeof opts.page === 'number' && Number.isFinite(opts.page) && opts.page > 0
      ? Math.floor(opts.page)
      : 1;
  const queryNorm = normalizeCatalogText(opts.query ?? '').trim();
  const words = queryNorm.split(/\s+/).filter(Boolean);

  let filtered = rows.filter(
    (row) =>
      languages.length === 0 || row.languages.some((lang) => languages.includes(lang)),
  );

  if (words.length === 0) {
    filtered = [...filtered].sort((a, b) => a.id - b.id);
  } else {
    filtered = filtered.filter((row) => {
      const haystack = normalizeCatalogText(`${row.title} ${row.authors.join(' ')}`);
      return words.every((word) => haystack.includes(word));
    });
    filtered = [...filtered].sort((a, b) => {
      const aStarts = normalizeCatalogText(a.title).startsWith(queryNorm) ? 0 : 1;
      const bStarts = normalizeCatalogText(b.title).startsWith(queryNorm) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.id - b.id;
    });
  }

  const total = filtered.length;
  const start = (page - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(start, start + PAGE_SIZE);
  const books: GutenbergBook[] = pageRows.map((row) => ({
    id: row.id,
    title: row.title,
    authors: row.authors,
    languages: row.languages,
    downloadCount: 0,
    epubUrl: `https://www.gutenberg.org/ebooks/${row.id}.epub3.images`,
  }));

  return {
    count: total,
    next: start + PAGE_SIZE < total ? `catalog:${page + 1}` : null,
    books,
    source: 'catalog',
  };
}

function getCatalogFilePath(): string | null {
  return catalogDir ? path.join(catalogDir, 'pg_catalog.csv.gz') : null;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function downloadCatalogFile(filePath: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(CATALOG_URL, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Project Gutenberg の目録取得に失敗しました (HTTP ${res.status})`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    await fs.promises.writeFile(tmpPath, buffer);
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function ensureCatalog(): Promise<CatalogRowState[] | null> {
  if (catalogRows) return catalogRows;
  if (catalogLoadPromise) return catalogLoadPromise;

  catalogLoadPromise = (async () => {
    const filePath = getCatalogFilePath();
    if (!filePath) return null;
    try {
      let exists = await fileExists(filePath);
      let stale = true;
      if (exists) {
        const stat = await fs.promises.stat(filePath);
        stale = Date.now() - stat.mtimeMs > CATALOG_MAX_AGE_MS;
      }
      if (!exists || stale) {
        try {
          await downloadCatalogFile(filePath);
          exists = true;
        } catch {
          // ダウンロードに失敗しても古い目録があればそれを使う
        }
      }
      if (!exists) return null;
      const gzipped = await fs.promises.readFile(filePath);
      const csv = await gunzipAsync(gzipped);
      const rows = parseCatalogCsv(csv.toString('utf-8'));
      catalogRows = rows;
      return rows;
    } catch {
      return null;
    }
  })();

  try {
    const rows = await catalogLoadPromise;
    if (!rows) catalogLoadPromise = null;
    return rows;
  } catch {
    catalogLoadPromise = null;
    return null;
  }
}

function parseCatalogPageToken(token: string): number | null {
  const match = /^catalog:(\d+)$/.exec(token);
  if (!match) return null;
  const page = Number(match[1]);
  return Number.isInteger(page) && page > 0 ? page : null;
}

async function searchLocalCatalog(opts: GutenbergSearchQuery): Promise<GutenbergSearchResult> {
  const rows = (await ensureCatalog()) ?? [];
  return searchCatalog(rows, {
    query: typeof opts.query === 'string' ? opts.query : '',
    languages: opts.languages,
    page: opts.page,
  });
}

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
    source: 'gutendex',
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
  if (typeof opts.next === 'string' && opts.next.startsWith('catalog:')) {
    const page = parseCatalogPageToken(opts.next) ?? opts.page ?? 1;
    return searchLocalCatalog({ ...opts, page });
  }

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
    try {
      return await searchLocalCatalog(opts);
    } catch {
      if (controller.signal.aborted) {
        throw new Error(`Project Gutenberg の検索がタイムアウトしました (${SEARCH_TIMEOUT_MS / 1000}秒)`);
      }
      throw err;
    }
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
    const { document, imageFiles } = parseEpubBufferDetailed(Buffer.from(arrayBuffer), url, {
      sourceType: 'aozora-url',
    });
    await writeConfiguredBookImages(document.id, imageFiles);
    return document;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`EPUB の取得がタイムアウトしました (${EPUB_TIMEOUT_MS / 1000}秒): ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

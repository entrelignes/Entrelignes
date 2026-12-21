import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { kanaToHepburnRomaji } from './morphemeService';
import type {
  AozoraAuthorSummary,
  AozoraBrowseAuthorsQuery,
  AozoraBrowseWorksQuery,
  AozoraBrowseWorksResult,
  AozoraCatalogItem,
  AozoraCatalogStatus,
  AozoraSearchQuery,
  AozoraSearchResult,
  AozoraWorksByAuthorQuery,
  WorkLevelInfo,
} from '../../src/shared/types';

export const AOZORA_CATALOG_ZIP_URL =
  'https://www.aozora.gr.jp/index_pages/list_person_all_extended_utf8.zip';

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7日間キャッシュ

interface CatalogCacheFile {
  updatedAt: string;
  items: AozoraCatalogItem[];
}

let memoryCatalog: AozoraCatalogItem[] | null = null;
let memoryUpdatedAt: string | undefined;

/**
 * RFC 4180 準拠の軽量CSV行パーサー（ダブルクォート・改行・エスケープ対応）
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  // 引用符が意味を持つのはフィールドの先頭だけ（RFC 4180）。途中の " で
  // 引用モードに入ってしまうと、以降のカンマや改行を全部飲み込んで行が崩れる
  let atFieldStart = true;

  // BOM除去
  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      atFieldStart = true;
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      atFieldStart = true;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      atFieldStart = true;
    } else {
      field += ch;
      atFieldStart = false;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/**
 * 青空文庫公式CSV（list_person_all_extended_utf8.csv）を AozoraCatalogItem[] に変換する
 */
export function parseAozoraCatalogCsv(csvText: string): AozoraCatalogItem[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim());
  const col = (name: string) => header.indexOf(name);

  const idxWorkId = col('作品ID');
  const idxTitle = col('作品名');
  const idxTitleReading = col('作品名読み');
  const idxSubtitle = col('副題');
  const idxOriginalTitle = col('原題');
  const idxOrthography = col('文字遣い種別');
  const idxCopyright = col('作品著作権フラグ');
  const idxLastName = col('姓');
  const idxFirstName = col('名');
  const idxLastNameReading = col('姓読み');
  const idxFirstNameReading = col('名読み');
  const idxLastNameRomaji = col('姓ローマ字');
  const idxFirstNameRomaji = col('名ローマ字');
  const idxCardUrl = col('図書カードURL');
  const idxTextUrl = col('テキストファイルURL');
  const idxXhtmlUrl = col('XHTML/HTMLファイルURL');

  const get = (r: string[], idx: number) => (idx >= 0 && idx < r.length ? r[idx].trim() : '');

  const toRomajiLabel = (kana: string): string => {
    const cleaned = kana.trim();
    if (!cleaned) return '';
    const romaji = kanaToHepburnRomaji(cleaned).replace(/\s+/g, ' ').trim();
    return romaji ? romaji.charAt(0).toUpperCase() + romaji.slice(1) : '';
  };

  const workMap = new Map<string, AozoraCatalogItem>();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length < 5) continue;

    const workId = get(r, idxWorkId);
    const title = get(r, idxTitle);
    if (!workId || !title) continue;

    const lastName = get(r, idxLastName);
    const firstName = get(r, idxFirstName);
    const author = [lastName, firstName].filter(Boolean).join(' ') || '著者不明';

    const lastReading = get(r, idxLastNameReading);
    const firstReading = get(r, idxFirstNameReading);
    const authorReading = [lastReading, firstReading].filter(Boolean).join('');

    // 青空文庫公式CSVの姓ローマ字・名ローマ字を優先（外国人作家の原語スペルも正確に保持）
    const lastRomaji = get(r, idxLastNameRomaji);
    const firstRomaji = get(r, idxFirstNameRomaji);
    const officialAuthorRomaji = [lastRomaji, firstRomaji].filter(Boolean).join(' ').trim();
    const authorRomaji =
      officialAuthorRomaji ||
      [toRomajiLabel(lastReading), toRomajiLabel(firstReading)].filter(Boolean).join(' ') ||
      undefined;

    const existing = workMap.get(workId);
    if (existing) {
      // 同一作品IDに複数人物（翻訳者など）がいる場合は重複しないよう追記。
      // 重複判定は区切り単位の完全一致で行う（部分文字列だと「佐藤」が
      // 「佐藤一郎」に含まれて別人の共著者が消えてしまう）
      if (author !== '著者不明' && !existing.author.split(' / ').includes(author)) {
        existing.author = `${existing.author} / ${author}`;
      }
      if (authorReading && !existing.authorReading.split(' ').includes(authorReading)) {
        existing.authorReading = `${existing.authorReading} ${authorReading}`.trim();
      }
      if (authorRomaji && !(existing.authorRomaji ?? '').split(' / ').includes(authorRomaji)) {
        existing.authorRomaji = existing.authorRomaji
          ? `${existing.authorRomaji} / ${authorRomaji}`
          : authorRomaji;
      }
      continue;
    }

    const xhtmlUrl = get(r, idxXhtmlUrl) || undefined;
    const textZipUrl = get(r, idxTextUrl) || undefined;
    const cardUrl = get(r, idxCardUrl);
    if (!xhtmlUrl && !textZipUrl && !cardUrl) continue;

    const copyrightRaw = get(r, idxCopyright);
    const copyrighted = copyrightRaw === 'あり';

    const titleReading = get(r, idxTitleReading);
    const originalTitle = get(r, idxOriginalTitle);
    // 原題にラテン文字が含まれる場合（外国人作家の翻訳など）はそれを優先、それ以外は作品名読みからローマ字化
    const titleRomaji =
      originalTitle && /[A-Za-z]/.test(originalTitle)
        ? originalTitle
        : toRomajiLabel(titleReading) || undefined;

    workMap.set(workId, {
      workId,
      title,
      titleReading,
      titleRomaji,
      subtitle: get(r, idxSubtitle) || undefined,
      author,
      authorReading,
      authorRomaji,
      orthography: get(r, idxOrthography) || '不明',
      copyrighted,
      cardUrl,
      xhtmlUrl,
      textZipUrl,
    });
  }

  return Array.from(workMap.values());
}

/**
 * カタカナをひらがな・全角英数を半角小文字に正規化して検索しやすくする
 */
function normalizeForSearchUncached(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/\s+/g, ' ')
    .trim();
}

// カタログ約1.8万件を検索のたびに正規化し直さないよう、結果を覚えておく
const NORMALIZE_CACHE_LIMIT = 300_000;
const normalizeCache = new Map<string, string>();

function normalizeForSearch(input: string): string {
  const cached = normalizeCache.get(input);
  if (cached !== undefined) return cached;
  const result = normalizeForSearchUncached(input);
  if (normalizeCache.size >= NORMALIZE_CACHE_LIMIT) normalizeCache.clear();
  normalizeCache.set(input, result);
  return result;
}

export function searchCatalogItems(
  items: AozoraCatalogItem[],
  query: AozoraSearchQuery,
): AozoraSearchResult {
  const onlyPublicDomain = query.onlyPublicDomain ?? true;
  const onlyModernKana = query.onlyModernKana ?? false;
  const limit = Math.min(Math.max(query.limit ?? 40, 1), 100);

  const tokens = normalizeForSearch(query.keyword)
    .split(' ')
    .filter((t) => t.length > 0);

  const matched: Array<{ item: AozoraCatalogItem; score: number }> = [];

  for (const item of items) {
    if (onlyPublicDomain && item.copyrighted) continue;
    if (onlyModernKana && !item.orthography.includes('新字新仮名')) continue;

    if (tokens.length === 0) {
      matched.push({ item, score: 0 });
      continue;
    }

    const titleNorm = normalizeForSearch(item.title);
    const titleReadNorm = normalizeForSearch(item.titleReading);
    const titleRomajiNorm = normalizeForSearch(item.titleRomaji ?? '');
    const authorNorm = normalizeForSearch(item.author);
    const authorReadNorm = normalizeForSearch(item.authorReading);
    const authorRomajiNorm = normalizeForSearch(item.authorRomaji ?? '');
    const combined = `${titleNorm} ${titleReadNorm} ${titleRomajiNorm} ${authorNorm} ${authorReadNorm} ${authorRomajiNorm}`;

    let allMatch = true;
    let score = 0;

    for (const token of tokens) {
      if (!combined.includes(token)) {
        allMatch = false;
        break;
      }
      // タイトル完全一致・前方一致を上位に表示
      if (titleNorm === token || titleRomajiNorm === token) score += 100;
      else if (
        titleNorm.startsWith(token) ||
        titleReadNorm.startsWith(token) ||
        titleRomajiNorm.startsWith(token)
      ) {
        score += 50;
      } else if (titleNorm.includes(token) || titleRomajiNorm.includes(token)) {
        score += 30;
      } else if (
        authorNorm.includes(token) ||
        authorReadNorm.includes(token) ||
        authorRomajiNorm.includes(token)
      ) {
        score += 20;
      } else {
        score += 10;
      }
    }

    if (allMatch) {
      // 新字新仮名を少しだけ優先
      if (item.orthography.includes('新字新仮名')) score += 5;
      matched.push({ item, score });
    }
  }

  if (tokens.length > 0) {
    matched.sort((a, b) => b.score - a.score);
  }

  return {
    items: matched.slice(0, limit).map((m) => m.item),
    totalMatched: matched.length,
    catalogTotal: items.length,
  };
}

// ============================================================
// キャッシュ管理 & 公式カタログダウンロード
// ============================================================

function getCacheFilePath(cacheDir: string): string {
  return path.join(cacheDir, 'aozora-catalog-v2.json');
}

async function tryLoadCacheFromDisk(cacheDir: string): Promise<boolean> {
  if (memoryCatalog) return true;
  try {
    const raw = await fs.readFile(getCacheFilePath(cacheDir), 'utf-8');
    const parsed = JSON.parse(raw) as CatalogCacheFile;
    if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      memoryCatalog = parsed.items;
      memoryUpdatedAt = parsed.updatedAt;
      return true;
    }
  } catch {
    // キャッシュ未作成
  }
  return false;
}

export async function getCatalogStatus(cacheDir: string): Promise<AozoraCatalogStatus> {
  await tryLoadCacheFromDisk(cacheDir);
  return {
    loaded: memoryCatalog !== null && memoryCatalog.length > 0,
    totalWorks: memoryCatalog?.length ?? 0,
    updatedAt: memoryUpdatedAt,
  };
}

// 同時に何度も呼ばれても（画面を開いた直後の状態確認と検索など）、ダウンロードは1回にまとめる
let activeSync: Promise<AozoraCatalogStatus> | null = null;

export async function syncAozoraCatalog(
  cacheDir: string,
  forceRefresh = false,
): Promise<AozoraCatalogStatus> {
  if (activeSync) return activeSync;
  activeSync = syncAozoraCatalogInner(cacheDir, forceRefresh);
  try {
    return await activeSync;
  } finally {
    activeSync = null;
  }
}

const CATALOG_DOWNLOAD_TIMEOUT_MS = 120_000;
// 公式カタログ（ZIP数MB / CSV数十MB）に対して十分な余裕を持たせた上限
const MAX_CATALOG_ZIP_BYTES = 128 * 1024 * 1024;
const MAX_CATALOG_CSV_BYTES = 512 * 1024 * 1024;

async function syncAozoraCatalogInner(
  cacheDir: string,
  forceRefresh: boolean,
): Promise<AozoraCatalogStatus> {
  if (!forceRefresh) {
    const loaded = await tryLoadCacheFromDisk(cacheDir);
    if (loaded && memoryUpdatedAt) {
      const age = Date.now() - new Date(memoryUpdatedAt).getTime();
      if (age < CACHE_TTL_MS) {
        return {
          loaded: true,
          totalWorks: memoryCatalog?.length ?? 0,
          updatedAt: memoryUpdatedAt,
        };
      }
    }
  }

  // 通信が途中で止まっても、いつまでも「取得中」のままにならないよう時間切れを設ける
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_DOWNLOAD_TIMEOUT_MS);
  let zipBuf: Buffer;
  try {
    const res = await fetch(AOZORA_CATALOG_ZIP_URL, {
      headers: {
        'User-Agent': 'Entrelignes/1.0 (+https://github.com/benoitcollins/Entrelignes)',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`青空文庫カタログの取得に失敗しました (HTTP ${res.status})`);
    }
    zipBuf = Buffer.from(await res.arrayBuffer());
    // 想定外に大きな応答をそのままメモリに載せて展開しないための上限
    if (zipBuf.byteLength > MAX_CATALOG_ZIP_BYTES) {
      throw new Error('青空文庫カタログのサイズが想定より大きすぎます。');
    }
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error('青空文庫カタログの取得が時間切れになりました。通信環境を確認して、もう一度お試しください。');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const zip = new AdmZip(zipBuf);
  const csvEntry = zip
    .getEntries()
    .find((entry) => !entry.isDirectory && entry.entryName.toLowerCase().endsWith('.csv'));

  if (!csvEntry) {
    throw new Error('カタログZIP内にCSVファイルが見つかりませんでした。');
  }
  if (csvEntry.header.size > MAX_CATALOG_CSV_BYTES) {
    throw new Error('カタログCSVのサイズが想定より大きすぎます。');
  }

  const csvText = csvEntry.getData().toString('utf-8');
  const items = parseAozoraCatalogCsv(csvText);
  if (items.length === 0) {
    throw new Error('青空文庫カタログのパース結果が空でした。');
  }

  const updatedAt = new Date().toISOString();
  memoryCatalog = items;
  memoryUpdatedAt = updatedAt;

  await fs.mkdir(cacheDir, { recursive: true });
  // 一時ファイルに書いてから入れ替える（途中で止まってもキャッシュが壊れない）
  const cachePath = getCacheFilePath(cacheDir);
  const tmpPath = `${cachePath}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify({ updatedAt, items } satisfies CatalogCacheFile), 'utf-8');
  await fs.rename(tmpPath, cachePath);

  return {
    loaded: true,
    totalWorks: items.length,
    updatedAt,
  };
}

export async function searchAozoraCatalog(
  cacheDir: string,
  query: AozoraSearchQuery,
): Promise<AozoraSearchResult> {
  const hasCache = await tryLoadCacheFromDisk(cacheDir);
  if (!hasCache) {
    await syncAozoraCatalog(cacheDir, false);
  }
  return searchCatalogItems(memoryCatalog ?? [], query);
}

// ============================================================
// 50音インデックス（作家別 / 作品別）ブラウズ機能
// ============================================================

const DAKUTEN_MAP: Record<string, string> = {
  ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', ゔ: 'う',
  が: 'か', ぎ: 'き', ぐ: 'く', げ: 'け', ご: 'こ',
  ざ: 'さ', じ: 'し', ず: 'す', ぜ: 'せ', ぞ: 'そ',
  だ: 'た', ぢ: 'ち', づ: 'つ', っ: 'つ', で: 'て', ど: 'と',
  ば: 'は', び: 'ひ', ぶ: 'ふ', べ: 'へ', ぼ: 'ほ',
  ぱ: 'は', ぴ: 'ひ', ぷ: 'ふ', ぺ: 'へ', ぽ: 'ほ',
  ゃ: 'や', ゅ: 'ゆ', ょ: 'よ',
  ゎ: 'わ', ゐ: 'い', ゑ: 'え',
};

const VALID_KANA_INITIALS = new Set([
  'あ', 'い', 'う', 'え', 'お',
  'か', 'き', 'く', 'け', 'こ',
  'さ', 'し', 'す', 'せ', 'そ',
  'た', 'ち', 'つ', 'て', 'と',
  'な', 'に', 'ぬ', 'ね', 'の',
  'は', 'ひ', 'ふ', 'へ', 'ほ',
  'ま', 'み', 'む', 'め', 'も',
  'や', 'ゆ', 'よ',
  'ら', 'り', 'る', 'れ', 'ろ',
  'わ', 'を', 'ん',
]);

/**
 * 読み仮名の先頭文字を清音ひらがな1文字（あ〜ん）または「その他」に正規化する
 */
export function getKanaInitial(reading: string): string {
  const norm = normalizeForSearch(reading).replace(/^[\s「『（(【［・―ー]+/, '');
  if (!norm) return 'その他';
  const first = norm[0];
  const mapped = DAKUTEN_MAP[first] ?? first;
  return VALID_KANA_INITIALS.has(mapped) ? mapped : 'その他';
}

export function browseAuthorsItems(
  items: AozoraCatalogItem[],
  query: AozoraBrowseAuthorsQuery,
): AozoraAuthorSummary[] {
  const onlyPublicDomain = query.onlyPublicDomain ?? true;
  const onlyModernKana = query.onlyModernKana ?? false;
  const keywordNorm = query.keyword ? normalizeForSearch(query.keyword) : '';

  const authorMap = new Map<string, AozoraAuthorSummary>();

  for (const item of items) {
    if (onlyPublicDomain && item.copyrighted) continue;
    if (onlyModernKana && !item.orthography.includes('新字新仮名')) continue;

    // 複数著者表記の場合は筆頭著者をキーにする
    const primaryAuthor = item.author.split(' / ')[0].trim();
    const primaryReading = item.authorReading.split(' ')[0].trim();
    const primaryRomaji = item.authorRomaji?.split(' / ')[0].trim() || undefined;
    if (!primaryAuthor) continue;

    const initial = getKanaInitial(primaryReading || primaryAuthor);
    if (query.initial && query.initial !== 'すべて' && initial !== query.initial) {
      continue;
    }

    if (keywordNorm) {
      const target = normalizeForSearch(
        `${primaryAuthor} ${primaryReading} ${primaryRomaji ?? ''}`,
      );
      if (!target.includes(keywordNorm)) continue;
    }

    const existing = authorMap.get(primaryAuthor);
    if (existing) {
      existing.workCount += 1;
      if (!existing.authorRomaji && primaryRomaji) {
        existing.authorRomaji = primaryRomaji;
      }
    } else {
      authorMap.set(primaryAuthor, {
        author: primaryAuthor,
        authorReading: primaryReading,
        authorRomaji: primaryRomaji,
        workCount: 1,
      });
    }
  }

  return Array.from(authorMap.values()).sort((a, b) =>
    (a.authorReading || a.author).localeCompare(b.authorReading || b.author, 'ja'),
  );
}

export function getWorksByAuthorItems(
  items: AozoraCatalogItem[],
  query: AozoraWorksByAuthorQuery,
  levels?: Record<string, WorkLevelInfo>,
): AozoraCatalogItem[] {
  const onlyPublicDomain = query.onlyPublicDomain ?? true;
  const onlyModernKana = query.onlyModernKana ?? false;

  return items
    .filter((item) => {
      if (onlyPublicDomain && item.copyrighted) return false;
      if (onlyModernKana && !item.orthography.includes('新字新仮名')) return false;
      if (query.level != null && levels?.[item.workId]?.headline !== query.level) return false;
      const primaryAuthor = item.author.split(' / ')[0].trim();
      return primaryAuthor === query.author || item.author === query.author;
    })
    .sort((a, b) => (a.titleReading || a.title).localeCompare(b.titleReading || b.title, 'ja'));
}

export function browseWorksItems(
  items: AozoraCatalogItem[],
  query: AozoraBrowseWorksQuery,
  levels?: Record<string, WorkLevelInfo>,
): AozoraBrowseWorksResult {
  const onlyPublicDomain = query.onlyPublicDomain ?? true;
  const onlyModernKana = query.onlyModernKana ?? false;
  const keywordNorm = query.keyword ? normalizeForSearch(query.keyword) : '';
  const offset = Math.max(0, query.offset ?? 0);
  const limit = Math.min(Math.max(query.limit ?? 80, 1), 200);

  const filtered = items
    .filter((item) => {
      if (onlyPublicDomain && item.copyrighted) return false;
      if (onlyModernKana && !item.orthography.includes('新字新仮名')) return false;
      if (query.level != null && levels?.[item.workId]?.headline !== query.level) return false;

      const initial = getKanaInitial(item.titleReading || item.title);
      if (query.initial && query.initial !== 'すべて' && initial !== query.initial) {
        return false;
      }

      if (keywordNorm) {
        const target = normalizeForSearch(
          `${item.title} ${item.titleReading} ${item.titleRomaji ?? ''} ${item.author} ${item.authorReading} ${item.authorRomaji ?? ''}`,
        );
        if (!target.includes(keywordNorm)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.titleReading || a.title).localeCompare(b.titleReading || b.title, 'ja'));

  return {
    items: filtered.slice(offset, offset + limit),
    total: filtered.length,
  };
}

async function ensureCatalogLoaded(cacheDir: string): Promise<AozoraCatalogItem[]> {
  const hasCache = await tryLoadCacheFromDisk(cacheDir);
  if (!hasCache) {
    await syncAozoraCatalog(cacheDir, false);
  }
  return memoryCatalog ?? [];
}

/** カタログ全件を返す（未読み込みならディスクキャッシュ→公式カタログ取得の順で読み込む） */
export async function loadCatalogItems(cacheDir: string): Promise<AozoraCatalogItem[]> {
  return ensureCatalogLoaded(cacheDir);
}

/** 指定した作品IDのカタログ項目を返す（カタログの並び順を維持し、見つからないIDは除く） */
export async function getCatalogItemsByIds(
  cacheDir: string,
  ids: string[],
): Promise<AozoraCatalogItem[]> {
  const items = await loadCatalogItems(cacheDir);
  const wanted = new Set(ids);
  return items.filter((item) => wanted.has(item.workId));
}

/**
 * 作品の sourceUrl からカタログの workId を引く（XHTML / テキストZIP のURL完全一致のみ）。
 * タイトル等からの推測はしない。ローカルにカタログキャッシュが無い場合は
 * ネットワーク取得をせず null を返す。
 */
export async function findCatalogWorkIdByUrl(
  cacheDir: string,
  sourceUrl?: string,
): Promise<string | null> {
  const url = sourceUrl?.trim();
  if (!url) return null;
  const loaded = await tryLoadCacheFromDisk(cacheDir);
  if (!loaded || !memoryCatalog) return null;
  const hit = memoryCatalog.find((item) => item.xhtmlUrl === url || item.textZipUrl === url);
  return hit?.workId ?? null;
}

export async function browseAozoraAuthors(
  cacheDir: string,
  query: AozoraBrowseAuthorsQuery,
): Promise<AozoraAuthorSummary[]> {
  const items = await ensureCatalogLoaded(cacheDir);
  return browseAuthorsItems(items, query);
}

export async function getAozoraWorksByAuthor(
  cacheDir: string,
  query: AozoraWorksByAuthorQuery,
  levels?: Record<string, WorkLevelInfo>,
): Promise<AozoraCatalogItem[]> {
  const items = await ensureCatalogLoaded(cacheDir);
  return getWorksByAuthorItems(items, query, levels);
}

export async function browseAozoraWorks(
  cacheDir: string,
  query: AozoraBrowseWorksQuery,
  levels?: Record<string, WorkLevelInfo>,
): Promise<AozoraBrowseWorksResult> {
  const items = await ensureCatalogLoaded(cacheDir);
  return browseWorksItems(items, query, levels);
}

/**
 * 既存のローカルカタログキャッシュから作品・著者の公式ローマ字（原題・外国人作家スペル含む）を補完検索する（ネットワーク通信なし）
 */
export async function lookupCatalogRomaji(
  cacheDir: string,
  target: { title: string; author: string; sourceUrl?: string },
): Promise<{ titleRomaji?: string; authorRomaji?: string }> {
  const loaded = await tryLoadCacheFromDisk(cacheDir);
  if (!loaded || !memoryCatalog) return {};

  const normTitle = normalizeForSearch(target.title);
  const normAuthor = normalizeForSearch(target.author);
  const url = target.sourceUrl?.trim();

  // 1. URL 一致（最優先・完全一致）
  if (url) {
    const byUrl = memoryCatalog.find(
      (item) => item.xhtmlUrl === url || item.textZipUrl === url || item.cardUrl === url,
    );
    if (byUrl) {
      return { titleRomaji: byUrl.titleRomaji, authorRomaji: byUrl.authorRomaji };
    }
  }

  // 2. タイトル＋著者一致
  const byTitleAuthor = memoryCatalog.find(
    (item) =>
      normalizeForSearch(item.title) === normTitle &&
      (normalizeForSearch(item.author) === normAuthor ||
        normalizeForSearch(item.author.replace(/\s+/g, '')) === normAuthor.replace(/\s+/g, '')),
  );
  if (byTitleAuthor) {
    return { titleRomaji: byTitleAuthor.titleRomaji, authorRomaji: byTitleAuthor.authorRomaji };
  }

  // 3. タイトルのみ一致（著者表記揺れ時）。同名の別作品を取り違えないよう、候補が1作品に絞れるときだけ使う
  const byTitle = memoryCatalog.filter((item) => normalizeForSearch(item.title) === normTitle);
  const distinctAuthors = new Set(byTitle.map((item) => normalizeForSearch(item.author)));
  if (byTitle.length > 0 && distinctAuthors.size === 1) {
    return { titleRomaji: byTitle[0].titleRomaji, authorRomaji: byTitle[0].authorRomaji };
  }

  return {};
}

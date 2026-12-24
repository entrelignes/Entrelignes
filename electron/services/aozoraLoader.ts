import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import * as cheerio from 'cheerio';
import { assertSafeHtmlDepth } from '../../src/shared/htmlDepthGuard';
import { parseAozoraPlainText, parseAozoraXhtml } from '../../src/shared/aozoraParser';
import type { AozoraDocument } from '../../src/shared/types';
import { parseEpubBuffer, parseEpubBufferDetailed } from './epubLoader';
import { aozoraUrlToRelativePath } from './bulkDownloadService';
import { gutenbergEpubUrl, loadGutenbergEpub } from './gutenbergService';
import { decodeJapaneseBuffer } from './textDecoding';
import {
  loadWebPage,
  safeFetchResource,
  type WebPageLoadOptions,
} from './webPageLoader';
import { writeConfiguredBookImages } from './bookImageStore';

// ============================================================
// 一括ダウンロードのキャッシュ（bulkDownloadService が userData/aozora-cache に保存）
// ============================================================

let bulkCacheDir: string | null = null;

/** 一括ダウンロードのキャッシュフォルダを設定する（main が起動時に呼ぶ） */
export function setBulkCacheDir(dir: string | null): void {
  bulkCacheDir = dir;
}

/**
 * www.aozora.gr.jp のファイルが一括ダウンロードのキャッシュにあれば、その内容を返す。
 * キャッシュが無い・対象外URLの場合は null（従来通りネットワークから取得する）。
 * 単品で開いた作品をキャッシュへ書き込むことはしない（読み取り専用）。
 */
async function readBulkCachedFile(url: string): Promise<Buffer | null> {
  if (!bulkCacheDir) return null;
  const rel = aozoraUrlToRelativePath(url);
  if (!rel) return null;
  try {
    return await fs.readFile(path.join(bulkCacheDir, ...rel.split('/')));
  } catch {
    return null;
  }
}


const FETCH_TIMEOUT_MS = 60_000;
// 青空文庫の HTML / ZIP には十分すぎる上限。誤ったURLで巨大な応答を丸ごと
// メモリに載せて落ちるのを防ぐ
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;

function isAozoraHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'aozora.gr.jp' || h.endsWith('.aozora.gr.jp');
}

function assertAozoraUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`有効な aozora.gr.jp のURLではありません: ${rawUrl}`);
  }
  if (!isAozoraHostname(parsed.hostname)) {
    throw new Error(`aozora.gr.jp 以外のホストには接続できません: ${rawUrl}`);
  }
}

async function fetchBuffer(
  url: string,
  opts?: WebPageLoadOptions & { requireAozoraHost?: boolean },
): Promise<Buffer> {
  if (opts?.requireAozoraHost) {
    assertAozoraUrl(url);
  }
  // 一括ダウンロード済みのファイルはネットワークの代わりにキャッシュから読む
  const cached = await readBulkCachedFile(url);
  // 0バイトのキャッシュは未取得として扱い、ネットワーク取得へ進む
  if (cached && cached.length > 0) return cached;
  const result = await safeFetchResource(
    url,
    { timeoutMs: FETCH_TIMEOUT_MS, ...opts },
    MAX_DOWNLOAD_BYTES,
  );
  if (opts?.requireAozoraHost) {
    assertAozoraUrl(result.finalUrl);
  }
  if (!result.ok) {
    throw new Error(`取得に失敗しました (HTTP ${result.status}): ${url}`);
  }
  return result.buffer;
}

/**
 * 青空文庫のURL（図書カードURL / XHTML URL / ZIP URL）から作品を読み込む
 */
export async function loadAozoraFromUrl(
  inputUrl: string,
  opts?: WebPageLoadOptions,
): Promise<AozoraDocument> {
  const g = gutenbergEpubUrl(inputUrl);
  if (g) return loadGutenbergEpub(g);

  const trimmedUrl = inputUrl.trim();
  if (!/^https?:\/\//i.test(trimmedUrl)) {
    throw new Error('有効な http:// または https:// のURLを入力してください。');
  }

  // ZIP直リンクの場合（クエリ文字列が付いていても判定できるようパス部分で見る）
  let urlPathname = trimmedUrl;
  let urlHostname = '';
  try {
    const parsed = new URL(trimmedUrl);
    urlPathname = parsed.pathname;
    urlHostname = parsed.hostname.toLowerCase();
  } catch {
    // URLとして解釈できない場合は元の文字列で判定する
  }
  const isAozoraHost = isAozoraHostname(urlHostname);
  if (urlPathname.toLowerCase().endsWith('.zip')) {
    const zipBuf = await fetchBuffer(trimmedUrl, {
      ...opts,
      requireAozoraHost: isAozoraHost,
    });
    return parseAozoraZipBuffer(zipBuf, trimmedUrl);
  }

  if (!isAozoraHost) {
    return loadWebPage(trimmedUrl, opts);
  }

  const rawBuf = await fetchBuffer(trimmedUrl, { ...opts, requireAozoraHost: true });
  const html = decodeJapaneseBuffer(rawBuf, true);

  // 図書カードページ（cardXXXX.html）だった場合は、本文XHTMLリンクを自動解決
  assertSafeHtmlDepth(html);
  const $ = cheerio.load(html);
  const hasMainText = $('div.main_text').length > 0;

  if (!hasMainText) {
    let xhtmlHref: string | undefined;
    let zipHref: string | undefined;

    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') ?? '';
      if (!xhtmlHref && /files\/[^"']+\.html?$/i.test(href)) {
        xhtmlHref = href;
      }
      if (!zipHref && /files\/[^"']+\.zip$/i.test(href)) {
        zipHref = href;
      }
    });

    if (xhtmlHref) {
      const resolvedUrl = new URL(xhtmlHref, trimmedUrl).toString();
      assertAozoraUrl(resolvedUrl);
      const xhtmlBuf = await fetchBuffer(resolvedUrl, { ...opts, requireAozoraHost: true });
      const xhtmlText = decodeJapaneseBuffer(xhtmlBuf, true);
      return parseAozoraXhtml(xhtmlText, {
        sourceUrl: resolvedUrl,
        sourceType: 'aozora-url',
      });
    }

    if (zipHref) {
      const resolvedUrl = new URL(zipHref, trimmedUrl).toString();
      assertAozoraUrl(resolvedUrl);
      const zipBuf = await fetchBuffer(resolvedUrl, { ...opts, requireAozoraHost: true });
      return parseAozoraZipBuffer(zipBuf, resolvedUrl);
    }
  }

  // 通常のXHTML本文としてパース
  return parseAozoraXhtml(html, {
    sourceUrl: trimmedUrl,
    sourceType: 'aozora-url',
  });
}

// 解凍後サイズの上限（高圧縮率の細工ZIPでメモリを使い切らないため）
const MAX_ZIP_ENTRY_BYTES = 100 * 1024 * 1024;

function parseAozoraZipBuffer(zipBuf: Buffer, sourceUrl: string): AozoraDocument {
  const zip = new AdmZip(zipBuf);
  const txtEntry = zip
    .getEntries()
    .find((entry) => !entry.isDirectory && entry.entryName.toLowerCase().endsWith('.txt'));

  if (!txtEntry) {
    throw new Error('ZIPファイル内にテキストファイル（.txt）が見つかりませんでした。');
  }
  if (txtEntry.header.size > MAX_ZIP_ENTRY_BYTES) {
    throw new Error('ZIP内のテキストファイルが大きすぎます。');
  }

  // 青空文庫の公式 ZIP は Shift_JIS だが、自作の ZIP は UTF-8 のこともあるため自動で見分ける
  const text = decodeJapaneseBuffer(txtEntry.getData(), false);
  return parseAozoraPlainText(text, {
    sourceUrl,
    sourceType: 'aozora-url',
  });
}

export const MAX_LOCAL_BOOK_BYTES = 200 * 1024 * 1024;

/**
 * ローカルの .txt または .html / .zip ファイルを読み込む
 */
export async function loadLocalAozoraFile(
  filePath: string,
  opts?: { maxBytes?: number },
): Promise<AozoraDocument> {
  const maxBytes = opts?.maxBytes ?? MAX_LOCAL_BOOK_BYTES;
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) {
    throw new Error('読み込めるファイルではありません。');
  }
  if (stat.size > maxBytes) {
    throw new Error('ファイルサイズが大きすぎます（上限を超えています）。');
  }
  const ext = path.extname(filePath).toLowerCase();
  const buf = await fs.readFile(filePath);
  const baseName = path.basename(filePath, ext);

  if (ext === '.zip') {
    return parseAozoraZipBuffer(buf, filePath);
  }

  if (ext === '.epub') {
    const { document, imageFiles } = parseEpubBufferDetailed(buf, filePath, {
      sourceType: 'local-file',
    });
    await writeConfiguredBookImages(document.id, imageFiles);
    return document;
  }

  if (ext === '.html' || ext === '.htm' || ext === '.xhtml') {
    const html = decodeJapaneseBuffer(buf, true);
    return parseAozoraXhtml(html, {
      sourceUrl: filePath,
      sourceType: 'local-file',
    });
  }

  const text = decodeJapaneseBuffer(buf, false);
  // 作品名は本文の冒頭（青空文庫の書式）を優先し、なければファイル名を使う
  return parseAozoraPlainText(text, {
    fallbackTitle: baseName,
    sourceUrl: filePath,
    sourceType: 'local-file',
  });
}

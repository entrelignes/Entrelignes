import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AozoraCatalogItem,
  BulkCacheClearResult,
  BulkCacheInfo,
  BulkDownloadProgress,
  BulkDownloadSummary,
} from '../../src/shared/types';

/**
 * 青空文庫の全作品を端末にまとめてダウンロードする「一括ダウンロード」の実体。
 *
 * 設計方針:
 * - 取得は2段階（ハイブリッド）。まず青空文庫公式 GitHub ミラーの複製（フォーク）から
 *   取得し（フェーズ1: mirror）、そこで取得できなかった作品だけ、本家サーバー
 *   （www.aozora.gr.jp）から1秒間隔で補完する（フェーズ2: fallback）。
 *   本家へは補完分だけ、間隔を空けて逐次アクセスする。
 * - ダウンロードしたファイルは userData/aozora-cache/ 以下に、本家URLのパス
 *   （cards/000081/files/...）をそのまま保って保存する「カタログの実体キャッシュ」。
 *   ライブラリ（本棚）には入れない。aozoraLoader が作品を開くときにキャッシュを
 *   先に見るので、キャッシュ済みの作品はオフラインでも開ける。
 * - 逐次ダウンロードのみ（並列取得はしない）。取得済みファイルはスキップするので、
 *   途中で中止しても再実行すれば続きから進む（レジューム）。
 */

export const AOZORA_SITE_BASE_URL = 'https://www.aozora.gr.jp/';

/**
 * 青空文庫公式 GitHub ミラー（aozorabunko/aozorabunko）の複製（コミュニティ・フォーク）
 * の raw ベースURL。公式ミラー本体は現在非公開（404）のため、公開が確認できている
 * フォークを利用する。向き先を変える場合はこの定数だけを変更する。
 */
export const AOZORA_MIRROR_BASE_URL =
  'https://raw.githubusercontent.com/wjianbo/aozorabunko/master/';

const FETCH_TIMEOUT_MS = 60_000;
// 青空文庫の1ファイルに対して十分すぎる上限（ローダーの fetchBuffer と同じ値）
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
// フェーズ1（ミラー）でのファイル間の待ち時間
const DOWNLOAD_DELAY_MS = 150;
// フェーズ2（本家フォールバック）でのファイル間の待ち時間。本家サーバーへの
// 負荷を避けるため、ミラーより長い間隔を空ける（短縮しないこと）
const FALLBACK_DELAY_MS = 1000;
// 進捗通知の最小間隔（約4回/秒）
const PROGRESS_INTERVAL_MS = 250;

// ローダー（aozoraLoader.fetchBuffer）が単体取得で送るのと同じ User-Agent。
// フェーズ2の本家リクエストでもこれを使う
const USER_AGENT = 'Entrelignes/1.0 (+https://github.com/benoitcollins/Entrelignes)';

export interface BulkDownloadTarget {
  workId: string;
  title: string;
  /** 本家 www.aozora.gr.jp 上のファイルURL（カタログのURLそのまま） */
  sourceUrl: string;
  /** GitHub ミラー上の取得URL */
  mirrorUrl: string;
  /** キャッシュ内での相対パス（例: cards/000081/files/1234_5678.html） */
  relativePath: string;
}

/**
 * www.aozora.gr.jp のURLから、サイトルート相対パス（cards/...）を取り出す。
 * 本家以外のホストや、パスに .. を含むURLは null。
 */
export function aozoraUrlToRelativePath(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.hostname !== 'www.aozora.gr.jp') return null;
  const rel = parsed.pathname.replace(/^\/+/, '');
  if (!rel) return null;
  // パス traversal 防止: 生のセグメントだけでなく、%2e%2e のようなエンコード済みの
  // 「..」や区切り文字を含むセグメントも弾く
  for (const seg of rel.split('/')) {
    if (seg === '..' || seg === '.') return null;
    try {
      const decoded = decodeURIComponent(seg);
      if (decoded === '..' || decoded === '.' || decoded.includes('/') || decoded.includes('\\')) {
        return null;
      }
    } catch {
      return null;
    }
  }
  return rel;
}

/** 本家URLを GitHub ミラーの raw URL に変換する。変換できない場合は null。 */
export function toMirrorUrl(url: string): string | null {
  const rel = aozoraUrlToRelativePath(url);
  return rel ? `${AOZORA_MIRROR_BASE_URL}${rel}` : null;
}

/**
 * 1作品について一括ダウンロードで取得するファイルのURLを選ぶ。
 * カタログ画面の「読み込む」と同じ優先順位（XHTML → テキストZIP）。
 * 図書カードURLだけの作品は、カード自体を落としても本文が開けないため対象外。
 */
export function pickBulkDownloadUrl(item: AozoraCatalogItem): string | null {
  return item.xhtmlUrl || item.textZipUrl || null;
}

/** カタログ全件から一括ダウンロードの対象一覧を作る（ミラーで取得できるものだけ） */
export function buildBulkDownloadTargets(items: AozoraCatalogItem[]): BulkDownloadTarget[] {
  const targets: BulkDownloadTarget[] = [];
  const seenPaths = new Set<string>();
  for (const item of items) {
    const sourceUrl = pickBulkDownloadUrl(item);
    if (!sourceUrl) continue;
    const relativePath = aozoraUrlToRelativePath(sourceUrl);
    const mirrorUrl = toMirrorUrl(sourceUrl);
    if (!relativePath || !mirrorUrl) continue;
    if (seenPaths.has(relativePath)) continue;
    seenPaths.add(relativePath);
    targets.push({ workId: item.workId, title: item.title, sourceUrl, mirrorUrl, relativePath });
  }
  return targets;
}

/** 相対パス（/ 区切り）からキャッシュ内の実ファイルパスを組み立てる */
export function resolveCacheFilePath(cacheDir: string, relativePath: string): string {
  return path.join(cacheDir, ...relativePath.split('/'));
}

// ============================================================
// ファイル取得（本番用）
// ============================================================

/**
 * URL の内容を destPath へストリーミングで書き出す。
 * ローダーの fetchBuffer と同じ流儀（User-Agent / 60秒タイムアウト / 200MB上限）。
 */
async function fetchFileToDisk(url: string, destPath: string, signal: AbortSignal): Promise<void> {
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (signal.aborted) {
    controller.abort();
  } else {
    signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`取得に失敗しました (HTTP ${res.status}): ${url}`);
    }
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
      throw new Error(`ファイルが大きすぎます: ${url}`);
    }
    if (!res.body) {
      await fs.writeFile(destPath, Buffer.from(await res.arrayBuffer()));
      return;
    }
    const reader = res.body.getReader();
    const handle = await fs.open(destPath, 'w');
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_DOWNLOAD_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`ファイルが大きすぎます: ${url}`);
        }
        await handle.write(value);
      }
    } finally {
      await handle.close();
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onOuterAbort);
  }
}

// ============================================================
// 一括ダウンロードの実行管理
// ============================================================

export interface BulkDownloadOptions {
  /** フェーズ1（ミラー）のファイル間の待ち時間（ミリ秒）。省略時は DOWNLOAD_DELAY_MS */
  delayMs?: number;
  /** フェーズ2（本家フォールバック）のファイル間の待ち時間（ミリ秒）。省略時は FALLBACK_DELAY_MS */
  fallbackDelayMs?: number;
  /** ファイル取得の実装差し替え（テスト用）。省略時はネットワーク取得 */
  fetchFile?: (url: string, destPath: string, signal: AbortSignal) => Promise<void>;
  onProgress?: (progress: BulkDownloadProgress) => void;
}

interface ActiveDownloadState {
  controller: AbortController;
  cancelRequested: boolean;
}

let activeDownload: ActiveDownloadState | null = null;

export function isBulkDownloadRunning(): boolean {
  return activeDownload !== null;
}

/** 実行中の一括ダウンロードを中止する（実行していなければ何もしない） */
export function cancelBulkDownload(): void {
  if (!activeDownload) return;
  activeDownload.cancelRequested = true;
  activeDownload.controller.abort();
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 全作品を逐次ダウンロードする（フェーズ1: ミラー → フェーズ2: 本家補完）。
 * 取得済みはスキップし、両フェーズで取れなかった作品だけを失敗として数える。
 * 中止要求があれば次のファイルに進まずに終える（フェーズ1で中止された場合は
 * フェーズ2を開始しない）。
 */
export async function startBulkDownload(
  items: AozoraCatalogItem[],
  cacheDir: string,
  options: BulkDownloadOptions = {},
): Promise<BulkDownloadSummary> {
  if (activeDownload) {
    throw new Error('一括ダウンロードは既に実行中です。');
  }
  const targets = buildBulkDownloadTargets(items);
  const fetchFile = options.fetchFile ?? fetchFileToDisk;
  const delayMs = options.delayMs ?? DOWNLOAD_DELAY_MS;
  const fallbackDelayMs = options.fallbackDelayMs ?? FALLBACK_DELAY_MS;
  const onProgress = options.onProgress;

  const state: ActiveDownloadState = { controller: new AbortController(), cancelRequested: false };
  activeDownload = state;

  let downloaded = 0;
  let fallbackDownloaded = 0;
  let skipped = 0;
  let failed = 0;
  let lastEmitAt = 0;
  // 現在の取得フェーズ（進捗の phase に載せる。終端状態では終了時点のフェーズが残る）
  let currentPhase: BulkDownloadProgress['phase'] = 'mirror';

  const emit = (status: BulkDownloadProgress['status'], currentTitle?: string, force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < PROGRESS_INTERVAL_MS) return;
    lastEmitAt = now;
    onProgress({
      phase: currentPhase,
      status,
      // done は全フェーズ通算の処理済み件数。フェーズ1でミラー取得に失敗した作品は
      // フェーズ2で決着するまで done に数えない
      done: downloaded + fallbackDownloaded + skipped + failed,
      downloaded,
      fallbackDownloaded,
      skipped,
      failed,
      total: targets.length,
      currentTitle,
    });
  };

  /** 対象が既にキャッシュ済み（0バイトでない実ファイルがある）かどうか */
  const isCached = async (destPath: string): Promise<boolean> => {
    try {
      const stat = await fs.stat(destPath);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  };

  /**
   * 1ファイルを一時ファイル経由で取得し、成功したら正規の場所へ入れ替える。
   * （途中で止まっても中途半端なファイルを「取得済み」と誤認しないため）
   */
  const fetchOne = async (
    url: string,
    destPath: string,
  ): Promise<'downloaded' | 'failed' | 'cancelled'> => {
    const tmpPath = `${destPath}.tmp-${process.pid}`;
    try {
      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fetchFile(url, tmpPath, state.controller.signal);
      if (state.cancelRequested) {
        await fs.rm(tmpPath, { force: true }).catch(() => undefined);
        return 'cancelled';
      }
      // 200 でも中身が空の応答（ミラー側の空ファイルなど）は取得失敗として扱う。
      // isCached が「0バイトは未取得」と定義していることと揃え、空ファイルを
      // 正規の場所へ置いて「取得済み」と誤認しないようにするため
      const tmpStat = await fs.stat(tmpPath).catch(() => null);
      if (!tmpStat || !tmpStat.isFile() || tmpStat.size === 0) {
        await fs.rm(tmpPath, { force: true }).catch(() => undefined);
        return 'failed';
      }
      await fs.rename(tmpPath, destPath);
      return 'downloaded';
    } catch {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      return state.cancelRequested ? 'cancelled' : 'failed';
    }
  };

  try {
    // ---- フェーズ1: ミラーから逐次取得 ----
    emit('downloading', undefined, true);
    const failedTargets: BulkDownloadTarget[] = [];
    for (const target of targets) {
      if (state.cancelRequested) break;
      const destPath = resolveCacheFilePath(cacheDir, target.relativePath);

      // 取得済みならスキップ＝レジューム
      if (await isCached(destPath)) {
        skipped += 1;
        emit('downloading', target.title);
        continue;
      }

      const result = await fetchOne(target.mirrorUrl, destPath);
      if (result === 'cancelled') break;
      if (result === 'downloaded') {
        downloaded += 1;
      } else {
        // ミラーで取れなかった作品はフェーズ2（本家）で補完する。
        // failed への計上はフェーズ2でも取れなかった場合に限る
        failedTargets.push(target);
      }
      emit('downloading', target.title);
      if (delayMs > 0 && !state.cancelRequested) {
        await sleep(delayMs);
      }
    }

    // ---- フェーズ2: ミラーで失敗した作品だけ本家から補完 ----
    // フェーズ1が中止された場合は開始しない
    if (!state.cancelRequested && failedTargets.length > 0) {
      currentPhase = 'fallback';
      emit('downloading', undefined, true);
      for (const target of failedTargets) {
        if (state.cancelRequested) break;
        const destPath = resolveCacheFilePath(cacheDir, target.relativePath);

        // フェーズ1の後にキャッシュができていればスキップ
        if (await isCached(destPath)) {
          skipped += 1;
          emit('downloading', target.title);
          continue;
        }

        // 本家URL（カタログのURLそのまま）から取得し、同じキャッシュパスへ保存する
        const result = await fetchOne(target.sourceUrl, destPath);
        if (result === 'cancelled') break;
        if (result === 'downloaded') {
          fallbackDownloaded += 1;
        } else {
          failed += 1;
        }
        emit('downloading', target.title);
        if (fallbackDelayMs > 0 && !state.cancelRequested) {
          await sleep(fallbackDelayMs);
        }
      }
    }

    const cancelled = state.cancelRequested;
    emit(cancelled ? 'cancelled' : 'done', undefined, true);
    return { total: targets.length, downloaded, fallbackDownloaded, skipped, failed, cancelled };
  } finally {
    if (activeDownload === state) {
      activeDownload = null;
    }
  }
}

// ============================================================
// キャッシュ情報・全削除
// ============================================================

interface CacheFileEntry {
  relativePath: string;
  size: number;
}

async function walkCacheFiles(cacheDir: string): Promise<CacheFileEntry[]> {
  const entries: CacheFileEntry[] = [];
  const stack: string[] = [cacheDir];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    const dirEntries = await fs.readdir(current, { withFileTypes: true }).catch(() => null);
    if (!dirEntries) continue;
    for (const entry of dirEntries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      // ダウンロード途中の一時ファイルは数えない
      if (entry.name.includes('.tmp-')) continue;
      try {
        const stat = await fs.stat(fullPath);
        entries.push({
          relativePath: path.relative(cacheDir, fullPath).split(path.sep).join('/'),
          size: stat.size,
        });
      } catch {
        // 読み取れないファイルは数えない
      }
    }
  }
  return entries;
}

/** キャッシュ済み作品IDの一覧・合計サイズ・実行中フラグを返す */
export async function getBulkCacheInfo(
  cacheDir: string,
  items: AozoraCatalogItem[],
): Promise<BulkCacheInfo> {
  const files = await walkCacheFiles(cacheDir);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  // 0バイトのファイルは未取得として扱う（ダウンロード側の isCached の定義と揃える）
  const presentPaths = new Set(
    files.filter((f) => f.size > 0).map((f) => f.relativePath),
  );

  const cachedWorkIds: string[] = [];
  for (const item of items) {
    const sourceUrl = pickBulkDownloadUrl(item);
    if (!sourceUrl) continue;
    const rel = aozoraUrlToRelativePath(sourceUrl);
    if (rel && presentPaths.has(rel)) {
      cachedWorkIds.push(item.workId);
    }
  }

  return { cachedWorkIds, totalBytes, downloading: isBulkDownloadRunning() };
}

/** キャッシュフォルダごと削除する（ライブラリの本は対象外） */
export async function clearBulkCache(cacheDir: string): Promise<BulkCacheClearResult> {
  if (isBulkDownloadRunning()) {
    throw new Error('一括ダウンロードの実行中はキャッシュを削除できません。');
  }
  const files = await walkCacheFiles(cacheDir);
  const freedBytes = files.reduce((sum, f) => sum + f.size, 0);
  await fs.rm(cacheDir, { recursive: true, force: true });
  return { removedFiles: files.length, freedBytes };
}

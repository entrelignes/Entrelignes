import fs from 'node:fs';
import path from 'node:path';
import type { MorphemeEngineSetting, MorphemeToken } from '../../src/shared/types';

/**
 * 形態素解析キャッシュ（userData/morpheme-cache.json）の永続化。
 *
 * - 形式は { version, engineSetting, savedAt, entries: [本文, トークン[]][] }。
 *   entries は古い順（Map の挿入順 = LRU 順）で並べる。
 * - エンジン設定が保存時と違う場合は読み捨てる（別エンジンの解析結果を混ぜない）。
 * - 件数・容量に上限を設け、超えた分は古いものから間引く。
 * - 書き込みは一時ファイルへ書いて rename（途中で落ちても本体が壊れない）。
 * - ファイルが無い・壊れている場合は空から始める（解析は再計算で復旧できる）。
 */

export const MORPHEME_CACHE_FILE_NAME = 'morpheme-cache.json';
export const MAX_MORPHEME_CACHE_ENTRIES = 10000;
/** 保存ファイルのおおよその上限（JSON 文字列長ベース）。超えたら古い順に間引く */
export const MAX_MORPHEME_CACHE_BYTES = 32 * 1024 * 1024;
/** 解析が止まってから保存するまでの待ち（デバウンス） */
export const MORPHEME_CACHE_SAVE_DEBOUNCE_MS = 2000;
/**
 * 未保存の変更が出てから保存までの最大待ち。
 * デバウンスだけだと解析が続く間ずっと保存されず、強制終了で全部失われるため、
 * 最初の未保存変更からこの時間が過ぎたら解析中でも強制保存する。
 */
export const MORPHEME_CACHE_SAVE_MAX_WAIT_MS = 30000;

/**
 * 次の保存までの待ち時間を決める純関数。
 * 通常はデバウンス分だけ待つが、最初の未保存変更から最大待ちを超えないようにする。
 */
export function computeMorphemeCacheSaveDelayMs(
  firstDirtyAtMs: number,
  nowMs: number,
  debounceMs: number = MORPHEME_CACHE_SAVE_DEBOUNCE_MS,
  maxWaitMs: number = MORPHEME_CACHE_SAVE_MAX_WAIT_MS,
): number {
  const untilMaxWait = firstDirtyAtMs + maxWaitMs - nowMs;
  return Math.max(0, Math.min(debounceMs, untilMaxWait));
}

const CACHE_VERSION = 1;

export interface MorphemeCacheFile {
  version: number;
  engineSetting: MorphemeEngineSetting;
  savedAt: string;
  entries: Array<[string, MorphemeToken[]]>;
}

function isValidToken(v: unknown): v is MorphemeToken {
  if (!v || typeof v !== 'object') return false;
  const t = v as MorphemeToken;
  return (
    typeof t.surface === 'string' &&
    typeof t.hiragana === 'string' &&
    typeof t.romaji === 'string' &&
    typeof t.pos === 'string' &&
    typeof t.hasKanji === 'boolean' &&
    typeof t.isSymbol === 'boolean' &&
    (t.baseForm === undefined || typeof t.baseForm === 'string') &&
    (t.baseReading === undefined || typeof t.baseReading === 'string')
  );
}

/** 保存ファイルの中身を検証し、壊れたエントリを読み飛ばして Map 化する */
export function sanitizeMorphemeCacheFile(
  raw: unknown,
  engineSetting: MorphemeEngineSetting,
): Map<string, MorphemeToken[]> {
  const out = new Map<string, MorphemeToken[]>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const file = raw as Partial<MorphemeCacheFile>;
  if (file.version !== CACHE_VERSION) return out;
  if (file.engineSetting !== engineSetting) return out;
  if (!Array.isArray(file.entries)) return out;
  for (const entry of file.entries) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [text, tokens] = entry as [unknown, unknown];
    if (typeof text !== 'string' || !text) continue;
    if (!Array.isArray(tokens) || tokens.length === 0) continue;
    if (!tokens.every(isValidToken)) continue;
    // 同じ本文が複数あれば後のもの（新しい方）を残し、順序も新しい位置へ寄せる
    out.delete(text);
    out.set(text, tokens);
  }
  return pruneMorphemeCacheEntries(out);
}

/**
 * 件数・容量の上限を超えた分を古い順に間引く。
 * Map の並びが古い→新しい順である前提（ヒット時に末尾へ移す LRU 運用）。
 */
export function pruneMorphemeCacheEntries(
  cache: Map<string, MorphemeToken[]>,
  maxEntries: number = MAX_MORPHEME_CACHE_ENTRIES,
  maxBytes: number = MAX_MORPHEME_CACHE_BYTES,
): Map<string, MorphemeToken[]> {
  const entries = Array.from(cache.entries());
  let start = Math.max(0, entries.length - maxEntries);
  // 容量はエントリごとの JSON 長の合計で近似する（全体を何度も文字列化しない）
  let totalBytes = 0;
  const sizes = entries.map((entry) => JSON.stringify(entry).length + 1);
  for (let i = start; i < entries.length; i++) totalBytes += sizes[i];
  while (start < entries.length && totalBytes > maxBytes) {
    totalBytes -= sizes[start];
    start += 1;
  }
  if (start === 0) return cache;
  return new Map(entries.slice(start));
}

export function serializeMorphemeCache(
  cache: Map<string, MorphemeToken[]>,
  engineSetting: MorphemeEngineSetting,
): string {
  const pruned = pruneMorphemeCacheEntries(cache);
  const file: MorphemeCacheFile = {
    version: CACHE_VERSION,
    engineSetting,
    savedAt: new Date().toISOString(),
    entries: Array.from(pruned.entries()),
  };
  return JSON.stringify(file);
}

export function getMorphemeCacheFilePath(userDataDir: string): string {
  return path.join(userDataDir, MORPHEME_CACHE_FILE_NAME);
}

/** 起動時に保存済みキャッシュを読み込む（無い・壊れている・エンジン不一致なら空） */
export function loadMorphemeCacheSync(
  userDataDir: string,
  engineSetting: MorphemeEngineSetting,
): Map<string, MorphemeToken[]> {
  try {
    const raw = fs.readFileSync(getMorphemeCacheFilePath(userDataDir), 'utf-8');
    return sanitizeMorphemeCacheFile(JSON.parse(raw), engineSetting);
  } catch {
    return new Map();
  }
}

/**
 * キャッシュを同期で書き出す（終了時にも確実に残すため）。
 * 空の場合は保存ファイル自体を消す（エンジン切替で古い結果を残さない）。
 */
export function saveMorphemeCacheSync(
  userDataDir: string,
  cache: Map<string, MorphemeToken[]>,
  engineSetting: MorphemeEngineSetting,
): void {
  const filePath = getMorphemeCacheFilePath(userDataDir);
  if (cache.size === 0) {
    // 削除に失敗したら呼び出し側へ投げて記録させる（黙って古い保存分を残さない）
    fs.rmSync(filePath, { force: true });
    return;
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, serializeMorphemeCache(cache, engineSetting), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

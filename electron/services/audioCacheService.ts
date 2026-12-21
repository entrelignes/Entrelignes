import fs from 'node:fs/promises';
import path from 'node:path';
import type { AudioCacheClearResult, AudioCacheStats } from '../../src/shared/types';

/** 音声キャッシュは行ごとの WAV ファイル。保存途中で止まったときの一時ファイル（.tmp）も対象にする */
const CACHE_FILE_PATTERN = /\.(wav|tmp)$/i;

/** キャッシュの自動間引き上限。これを超えた分は古いものから消す */
export const MAX_AUDIO_CACHE_BYTES = 2 * 1024 * 1024 * 1024;

/**
 * キャッシュの合計が上限を超えていたら、更新時刻の古いファイルから削除する。
 * 書き出し中の一時ファイルを消さないよう、直近1分以内に触られたものは対象外。
 */
export async function pruneAudioCache(
  dir: string,
  maxBytes: number = MAX_AUDIO_CACHE_BYTES,
): Promise<void> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  const files: Array<{ filePath: string; size: number; mtimeMs: number }> = [];
  let totalBytes = 0;
  for (const name of names) {
    if (!CACHE_FILE_PATTERN.test(name)) continue;
    const filePath = path.join(dir, name);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      files.push({ filePath, size: stat.size, mtimeMs: stat.mtimeMs });
      totalBytes += stat.size;
    } catch {
      // 読み取れないファイルは数えない
    }
  }
  if (totalBytes <= maxBytes) return;
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  const now = Date.now();
  for (const file of files) {
    if (totalBytes <= maxBytes) break;
    if (now - file.mtimeMs < 60_000) continue;
    try {
      await fs.unlink(file.filePath);
      totalBytes -= file.size;
    } catch {
      // 削除できなかったファイルは次の機会に任せる
    }
  }
}

/**
 * 音声キャッシュの件数と合計サイズを返す。フォルダがなければ 0 を返す。
 */
export async function getAudioCacheStats(dir: string): Promise<AudioCacheStats> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return { fileCount: 0, totalBytes: 0 };
  }

  let fileCount = 0;
  let totalBytes = 0;
  for (const name of names) {
    if (!CACHE_FILE_PATTERN.test(name)) continue;
    try {
      const stat = await fs.stat(path.join(dir, name));
      if (stat.isFile()) {
        fileCount += 1;
        totalBytes += stat.size;
      }
    } catch {
      // 読み取れないファイルは数えない
    }
  }
  return { fileCount, totalBytes };
}

/**
 * Delete specific cached speech files (`<key>.wav`). Missing files are ignored.
 * Keys containing path separators or traversal are skipped for safety.
 */
export async function deleteSpeechCacheKeys(dir: string, keys: string[]): Promise<number> {
  let removedFiles = 0;
  for (const key of keys) {
    if (typeof key !== 'string' || !key) continue;
    if (key.includes('/') || key.includes('\\') || key.includes('..')) continue;
    try {
      await fs.unlink(path.join(dir, `${key}.wav`));
      removedFiles += 1;
    } catch {
      // Missing files (or an unavailable cache folder) are ignored.
    }
  }
  return removedFiles;
}

/**
 * 音声キャッシュ（WAV）だけを削除する。他のファイルには触れない。
 * 書き出しの途中で削除されても、書き出し側は音声を作り直すので壊れない。
 */
export async function clearAudioCache(dir: string): Promise<AudioCacheClearResult> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return { removedFiles: 0, freedBytes: 0 };
  }

  let removedFiles = 0;
  let freedBytes = 0;
  for (const name of names) {
    if (!CACHE_FILE_PATTERN.test(name)) continue;
    const filePath = path.join(dir, name);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      await fs.unlink(filePath);
      removedFiles += 1;
      freedBytes += stat.size;
    } catch {
      // 削除できなかったファイルは次の機会に任せる
    }
  }
  return { removedFiles, freedBytes };
}

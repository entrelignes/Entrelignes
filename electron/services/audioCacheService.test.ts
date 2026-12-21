import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearAudioCache,
  deleteSpeechCacheKeys,
  getAudioCacheStats,
} from './audioCacheService';

describe('audioCacheService', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'audio-cache-test-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('フォルダがなければ 0 件・0 バイトを返す', async () => {
    const missing = path.join(dir, 'missing');
    expect(await getAudioCacheStats(missing)).toEqual({ fileCount: 0, totalBytes: 0 });
    expect(await clearAudioCache(missing)).toEqual({ removedFiles: 0, freedBytes: 0 });
  });

  it('WAV の件数と合計サイズを数え、他のファイルは数えない', async () => {
    await fs.writeFile(path.join(dir, 'a.wav'), Buffer.alloc(100));
    await fs.writeFile(path.join(dir, 'b.wav'), Buffer.alloc(50));
    await fs.writeFile(path.join(dir, 'note.txt'), Buffer.alloc(999));

    expect(await getAudioCacheStats(dir)).toEqual({ fileCount: 2, totalBytes: 150 });
  });

  it('クリアすると WAV だけを削除し、他のファイルは残す', async () => {
    await fs.writeFile(path.join(dir, 'a.wav'), Buffer.alloc(100));
    await fs.writeFile(path.join(dir, 'b.wav'), Buffer.alloc(50));
    await fs.writeFile(path.join(dir, 'keep.txt'), 'keep');

    const result = await clearAudioCache(dir);
    expect(result).toEqual({ removedFiles: 2, freedBytes: 150 });
    expect(await getAudioCacheStats(dir)).toEqual({ fileCount: 0, totalBytes: 0 });
    expect(await fs.readFile(path.join(dir, 'keep.txt'), 'utf-8')).toBe('keep');
  });

  it('deletes only the requested speech cache keys and ignores missing ones', async () => {
    await fs.writeFile(path.join(dir, 'aaa.wav'), Buffer.alloc(10));
    await fs.writeFile(path.join(dir, 'bbb.wav'), Buffer.alloc(20));
    await fs.writeFile(path.join(dir, 'keep.txt'), 'keep');

    const removed = await deleteSpeechCacheKeys(dir, ['aaa', 'missing', '../escape']);
    expect(removed).toBe(1);
    await expect(fs.stat(path.join(dir, 'aaa.wav'))).rejects.toThrow();
    expect((await fs.stat(path.join(dir, 'bbb.wav'))).size).toBe(20);
    expect(await fs.readFile(path.join(dir, 'keep.txt'), 'utf-8')).toBe('keep');
  });
});

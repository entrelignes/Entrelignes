import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MorphemeToken } from '../../src/shared/types';
import {
  computeMorphemeCacheSaveDelayMs,
  getMorphemeCacheFilePath,
  loadMorphemeCacheSync,
  pruneMorphemeCacheEntries,
  sanitizeMorphemeCacheFile,
  saveMorphemeCacheSync,
  serializeMorphemeCache,
} from './morphemeCacheStore';

const token = (surface: string): MorphemeToken => ({
  surface,
  hiragana: surface,
  romaji: surface,
  pos: '名詞',
  hasKanji: false,
  isSymbol: false,
});

describe('morphemeCacheStore', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('保存した解析キャッシュを読み戻せる', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aozora-morpheme-cache-'));
    tempDirs.push(dir);
    const cache = new Map<string, MorphemeToken[]>([
      ['走れメロス', [token('走れ'), token('メロス')]],
      ['王は笑った', [token('王'), token('は'), token('笑っ'), token('た')]],
    ]);
    saveMorphemeCacheSync(dir, cache, 'auto');
    const loaded = loadMorphemeCacheSync(dir, 'auto');
    expect(Array.from(loaded.keys())).toEqual(['走れメロス', '王は笑った']);
    expect(loaded.get('走れメロス')).toEqual(cache.get('走れメロス'));
  });

  it('エンジン設定が違う保存分は読み捨てる', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aozora-morpheme-cache-'));
    tempDirs.push(dir);
    saveMorphemeCacheSync(dir, new Map([['文', [token('文')]]]), 'sudachi');
    expect(loadMorphemeCacheSync(dir, 'kuromoji').size).toBe(0);
    expect(loadMorphemeCacheSync(dir, 'sudachi').size).toBe(1);
  });

  it('空のキャッシュを保存すると保存ファイルが消える', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aozora-morpheme-cache-'));
    tempDirs.push(dir);
    saveMorphemeCacheSync(dir, new Map([['文', [token('文')]]]), 'auto');
    expect(fs.existsSync(getMorphemeCacheFilePath(dir))).toBe(true);
    saveMorphemeCacheSync(dir, new Map(), 'auto');
    expect(fs.existsSync(getMorphemeCacheFilePath(dir))).toBe(false);
  });

  it('壊れたエントリは読み飛ばす', () => {
    const raw = JSON.parse(
      serializeMorphemeCache(new Map([['文', [token('文')]]]), 'auto'),
    ) as { entries: unknown[] };
    raw.entries.push(['壊れた行', [{ surface: 1 }]]);
    raw.entries.push([123, [token('文')]]);
    raw.entries.push('not-an-entry');
    const loaded = sanitizeMorphemeCacheFile(raw, 'auto');
    expect(Array.from(loaded.keys())).toEqual(['文']);
  });

  it('保存待ちはデバウンスと最大待ちの短い方になる', () => {
    // 変更直後はデバウンス（2秒）だけ待つ
    expect(computeMorphemeCacheSaveDelayMs(0, 0)).toBe(2000);
    expect(computeMorphemeCacheSaveDelayMs(0, 10000)).toBe(2000);
    // 最初の未保存変更から30秒に近づいたら、デバウンスを待たずに保存する
    expect(computeMorphemeCacheSaveDelayMs(0, 29000)).toBe(1000);
    expect(computeMorphemeCacheSaveDelayMs(0, 30000)).toBe(0);
    // 最大待ちを過ぎていたら即保存（解析が続いても定期的に書かれる）
    expect(computeMorphemeCacheSaveDelayMs(0, 60000)).toBe(0);
  });

  it('上限を超えた分は古い順に間引く', () => {
    const cache = new Map<string, MorphemeToken[]>();
    for (let i = 0; i < 10; i++) cache.set(`文${i}`, [token(`文${i}`)]);
    const byCount = pruneMorphemeCacheEntries(cache, 3, Number.MAX_SAFE_INTEGER);
    expect(Array.from(byCount.keys())).toEqual(['文7', '文8', '文9']);
    const byBytes = pruneMorphemeCacheEntries(cache, 100, 200);
    expect(byBytes.size).toBeLessThan(10);
    expect(byBytes.has('文9')).toBe(true);
    expect(byBytes.has('文0')).toBe(false);
  });
});

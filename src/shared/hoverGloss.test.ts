import { describe, expect, it, vi } from 'vitest';
import { createWordLookupCache, hoverGlossPreference, posLabel } from './hoverGloss';

describe('hoverGlossPreference', () => {
  it('follows the translations shown, in their order', () => {
    expect(hoverGlossPreference('', ['ja', 'en'], 'fr')).toEqual(['ja', 'en', 'fr']);
    expect(hoverGlossPreference(undefined, ['en'], 'ja')).toEqual(['en', 'ja']);
  });
  it('puts a chosen language first', () => {
    expect(hoverGlossPreference('en', ['ja'], 'fr')).toEqual(['en', 'ja', 'fr']);
  });
  it('uses the language of the app when nothing is translated', () => {
    expect(hoverGlossPreference('', [], 'ja')).toEqual(['ja', 'en']);
  });
});

describe('posLabel', () => {
  it('is Japanese beside a Japanese meaning', () => {
    expect(posLabel('verb', 'ja')).toBe('動');
    expect(posLabel('verb', 'en')).toBe('verb');
    expect(posLabel('prep', 'fr')).toBe('prép.');
    expect(posLabel('particle', 'ja')).toBe('');
  });
});

describe('createWordLookupCache', () => {
  it('evicts the oldest entries once maxEntries is exceeded', async () => {
    const cache = createWordLookupCache<string>(2);
    const fetchA = vi.fn(async () => 'A');
    const fetchB = vi.fn(async () => 'B');
    const fetchC = vi.fn(async () => 'C');

    expect(await cache.getOrFetch('a', fetchA)).toBe('A');
    expect(await cache.getOrFetch('b', fetchB)).toBe('B');
    expect(cache.size()).toBe(2);

    // Touch 'a' so 'b' becomes oldest
    expect(await cache.getOrFetch('a', fetchA)).toBe('A');
    expect(fetchA).toHaveBeenCalledTimes(1);

    expect(await cache.getOrFetch('c', fetchC)).toBe('C');
    expect(cache.size()).toBe(2);

    // 'b' was evicted so it fetches again; 'a' is still cached
    expect(await cache.getOrFetch('a', fetchA)).toBe('A');
    expect(fetchA).toHaveBeenCalledTimes(1);
    expect(await cache.getOrFetch('b', fetchB)).toBe('B');
    expect(fetchB).toHaveBeenCalledTimes(2);
  });

  it('does not cache transient lookup rejections', async () => {
    const cache = createWordLookupCache<string>(10);
    const flaky = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('IPC error'))
      .mockResolvedValueOnce('resolved');

    expect(await cache.getOrFetch('word', flaky)).toBeNull();
    expect(cache.size()).toBe(0);
    expect(await cache.getOrFetch('word', flaky)).toBe('resolved');
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it('caches legitimate null misses', async () => {
    const cache = createWordLookupCache<string>(10);
    const miss = vi.fn(async () => null);

    expect(await cache.getOrFetch('unknown', miss)).toBeNull();
    expect(await cache.getOrFetch('unknown', miss)).toBeNull();
    expect(miss).toHaveBeenCalledTimes(1);
  });
});

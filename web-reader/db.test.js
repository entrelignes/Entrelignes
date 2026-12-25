import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBlobLruCache,
  deleteBook,
  getBook,
  getBookBookmarks,
  isQuotaExceededError,
  isValidAudioKey,
  isValidBookId,
  listBooks,
  loadImageUrlCached,
  releaseImageCache,
  requestPersistentStorage,
  saveBook,
  saveBookBookmarks,
} from './db.js';

function createFakeIdb(openBehaviors) {
  let openCalls = 0;
  const openedDbs = [];

  const indexedDB = {
    open() {
      const callIdx = openCalls++;
      const behavior = openBehaviors[callIdx] || openBehaviors[openBehaviors.length - 1];
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        if (behavior === 'error') {
          req.error = new Error('transient open failure');
          req.onerror?.();
          return;
        }
        if (behavior === 'blocked') {
          req.onblocked?.();
          return;
        }
        let closed = false;
        const db = {
          closed: false,
          closeCount: 0,
          onclose: null,
          onversionchange: null,
          objectStoreNames: { contains: () => true },
          close() {
            closed = true;
            this.closed = true;
            this.closeCount += 1;
          },
          transaction() {
            if (closed) {
              const err = new Error('The database connection is closing.');
              err.name = 'InvalidStateError';
              throw err;
            }
            return {
              objectStore() {
                return {
                  getAll() {
                    const r = { result: [], onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  get() {
                    const r = { result: null, onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                };
              },
            };
          },
        };
        openedDbs.push(db);
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {
    indexedDB,
    getOpenCalls: () => openCalls,
    openedDbs,
  };
}

describe('web-reader/db.js lifecycle (#51)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retries opening after a failed open instead of permanently caching the rejection', async () => {
    const fake = createFakeIdb(['error', 'ok']);
    vi.stubGlobal('indexedDB', fake.indexedDB);

    await expect(listBooks()).rejects.toThrow('transient open failure');
    await expect(listBooks()).resolves.toEqual([]);
    expect(fake.getOpenCalls()).toBe(2);

    // Clean up open handle via onclose so subsequent tests start fresh
    fake.openedDbs[0].close();
    fake.openedDbs[0].onclose?.();
  });

  it('re-opens the database after WebKit fires db.onclose', async () => {
    const fake = createFakeIdb(['ok', 'ok']);
    vi.stubGlobal('indexedDB', fake.indexedDB);

    expect(await getBook('b1')).toBeNull();
    expect(fake.getOpenCalls()).toBe(1);

    // Simulate iOS WebKit closing the idle handle
    fake.openedDbs[0].close();
    fake.openedDbs[0].onclose?.();

    expect(await getBook('b1')).toBeNull();
    expect(fake.getOpenCalls()).toBe(2);

    fake.openedDbs[1].close();
    fake.openedDbs[1].onclose?.();
  });

  it('closes and resets cached dbPromise on db.onversionchange', async () => {
    const fake = createFakeIdb(['ok', 'ok']);
    vi.stubGlobal('indexedDB', fake.indexedDB);

    expect(await listBooks()).toEqual([]);
    expect(fake.openedDbs[0].closeCount).toBe(0);

    fake.openedDbs[0].onversionchange?.();
    expect(fake.openedDbs[0].closeCount).toBe(1);

    expect(await listBooks()).toEqual([]);
    expect(fake.getOpenCalls()).toBe(2);

    fake.openedDbs[1].close();
    fake.openedDbs[1].onclose?.();
  });

  it('rejects and clears dbPromise when open is blocked', async () => {
    const fake = createFakeIdb(['blocked', 'ok']);
    vi.stubGlobal('indexedDB', fake.indexedDB);

    await expect(listBooks()).rejects.toThrow(/blocked/i);
    await expect(listBooks()).resolves.toEqual([]);
    expect(fake.getOpenCalls()).toBe(2);

    fake.openedDbs[0].close();
    fake.openedDbs[0].onclose?.();
  });
});

function createInMemoryIdb({ failPutAfter = Infinity } = {}) {
  const stores = {
    books: new Map(),
    audio: new Map(),
    images: new Map(),
    bookmarks: new Map(),
  };
  const txLog = [];
  let putCount = 0;
  let activeDb = null;

  const indexedDB = {
    open() {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        const db = {
          onclose: null,
          onversionchange: null,
          objectStoreNames: { contains: () => true },
          close() {},
          transaction(storeNames, mode = 'readonly') {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const entry = { stores: names, mode, puts: 0, deletes: 0 };
            txLog.push(entry);
            let failed = null;
            const pendingDeletes = [];
            const pendingPuts = [];
            const tx = {
              error: null,
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore(name) {
                const map = stores[name];
                return {
                  get(key) {
                    const r = { result: map.get(key), onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  getAll() {
                    const r = { result: Array.from(map.values()), onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  put(val) {
                    entry.puts += 1;
                    putCount += 1;
                    const recordKey = val.id !== undefined ? val.id : val.bookId;
                    if (putCount > failPutAfter) {
                      const err = new Error('Quota exceeded');
                      err.name = 'QuotaExceededError';
                      failed = err;
                      tx.error = err;
                    } else {
                      pendingPuts.push([map, recordKey, val]);
                    }
                    const r = { result: recordKey, onsuccess: null, onerror: null };
                    queueMicrotask(() => {
                      if (failed) {
                        r.error = failed;
                        r.onerror?.();
                      } else {
                        r.onsuccess?.();
                      }
                    });
                    return r;
                  },
                  delete(key) {
                    entry.deletes += 1;
                    pendingDeletes.push([map, key]);
                    const r = { result: undefined, onsuccess: null, onerror: null };
                    queueMicrotask(() => r.onsuccess?.());
                    return r;
                  },
                  index(indexName) {
                    return {
                      getAllKeys(range) {
                        const target = range && range._only !== undefined ? range._only : range;
                        const keys = [];
                        for (const [k, v] of map.entries()) {
                          if (v && v[indexName] === target) keys.push(k);
                        }
                        const r = { result: keys, onsuccess: null, onerror: null };
                        queueMicrotask(() => r.onsuccess?.());
                        return r;
                      },
                    };
                  },
                };
              },
            };
            // Finalize after microtasks settle
            setTimeout(() => {
              if (failed) {
                tx.error = failed;
                tx.onerror?.();
                return;
              }
              for (const [map, key] of pendingDeletes) map.delete(key);
              for (const [map, key, val] of pendingPuts) map.set(key, val);
              tx.oncomplete?.();
            }, 0);
            return tx;
          },
        };
        activeDb = db;
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };

  return {
    indexedDB,
    stores,
    txLog,
    resetDb() {
      activeDb?.onclose?.();
    },
  };
}

describe('web-reader/db.js batched writes & quota handling (#52)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects QuotaExceededError variants', () => {
    const err = new Error('Storage full');
    err.name = 'QuotaExceededError';
    expect(isQuotaExceededError(err)).toBe(true);
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaExceededError(new Error('other'))).toBe(false);
    expect(isQuotaExceededError(null)).toBe(false);
  });

  it('writes audio and image blobs in multiple small batches and commits book metadata last', async () => {
    const fake = createInMemoryIdb();
    vi.stubGlobal('indexedDB', fake.indexedDB);
    vi.stubGlobal('IDBKeyRange', { only: (v) => ({ _only: v }) });

    const audioMap = new Map();
    for (let i = 0; i < 95; i += 1) {
      audioMap.set(`k${i}`, new Uint8Array([1, 2, 3]));
    }
    const imageMap = new Map();
    for (let i = 0; i < 45; i += 1) {
      imageMap.set(`${String(i).padStart(24, '0')}.jpg`, new Uint8Array([0xff, 0xd8, 0xff]));
    }

    await saveBook(
      { format: 'entrelignes-book-package', version: 1, title: 'Big Book' },
      { id: 'big-book', document: { title: 'Big Book', lines: [] } },
      audioMap,
      { en: 'note' },
      imageMap,
    );

    expect(fake.stores.books.size).toBe(1);
    expect(fake.stores.audio.size).toBe(95);
    expect(fake.stores.images.size).toBe(45);

    const writeTxs = fake.txLog.filter((tx) => tx.mode === 'readwrite');
    // Must use multiple batched transactions, not a single monolithic transaction
    expect(writeTxs.length).toBeGreaterThanOrEqual(4);
    for (const tx of writeTxs) {
      expect(tx.puts).toBeLessThanOrEqual(50);
    }
    // Book metadata commit must be the last write transaction
    const lastPutTx = [...writeTxs].reverse().find((tx) => tx.puts > 0);
    expect(lastPutTx.stores).toEqual(['books']);

    await deleteBook('big-book');
    expect(fake.stores.books.size).toBe(0);
    expect(fake.stores.audio.size).toBe(0);
    expect(fake.stores.images.size).toBe(0);

    fake.resetDb();
  });

  it('cleans up partial blobs and omits book metadata when QuotaExceededError occurs mid-import', async () => {
    const fake = createInMemoryIdb({ failPutAfter: 55 });
    vi.stubGlobal('indexedDB', fake.indexedDB);
    vi.stubGlobal('IDBKeyRange', { only: (v) => ({ _only: v }) });

    const audioMap = new Map();
    for (let i = 0; i < 90; i += 1) {
      audioMap.set(`k${i}`, new Uint8Array([1, 2, 3]));
    }

    await expect(
      saveBook(
        { format: 'entrelignes-book-package', version: 1, title: 'Too Big' },
        { id: 'too-big', document: { title: 'Too Big', lines: [] } },
        audioMap,
        {},
        new Map(),
      ),
    ).rejects.toMatchObject({ name: 'QuotaExceededError' });

    expect(fake.stores.books.size).toBe(0);
    expect(fake.stores.audio.size).toBe(0);

    fake.resetDb();
  });
});

describe('web-reader/db.js ID and key validation (#53)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates book IDs and audio keys to prevent colon key collisions and invalid types', () => {
    expect(isValidBookId('my-book_01.v2')).toBe(true);
    expect(isValidBookId('book1:part')).toBe(false);
    expect(isValidBookId('../escape')).toBe(false);
    expect(isValidBookId('')).toBe(false);
    expect(isValidBookId({})).toBe(false);
    expect(isValidBookId('a'.repeat(129))).toBe(false);

    expect(isValidAudioKey('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isValidAudioKey('part:1')).toBe(false);
    expect(isValidAudioKey('')).toBe(false);
  });

  it('rejects saveBook when project.id or an audio key contains a colon or invalid type', async () => {
    const fake = createInMemoryIdb();
    vi.stubGlobal('indexedDB', fake.indexedDB);
    vi.stubGlobal('IDBKeyRange', { only: (v) => ({ _only: v }) });

    await expect(
      saveBook(
        { format: 'entrelignes-book-package', version: 1, title: 'Bad ID' },
        { id: 'book1:part', document: { title: 'Bad ID', lines: [] } },
        new Map(),
        {},
        new Map(),
      ),
    ).rejects.toThrow(/invalid book id/i);

    await expect(
      saveBook(
        { format: 'entrelignes-book-package', version: 1, title: 'Object ID' },
        { id: {}, document: { title: 'Object ID', lines: [] } },
        new Map(),
        {},
        new Map(),
      ),
    ).rejects.toThrow(/invalid book id/i);

    await expect(
      saveBook(
        { format: 'entrelignes-book-package', version: 1, title: 'Bad Audio Key' },
        { id: 'valid-book', document: { title: 'Bad Audio Key', lines: [] } },
        new Map([['bad:key', new Uint8Array([1, 2, 3])]]),
        {},
        new Map(),
      ),
    ).rejects.toThrow(/invalid audio key/i);

    expect(fake.stores.books.size).toBe(0);
    expect(fake.stores.audio.size).toBe(0);

    fake.resetDb();
  });
});

describe('web-reader/db.js bookmarks store & storage.persist (#54)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stores, reads, and deletes book bookmarks in IndexedDB', async () => {
    const fake = createInMemoryIdb();
    vi.stubGlobal('indexedDB', fake.indexedDB);
    vi.stubGlobal('IDBKeyRange', { only: (v) => ({ _only: v }) });

    await saveBook(
      { format: 'entrelignes-book-package', version: 1, title: 'Book' },
      { id: 'bm-book', document: { title: 'Book', lines: [] } },
      new Map(),
      {},
      new Map(),
    );

    expect(await getBookBookmarks('bm-book')).toBeNull();
    const list = [{ id: 'b1', bookId: 'bm-book', lineIndex: 5, color: 'blue' }];
    await saveBookBookmarks('bm-book', list);
    expect(await getBookBookmarks('bm-book')).toEqual(list);

    await deleteBook('bm-book');
    expect(await getBookBookmarks('bm-book')).toBeNull();

    fake.resetDb();
  });

  it('only sets persisted flag when navigator.storage.persist() resolves to true', async () => {
    let flag = null;
    const getFlag = () => flag;
    const setFlag = (v) => {
      flag = v;
    };

    const persist = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const storage = { persist };

    // First attempt returns false -> flag stays unset so a future call retries
    expect(await requestPersistentStorage(storage, getFlag, setFlag)).toBe(false);
    expect(flag).toBeNull();

    // Second attempt returns true -> flag is set
    expect(await requestPersistentStorage(storage, getFlag, setFlag)).toBe(true);
    expect(flag).toBe('1');
    expect(persist).toHaveBeenCalledTimes(2);

    // Third call sees flag already set -> does not call persist() again
    expect(await requestPersistentStorage(storage, getFlag, setFlag)).toBe(true);
    expect(persist).toHaveBeenCalledTimes(2);
  });
});

describe('web-reader/db.js blob & image cache helpers (#55)', () => {
  it('bounds blobCache with LRU eviction', () => {
    const cache = createBlobLruCache(2);
    cache.set('a', 'blob-a');
    cache.set('b', 'blob-b');
    expect(cache.size).toBe(2);
    // Access 'a' so 'b' becomes LRU
    expect(cache.get('a')).toBe('blob-a');
    cache.set('c', 'blob-c');
    expect(cache.size).toBe(2);
    expect(cache.has('b')).toBe(false);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('c')).toBe(true);
  });

  it('revokes all image URLs and clears imagePromises when releasing image cache', () => {
    const revoked = [];
    const imageUrls = new Map([
      ['img1.jpg', 'blob:img1'],
      ['img2.png', 'blob:img2'],
    ]);
    const imagePromises = new Map([['img1.jpg', Promise.resolve('blob:img1')]]);

    releaseImageCache(imageUrls, imagePromises, (url) => revoked.push(url));

    expect(revoked).toEqual(['blob:img1', 'blob:img2']);
    expect(imageUrls.size).toBe(0);
    expect(imagePromises.size).toBe(0);
  });

  it('clears failed imagePromises so transient IDB errors can be retried', async () => {
    const imageUrls = new Map();
    const imagePromises = new Map();
    const fetchBlob = vi
      .fn()
      .mockRejectedValueOnce(new Error('IDB closed'))
      .mockResolvedValueOnce('fake-blob');

    const first = await loadImageUrlCached({
      file: 'cover.jpg',
      imageUrls,
      imagePromises,
      fetchBlob,
      isActive: () => true,
      createUrl: () => 'blob:cover-ok',
    });
    expect(first).toBeNull();
    expect(imagePromises.has('cover.jpg')).toBe(false);

    const second = await loadImageUrlCached({
      file: 'cover.jpg',
      imageUrls,
      imagePromises,
      fetchBlob,
      isActive: () => true,
      createUrl: () => 'blob:cover-ok',
    });
    expect(second).toBe('blob:cover-ok');
    expect(imageUrls.get('cover.jpg')).toBe('blob:cover-ok');
    expect(fetchBlob).toHaveBeenCalledTimes(2);
  });
});

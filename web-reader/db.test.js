import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBook, listBooks } from './db.js';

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

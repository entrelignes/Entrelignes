import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function loadServiceWorker({ fetchImpl }) {
  const listeners = new Map();
  const cacheStores = new Map();
  const addAllCalls = [];
  const putCalls = [];

  const makeCache = (name) => {
    if (!cacheStores.has(name)) cacheStores.set(name, new Map());
    const map = cacheStores.get(name);
    const normalizeUrl = (req, ignoreSearch) => {
      const raw = typeof req === 'string' ? req : req.url;
      const resolved = new URL(raw, 'https://example.com/reader/');
      if (ignoreSearch) resolved.search = '';
      return resolved.href;
    };
    return {
      async addAll(items) {
        addAllCalls.push(items);
        for (const item of items) {
          const url = normalizeUrl(item, false);
          map.set(url, { ok: true, body: `cached:${url}`, clone() { return { ...this }; } });
        }
      },
      async match(req, opts = {}) {
        const key = normalizeUrl(req, Boolean(opts.ignoreSearch));
        if (map.has(key)) return map.get(key);
        if (opts.ignoreSearch) {
          for (const [k, v] of map.entries()) {
            const u = new URL(k);
            u.search = '';
            if (u.href === key) return v;
          }
        }
        return undefined;
      },
      async put(req, res) {
        const url = normalizeUrl(req, false);
        putCalls.push({ url, res });
        map.set(url, res);
      },
    };
  };

  const caches = {
    async open(name) {
      return makeCache(name);
    },
    async keys() {
      return Array.from(cacheStores.keys());
    },
    async delete(name) {
      return cacheStores.delete(name);
    },
  };

  const self = {
    location: { origin: 'https://example.com', href: 'https://example.com/reader/sw.js' },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };

  class FakeRequest {
    constructor(url, init = {}) {
      this.url = url;
      this.cache = init.cache || 'default';
      this.method = init.method || 'GET';
      this.mode = init.mode || 'cors';
    }
  }

  const code = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  vm.runInNewContext(code, {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Request: FakeRequest,
  });

  return {
    listeners,
    addAllCalls,
    putCalls,
    async dispatchInstall() {
      let waited = Promise.resolve();
      listeners.get('install')({
        waitUntil(p) {
          waited = p;
        },
      });
      await waited;
    },
    async dispatchFetch(request) {
      let responsePromise = null;
      let bgPromises = [];
      listeners.get('fetch')({
        request,
        respondWith(p) {
          responsePromise = p;
        },
        waitUntil(p) {
          bgPromises.push(p);
        },
      });
      const res = await responsePromise;
      await Promise.allSettled(bgPromises);
      return res;
    },
  };
}

describe('web-reader/sw.js (#57)', () => {
  it('installs app shell requests with cache: "reload"', async () => {
    const sw = loadServiceWorker({
      fetchImpl: vi.fn(async () => ({ ok: true, clone() { return this; } })),
    });
    await sw.dispatchInstall();
    expect(sw.addAllCalls).toHaveLength(1);
    const items = sw.addAllCalls[0];
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(typeof item).toBe('object');
      expect(item.cache).toBe('reload');
    }
  });

  it('serves cached index.html offline when navigating to a URL with query parameters', async () => {
    const sw = loadServiceWorker({
      fetchImpl: vi.fn(async () => {
        throw new Error('offline');
      }),
    });
    await sw.dispatchInstall();

    const res = await sw.dispatchFetch({
      method: 'GET',
      mode: 'navigate',
      url: 'https://example.com/reader/?source=pwa&utm=1',
    });

    expect(res).toBeDefined();
    expect(res.ok).toBe(true);
    expect(res.body).toContain('/reader/');
  });

  it('revalidates cached app shell assets in the background when online', async () => {
    const freshResponse = { ok: true, body: 'fresh-app-js', clone() { return { ...this }; } };
    const fetchMock = vi.fn(async () => freshResponse);
    const sw = loadServiceWorker({ fetchImpl: fetchMock });
    await sw.dispatchInstall();

    const res = await sw.dispatchFetch({
      method: 'GET',
      mode: 'cors',
      url: 'https://example.com/reader/app.js',
    });

    expect(res).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sw.putCalls.some((c) => c.url === 'https://example.com/reader/app.js')).toBe(true);
  });
});

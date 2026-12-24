import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import iconv from 'iconv-lite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAozoraFromUrl, loadLocalAozoraFile, MAX_LOCAL_BOOK_BYTES } from './aozoraLoader';
import { createSilenceWavBuffer, writeCacheFileAtomic } from './audiobookExporter';

const AOZORA_TEXT = [
  '走れメロス',
  '太宰治',
  '',
  '-------------------------------------------------------',
  '【テキスト中に現れる記号について】',
  '-------------------------------------------------------',
  '',
  '　メロスは激怒《げきど》した。',
  '',
  '底本：「太宰治全集」',
  '',
].join('\n');

describe('loadLocalAozoraFile', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-loader-test-'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('青空文庫の書式の .txt は、ファイル名ではなく本文冒頭の作品名を使う', async () => {
    const file = path.join(dir, 'hashire_merosu.txt');
    await fs.writeFile(file, iconv.encode(AOZORA_TEXT, 'cp932'));
    const doc = await loadLocalAozoraFile(file);
    expect(doc.title).toBe('走れメロス');
    expect(doc.author).toBe('太宰治');
  });

  it('冒頭に作品名がない .txt は、ファイル名を作品名にする', async () => {
    const file = path.join(dir, 'メモ.txt');
    await fs.writeFile(file, '今日は晴れた。\n', 'utf-8');
    const doc = await loadLocalAozoraFile(file);
    expect(doc.title).toBe('メモ');
  });

  it('ZIP の中の .txt は、UTF-8 でも Shift_JIS でも文字化けしない', async () => {
    for (const [name, data] of [
      ['utf8.zip', Buffer.from(AOZORA_TEXT, 'utf-8')],
      ['sjis.zip', iconv.encode(AOZORA_TEXT, 'cp932')],
    ] as const) {
      const zip = new AdmZip();
      zip.addFile('hashire.txt', data);
      const file = path.join(dir, name);
      zip.writeZip(file);
      const doc = await loadLocalAozoraFile(file);
      expect(doc.title).toBe('走れメロス');
      expect(doc.lines[0]?.displayText).toBe('メロスは激怒した。');
    }
  });

  it('上限を超えるローカルファイルは読み込まずに拒否する', async () => {
    expect(MAX_LOCAL_BOOK_BYTES).toBeGreaterThanOrEqual(100 * 1024 * 1024);
    const file = path.join(dir, 'too-big.txt');
    await fs.writeFile(file, 'a'.repeat(2048), 'utf-8');
    await expect(loadLocalAozoraFile(file, { maxBytes: 1024 })).rejects.toThrow(/大きすぎ|size|limit/i);
  });
});

describe('loadAozoraFromUrl SSRF protection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects localhost and metadata .zip URLs without making a request', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await expect(loadAozoraFromUrl('http://127.0.0.1:8080/secret.zip')).rejects.toThrow(
      /ローカル|プライベート/,
    );
    await expect(
      loadAozoraFromUrl('http://169.254.169.254/latest/meta-data/a.zip'),
    ).rejects.toThrow(/ローカル|プライベート/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects redirects from a public .zip URL to a private address', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:9000/internal.zip' },
      }),
    );
    vi.stubGlobal('fetch', mockFetch);

    await expect(loadAozoraFromUrl('https://93.184.216.34/book.zip')).rejects.toThrow(
      /ローカル|プライベート/,
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('still loads direct .zip links from public sites through the safe loader', async () => {
    const zip = new AdmZip();
    zip.addFile('hashire.txt', Buffer.from(AOZORA_TEXT, 'utf-8'));
    const zipBuf = zip.toBuffer();
    const mockFetch = vi.fn(
      async () =>
        new Response(new Uint8Array(zipBuf), {
          status: 200,
          headers: { 'content-type': 'application/zip' },
        }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const doc = await loadAozoraFromUrl('https://93.184.216.34/books/hashire.zip');
    expect(doc.title).toBe('走れメロス');
    expect(doc.author).toBe('太宰治');
  });

  it('refuses off-host links from an Aozora card page', async () => {
    const cardHtml =
      '<html><body><a href="https://93.184.216.34/files/evil.html">XHTML</a></body></html>';
    const mockFetch = vi.fn(async (url: unknown) => {
      if (String(url).includes('aozora.gr.jp')) {
        return new Response(cardHtml, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return new Response('<html><body>evil</body></html>', { status: 200 });
    });
    vi.stubGlobal('fetch', mockFetch);

    await expect(
      loadAozoraFromUrl('https://www.aozora.gr.jp/cards/000035/card1567.html', {
        lookup: async () => ['93.184.216.34'],
      }),
    ).rejects.toThrow(/aozora\.gr\.jp/i);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('writeCacheFileAtomic', () => {
  it('書き終えたファイルだけを残し、一時ファイルを残さない', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cache-atomic-test-'));
    try {
      const target = path.join(dir, 'a.wav');
      const wav = createSilenceWavBuffer(100);
      // 同じファイルへ同時に書いても壊れない
      await Promise.all([writeCacheFileAtomic(target, wav), writeCacheFileAtomic(target, wav)]);
      expect(await fs.readFile(target)).toEqual(wav);
      expect(await fs.readdir(dir)).toEqual(['a.wav']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

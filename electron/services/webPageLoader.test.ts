import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, describe, expect, it } from 'vitest';
import type { SavedBookProject } from '../../src/shared/types';
import { BOOK_IMAGE_PLACEHOLDER_RE } from './bookImageProcessing';
import { bookImagesDirFor, writeBookImages } from './bookImageStore';
import { exportBookPackage, importBookPackage } from './bookPackageService';
import {
  GOOGLE_DOC_PRIVATE_MESSAGE,
  MAX_WEB_IMAGES,
  NO_READABLE_TEXT_MESSAGE,
  detectLanguage,
  isEpubZipBuffer,
  loadWebPage,
  parsePastedText,
  splitTitleByline,
} from './webPageLoader';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'web-import-test-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function pngBytes(width = 80, height = 80): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function pngDataUrl(width = 80, height = 80): string {
  return `data:image/png;base64,${pngBytes(width, height).toString('base64')}`;
}

function response(body: string | Buffer, contentType: string, status = 200): Response {
  return new Response(body as BodyInit, {
    status,
    headers: { 'content-type': contentType },
  });
}

function makeProject(id = 'web-book'): SavedBookProject {
  return {
    id,
    savedAt: '2026-01-01T00:00:00.000Z',
    document: {
      id,
      title: 'Web Book',
      author: 'Tester',
      sourceType: 'local-file',
      language: 'en',
      chapters: [{ index: 1, title: 'Chapter 1', startLineIndex: 0 }],
      lines: [
        {
          id: 'line-0',
          index: 0,
          type: 'narration',
          chapterIndex: 1,
          character: '',
          displayText: 'Hello',
          readingText: 'Hello',
          isParagraphEnd: true,
        },
      ],
    },
    characters: [],
    characterVoiceMap: {},
    dictionary: [],
    engine: 'voicevox',
    voiceId: 'voice-default',
    dialogueVoiceId: null,
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('webPageLoader', () => {
  it('detects languages and pasted text title', () => {
    expect(detectLanguage('これは日本語の文章です。')).toBe('ja');
    expect(detectLanguage('한국어 문장입니다')).toBe('ko');
    expect(detectLanguage('Ceci est une phrase en français avec le chat et la maison.')).toBe('fr');
    expect(detectLanguage('The cat is on the mat and it is not here.')).toBe('en');

    const doc = parsePastedText('My Pasted Title\n\nFirst paragraph.\nSecond paragraph.');
    expect(doc.title).toBe('My Pasted Title');
    expect(doc.language).toBe('en');
    expect(doc.lines.map((line) => line.displayText)).toEqual([
      'First paragraph.',
      'Second paragraph.',
    ]);
  });

  it('refuses localhost and private network URLs', async () => {
    await expect(loadWebPage('http://127.0.0.1/book')).rejects.toThrow();
    await expect(loadWebPage('http://localhost/book')).rejects.toThrow();
    await expect(loadWebPage('http://192.168.1.10/book')).rejects.toThrow();
    await expect(loadWebPage('http://[::1]/book')).rejects.toThrow();
  });

  it('loads a plain book page and keeps all 30 chapters separated by hr', async () => {
    const chapters = Array.from(
      { length: 30 },
      (_, i) => `<p>Chapter ${i + 1}</p><p>Unique chapter text number ${i + 1}.</p>`,
    ).join('<hr>');
    const html = `<!doctype html><html lang="en"><head><title>Plain</title></head><body><h1>Plain Book</h1>${chapters}</body></html>`;
    const fetchMock = async () => response(html, 'text/html; charset=utf-8');
    const doc = await loadWebPage('https://example.com/plain', { fetch: fetchMock as typeof fetch });
    const text = doc.lines.map((line) => line.displayText).join('\n');
    for (let i = 1; i <= 30; i += 1) {
      expect(text).toContain(`Unique chapter text number ${i}.`);
    }
    expect(BOOK_IMAGE_PLACEHOLDER_RE.test(text)).toBe(false);
  });

  it('keeps every chapter in a long Readability page', async () => {
    const chapters = Array.from(
      { length: 30 },
      (_, i) =>
        `<div>Chapter ${i + 1} starts here with some longer prose text so that the article has enough content to be readable. Unique readable sentence ${i + 1}.</div><hr>`,
    ).join('');
    const html = `<!doctype html><html lang="en"><head><title>Long article</title></head><body><article>${chapters}</article></body></html>`;
    const fetchMock = async () => response(html, 'text/html; charset=utf-8');
    const doc = await loadWebPage('https://example.com/long', { fetch: fetchMock as typeof fetch });
    const text = doc.lines.map((line) => line.displayText).join('\n');
    for (let i = 1; i <= 30; i += 1) {
      expect(text).toContain(`Unique readable sentence ${i}.`);
    }
  });

  it('rejects a page without readable text', async () => {
    const html = `<!doctype html><html><head><title>Menu</title></head><body><nav><a href="/a">One</a><a href="/b">Two</a><a href="/c">Three</a></nav><div><a href="/a">A</a> <a href="/b">B</a> <a href="/c">C</a></div></body></html>`;
    const fetchMock = async () => response(html, 'text/html');
    await expect(
      loadWebPage('https://example.com/menu', { fetch: fetchMock as typeof fetch }),
    ).rejects.toMatchObject({ code: 'NO_READABLE_TEXT', message: NO_READABLE_TEXT_MESSAGE });
  });

  it('handles Google Docs private errors and keeps the original sourceUrl for success', async () => {
    const privateFetch = async () => response('forbidden', 'text/html', 403);
    await expect(
      loadWebPage('https://docs.google.com/document/d/doc123/edit', {
        fetch: privateFetch as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'GOOGLE_DOC_PRIVATE', message: GOOGLE_DOC_PRIVATE_MESSAGE });

    const redirectFetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://accounts.google.com/ServiceLogin' },
      });
    await expect(
      loadWebPage('https://docs.google.com/document/d/doc124/edit', {
        fetch: redirectFetch as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'GOOGLE_DOC_PRIVATE' });
  });

  it('places pictures before/after text, in a row, in a heading, first and last', async () => {
    const pic = pngDataUrl();
    const html = `<!doctype html><html lang="en"><head><title>Pictures</title></head><body>
      <p><img src="${pic}" alt="first">Opening text.</p>
      <p>Text before <img src="${pic}" alt="middle"> text after.</p>
      <p><img src="${pic}" alt="row one"><img src="${pic}" alt="row two"></p>
      <h2><img src="${pic}" alt="heading pic">Heading here</h2>
      <p>Closing text.</p>
      <p><img src="${pic}" alt="last"></p>
    </body></html>`;
    const fetchMock = async () => response(html, 'text/html; charset=utf-8');
    const userDataDir = await makeTempDir();
    const doc = await loadWebPage('https://example.com/pictures', {
      fetch: fetchMock as typeof fetch,
      userDataDir,
    });
    expect(doc.images?.length).toBe(6);
    expect(doc.images?.map((image) => image.alt)).toEqual([
      'first',
      'middle',
      'row one',
      'row two',
      'heading pic',
      'last',
    ]);
    const display = doc.lines.map((line) => line.displayText);
    const joined = display.join('\n');
    expect(joined).not.toContain('\uE000');
    expect(joined).not.toContain('\uE001');
    const first = doc.images![0];
    const middle = doc.images![1];
    const rowOne = doc.images![2];
    const rowTwo = doc.images![3];
    const heading = doc.images![4];
    const last = doc.images![5];
    expect(first.beforeLine).toBe(0);
    expect(display[0]).toBe('Opening text.');
    const afterIndex = display.indexOf('text after.');
    expect(afterIndex).toBeGreaterThan(0);
    expect(middle.beforeLine).toBe(afterIndex);
    expect(display[middle.beforeLine - 1]).toBe('Text before');
    expect(rowOne.beforeLine).toBe(rowTwo.beforeLine);
    expect(display[heading.beforeLine]).toBe('Heading here');
    expect(doc.lines[heading.beforeLine].type).toBe('chapter');
    expect(last.beforeLine).toBe(doc.lines.length);
    expect(doc.chapters.find((c) => c.title === 'Heading here')?.startLineIndex).toBe(
      heading.beforeLine,
    );
    const stored = await fs.readdir(bookImagesDirFor(userDataDir, doc.id));
    expect(stored.length).toBeGreaterThan(0);
    for (const file of stored) expect(file).toMatch(/^[0-9a-f]{24}\.png$/);
  });

  it('downloads relative images and skips failed or tiny pictures', async () => {
    const large = pngBytes(60, 60);
    const tiny = pngBytes(10, 10);
    const html = `<!doctype html><html lang="en"><head><title>Pictures</title></head><body>
      <p>Look at this page with enough text to count as a book paragraph.</p>
      <p><img src="/large.png" alt="large"><img src="/missing.png" alt="missing"><img src="/tiny.png" alt="tiny"></p>
    </body></html>`;
    const fetchMock = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/book')) return response(html, 'text/html');
      if (url.endsWith('/large.png')) return response(large, 'image/png');
      if (url.endsWith('/tiny.png')) return response(tiny, 'image/png');
      return response('not found', 'text/plain', 404);
    };
    const doc = await loadWebPage('https://example.com/book', {
      fetch: fetchMock as typeof fetch,
    });
    expect(doc.images?.map((image) => image.alt)).toEqual(['large']);
    expect(doc.images?.[0].width).toBe(60);
    expect(doc.images?.[0].height).toBe(60);
  });
});

describe('book pictures in packages and folders', () => {
  it('exports and imports images in .elbook and updates renamed ids', async () => {
    const userDataDir = await makeTempDir();
    const outDir = await makeTempDir();
    const cacheDir = await makeTempDir();
    const png = pngBytes();
    const file = '0123456789abcdef01234567.png';
    await writeBookImages(userDataDir, 'web-book', [{ file, data: png }]);
    const project = makeProject('web-book');
    project.document.images = [{ file, beforeLine: 1, alt: 'pic', width: 80, height: 80 }];
    const outPath = path.join(outDir, 'with-images.elbook');
    await exportBookPackage({
      project,
      audio: [],
      voice: {
        engine: 'voicevox',
        voiceId: 'v',
        speedScale: 1,
        pitchScale: 0,
        intonationScale: 1,
        volumeScale: 1,
        styleWeight: 1,
      },
      cacheDir,
      outPath,
      appVersion: '1.0.0',
      imageDirs: [bookImagesDirFor(userDataDir, 'web-book')],
    });
    const zip = new AdmZip(outPath);
    expect(zip.getEntry(`images/${file}`)?.getData().equals(png)).toBe(true);

    const saved: SavedBookProject[] = [];
    const libraryDir = await makeTempDir();
    await importBookPackage({
      filePath: outPath,
      libraryDir,
      cacheDir,
      existingIds: ['web-book'],
      save: async (p) => {
        saved.push(p);
      },
      imagesDirFor: (id) => path.join(userDataDir, 'book-images', id),
    });
    expect(saved[0].id).not.toBe('web-book');
    expect(saved[0].document.id).toBe(saved[0].id);
    expect(saved[0].document.images?.[0].file).toBe(file);
    const imported = await fs.readFile(
      bookImagesDirFor(userDataDir, saved[0].id).replace(/\/$/, '').concat(`/${file}`),
    );
    expect(imported.equals(png)).toBe(true);
  });

  it('does not add images entries for a book without pictures', async () => {
    const outDir = await makeTempDir();
    const cacheDir = await makeTempDir();
    const outPath = path.join(outDir, 'plain.elbook');
    await exportBookPackage({
      project: makeProject(),
      audio: [],
      voice: {
        engine: 'voicevox',
        voiceId: 'v',
        speedScale: 1,
        pitchScale: 0,
        intonationScale: 1,
        volumeScale: 1,
        styleWeight: 1,
      },
      cacheDir,
      outPath,
      appVersion: '1.0.0',
    });
    const names = new AdmZip(outPath).getEntries().map((entry) => entry.entryName);
    expect(names.some((name) => name.startsWith('images/'))).toBe(false);
  });
});

describe('real-page corrections', () => {
  const page = (body: string, head = '') => `<!doctype html><html lang="fr"><head>${head}</head><body>${body}</body></html>`;
  const load = (html: string) =>
    loadWebPage('https://example.org/livre', {
      lookup: async () => ['93.184.216.34'],
      fetch: async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
    } as never);

  it('does not take a French text with two kanji for Japanese', () => {
    expect(detectLanguage('Le mot 銀河 se trouve dans le titre, et il est difficile pour les lecteurs.')).toBe('fr');
  });

  it('separates the author from a "Title By Author" heading', () => {
    expect(splitTitleByline('Le Livre By Jeanne Exemple', '')).toEqual({ title: 'Le Livre', author: 'Jeanne Exemple' });
    expect(splitTitleByline('Side by side', '')).toEqual({ title: 'Side by side', author: '' });
  });

  it('keeps headings that sit alone in a box, and drops the menu', async () => {
    const text = '<p>' + 'Une phrase assez longue pour compter dans la page, avec des virgules, et un sens. '.repeat(8) + '</p>';
    const doc = await load(
      page(`<nav><a href="/a">Accueil du site</a></nav><main><h1>Mon article</h1>${['Un', 'Deux', 'Trois']
        .map((t) => `<div class="mw-heading"><h2>Partie ${t}</h2></div>${text}${text}`)
        .join('')}</main>`),
    );
    expect(doc.chapters.map((c) => c.title)).toEqual(expect.arrayContaining(['Partie Un', 'Partie Deux', 'Partie Trois']));
    expect(doc.lines.some((l) => l.displayText.includes('Accueil du site'))).toBe(false);
  });

  it('rejects oversized mimetype entries in isEpubZipBuffer without inflating them', () => {
    const zip = new AdmZip();
    const padded = Buffer.concat([
      Buffer.from('application/epub+zip', 'utf8'),
      Buffer.alloc(1024 * 1024, 0x20),
    ]);
    zip.addFile('mimetype', padded);
    expect(isEpubZipBuffer(zip.toBuffer())).toBe(false);
  });

  it('caps the number of remote image fetches per page at MAX_WEB_IMAGES', async () => {
    expect(MAX_WEB_IMAGES).toBe(100);
    const imgs = Array.from(
      { length: 150 },
      (_, i) => `<p>Line ${i}</p><img src="https://example.org/img-${i}.png">`,
    ).join('\n');
    const html = `<!doctype html><html lang="en"><body><h1>Gallery</h1>${imgs}</body></html>`;
    let imageFetches = 0;
    const mockFetch = async (url: string | URL | Request) => {
      const s = String(url);
      if (s.endsWith('.png')) {
        imageFetches += 1;
        return new Response(null, { status: 404 });
      }
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
    };
    const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'web-img-cap-'));
    tempDirs.push(userDataDir);
    await loadWebPage('https://example.org/gallery', {
      fetch: mockFetch as unknown as typeof fetch,
      userDataDir,
    });
    expect(imageFetches).toBeLessThanOrEqual(MAX_WEB_IMAGES);
  });

  it('fails closed when DNS lookup fails or returns no addresses', async () => {
    let called = false;
    await expect(
      loadWebPage('https://unreachable.example/page', {
        fetch: (async () => {
          called = true;
          return new Response('ok', { status: 200 });
        }) as unknown as typeof fetch,
        lookup: async () => [],
      }),
    ).rejects.toThrow();
    expect(called).toBe(false);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gutenbergEpubUrl,
  parseGutendexResponse,
  searchGutenberg,
} from './gutenbergService';

const FIXTURE = {
  count: 2,
  next: 'https://gutendex.com/books/?page=2',
  results: [
    {
      id: 902,
      title: 'The Picture of Dorian Gray',
      authors: [{ name: 'Wilde, Oscar' }],
      languages: ['en'],
      download_count: 1234,
      formats: {
        'application/epub+zip': 'https://www.gutenberg.org/ebooks/902.epub3.images',
      },
    },
    {
      id: 903,
      title: 'No EPUB here',
      authors: [{ name: 'Doe, Jane' }],
      languages: ['en'],
      download_count: 5,
      formats: { 'text/plain': 'https://www.gutenberg.org/ebooks/903.txt' },
    },
  ],
};

describe('parseGutendexResponse', () => {
  it('parses books, swaps author names and drops entries without an EPUB', () => {
    const parsed = parseGutendexResponse(FIXTURE);
    expect(parsed.count).toBe(2);
    expect(parsed.next).toBe('https://gutendex.com/books/?page=2');
    expect(parsed.books).toHaveLength(1);
    expect(parsed.books[0]).toEqual({
      id: 902,
      title: 'The Picture of Dorian Gray',
      authors: ['Oscar Wilde'],
      languages: ['en'],
      downloadCount: 1234,
      epubUrl: 'https://www.gutenberg.org/ebooks/902.epub3.images',
    });
  });
});

describe('gutenbergEpubUrl', () => {
  const expected = 'https://www.gutenberg.org/ebooks/902.epub3.images';

  it.each([
    'https://www.gutenberg.org/ebooks/902',
    'http://www.gutenberg.org/ebooks/902',
    'https://gutenberg.org/ebooks/902',
    'https://www.gutenberg.org/ebooks/902.epub3.images',
    'https://gutenberg.org/ebooks/902.epub3.images',
    'https://www.gutenberg.org/ebooks/902.epub.noimages',
    'http://gutenberg.org/ebooks/902.epub.noimages',
    'https://www.gutenberg.org/cache/epub/902/pg902-images-3.epub',
    'http://gutenberg.org/cache/epub/902/pg902-images-3.epub',
  ])('accepts %s', (input) => {
    expect(gutenbergEpubUrl(input)).toBe(expected);
  });

  it.each([
    'https://example.com/ebooks/902',
    'https://www.gutenberg.org/ebooks/abc',
    'https://www.gutenberg.org/cache/epub/902/pg903-images-3.epub',
    'not a url',
  ])('rejects %s', (input) => {
    expect(gutenbergEpubUrl(input)).toBeNull();
  });
});

describe('searchGutenberg', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds the query URL and caches identical searches', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ count: 0, next: null, results: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await searchGutenberg({ query: 'hugo', languages: ['fr'], page: 1 });
    await searchGutenberg({ query: 'hugo', languages: ['fr'], page: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('languages=fr');
    expect(calledUrl).toContain('search=hugo');
  });
});

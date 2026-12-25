import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  __setCatalogRowsForTest,
  gutenbergEpubUrl,
  loadGutenbergEpub,
  parseCatalogCsv,
  parseGutendexResponse,
  searchCatalog,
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

const CATALOG_CSV = [
  'Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves',
  '11,Text,2004-02-01,"Les Misérables, Volume I\nPart One",fr; en,"Hugo, Victor, 1802-1885",Fiction,,',
  '1342,Text,1998-07-01,Pride and Prejudice,en,"Austen, Jane, 1775-1817 [Translator]; Doe, John, 1900-",Fiction,,',
  '20,Audio,2001-01-01,"Some, ""Quoted"" Title",en,"Smith, John, -1885",,,' ,
].join('\r\n');

describe('parseCatalogCsv', () => {
  it('parses RFC-4180 quotes, newlines, languages and authors and drops non-Text rows', () => {
    const rows = parseCatalogCsv(CATALOG_CSV);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      id: 11,
      title: 'Les Misérables, Volume I\nPart One',
      authors: ['Victor Hugo'],
      languages: ['fr', 'en'],
    });
    expect(rows[1]).toEqual({
      id: 1342,
      title: 'Pride and Prejudice',
      authors: ['Jane Austen', 'John Doe'],
      languages: ['en'],
    });
  });

  it('parses an author with a trailing death-only date', () => {
    const csv = [
      'Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves',
      '99,Text,2001-01-01,Solo,en,"Smith, John, -1885",,,',
    ].join('\n');
    expect(parseCatalogCsv(csv)[0].authors).toEqual(['John Smith']);
  });
});

describe('searchCatalog', () => {
  const rows = parseCatalogCsv(CATALOG_CSV);

  it('matches accents-insensitively across title and authors', () => {
    const result = searchCatalog(rows, { query: 'miserables', languages: ['fr'] });
    expect(result.source).toBe('catalog');
    expect(result.count).toBe(1);
    expect(result.books[0]).toEqual({
      id: 11,
      title: 'Les Misérables, Volume I\nPart One',
      authors: ['Victor Hugo'],
      languages: ['fr', 'en'],
      downloadCount: 0,
      epubUrl: 'https://www.gutenberg.org/ebooks/11.epub3.images',
    });
    expect(result.next).toBeNull();
  });

  it('filters by language and returns empty queries in id order', () => {
    expect(searchCatalog(rows, { query: 'austen', languages: ['fr'] }).books).toEqual([]);
    const english = searchCatalog(rows, { query: '', languages: ['en'] });
    expect(english.books.map((book) => book.id)).toEqual([11, 1342]);
  });

  it('ranks title-start matches first and produces catalog paging tokens', () => {
    const many = Array.from({ length: 33 }, (_, index) => ({
      id: index + 1,
      title: index === 32 ? 'Zeta alpha' : 'Alpha book',
      authors: ['Author'],
      languages: ['en'],
    }));
    const first = searchCatalog(many, { query: 'alpha', page: 1 });
    expect(first.count).toBe(33);
    expect(first.books).toHaveLength(32);
    expect(first.books[0].id).toBe(1);
    expect(first.books[31].id).toBe(32);
    expect(first.next).toBe('catalog:2');

    const second = searchCatalog(many, { query: 'alpha', page: 2 });
    expect(second.books.map((book) => book.id)).toEqual([33]);
    expect(second.next).toBeNull();

    const ranked = searchCatalog(rows, { query: 'pride' });
    expect(ranked.books[0].title).toBe('Pride and Prejudice');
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

  it('falls back to the offline catalog when Gutendex rejects', async () => {
    __setCatalogRowsForTest([
      {
        id: 11,
        title: 'Les Misérables',
        authors: ['Victor Hugo'],
        languages: ['fr', 'en'],
      },
    ]);
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await searchGutenberg({ query: 'miserables', languages: ['fr'], page: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.source).toBe('catalog');
    expect(result.books).toHaveLength(1);
    expect(result.books[0]).toEqual({
      id: 11,
      title: 'Les Misérables',
      authors: ['Victor Hugo'],
      languages: ['fr', 'en'],
      downloadCount: 0,
      epubUrl: 'https://www.gutenberg.org/ebooks/11.epub3.images',
    });
  });

  it('rejects redirects to private addresses in loadGutenbergEpub', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:8080/internal.epub' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      loadGutenbergEpub('https://93.184.216.34/ebooks/11.epub3.images'),
    ).rejects.toThrow(/ローカル|プライベート/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts chunked oversized EPUB responses while streaming without buffering the full body', async () => {
    let chunksServed = 0;
    const chunk = new Uint8Array(1024 * 1024); // 1 MB
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksServed += 1;
        if (chunksServed > 150) {
          controller.close();
          return;
        }
        controller.enqueue(chunk);
      },
    });
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      loadGutenbergEpub('https://93.184.216.34/ebooks/11.epub3.images'),
    ).rejects.toThrow(/大きすぎ/);
    expect(chunksServed).toBeLessThan(120);
  });

  it('does not corrupt subsequent CSV rows when an unquoted field contains a mid-field quote', () => {
    const csv = [
      'Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves',
      '101,Text,2000-01-01,A 12" Ruler Guide,en,"Author, First",Subjects,PR,Shelves',
      '102,Text,2000-01-01,Second Book,fr,"Hugo, Victor",Subjects,PQ,Shelves',
    ].join('\n');
    const rows = parseCatalogCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].title).toBe('A 12" Ruler Guide');
    expect(rows[1].id).toBe(102);
    expect(rows[1].title).toBe('Second Book');
    expect(rows[1].authors).toEqual(['Victor Hugo']);
  });
});

import { describe, expect, it } from 'vitest';
import type { AozoraDocument, ScriptLine } from './types';
import {
  LONG_BOOK_LINES,
  TARGET_PART_LINES,
  splitBook,
  suggestedParts,
} from './splitBook';

function line(
  index: number,
  overrides: Partial<ScriptLine> = {},
): ScriptLine {
  return {
    id: `line-${index}`,
    index,
    type: 'narration',
    chapterIndex: 0,
    character: '',
    displayText: `line ${index}`,
    readingText: `line ${index}`,
    isParagraphEnd: false,
    ...overrides,
  };
}

function makeDoc(overrides: Partial<AozoraDocument> = {}): AozoraDocument {
  const count = overrides.lines?.length ?? 10;
  return {
    id: 'book',
    title: 'Book',
    author: 'Author',
    sourceType: 'sample',
    language: 'ja',
    lines: Array.from({ length: count }, (_, i) => line(i)),
    chapters: [],
    ...overrides,
  };
}

describe('splitBook constants and suggested parts', () => {
  it('exports the long book threshold and target size', () => {
    expect(LONG_BOOK_LINES).toBe(6000);
    expect(TARGET_PART_LINES).toBe(3000);
  });

  it('suggests two parts from 3000 lines and one below two lines', () => {
    expect(suggestedParts(0)).toBe(1);
    expect(suggestedParts(1)).toBe(1);
    expect(suggestedParts(2)).toBe(2);
    expect(suggestedParts(3000)).toBe(2);
    expect(suggestedParts(6000)).toBe(2);
    expect(suggestedParts(9000)).toBe(3);
    expect(suggestedParts(38000)).toBe(13);
  });
});

describe('splitBook cuts', () => {
  it('cuts at the even positions when nothing better is nearby', () => {
    const doc = makeDoc();
    const parts = splitBook(doc, 2);
    expect(parts.map((part) => part.lines.length)).toEqual([5, 5]);
    expect(parts[0].lines.map((l) => l.id)).toEqual([
      'line-0',
      'line-1',
      'line-2',
      'line-3',
      'line-4',
    ]);
    expect(parts[1].lines.map((l) => l.id)).toEqual([
      'line-5',
      'line-6',
      'line-7',
      'line-8',
      'line-9',
    ]);
  });

  it('prefers a chapter start within 20% of the part length', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 10 }, (_, i) =>
        line(i, { isParagraphEnd: i === 5 }),
      ),
      chapters: [{ index: 1, title: 'One', startLineIndex: 4 }],
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].lines).toHaveLength(4);
    expect(parts[1].lines).toHaveLength(6);
  });

  it('ignores a chapter start outside the 20% window', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 10 }, (_, i) =>
        line(i, { isParagraphEnd: i === 5 }),
      ),
      chapters: [{ index: 1, title: 'One', startLineIndex: 7 }],
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].lines).toHaveLength(6);
    expect(parts[1].lines).toHaveLength(4);
  });

  it('falls back to a line after a paragraph end within 50 lines', () => {
    const lines = Array.from({ length: 100 }, (_, i) =>
      line(i, { isParagraphEnd: i === 43 }),
    );
    const doc = makeDoc({ lines });
    const parts = splitBook(doc, 2);
    expect(parts[0].lines).toHaveLength(44);
    expect(parts[1].lines).toHaveLength(56);
  });

  it('ignores paragraph ends farther than 50 lines', () => {
    const lines = Array.from({ length: 400 }, (_, i) =>
      line(i, { isParagraphEnd: i === 100 }),
    );
    const doc = makeDoc({ lines });
    const parts = splitBook(doc, 2);
    expect(parts.map((part) => part.lines.length)).toEqual([200, 200]);
  });

  it('limits the number of parts to 2..min(50, line count)', () => {
    expect(splitBook(makeDoc({ lines: Array.from({ length: 10 }, (_, i) => line(i, { isParagraphEnd: true })) }), 1)).toHaveLength(2);
    expect(splitBook(makeDoc({ lines: Array.from({ length: 3 }, (_, i) => line(i, { isParagraphEnd: true })) }), 50)).toHaveLength(3);
    expect(splitBook(makeDoc({ lines: Array.from({ length: 100 }, (_, i) => line(i, { isParagraphEnd: true })) }), 100)).toHaveLength(50);
  });

  it('never makes an empty part and cuts strictly increase', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 7 }, (_, i) =>
        line(i, { isParagraphEnd: i === 0 || i === 1 }),
      ),
      chapters: [{ index: 1, title: 'One', startLineIndex: 0 }],
    });
    const parts = splitBook(doc, 6);
    expect(parts).toHaveLength(6);
    for (const part of parts) {
      expect(part.lines.length).toBeGreaterThan(0);
    }
    expect(parts.flatMap((part) => part.lines.map((l) => l.id))).toEqual(
      doc.lines.map((l) => l.id),
    );
  });
});

describe('splitBook metadata, lines and chapters', () => {
  it('copies metadata, numbers titles and ids, and leaves the input unchanged', () => {
    const doc = makeDoc({
      id: 'les-mis',
      title: 'Les Misérables',
      titleRomaji: 'Les Miserables',
      author: 'Victor Hugo',
      authorRomaji: 'Victor Hugo',
      sourceUrl: 'https://example.test/book',
      language: 'fr',
      colophon: 'Colophon',
      activeTranslationInfo: {
        en: { engine: 'gemini', model: 'm', createdAt: '2026-01-01T00:00:00.000Z' },
      },
      audioVersions: [
        {
          id: 'av-1',
          label: 'Narrator',
          createdAt: '2026-01-01T00:00:00.000Z',
          engine: 'voicevox',
          voiceId: '1',
          speed: 1,
        },
      ],
    });
    const before = JSON.stringify(doc);
    const parts = splitBook(doc, 3);
    expect(JSON.stringify(doc)).toBe(before);
    expect(parts.map((part) => part.id)).toEqual([
      'les-mis-part1',
      'les-mis-part2',
      'les-mis-part3',
    ]);
    expect(parts.map((part) => part.title)).toEqual([
      'Les Misérables (1/3)',
      'Les Misérables (2/3)',
      'Les Misérables (3/3)',
    ]);
    expect(parts[0].titleRomaji).toBe('Les Miserables (1/3)');
    for (const part of parts) {
      expect(part.author).toBe('Victor Hugo');
      expect(part.authorRomaji).toBe('Victor Hugo');
      expect(part.sourceUrl).toBe('https://example.test/book');
      expect(part.sourceType).toBe('sample');
      expect(part.language).toBe('fr');
      expect(part.colophon).toBe('Colophon');
      expect(part.activeTranslationInfo).toEqual(doc.activeTranslationInfo);
      expect(part.audioVersions).toEqual(doc.audioVersions);
      expect(part.activeTranslationInfo).not.toBe(doc.activeTranslationInfo);
      expect(part.audioVersions).not.toBe(doc.audioVersions);
    }
  });

  it('keeps every line exactly once in order and renumbers index and id', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 31 }, (_, i) =>
        line(i, {
          id: `id-${i}`,
          index: i,
          translations: i % 2 === 0 ? { en: `t${i}` } : undefined,
          chapterIndex: 1,
        }),
      ),
      chapters: [{ index: 1, title: 'Only', startLineIndex: 0 }],
    });
    const parts = splitBook(doc, 4);
    const flatIds = parts.flatMap((part) => part.lines.map((l) => l.id));
    expect(flatIds).toEqual(doc.lines.map((l) => l.id));
    for (const part of parts) {
      expect(part.lines.map((l) => l.index)).toEqual(
        part.lines.map((_, i) => i),
      );
    }
    const translated = parts.flatMap((part) =>
      part.lines.filter((l) => l.translations?.en).map((l) => l.translations?.en),
    );
    expect(translated).toEqual(
      doc.lines.filter((l) => l.translations?.en).map((l) => l.translations?.en),
    );
  });

  it('starts a part in the middle of a chapter with that chapter as its first', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 12 }, (_, i) =>
        line(i, { chapterIndex: i < 4 ? 1 : i < 8 ? 2 : 3 }),
      ),
      chapters: [
        { index: 1, title: 'One', startLineIndex: 0 },
        { index: 2, title: 'Two', startLineIndex: 4 },
        { index: 3, title: 'Three', startLineIndex: 8 },
      ],
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].lines).toHaveLength(6);
    expect(parts[0].chapters).toEqual([
      { index: 1, title: 'One', startLineIndex: 0 },
      { index: 2, title: 'Two', startLineIndex: 4 },
    ]);
    expect(parts[0].lines.map((l) => l.chapterIndex)).toEqual([
      1, 1, 1, 1, 2, 2,
    ]);
    expect(parts[1].chapters).toEqual([
      { index: 1, title: 'Two', startLineIndex: 0 },
      { index: 2, title: 'Three', startLineIndex: 2 },
    ]);
    expect(parts[1].lines.map((l) => l.chapterIndex)).toEqual([
      1, 1, 2, 2, 2, 2,
    ]);
  });

  it('keeps chapters and chapterIndex unchanged for a book without chapters', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 8 }, (_, i) =>
        line(i, { chapterIndex: i === 0 ? 0 : i < 4 ? 5 : 9 }),
      ),
      chapters: [],
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].chapters).toEqual([]);
    expect(parts[1].chapters).toEqual([]);
    expect(parts[0].lines.map((l) => l.chapterIndex)).toEqual([0, 5, 5, 5]);
    expect(parts[1].lines.map((l) => l.chapterIndex)).toEqual([9, 9, 9, 9]);
  });
});

describe('splitBook images and versions', () => {
  it('puts images at both ends in the right part and shifts beforeLine', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 6 }, (_, i) => line(i)),
      images: [
        { file: 'aaaaaaaaaaaaaaaaaaaaaaaa.jpg', beforeLine: 0 },
        { file: 'bbbbbbbbbbbbbbbbbbbbbbbb.jpg', beforeLine: 3 },
        { file: 'cccccccccccccccccccccccc.jpg', beforeLine: 6 },
      ],
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].images).toEqual([
      { file: 'aaaaaaaaaaaaaaaaaaaaaaaa.jpg', beforeLine: 0 },
    ]);
    expect(parts[1].images).toEqual([
      { file: 'bbbbbbbbbbbbbbbbbbbbbbbb.jpg', beforeLine: 0 },
      { file: 'cccccccccccccccccccccccc.jpg', beforeLine: 3 },
    ]);
  });

  it('omits images when the book has none', () => {
    const parts = splitBook(makeDoc(), 2);
    expect(parts[0].images).toBeUndefined();
    expect(parts[1].images).toBeUndefined();
  });

  it('splits and shifts translation versions, dropping empty versions', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 6 }, (_, i) => line(i)),
      translationVersions: {
        en: [
          {
            id: 'v1',
            label: 'First',
            createdAt: '2026-01-01T00:00:00.000Z',
            engine: 'gemini',
            texts: { 0: 'zero', 1: 'one', 3: 'three', 5: 'five' },
          },
          {
            id: 'v2',
            label: 'Only first half',
            createdAt: '2026-01-02T00:00:00.000Z',
            engine: 'openai',
            texts: { 0: 'a', 2: 'b' },
          },
          {
            id: 'v3',
            label: 'Out of range',
            createdAt: '2026-01-03T00:00:00.000Z',
            engine: 'openai',
            texts: { 9: 'never' },
          },
        ],
        fr: [
          {
            id: 'fr1',
            label: 'French',
            createdAt: '2026-01-04T00:00:00.000Z',
            engine: 'deepl',
            texts: { 4: 'quatre' },
          },
        ],
      },
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].translationVersions).toEqual({
      en: [
        {
          id: 'v1',
          label: 'First',
          createdAt: '2026-01-01T00:00:00.000Z',
          engine: 'gemini',
          texts: { 0: 'zero', 1: 'one' },
        },
        {
          id: 'v2',
          label: 'Only first half',
          createdAt: '2026-01-02T00:00:00.000Z',
          engine: 'openai',
          texts: { 0: 'a', 2: 'b' },
        },
      ],
    });
    expect(parts[1].translationVersions).toEqual({
      en: [
        {
          id: 'v1',
          label: 'First',
          createdAt: '2026-01-01T00:00:00.000Z',
          engine: 'gemini',
          texts: { 0: 'three', 2: 'five' },
        },
      ],
      fr: [
        {
          id: 'fr1',
          label: 'French',
          createdAt: '2026-01-04T00:00:00.000Z',
          engine: 'deepl',
          texts: { 1: 'quatre' },
        },
      ],
    });
  });

  it('drops translationVersions entirely when all versions are left empty', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 4 }, (_, i) => line(i)),
      translationVersions: {
        en: [
          {
            id: 'v1',
            label: 'Tiny',
            createdAt: '2026-01-01T00:00:00.000Z',
            engine: 'gemini',
            texts: { 0: 'zero' },
          },
        ],
      },
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].translationVersions).toBeDefined();
    expect(parts[1].translationVersions).toBeUndefined();
  });

  it('keeps active translations on the lines they belong to', () => {
    const doc = makeDoc({
      lines: Array.from({ length: 4 }, (_, i) =>
        line(i, { translations: { en: `en-${i}` } }),
      ),
    });
    const parts = splitBook(doc, 2);
    expect(parts[0].lines.map((l) => l.translations?.en)).toEqual(['en-0', 'en-1']);
    expect(parts[1].lines.map((l) => l.translations?.en)).toEqual(['en-2', 'en-3']);
  });
});

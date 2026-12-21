import { describe, expect, it } from 'vitest';
import type { AozoraDocument } from './types';
import { mergePartialTranslations } from './translationPartial';

function makeDoc(): AozoraDocument {
  return {
    id: 'doc',
    title: 'Test',
    author: 'Author',
    sourceType: 'sample',
    language: 'ja',
    chapters: [],
    lines: [
      {
        id: 'l0',
        index: 0,
        type: 'narration',
        chapterIndex: 0,
        character: '',
        displayText: 'こんにちは',
        readingText: 'こんにちは',
        translations: { en: 'Hello' },
        isParagraphEnd: true,
      },
      {
        id: 'l1',
        index: 1,
        type: 'narration',
        chapterIndex: 0,
        character: '',
        displayText: 'さようなら',
        readingText: 'さようなら',
        isParagraphEnd: true,
      },
    ],
  };
}

describe('mergePartialTranslations', () => {
  it('merges new translations without mutating the document or other languages', () => {
    const doc = makeDoc();
    const next = mergePartialTranslations(doc, 'fr', { 0: 'Bonjour', 1: 'Au revoir' });
    expect(next).not.toBe(doc);
    expect(next.lines[0].translations).toEqual({ en: 'Hello', fr: 'Bonjour' });
    expect(next.lines[1].translations).toEqual({ fr: 'Au revoir' });
    expect(doc.lines[0].translations).toEqual({ en: 'Hello' });
    expect(doc.lines[1].translations).toBeUndefined();
  });

  it('is idempotent and ignores empty values', () => {
    const doc = makeDoc();
    const once = mergePartialTranslations(doc, 'en', { 0: 'Hello', 1: 'Goodbye' });
    const twice = mergePartialTranslations(once, 'en', { 0: 'Hello', 1: 'Goodbye' });
    expect(twice).toBe(once);
    expect(mergePartialTranslations(once, 'en', { 1: '   ' })).toBe(once);
  });
});

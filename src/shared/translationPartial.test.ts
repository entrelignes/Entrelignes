import { describe, expect, it } from 'vitest';
import type { AozoraDocument } from './types';
import {
  bookLeaveJobAction,
  isProgressForBook,
  mergePartialTranslations,
  mergePartialTranslationsForBook,
  shouldPublishPrepareAudio,
} from './translationPartial';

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

  it('ignores partial translations that belong to another book', () => {
    const bookB = { ...makeDoc(), id: 'book-b' };
    expect(isProgressForBook('book-a', 'book-b')).toBe(false);
    expect(isProgressForBook('book-b', 'book-b')).toBe(true);
    expect(isProgressForBook('book-a', null)).toBe(false);
    const unchanged = mergePartialTranslationsForBook(bookB, 'book-a', 'fr', {
      0: 'From Book A',
    });
    expect(unchanged).toBe(bookB);
    expect(unchanged?.lines[0].translations?.fr).toBeUndefined();

    const merged = mergePartialTranslationsForBook(bookB, 'book-b', 'fr', {
      0: 'From Book B',
    });
    expect(merged?.lines[0].translations?.fr).toBe('From Book B');
  });

  it('guards audio preparation UI updates against book switches and chooses leave action', () => {
    expect(shouldPublishPrepareAudio('book-a', 'book-a')).toBe(true);
    expect(shouldPublishPrepareAudio('book-a', 'book-b')).toBe(false);
    expect(shouldPublishPrepareAudio('book-a', null)).toBe(false);

    expect(bookLeaveJobAction({ translationActive: false, audioActive: false })).toBe('none');
    expect(bookLeaveJobAction({ translationActive: true, audioActive: false })).toBe('translation');
    expect(bookLeaveJobAction({ translationActive: false, audioActive: true })).toBe('audio');
    expect(bookLeaveJobAction({ translationActive: true, audioActive: true })).toBe('both');
  });
});

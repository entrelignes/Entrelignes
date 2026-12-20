import { describe, expect, it } from 'vitest';
import { bookLanguage, isJapaneseBook, normalizeLanguageTag } from './bookLanguage';

describe('bookLanguage', () => {
  it('normalizes BCP-47 tags to primary subtags', () => {
    expect(normalizeLanguageTag('en-US')).toBe('en');
    expect(normalizeLanguageTag('FR')).toBe('fr');
    expect(normalizeLanguageTag('')).toBeUndefined();
    expect(normalizeLanguageTag(undefined)).toBeUndefined();
    expect(normalizeLanguageTag(null)).toBeUndefined();
  });

  it('defaults to ja when language is absent', () => {
    expect(bookLanguage(undefined)).toBe('ja');
    expect(bookLanguage(null)).toBe('ja');
    expect(bookLanguage({})).toBe('ja');
    expect(bookLanguage({ language: 'en-GB' })).toBe('en');
  });

  it('detects Japanese books', () => {
    expect(isJapaneseBook(undefined)).toBe(true);
    expect(isJapaneseBook({ language: 'ja' })).toBe(true);
    expect(isJapaneseBook({ language: 'en' })).toBe(false);
  });
});

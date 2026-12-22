import { describe, expect, it } from 'vitest';
import { archiveReplacedTranslations } from './bookVersions';
import type { AozoraDocument } from './types';

const doc = {
  id: 'b',
  title: 'T',
  author: 'A',
  lines: [
    { index: 0, translations: { fr: 'un' } },
    { index: 1, translations: { fr: 'deux' } },
  ],
  activeTranslationInfo: { fr: { engine: 'gemini', createdAt: '2026-12-12T00:00:00.000Z' } },
} as unknown as AozoraDocument;

describe('archiveReplacedTranslations', () => {
  it('keeps the present translation as a version', () => {
    const next = archiveReplacedTranslations(doc, ['fr', 'en']);
    expect(next.translationVersions?.fr).toHaveLength(1);
    expect(next.translationVersions?.fr[0].texts).toEqual({ 0: 'un', 1: 'deux' });
    expect(next.translationVersions?.fr[0].label).toBe('gemini · 2026-12-12');
    expect(next.translationVersions?.en).toBeUndefined();
  });
  it('returns the same document when nothing is translated', () => {
    expect(archiveReplacedTranslations(doc, ['en'])).toBe(doc);
  });
});

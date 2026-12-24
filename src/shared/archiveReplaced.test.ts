import { describe, expect, it } from 'vitest';
import {
  archiveReplacedTranslations,
  beginReplaceTranslation,
  finishReplaceTranslation,
} from './bookVersions';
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

describe('beginReplaceTranslation / finishReplaceTranslation', () => {
  it('archives the old translation while keeping active lines intact, and drops the archive only on completion', () => {
    const { doc: staged, archiveId } = beginReplaceTranslation(doc, 'fr', 'old fr');
    expect(archiveId).toBeTruthy();
    // Active translations stay until the new ones arrive.
    expect(staged.lines[0].translations?.fr).toBe('un');
    expect(staged.lines[1].translations?.fr).toBe('deux');
    expect(staged.translationVersions?.fr).toHaveLength(1);
    expect(staged.translationVersions?.fr[0].id).toBe(archiveId);

    // If the redo fails or is cancelled, the archive stays.
    const onCancel = finishReplaceTranslation(staged, 'fr', archiveId, false);
    expect(onCancel.translationVersions?.fr).toHaveLength(1);
    expect(onCancel.lines[0].translations?.fr).toBe('un');

    // Only when the new translation completes is the temporary archive removed.
    const onComplete = finishReplaceTranslation(staged, 'fr', archiveId, true);
    expect(onComplete.translationVersions?.fr).toBeUndefined();
  });
});

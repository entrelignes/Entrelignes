import { describe, expect, it } from 'vitest';
import type { AozoraDocument, ScriptLine } from './types';
import {
  archiveActiveTranslation,
  deleteTranslationVersion,
  hasActiveTranslation,
  removeActiveTranslation,
  removeLanguageTranslations,
  restoreTranslationVersion,
} from './bookVersions';

function line(index: number, translations?: Record<string, string>): ScriptLine {
  return {
    id: `line-${index}`,
    index,
    type: 'narration',
    chapterIndex: 0,
    character: '',
    displayText: `line ${index}`,
    readingText: `line ${index}`,
    translations,
    isParagraphEnd: true,
  };
}

function makeDoc(overrides: Partial<AozoraDocument> = {}): AozoraDocument {
  return {
    id: 'doc-1',
    title: 'Book',
    author: 'Author',
    sourceType: 'sample',
    language: 'ja',
    activeTranslationInfo: {
      en: { engine: 'gemini', model: 'gemini-2.5-flash', createdAt: '2026-12-21T10:00:00.000Z' },
    },
    lines: [line(0, { en: 'Hello' }), line(1, { en: 'World' }), line(2)],
    chapters: [],
    ...overrides,
  };
}

describe('bookVersions', () => {
  it('archives active translation into a new version and leaves the original untouched', () => {
    const doc = makeDoc();
    const next = archiveActiveTranslation(doc, 'en', 'Gemini flash');
    expect(next).not.toBe(doc);
    expect(next.translationVersions?.en).toHaveLength(1);
    expect(next.translationVersions?.en[0]).toMatchObject({
      label: 'Gemini flash',
      engine: 'gemini',
      model: 'gemini-2.5-flash',
      texts: { 0: 'Hello', 1: 'World' },
    });
    expect(next.lines[0].translations?.en).toBe('Hello');
    expect(doc.translationVersions).toBeUndefined();
  });

  it('is a no-op when there is no active text to archive', () => {
    const doc = makeDoc({ lines: [line(0), line(1, { fr: 'Bonjour' })] });
    const next = archiveActiveTranslation(doc, 'en', 'nothing');
    expect(next.translationVersions).toBeUndefined();
    expect(next.lines[0].translations?.en).toBeUndefined();
  });

  it('restores an archived version and keeps the previously active text as a version', () => {
    const doc = makeDoc();
    const archived = archiveActiveTranslation(doc, 'en', 'Old version');
    const versionId = archived.translationVersions!.en[0].id;

    const changed: AozoraDocument = {
      ...archived,
      activeTranslationInfo: {
        en: { engine: 'plamo', model: 'plamo-3-translate-8b', createdAt: '2026-12-22T10:00:00.000Z' },
      },
      lines: [
        { ...archived.lines[0], translations: { en: 'Hi there' } },
        { ...archived.lines[1], translations: { en: 'Everyone' } },
        archived.lines[2],
      ],
    };

    const restored = restoreTranslationVersion(changed, 'en', versionId);
    expect(restored.lines[0].translations?.en).toBe('Hello');
    expect(restored.lines[1].translations?.en).toBe('World');
    expect(restored.lines[2].translations?.en).toBeUndefined();
    expect(restored.activeTranslationInfo?.en).toMatchObject({
      engine: 'gemini',
      model: 'gemini-2.5-flash',
    });
    expect(restored.translationVersions?.en).toHaveLength(1);
    expect(restored.translationVersions?.en[0]).toMatchObject({
      engine: 'plamo',
      model: 'plamo-3-translate-8b',
      texts: { 0: 'Hi there', 1: 'Everyone' },
    });
    // Previous document is not mutated.
    expect(changed.lines[0].translations?.en).toBe('Hi there');
    expect(changed.translationVersions?.en).toHaveLength(1);
  });

  it('deletes an archived version', () => {
    const doc = makeDoc();
    const archived = archiveActiveTranslation(doc, 'en', 'v1');
    const id = archived.translationVersions!.en[0].id;
    const deleted = deleteTranslationVersion(archived, 'en', id);
    expect(deleted.translationVersions).toBeUndefined();
    expect(archived.translationVersions?.en).toHaveLength(1);
  });

  it('removes active translation text and its info', () => {
    const doc = makeDoc();
    const archived = archiveActiveTranslation(doc, 'en', 'v1');
    const removed = removeActiveTranslation(archived, 'en');
    expect(hasActiveTranslation(removed, 'en')).toBe(false);
    expect(removed.lines.every((l) => l.translations?.en === undefined)).toBe(true);
    expect(removed.activeTranslationInfo).toBeUndefined();
    expect(removed.translationVersions?.en).toHaveLength(1);
    expect(hasActiveTranslation(archived, 'en')).toBe(true);
  });

  it('removes a language entirely including archived versions', () => {
    const doc = makeDoc({ lines: [line(0, { en: 'Hello', fr: 'Bonjour' })] });
    const archived = archiveActiveTranslation(doc, 'en', 'v1');
    const removed = removeLanguageTranslations(archived, 'en');
    expect(removed.translationVersions?.en).toBeUndefined();
    expect(removed.activeTranslationInfo?.en).toBeUndefined();
    expect(removed.lines[0].translations?.fr).toBe('Bonjour');
  });
});

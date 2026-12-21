import { describe, expect, it } from 'vitest';
import {
  getHelpTopics,
  helpLocaleFor,
  HELP_TOPIC_IDS,
  searchHelpTopics,
  type HelpLocale,
} from './helpContent';

const LOCALES: HelpLocale[] = ['en', 'fr', 'ja'];

describe('helpContent', () => {
  it('has the same topic ids in English, French and Japanese', () => {
    for (const locale of LOCALES) {
      const topics = getHelpTopics(locale);
      expect(topics.map((topic) => topic.id), locale).toEqual([...HELP_TOPIC_IDS]);
    }
  });

  it('has no empty section and no empty text in any language', () => {
    for (const locale of LOCALES) {
      for (const topic of getHelpTopics(locale)) {
        expect(topic.title.trim().length, `${locale}/${topic.id} title`).toBeGreaterThan(0);
        expect(topic.sections.length, `${locale}/${topic.id} sections`).toBeGreaterThan(0);
        for (const [index, section] of topic.sections.entries()) {
          const path = `${locale}/${topic.id}/section ${index + 1}`;
          if (section.heading !== undefined) {
            expect(section.heading.trim().length, `${path} heading`).toBeGreaterThan(0);
          }
          expect(Array.isArray(section.paragraphs), `${path} paragraphs`).toBe(true);
          expect(section.paragraphs.length, `${path} paragraphs`).toBeGreaterThan(0);
          for (const paragraph of section.paragraphs) {
            expect(paragraph.trim().length, `${path} empty paragraph`).toBeGreaterThan(0);
          }
          for (const step of section.steps ?? []) {
            expect(step.trim().length, `${path} empty step`).toBeGreaterThan(0);
          }
          for (const line of section.code ?? []) {
            expect(line.trim().length, `${path} empty code line`).toBeGreaterThan(0);
          }
          const hasContent =
            section.paragraphs.length > 0 ||
            (section.steps?.length ?? 0) > 0 ||
            (section.code?.length ?? 0) > 0;
          expect(hasContent, `${path} is empty`).toBe(true);
        }
      }
    }
  });

  it('falls back to English for other UI languages', () => {
    expect(helpLocaleFor('zh')).toBe('en');
    expect(helpLocaleFor('fr-CA')).toBe('en');
    expect(helpLocaleFor('fr')).toBe('fr');
    expect(helpLocaleFor('ja')).toBe('ja');
    expect(getHelpTopics('de')).toEqual(getHelpTopics('en'));
  });

  it('searches titles, paragraphs, steps and code', () => {
    const topics = getHelpTopics('en');
    expect(searchHelpTopics(topics, 'glossary').map((topic) => topic.id)).toContain('translations');
    expect(searchHelpTopics(topics, 'ollama pull').map((topic) => topic.id)).toContain('local-tools');
    expect(searchHelpTopics(topics, 'zzzz-no-match')).toEqual([]);
  });
});

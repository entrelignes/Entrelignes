import { describe, expect, it } from 'vitest';
import {
  buildNotesPrompt,
  buildNotesTemplate,
  getNotesSectionHeadings,
  notesLanguageName,
} from './bookNotesTemplate';

describe('bookNotesTemplate', () => {
  it('builds a Markdown template with localised headings', () => {
    const en = buildNotesTemplate('en');
    expect(en).toContain('## About the author');
    expect(en).toContain('## How it begins (no spoilers)');
    expect(en).toContain('## Sources');

    const fr = buildNotesTemplate('fr');
    expect(fr).toContain('## À propos de l’auteur');
    expect(fr).toContain('## Comment commence l’histoire (sans spoilers)');

    const ja = buildNotesTemplate('ja');
    expect(ja).toContain('## 著者について');
    expect(ja).toContain('## 物語のはじまり（ネタバレなし）');

    expect(buildNotesTemplate('es')).toContain('## Sobre el autor');
    expect(buildNotesTemplate('de')).toContain('## Über den Autor');
  });

  it('falls back to English headings for other languages', () => {
    expect(getNotesSectionHeadings('pt')).toEqual(getNotesSectionHeadings('en'));
  });

  it('builds a ready AI prompt with title, author, language, sections and no-spoiler rule', () => {
    const prompt = buildNotesPrompt({
      title: 'The Book',
      author: 'Jane Doe',
      language: 'ja',
      targetLanguage: 'fr',
    });
    expect(prompt).toContain('The Book');
    expect(prompt).toContain('Jane Doe');
    expect(prompt).toContain('ja');
    expect(prompt).toContain('À propos de l’auteur');
    expect(prompt).toContain('Personnages principaux');
    expect(prompt.toLowerCase()).toContain('no spoilers');
    expect(prompt).toContain('answer in Markdown in français');
    expect(notesLanguageName('en')).toBe('English');
  });
});

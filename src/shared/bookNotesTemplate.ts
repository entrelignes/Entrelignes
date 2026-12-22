export const NOTES_SECTION_KEYS = [
  'aboutAuthor',
  'bookInItsTime',
  'goodToKnow',
  'mainCharacters',
  'howItBegins',
  'sources',
] as const;

export type NotesSectionKey = (typeof NOTES_SECTION_KEYS)[number];

export type NotesTemplateLanguage = 'en' | 'fr' | 'ja' | 'es' | 'de';

type SectionHeadings = Record<NotesSectionKey, string>;

export const NOTES_SECTION_HEADINGS: Record<NotesTemplateLanguage, SectionHeadings> = {
  en: {
    aboutAuthor: 'About the author',
    bookInItsTime: 'The book in its time',
    goodToKnow: 'Good to know',
    mainCharacters: 'Main characters',
    howItBegins: 'How it begins (no spoilers)',
    sources: 'Sources',
  },
  fr: {
    aboutAuthor: 'À propos de l’auteur',
    bookInItsTime: 'Le livre dans son époque',
    goodToKnow: 'Bon à savoir',
    mainCharacters: 'Personnages principaux',
    howItBegins: 'Comment commence l’histoire (sans spoilers)',
    sources: 'Sources',
  },
  ja: {
    aboutAuthor: '著者について',
    bookInItsTime: '時代背景',
    goodToKnow: '知っておくとよいこと',
    mainCharacters: '主な登場人物',
    howItBegins: '物語のはじまり（ネタバレなし）',
    sources: '出典',
  },
  es: {
    aboutAuthor: 'Sobre el autor',
    bookInItsTime: 'El libro en su época',
    goodToKnow: 'Conviene saber',
    mainCharacters: 'Personajes principales',
    howItBegins: 'Cómo empieza (sin spoilers)',
    sources: 'Fuentes',
  },
  de: {
    aboutAuthor: 'Über den Autor',
    bookInItsTime: 'Das Buch in seiner Zeit',
    goodToKnow: 'Gut zu wissen',
    mainCharacters: 'Hauptfiguren',
    howItBegins: 'Wie es beginnt (ohne Spoiler)',
    sources: 'Quellen',
  },
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  fr: 'français',
  ja: '日本語',
  es: 'español',
  de: 'Deutsch',
  zh: '中文',
  ko: '한국어',
  it: 'italiano',
  pt: 'português',
};

/** Templates exist for these languages; other languages fall back to English headings. */
export function notesTemplateLanguage(lang: string): NotesTemplateLanguage {
  const base = String(lang ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  if (base === 'en' || base === 'fr' || base === 'ja' || base === 'es' || base === 'de') {
    return base;
  }
  return 'en';
}

export function notesLanguageName(lang: string): string {
  const base = String(lang ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  if (LANGUAGE_NAMES[base]) return LANGUAGE_NAMES[base];
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(base);
    if (name) return name;
  } catch {
    // fall through
  }
  return base ? base.toUpperCase() : 'English';
}

export function getNotesSectionHeadings(lang: string): string[] {
  const templateLang = notesTemplateLanguage(lang);
  return NOTES_SECTION_KEYS.map((key) => NOTES_SECTION_HEADINGS[templateLang][key]);
}

export function buildNotesTemplate(lang: string): string {
  const headings = getNotesSectionHeadings(lang);
  return `${headings.map((heading) => `## ${heading}\n`).join('\n')}`;
}

export interface NotesPromptOptions {
  title: string;
  author: string;
  /** Language of the book itself (e.g. 'ja', 'en'). */
  language: string;
  /** Language the notes should be written in. Defaults to the book language. */
  targetLanguage?: string;
}

export function buildNotesPrompt(opts: NotesPromptOptions): string {
  const targetCode = (opts.targetLanguage || opts.language || 'en').trim();
  const targetName = notesLanguageName(targetCode);
  const headings = getNotesSectionHeadings(targetCode);
  const bookLanguage = notesLanguageName(opts.language || targetCode);
  return [
    'Write reading notes to help a reader get into a book.',
    '',
    `Title: ${opts.title}`,
    `Author: ${opts.author}`,
    `Book language: ${bookLanguage} (${opts.language || targetCode})`,
    '',
    `Write the notes in ${targetName}, in Markdown, in about one page.`,
    'Use these sections with these headings:',
    ...headings.map((heading) => `- ${heading}`),
    '',
    'Rules:',
    '- Do not reveal the plot, the twists or the ending. No spoilers: stop before anything that would spoil the reading.',
    '- Explain the author, the historical context, useful facts, the main characters and how the story begins.',
    '- Only state facts you are confident about, and list your sources in the last section.',
    `- Please answer in Markdown in ${targetName}.`,
  ].join('\n');
}

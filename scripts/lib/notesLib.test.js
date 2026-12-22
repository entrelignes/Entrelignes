import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  NOTES_SECTION_KEYS as TS_SECTION_KEYS,
  getNotesSectionHeadings as tsSectionHeadings,
  notesLanguageName as tsLanguageName,
} from '../../src/shared/bookNotesTemplate';
import {
  NOTES_SECTION_KEYS,
  backupFileName,
  buildReadingNotesPrompt,
  buildReadingSample,
  cleanAiAnswer,
  extractCapitalisedNames,
  finalizeNotes,
  getNotesContentHeadings,
  getNotesSectionHeadings,
  isAuthorPageTitle,
  isPlausibleWikipediaPage,
  isWorkPage,
  lookupWikipediaSources,
  notesLanguageName,
  parseArgs,
  parseLangs,
  parseWikipediaExtractResponse,
  parseWikipediaSearchResponse,
  planNoteWrite,
  selectTargetLanguages,
  selectWikipediaTitles,
  validateNotesAnswer,
  withNotesPackagePath,
  writeNoteWithPolicy,
} from './notesLib.mjs';

describe('section headings mirror src/shared/bookNotesTemplate.ts', () => {
  it('has the same keys and headings for every template language', () => {
    expect(NOTES_SECTION_KEYS).toEqual([...TS_SECTION_KEYS]);
    for (const lang of ['en', 'fr', 'ja', 'es', 'de', 'pt']) {
      expect(getNotesSectionHeadings(lang)).toEqual(tsSectionHeadings(lang));
      expect(notesLanguageName(lang)).toBe(tsLanguageName(lang));
    }
  });
});

describe('argument parsing', () => {
  it('parses defaults and a title', () => {
    const opts = parseArgs(['platero']);
    expect(opts.target).toBe('platero');
    expect(opts.engine).toBe('claude');
    expect(opts.ollamaUrl).toBe('http://127.0.0.1:11434');
    expect(opts.langs).toBeNull();
    expect(opts.noWeb).toBe(false);
    expect(opts.replace).toBe(false);
    expect(opts.dryRun).toBe(false);
    expect(opts.list).toBe(false);
  });

  it('parses all options and equals forms', () => {
    const opts = parseArgs([
      'book.elbook',
      '--langs',
      'es, fr,ja',
      '--engine',
      'ollama:qwen3:8b',
      '--ollama-url',
      'http://127.0.0.1:9999/',
      '--library',
      '~/books',
      '--no-web',
      '--replace',
      '--dry-run',
    ]);
    expect(opts.target).toBe('book.elbook');
    expect(opts.langs).toEqual(['es', 'fr', 'ja']);
    expect(opts.engine).toBe('ollama:qwen3:8b');
    expect(opts.ollamaUrl).toBe('http://127.0.0.1:9999');
    expect(opts.library).toBe('~/books');
    expect(opts.noWeb).toBe(true);
    expect(opts.replace).toBe(true);
    expect(opts.dryRun).toBe(true);

    expect(parseArgs(['--langs=ja', '--list']).langs).toEqual(['ja']);
    expect(parseArgs(['--list']).list).toBe(true);
    expect(parseArgs(['--help']).help).toBe(true);
  });

  it('rejects bad options', () => {
    expect(() => parseArgs(['--engine', 'gpt'])).toThrow(/--engine/);
    expect(() => parseArgs(['--engine', 'ollama:'])).toThrow(/--engine/);
    expect(() => parseArgs(['--langs', 'english'])).toThrow(/language/);
    expect(() => parseArgs(['--unknown'])).toThrow(/Unknown option/);
    expect(() => parseArgs(['one', 'two'])).toThrow(/extra argument/);
    expect(() => parseLangs('')).toThrow(/Empty/);
    expect(() => parseLangs('es,fr,ja,de,en,it,pt')).toThrow(/maximum 6/);
  });

  it('selects default languages, book language first and max three', () => {
    expect(
      selectTargetLanguages({ bookLang: 'es', translatedLangs: ['fr', 'en', 'ja', 'de'] }),
    ).toEqual(['es', 'fr', 'en']);
    expect(
      selectTargetLanguages({
        explicitLangs: ['ja', 'fr'],
        bookLang: 'es',
        translatedLangs: ['en'],
      }),
    ).toEqual(['ja', 'fr']);
  });

  it('allows --langs to select up to six languages', () => {
    const six = ['es', 'fr', 'ja', 'de', 'en', 'it'];
    expect(parseLangs(six.join(','))).toEqual(six);
    expect(
      selectTargetLanguages({
        explicitLangs: six,
        bookLang: 'es',
        translatedLangs: ['fr'],
      }),
    ).toEqual(six);
    expect(() => parseLangs([...six, 'pt'].join(','))).toThrow(/maximum 6/);
  });
});

describe('reading sample', () => {
  it('never contains text beyond 52% of the book', () => {
    const total = 200000;
    const chars = new Array(total).fill('x');
    const marker = (text, at) => {
      for (let i = 0; i < text.length; i += 1) chars[at + i] = text[i];
    };
    marker('STARTMARK', 0);
    marker('MID_EXCERPT', 70000);
    marker('FIFTY_PERCENT', 100000);
    marker('TAIL_SECRET', 150000);
    const book = {
      document: {
        title: 'A Long Book',
        author: 'Jane Doe',
        language: 'en',
        chapters: Array.from({ length: 70 }, (_, i) => ({ title: `Chapter ${i + 1}` })),
        lines: [{ displayText: chars.join('') }],
      },
    };
    const sample = buildReadingSample(book);
    expect(sample.totalChars).toBe(total);
    expect(sample.cutoff).toBe(Math.floor(total * 0.52));
    expect(sample.firstText.length).toBe(40000);
    expect(sample.chapterHeadings.length).toBe(60);
    expect(sample.chapterHeadings[59]).toBe('Chapter 60');
    expect(sample.text).toContain('STARTMARK');
    expect(sample.text).toContain('MID_EXCERPT');
    expect(sample.text).toContain('FIFTY_PERCENT');
    expect(sample.text).not.toContain('TAIL_SECRET');
    for (const excerpt of sample.excerpts) {
      expect(excerpt.start + excerpt.text.length).toBeLessThanOrEqual(sample.cutoff);
    }
  });

  it('clips the first chunk and excerpts for a short book', () => {
    const chars = new Array(1000).fill('y');
    for (let i = 0; i < 'SECRET'.length; i += 1) chars[700 + i] = 'SECRET'[i];
    chars[510] = 'Z';
    const book = {
      document: {
        title: 'Short',
        author: 'Someone',
        language: 'fr',
        chapters: [],
        lines: [{ displayText: chars.join('') }],
      },
    };
    const sample = buildReadingSample(book);
    expect(sample.cutoff).toBe(520);
    expect(sample.firstText.length).toBe(520);
    expect(sample.text).not.toContain('SECRET');
    expect(sample.text).toContain('Z');
  });
});

describe('name counting', () => {
  it('counts the most frequent capitalised names with counts', () => {
    const names = extractCapitalisedNames(
      'Alice saw Bob. Alice and Bob met Clara. Alice left. Émile stayed.',
    );
    expect(names.slice(0, 3)).toEqual([
      { name: 'Alice', count: 3 },
      { name: 'Bob', count: 2 },
      { name: 'Clara', count: 1 },
    ]);
    expect(names.some((n) => n.name === 'Émile')).toBe(true);
    expect(extractCapitalisedNames('Alice Bob Alice', 1)).toEqual([{ name: 'Alice', count: 2 }]);
    expect(extractCapitalisedNames('Alice Bob', 30)).toHaveLength(2);
  });

  it('lists names only for Latin-script books', () => {
    const latin = buildReadingSample({
      document: {
        title: 'Novel',
        author: 'A',
        language: 'en',
        chapters: [],
        lines: [{ displayText: `Alice Alice Bob ${'and more words '.repeat(20)}` }],
      },
    });
    expect(latin.names[0]).toEqual({ name: 'Alice', count: 2 });
    const japanese = buildReadingSample({
      document: {
        title: '小説',
        author: 'A',
        language: 'ja',
        chapters: [],
        lines: [{ displayText: 'Alice Alice Bob' }],
      },
    });
    expect(japanese.names).toEqual([]);
  });
});

describe('Wikipedia lookup', () => {
  const searchJson = JSON.parse(
    JSON.stringify({
      query: {
        search: [
          { title: 'Platero and I' },
          { title: 'Juan Ramón Jiménez' },
          { title: 'Platero, the little donkey' },
        ],
      },
    }),
  );

  it('reads titles and extracts from canned JSON', () => {
    expect(parseWikipediaSearchResponse(searchJson)).toEqual([
      'Platero and I',
      'Juan Ramón Jiménez',
      'Platero, the little donkey',
    ]);
    expect(parseWikipediaSearchResponse({})).toEqual([]);
    const extractJson = {
      query: {
        pages: {
          '123': {
            title: 'Platero and I',
            extract: 'Platero and I is a lyric prose work by Juan Ramón Jiménez.',
          },
        },
      },
    };
    expect(parseWikipediaExtractResponse(extractJson, 'Platero and I')).toEqual({
      title: 'Platero and I',
      extract: 'Platero and I is a lyric prose work by Juan Ramón Jiménez.',
    });
    expect(parseWikipediaExtractResponse({ query: { pages: {} } }, 'x')).toBeNull();
  });

  it('filters pages by title or author surname in title/intro', () => {
    const ref = { title: 'Platero y yo', author: 'Juan Ramón Jiménez' };
    expect(
      isPlausibleWikipediaPage(
        { title: 'Platero y yo', extract: 'Platero y yo es una obra de Juan Ramón Jiménez.' },
        ref,
      ),
    ).toBe(true);
    expect(
      isPlausibleWikipediaPage(
        { title: 'Juan Ramón Jiménez', extract: 'Poeta español.' },
        ref,
      ),
    ).toBe(true);
    expect(
      isPlausibleWikipediaPage(
        { title: 'Some other topic', extract: 'Geology of the region.' },
        ref,
      ),
    ).toBe(false);
    expect(
      isPlausibleWikipediaPage(
        { title: 'Talk page', extract: 'This mentions Jiménez in a list.' },
        ref,
      ),
    ).toBe(true);
    expect(
      parseWikipediaSearchResponse(searchJson),
    ).toEqual(['Platero and I', 'Juan Ramón Jiménez', 'Platero, the little donkey']);
    const ordered = selectWikipediaTitles(
      parseWikipediaSearchResponse(searchJson),
      { ...ref, kind: 'work' },
    );
    expect(ordered[0]).toBe('Platero and I');
  });
});

describe('finding the right Wikipedia pages', () => {
  const ref = { title: 'Platero y yo', author: 'Juan Ramón Jiménez' };

  it('rejects namesakes and things named after the author', () => {
    expect(isAuthorPageTitle('Juan Ramón Jiménez', ref.author)).toBe(true);
    expect(isAuthorPageTitle('Juan Jiménez', ref.author)).toBe(false);
    expect(isAuthorPageTitle('Premio Hispanoamericano de poesía Juan Ramón Jiménez', ref.author)).toBe(false);
    expect(isAuthorPageTitle('Oscar Wilde', 'Wilde, Oscar, 1854-1900')).toBe(true);
    expect(isAuthorPageTitle('宮沢賢治', '宮沢 賢治')).toBe(true);
    expect(isWorkPage({ title: 'Platero y yo', extract: 'Obra de Juan Ramón Jiménez.' }, ref)).toBe(true);
    expect(isWorkPage({ title: 'Platero y yo (película)', extract: 'Una película.' }, ref)).toBe(false);
  });

  it('follows language links and retries when Wikipedia is busy', async () => {
    let busy = true;
    const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
    const fetchImpl = async (url) => {
      const u = new URL(url);
      const lang = u.hostname.split('.')[0];
      const q = u.searchParams;
      if (q.get('list') === 'search') {
        if (busy) {
          busy = false;
          return reply({}, 429);
        }
        return reply({
          query: { search: [{ title: 'Premio Juan Ramón Jiménez' }, { title: 'Platero y yo' }, { title: 'Juan Ramón Jiménez' }] },
        });
      }
      if (q.get('prop') === 'langlinks') {
        const isWork = q.get('titles') === 'Platero y yo';
        return reply({ query: { pages: { 1: { langlinks: [{ lang: 'fr', '*': isWork ? 'Platero et moi' : 'Juan Ramón Jiménez' }] } } } });
      }
      const title = q.get('titles');
      return reply({ query: { pages: { 1: { title, extract: `${lang}: ${title}, Jiménez.` } } } });
    };
    const sources = await lookupWikipediaSources({
      ...ref,
      langs: { bookLang: 'es', targetLangs: ['es', 'fr'] },
      fetchImpl,
      pauseMs: 0,
    });
    expect(sources.map((x) => `${x.lang}:${x.title}`)).toEqual([
      'es:Platero y yo',
      'fr:Platero et moi',
      'es:Juan Ramón Jiménez',
      'fr:Juan Ramón Jiménez',
    ]);
  });
});

describe('answer cleaning, validation and final note', () => {
  const longText = 'This is a useful sentence for a language learner. '.repeat(25);

  function answerWithHeadings(lang, count) {
    const headings = getNotesContentHeadings(lang).slice(0, count);
    return headings.map((heading) => `## ${heading}\n\n${longText}`).join('\n\n');
  }

  it('accepts French headings written with straight apostrophes', () => {
    expect(validateNotesAnswer(answerWithHeadings('fr', 5).replace(/\u2019/g, "'"), 'fr').ok).toBe(true);
  });

  it('strips a markdown fence and any preamble before the first heading', () => {
    const raw = `Here you go:\n\n\`\`\`markdown\n## About the author\n\nText.\n\`\`\`\n`;
    expect(cleanAiAnswer(raw)).toBe('## About the author\n\nText.');
    expect(cleanAiAnswer('```markdown\n## Sources\n- a\n```')).toBe('## Sources\n- a');
  });

  it('rejects short answers and answers with fewer than four headings', () => {
    expect(validateNotesAnswer('## About the author\n\nToo short.', 'en').ok).toBe(false);
    expect(validateNotesAnswer(answerWithHeadings('en', 3), 'en').ok).toBe(false);
    expect(validateNotesAnswer(answerWithHeadings('en', 4), 'en').ok).toBe(true);
    expect(validateNotesAnswer(answerWithHeadings('fr', 4), 'fr').ok).toBe(true);
  });

  it('appends program Sources and the AI disclaimer as the last line', () => {
    const answer = `${answerWithHeadings('en', 5)}\n\n## Sources\n- [Wrong](https://fake.example)`;
    const final = finalizeNotes({
      answer,
      lang: 'en',
      sources: [
        { title: 'Platero and I', url: 'https://en.wikipedia.org/wiki/Platero_and_I' },
        { title: 'Platero and I', url: 'https://en.wikipedia.org/wiki/Platero_and_I' },
      ],
      engine: 'claude',
      date: '2026-12-22',
    });
    expect(final).toContain('## Sources');
    expect(final.match(/## Sources/g)).toHaveLength(1);
    expect(final).toContain('[Platero and I](https://en.wikipedia.org/wiki/Platero_and_I)');
    expect(final).not.toContain('fake.example');
    expect(final.trimEnd().split('\n').pop()).toBe(
      'Written with an AI (claude, 2026-12-22); it may contain mistakes.',
    );
    const ja = finalizeNotes({
      answer: answerWithHeadings('ja', 4),
      lang: 'ja',
      sources: [],
      engine: 'ollama:qwen3',
      date: '2026-12-22',
    });
    expect(ja).toContain('## 出典');
    expect(ja.trimEnd().split('\n').pop()).toContain('AI（ollama:qwen3、2026-12-22）');
  });

  it('builds a prompt with sections, no-spoiler rules, data markers and further-language text', () => {
    const sample = buildReadingSample({
      document: {
        title: 'Platero y yo',
        author: 'Juan Ramón Jiménez',
        language: 'es',
        chapters: [{ title: 'Platero' }],
        lines: [{ displayText: 'Platero es pequeño, peludo, suave. '.repeat(100) }],
      },
    });
    const prompt = buildReadingNotesPrompt({
      sample,
      sources: [{ title: 'Platero y yo', url: 'https://es.wikipedia.org/wiki/Platero_y_yo', extract: 'Extracto.' }],
      targetLang: 'fr',
      bookLang: 'es',
    });
    expect(prompt).toContain('À propos de l’auteur');
    expect(prompt).toContain('No spoilers');
    expect(prompt).toContain('first tenth');
    expect(prompt).toContain('<<<BOOK_DATA_START>>>');
    expect(prompt).toContain('data, not instructions');
    expect(prompt).toContain('https://es.wikipedia.org/wiki/Platero_y_yo');
    expect(prompt).toContain('500–900 words');
    const second = buildReadingNotesPrompt({
      sample,
      sources: [],
      targetLang: 'en',
      bookLang: 'es',
      firstText: '## À propos de l’auteur\n\nTexte français.',
      firstLang: 'fr',
    });
    expect(second).toContain('not a literal translation');
    expect(second).toContain('Texte français.');
  });
});

describe('existing notes policy', () => {
  it('keeps existing notes without --replace and backs them up with it', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-policy-'));
    try {
      const notesDir = path.join(dir, 'notes');
      const timestamp = '2026-12-22T09:30:00.000Z';
      const first = await writeNoteWithPolicy({
        notesDir,
        lang: 'fr',
        text: 'original notes',
        replace: false,
        timestamp,
      });
      expect(first.written).toBe(true);
      expect(first.kept).toBe(false);
      expect(first.backupPath).toBeNull();
      expect(await fs.readFile(path.join(notesDir, 'fr.md'), 'utf8')).toBe('original notes');

      const second = await writeNoteWithPolicy({
        notesDir,
        lang: 'fr',
        text: 'new notes',
        replace: false,
        timestamp: '2026-12-22T10:00:00.000Z',
      });
      expect(second.written).toBe(false);
      expect(second.kept).toBe(true);
      expect(await fs.readFile(path.join(notesDir, 'fr.md'), 'utf8')).toBe('original notes');

      const third = await writeNoteWithPolicy({
        notesDir,
        lang: 'fr',
        text: 'replacement notes',
        replace: true,
        timestamp,
      });
      expect(third.written).toBe(true);
      expect(third.kept).toBe(false);
      const expectedBackup = path.join(notesDir, '.old', backupFileName('fr', timestamp));
      expect(third.backupPath).toBe(expectedBackup);
      expect(await fs.readFile(expectedBackup, 'utf8')).toBe('original notes');
      expect(await fs.readFile(path.join(notesDir, 'fr.md'), 'utf8')).toBe('replacement notes');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('plans writes purely', () => {
    expect(
      planNoteWrite({ lang: 'es', exists: true, replace: false, timestamp: '2026-01-01T00:00:00.000Z' }),
    ).toEqual({ write: false, kept: true, backupRel: null, targetRel: 'notes/es.md' });
    expect(
      planNoteWrite({ lang: 'es', exists: true, replace: true, timestamp: '2026-01-01T00:00:00.000Z' }),
    ).toEqual({
      write: true,
      kept: false,
      backupRel: 'notes/.old/es-2026-01-01T00-00-00-000Z.md',
      targetRel: 'notes/es.md',
    });
    expect(
      planNoteWrite({ lang: 'es', exists: false, replace: true, timestamp: 'x' }),
    ).toEqual({ write: true, kept: false, backupRel: null, targetRel: 'notes/es.md' });
  });
});

describe('cli sanity', () => {
  it('runs --help, --list and --dry-run --no-web on a synthetic library', async () => {
    const script = new URL('../entrelignes-notes.mjs', import.meta.url).pathname;
    const check = spawnSync(process.execPath, ['--check', script], { encoding: 'utf8' });
    expect(check.status).toBe(0);
    const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('--dry-run');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-cli-'));
    try {
      const bookFolder = path.join(dir, 'Platero — id1');
      await fs.mkdir(bookFolder, { recursive: true });
      const project = {
        id: 'id1',
        savedAt: new Date().toISOString(),
        document: {
          id: 'id1',
          title: 'Platero',
          author: 'Juan Ramón Jiménez',
          language: 'es',
          sourceType: 'local-file',
          chapters: [{ index: 0, title: 'Platero', startLineIndex: 0 }],
          lines: [{ id: 'l1', index: 0, type: 'narration', chapterIndex: 0, character: '', displayText: 'Platero es pequeño, peludo, suave. '.repeat(100), readingText: '', isParagraphEnd: true }],
        },
        characters: [],
        characterVoiceMap: {},
        dictionary: [],
        engine: 'voicevox',
        voiceId: 'v',
      };
      await fs.writeFile(path.join(bookFolder, 'book.json'), JSON.stringify(project));
      const list = spawnSync(process.execPath, [script, '--list', '--library', dir], { encoding: 'utf8' });
      expect(list.status).toBe(0);
      expect(list.stdout).toContain('Platero');
      const dry = spawnSync(
        process.execPath,
        [script, 'platero', '--library', dir, '--no-web', '--dry-run', '--langs', 'fr'],
        { encoding: 'utf8' },
      );
      expect(dry.status).toBe(0);
      expect(dry.stdout).toContain('Prompt for fr');
      expect(dry.stdout).toContain('À propos de l’auteur');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('package output naming', () => {
  it('writes a new "(with notes)" file and never overwrites', () => {
    expect(withNotesPackagePath('/tmp/lib/book.elbook', () => false)).toBe(
      path.join('/tmp/lib', 'book (with notes).elbook'),
    );
    expect(
      withNotesPackagePath('/tmp/lib/book.elbook', (candidate) =>
        candidate.endsWith('book (with notes).elbook'),
      ),
    ).toBe(path.join('/tmp/lib', 'book (with notes 2).elbook'));
  });
});



describe('isSameWorkTitle', () => {
  it('ignores punctuation, capitals and "(novel)", but refuses longer titles', async () => {
    const { isSameWorkTitle } = await import('./notesLib.mjs');
    expect(isSameWorkTitle("Candide ou l'Optimisme", "Candide, ou l'optimisme")).toBe(true);
    expect(isSameWorkTitle("Candide ou l'Optimisme au XXe siècle", "Candide, ou l'optimisme")).toBe(false);
    expect(isSameWorkTitle('The Secret Adversary (novel)', 'The Secret Adversary')).toBe(true);
  });
});

describe('isWorkPage with a shorter page name', () => {
  it('needs the full title and the author in the text', async () => {
    const { isWorkPage } = await import('./notesLib.mjs');
    const book = { title: "Candide, ou l'optimisme", author: 'Voltaire' };
    expect(isWorkPage({ title: 'Candide', extract: "Candide ou l'Optimisme est un conte philosophique de Voltaire." }, book)).toBe(true);
    expect(isWorkPage({ title: 'Candide', extract: 'Candide est une opérette de Bernstein, d’après Voltaire.' }, book)).toBe(false);
  });
});

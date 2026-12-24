import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPlamoSystemBlock,
  choosePlamoModel,
  entrelignesGlossaryPath,
  glossaryFor,
  listPlamoModels,
  loadGlossaryEntries,
  parseGlossary,
  translateLinePlamo,
} from './plamoService';

const GB = 1024 ** 3;
const MODEL_2B = 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M';
const MODEL_8B = 'hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M';
const MODEL_31B = 'hf.co/pfnet/plamo-3-translate-31b-GGUF:Q4_K_M';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('plamoService system block', () => {
  it('builds the settings block with glossary entries and context', () => {
    expect(
      buildPlamoSystemBlock('ja', 'en', [['猫', 'cat'], ['犬', 'dog']], 'Title: Test — Author'),
    ).toBe(
      [
        '[plamo-translate]',
        'target_lang=en',
        'source_lang=ja',
        'glossary=猫 => cat',
        'glossary=犬 => dog',
        '---',
        'Title: Test — Author',
      ].join('\n'),
    );
  });

  it('keeps the --- line and omits the context part when context is empty', () => {
    expect(buildPlamoSystemBlock('ja', 'en', [])).toBe(
      ['[plamo-translate]', 'target_lang=en', 'source_lang=ja', '---'].join('\n'),
    );
    expect(buildPlamoSystemBlock('ja', 'en', [], '   ')).toBe(
      ['[plamo-translate]', 'target_lang=en', 'source_lang=ja', '---'].join('\n'),
    );
  });
});

describe('parseGlossary / glossaryFor', () => {
  const sample = [
    '# Shared glossary',
    'default => 既定',
    '',
    '[ja>en]',
    '猫 => cat',
    '猫耳 => cat ears',
    '[en>fr]',
    'cat => chat',
    '[ja>*]',
    '犬 => dog',
  ].join('\n');

  it('parses comments, default section, two sections and directions', () => {
    const entries = parseGlossary(sample);
    expect(entries).toHaveLength(5);
    expect(entries[0]).toEqual({
      sourceLang: '*',
      targetLang: '*',
      source: 'default',
      target: '既定',
    });
    expect(entries[1]).toEqual({
      sourceLang: 'ja',
      targetLang: 'en',
      source: '猫',
      target: 'cat',
    });
    expect(entries[3]).toEqual({
      sourceLang: 'en',
      targetLang: 'fr',
      source: 'cat',
      target: 'chat',
    });
    expect(entries[4]).toEqual({
      sourceLang: 'ja',
      targetLang: '*',
      source: '犬',
      target: 'dog',
    });
  });

  it('filters by direction and line text and puts longer source terms first', () => {
    const entries = parseGlossary(sample);
    expect(glossaryFor(entries, 'ja', 'en', 'cat 猫耳と犬')).toEqual([
      ['猫耳', 'cat ears'],
      ['猫', 'cat'],
      ['犬', 'dog'],
    ]);
    expect(glossaryFor(entries, 'ja', 'en', 'default')).toEqual([['default', '既定']]);
    expect(glossaryFor(entries, 'ja', 'en', 'cat')).toEqual([]);
  });
});

describe('choosePlamoModel', () => {
  it('prefers 8B on 48 GB when 2B/8B/31B are installed', () => {
    expect(choosePlamoModel([MODEL_2B, MODEL_8B, MODEL_31B], 48 * GB)).toBe(MODEL_8B);
  });

  it('prefers 31B on 256 GB', () => {
    expect(choosePlamoModel([MODEL_2B, MODEL_8B, MODEL_31B], 256 * GB)).toBe(MODEL_31B);
  });

  it('uses 2B on 16 GB when only 2B is installed', () => {
    expect(choosePlamoModel([MODEL_2B], 16 * GB)).toBe(MODEL_2B);
  });

  it('returns null when nothing is installed', () => {
    expect(choosePlamoModel([], 64 * GB)).toBeNull();
  });
});

describe('translateLinePlamo', () => {
  it('posts the Ollama chat request and strips a trailing plamo token', async () => {
    const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch = vi.fn(async (url: unknown, init?: RequestInit) => {
      captured.push({
        url: String(url),
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });
      return new Response(JSON.stringify({ message: { content: ' Hello world<|plamo:tag|> ' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    const result = await translateLinePlamo(
      'http://127.0.0.1:11434/',
      MODEL_8B,
      'こんにちは',
      'ja',
      'en',
      [['猫', 'cat']],
      'Title: Test — Author',
    );

    expect(result).toBe('Hello world');
    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe('http://127.0.0.1:11434/api/chat');
    const body = captured[0].body as {
      model: string;
      stream: boolean;
      keep_alive: string;
      options: { temperature: number; stop: string[] };
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe(MODEL_8B);
    expect(body.stream).toBe(false);
    expect(body.keep_alive).toBe('15m');
    expect(body.options.temperature).toBe(0);
    expect(body.options.stop).toEqual(['<|plamo:tag|>', '<|plamo:bos|>']);
    expect(body.messages).toEqual([
      {
        role: 'system',
        content: buildPlamoSystemBlock('ja', 'en', [['猫', 'cat']], 'Title: Test — Author'),
      },
      { role: 'user', content: 'こんにちは' },
    ]);
  });

  it('passes an AbortSignal timeout to listPlamoModels without adding one to translateLinePlamo', async () => {
    let listSignal: AbortSignal | null | undefined;
    let translateSignal: AbortSignal | null | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown, init?: RequestInit) => {
        if (String(url).endsWith('/api/tags')) {
          listSignal = init?.signal;
          return new Response(JSON.stringify({ models: [{ name: MODEL_8B }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        translateSignal = init?.signal;
        return new Response(JSON.stringify({ message: { content: 'ok' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const listed = await listPlamoModels('http://127.0.0.1:11434');
    expect(listed.connected).toBe(true);
    expect(listSignal).toBeInstanceOf(AbortSignal);

    await translateLinePlamo('http://127.0.0.1:11434', MODEL_8B, '猫', 'ja', 'en', [], 'Title');
    expect(translateSignal).toBeUndefined();
  });
});

describe('Entrelignes glossary path & personal info cleanup (#70)', () => {
  it('reads Entrelignes glossary.txt first and still reads legacy glossary as fallback with Entrelignes taking priority', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'entrelignes-glossary-'));
    try {
      const userDataDir = path.join(tmp, 'entrelignes');
      const legacyFile = path.join(tmp, 'legacy', 'glossary.txt');
      await fs.mkdir(userDataDir, { recursive: true });
      await fs.mkdir(path.dirname(legacyFile), { recursive: true });

      expect(entrelignesGlossaryPath(userDataDir)).toBe(path.join(userDataDir, 'glossary.txt'));

      // Only legacy file exists -> still read
      await fs.writeFile(legacyFile, '[ja>en]\n猫 => legacy cat\n犬 => legacy dog\n', 'utf8');
      const fromLegacy = await loadGlossaryEntries(userDataDir, legacyFile);
      expect(glossaryFor(fromLegacy, 'ja', 'en', '猫と犬')).toEqual([
        ['猫', 'legacy cat'],
        ['犬', 'legacy dog'],
      ]);

      // Entrelignes glossary added -> overrides matching keys while keeping non-conflicting legacy entries
      await fs.writeFile(
        path.join(userDataDir, 'glossary.txt'),
        '[ja>en]\n猫 => entrelignes cat\n鳥 => bird\n',
        'utf8',
      );
      const merged = await loadGlossaryEntries(userDataDir, legacyFile);
      expect(glossaryFor(merged, 'ja', 'en', '猫と犬と鳥')).toEqual([
        ['猫', 'entrelignes cat'],
        ['鳥', 'bird'],
        ['犬', 'legacy dog'],
      ]);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('removes personal workspace paths from dictionary scripts and LocalTranslate from Help content', async () => {
    const root = path.resolve(__dirname, '../..');
    const buildDicts = await fs.readFile(path.join(root, 'scripts/build-dictionaries.mjs'), 'utf8');
    const buildGlosses = await fs.readFile(path.join(root, 'scripts/build_ai_glosses.py'), 'utf8');
    const helpContent = await fs.readFile(path.join(root, 'src/renderer/help/helpContent.ts'), 'utf8');

    expect(buildDicts).not.toContain('work-local');
    expect(buildGlosses).not.toContain('work-local');
    expect(helpContent).not.toContain('LocalTranslate');
    expect(helpContent).toContain('~/Library/Application Support/entrelignes/glossary.txt');
  });
});

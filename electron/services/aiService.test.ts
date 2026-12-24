import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiTaskProgressEvent, AozoraDocument } from '../../src/shared/types';
import {
  buildTranslationSystemPrompt,
  checkLocalAiServer,
  extractJsonFromText,
  fetchWithRetry,
  normalizeLocalAiUrls,
  orderFromStart,
  resolveLocalCheckApiKey,
  runTranslateDocument,
  runTranslateDocumentMulti,
} from './aiService';
import { clearAiModelCache, listAiModels, testAiKey } from './aiKeysService';

describe('aiService', () => {
  it('コードフェンス付きや前後にテキストがあるJSON応答を正しく抽出できる', () => {
    const fenced = '```json\n{"characters":[{"name":"メロス"}]}\n```';
    expect(extractJsonFromText<{ characters: Array<{ name: string }> }>(fenced)).toEqual({
      characters: [{ name: 'メロス' }],
    });

    const noisy = 'こちらが結果です:\n{"translations":[{"index":0,"text":"Melos was furious."}]}\n以上です。';
    expect(
      extractJsonFromText<{ translations: Array<{ index: number; text: string }> }>(noisy),
    ).toEqual({
      translations: [{ index: 0, text: 'Melos was furious.' }],
    });
  });

  it('HTTP 503が一時的に発生しても自動リトライして成功できる', async () => {
    let calls = 0;
    const retries: number[] = [];

    const mockFetch: typeof fetch = async () => {
      calls++;
      if (calls <= 2) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response('{"ok":true}', { status: 200 });
    };

    const res = await fetchWithRetry(
      'https://example.com/api',
      { method: 'POST' },
      {
        maxRetries: 3,
        baseDelayMs: 5,
        fetchImpl: mockFetch,
        onRetry: (attempt) => retries.push(attempt),
      },
    );

    expect(res.status).toBe(200);
    expect(calls).toBe(3);
    expect(retries).toEqual([1, 2]);
  });

  it('ローカル/Colab AI のURLを /v1 付きとルートに正しく正規化できる', () => {
    expect(normalizeLocalAiUrls('http://127.0.0.1:11434')).toEqual({
      v1Base: 'http://127.0.0.1:11434/v1',
      rootBase: 'http://127.0.0.1:11434',
    });
    expect(normalizeLocalAiUrls('https://demo.trycloudflare.com/v1/')).toEqual({
      v1Base: 'https://demo.trycloudflare.com/v1',
      rootBase: 'https://demo.trycloudflare.com',
    });
  });
});

describe('buildTranslationSystemPrompt', () => {
  it('keeps the Japanese source prompt for Japanese books', () => {
    const prompt = buildTranslationSystemPrompt('ja', 'en');

    expect(prompt).toContain('日本の古典');
    expect(prompt).toContain('English');
  });

  it('builds an English prompt with modern Japanese rules for Japanese targets', () => {
    const prompt = buildTranslationSystemPrompt('en', 'ja');

    expect(prompt).toContain('professional literary translator');
    expect(prompt).toContain('English');
    expect(prompt).toContain('Japanese');
    expect(prompt).toContain('{"translations":[{"index":0,"text":"..."}]}');
    expect(prompt).toContain('Japanese teenager');
    expect(prompt).toContain('no furigana/ruby notation');
    expect(prompt).toContain('no romaji');
    expect(prompt).toContain('proper names in katakana');
  });

  it('uses English source and target names for non-Japanese language pairs', () => {
    const prompt = buildTranslationSystemPrompt('de', 'fr');

    expect(prompt).toContain('German');
    expect(prompt).toContain('French');
    expect(prompt).not.toContain('日本');
  });
});

describe('runTranslateDocument PLaMo branch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('translates line by line and maps results by index', async () => {
    const requests: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: Array<{ role: string; content: string }>;
      };
      requests.push(body as Record<string, unknown>);
      const text = body.messages?.[1]?.content ?? '';
      const answer = text === 'こんにちは' ? 'Hello' : 'Goodbye<|plamo:tag|>';
      return new Response(JSON.stringify({ message: { content: answer } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    const doc: AozoraDocument = {
      id: 'plamo-test',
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
    const secrets = {
      llmProvider: 'gemini' as const,
      translationProvider: 'plamo' as const,
      geminiModel: '',
      openaiModel: '',
      openrouterModel: '',
      ollamaCloudModel: '',
      anthropicModel: '',
      localBaseUrl: '',
      localModel: '',
      plamoBaseUrl: 'http://127.0.0.1:11434',
      plamoModel: 'hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
    };
    const progress: AiTaskProgressEvent[] = [];

    const result = await runTranslateDocument(
      { document: doc, targetLang: 'en' },
      secrets,
      (ev) => progress.push(ev),
    );

    expect(requests).toHaveLength(2);
    expect(result.translations).toEqual({ 0: 'Hello', 1: 'Goodbye' });
    expect(result.translatedCount).toBe(2);
    expect(result.targetLang).toBe('en');
    expect(progress.filter((p) => p.task === 'translate').length).toBeGreaterThanOrEqual(2);
    expect(progress.every((p) => p.bookId === doc.id)).toBe(true);
  });

  it('translates two languages together line by line and emits partial results per language', async () => {
    const calls: Array<{ lang: string; text: string }> = [];
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: Array<{ role: string; content: string }>;
      };
      const system = body.messages?.[0]?.content ?? '';
      const text = body.messages?.[1]?.content ?? '';
      const lang = /target_lang=([a-z]+)/.exec(system)?.[1] ?? 'xx';
      calls.push({ lang, text });
      return new Response(JSON.stringify({ message: { content: `${lang}:${text}` } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', mockFetch);

    const doc: AozoraDocument = {
      id: 'multi-test',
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
    const secrets = {
      llmProvider: 'gemini' as const,
      translationProvider: 'plamo' as const,
      geminiModel: '',
      openaiModel: '',
      openrouterModel: '',
      ollamaCloudModel: '',
      anthropicModel: '',
      localBaseUrl: '',
      localModel: '',
      plamoBaseUrl: 'http://127.0.0.1:11434',
      plamoModel: 'hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
    };
    const progress: AiTaskProgressEvent[] = [];

    const result = await runTranslateDocumentMulti(
      { document: doc, targetLangs: ['en', 'fr'] },
      secrets,
      (ev) => progress.push(ev),
    );

    expect(calls).toEqual([
      { lang: 'en', text: 'こんにちは' },
      { lang: 'fr', text: 'こんにちは' },
      { lang: 'en', text: 'さようなら' },
      { lang: 'fr', text: 'さようなら' },
    ]);
    expect(result.translations).toEqual({
      en: { 0: 'en:こんにちは', 1: 'en:さようなら' },
      fr: { 0: 'fr:こんにちは', 1: 'fr:さようなら' },
    });
    expect(result.translatedCounts).toEqual({ en: 2, fr: 2 });
    expect(result.translatedCount).toBe(4);
    const partials = progress.filter((p) => p.partial);
    expect(partials.map((p) => p.lang)).toEqual(['en', 'fr', 'en', 'fr']);
    expect(partials[1].partial).toEqual({ 0: 'fr:こんにちは' });
    expect(progress.every((p) => p.bookId === doc.id)).toBe(true);
  });

  it('respects startIndex ordering in multi-language translation', async () => {
    const calls: Array<{ lang: string; text: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          messages?: Array<{ role: string; content: string }>;
        };
        const system = body.messages?.[0]?.content ?? '';
        const text = body.messages?.[1]?.content ?? '';
        const lang = /target_lang=([a-z]+)/.exec(system)?.[1] ?? 'xx';
        calls.push({ lang, text });
        return new Response(JSON.stringify({ message: { content: `${lang}:${text}` } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    const doc: AozoraDocument = {
      id: 'multi-start',
      title: 'Test',
      author: 'Author',
      sourceType: 'sample',
      language: 'ja',
      chapters: [],
      lines: ['いち', 'に', 'さん'].map((text, index) => ({
        id: `l${index}`,
        index,
        type: 'narration' as const,
        chapterIndex: 0,
        character: '',
        displayText: text,
        readingText: text,
        isParagraphEnd: true,
      })),
    };
    const secrets = {
      llmProvider: 'gemini' as const,
      translationProvider: 'plamo' as const,
      geminiModel: '',
      openaiModel: '',
      openrouterModel: '',
      ollamaCloudModel: '',
      anthropicModel: '',
      localBaseUrl: '',
      localModel: '',
      plamoBaseUrl: 'http://127.0.0.1:11434',
      plamoModel: 'hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
    };
    const result = await runTranslateDocumentMulti(
      { document: doc, targetLangs: ['en'], startIndex: 2 },
      secrets,
      () => undefined,
    );
    expect(orderFromStart(3, 2)).toEqual([2, 0, 1]);
    expect(calls.map((c) => c.text)).toEqual(['さん', 'いち', 'に']);
    expect(Object.keys(result.translations.en)).toEqual(['0', '1', '2']);
  });
});

describe('timeout signals on key tests and model listing', () => {
  afterEach(() => {
    clearAiModelCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('passes an AbortSignal timeout in listAiModels, testAiKey, and checkLocalAiServer', async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      signals.push(init?.signal);
      return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    await listAiModels('openai', 'sk-test-timeout', mockFetch as unknown as typeof fetch);
    await testAiKey('openai', 'sk-test-timeout', mockFetch as unknown as typeof fetch);
    vi.stubGlobal('fetch', mockFetch);
    await checkLocalAiServer('http://127.0.0.1:11434');

    expect(signals).toHaveLength(3);
    for (const sig of signals) {
      expect(sig).toBeInstanceOf(AbortSignal);
    }
  });

  it('scopes saved localApiKey to the saved localBaseUrl origin while allowing home-LAN http:// servers', () => {
    // Same origin on home LAN over http:// -> saved key is used
    expect(
      resolveLocalCheckApiKey(
        'http://192.168.1.10:11434/v1',
        'http://192.168.1.10:11434',
        'saved-lan-key',
        undefined,
      ),
    ).toBe('saved-lan-key');

    // Different host -> saved key is NOT sent
    expect(
      resolveLocalCheckApiKey(
        'http://other-host.example:11434',
        'http://192.168.1.10:11434',
        'saved-lan-key',
        undefined,
      ),
    ).toBeUndefined();

    // Protocol downgrade (https -> http) -> different origin, saved key is NOT sent
    expect(
      resolveLocalCheckApiKey(
        'http://colab.example/v1',
        'https://colab.example/v1',
        'saved-colab-key',
        undefined,
      ),
    ).toBeUndefined();

    // Explicit user-entered key for a new home LAN http:// server -> allowed
    expect(
      resolveLocalCheckApiKey(
        'http://192.168.1.25:8000',
        'http://127.0.0.1:11434',
        'old-key',
        'entered-lan-key',
      ),
    ).toBe('entered-lan-key');
  });
});

import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { QWEN_MODEL_DEFAULT, QWEN_MODEL_SMALL } from '@shared/qwenModels';
import type {
  DictionaryEntry,
  ScriptLine,
  TtsVoiceOption,
  TtsVoiceSettings,
} from '@shared/types';
import {
  buildSpeechRequest,
  migrateSpeechSource,
  resolveLineVoiceId,
  speechDiskCacheKey,
  speechTranslationLang,
  type SpeechRequestContext,
} from './speechRequest';

const settings: TtsVoiceSettings = {
  engine: 'edge-tts',
  voiceId: 'ja-JP-NanamiNeural',
  dialogueVoiceId: 'ja-JP-KeitaNeural',
  characterVoiceMap: { 太郎: 'ja-JP-NanamiNeural', 花子: 'ja-JP-KeitaNeural' },
  speedScale: 1.1,
  pitchScale: 0.9,
  intonationScale: 1.2,
  volumeScale: 0.8,
  styleWeight: 0.5,
  pauseSentenceMs: 300,
  pauseParagraphMs: 500,
  pauseChapterMs: 1000,
};

const voices: TtsVoiceOption[] = [
  {
    id: 'en-US-AriaNeural',
    speakerName: 'Aria',
    styleName: 'default',
    label: 'Aria',
  },
];

function makeLine(overrides: Partial<ScriptLine> = {}): ScriptLine {
  return {
    id: 'line-1',
    index: 0,
    type: 'narration',
    chapterIndex: 0,
    character: '',
    displayText: '吾輩は猫である',
    readingText: '吾輩は猫である',
    isParagraphEnd: true,
    ...overrides,
  };
}

function makeContext(overrides: Partial<SpeechRequestContext> = {}): SpeechRequestContext {
  return {
    settings,
    baseUrl: 'http://edge.local',
    useTranslation: false,
    translationLang: 'en',
    bookLanguage: 'ja',
    voices,
    dictionary: [],
    ...overrides,
  };
}

describe('resolveLineVoiceId', () => {
  it('applies override > character map > dialogue voice > settings voice', () => {
    expect(
      resolveLineVoiceId(
        makeLine({
          type: 'dialogue',
          character: '太郎',
          voiceIdOverride: 'override-voice',
        }),
        settings,
      ),
    ).toBe('override-voice');

    expect(
      resolveLineVoiceId(
        makeLine({ type: 'dialogue', character: '太郎' }),
        settings,
      ),
    ).toBe('ja-JP-NanamiNeural');

    expect(
      resolveLineVoiceId(
        makeLine({ type: 'narration', character: '花子' }),
        settings,
      ),
    ).toBe('ja-JP-KeitaNeural');

    expect(
      resolveLineVoiceId(
        makeLine({ type: 'dialogue', character: '知らない人' }),
        settings,
      ),
    ).toBe('ja-JP-KeitaNeural');

    expect(resolveLineVoiceId(makeLine(), settings)).toBe('ja-JP-NanamiNeural');
  });
});

describe('buildSpeechRequest', () => {
  it('builds the original line request from custom reading with dictionary applied', () => {
    const dictionary: DictionaryEntry[] = [
      { id: 'd1', surface: '吾輩', reading: 'わがはい' },
      { id: 'd2', surface: '猫', reading: 'ねこ' },
    ];
    const line = makeLine({
      displayText: '吾輩は猫である',
      readingText: '吾輩は猫である',
      customReadingText: '吾輩は猫である',
    });
    const req = buildSpeechRequest(line, makeContext({ dictionary }));
    expect(req).toEqual({
      engine: 'edge-tts',
      baseUrl: 'http://edge.local',
      language: 'ja',
      text: 'わがはいはねこである',
      voiceId: 'ja-JP-NanamiNeural',
      speedScale: 1.1,
      pitchScale: 0.9,
      intonationScale: 1.2,
      volumeScale: 0.8,
      styleWeight: 0.5,
    });
  });

  it('prefers customReadingText over readingText', () => {
    const line = makeLine({
      readingText: 'たろう',
      customReadingText: 'じろう',
      displayText: '次郎',
    });
    expect(buildSpeechRequest(line, makeContext())?.text).toBe('じろう');
  });

  it('uses the translation and resolves the voice for the translation language', () => {
    const line = makeLine({
      translations: { en: '  Hello world  ' },
      readingText: 'こんにちは世界',
    });
    const req = buildSpeechRequest(
      line,
      makeContext({ useTranslation: true, translationLang: 'en' }),
    );
    expect(req?.text).toBe('Hello world');
    expect(req?.voiceId).toBe('en-US-AriaNeural');
    expect(req?.language).toBe('en');
  });

  it('uses the book language when speaking original text', () => {
    const line = makeLine({ translations: { fr: 'Bonjour le monde' } });
    const req = buildSpeechRequest(
      line,
      makeContext({ bookLanguage: 'fr', useTranslation: false, translationLang: 'fr' }),
    );
    expect(req?.language).toBe('fr');
  });

  it('keeps the original text, book language and voice when speechSource is original', () => {
    const line = makeLine({
      translations: { en: 'Hello world' },
      readingText: 'こんにちは世界',
    });
    const req = buildSpeechRequest(
      line,
      makeContext({ useTranslation: false, translationLang: 'en', bookLanguage: 'ja' }),
    );
    expect(req?.text).toBe('こんにちは世界');
    expect(req?.language).toBe('ja');
    expect(req?.voiceId).toBe('ja-JP-NanamiNeural');
  });

  it('reads aloud any translation language, not only the first two', () => {
    const line = makeLine({ translations: { de: 'Guten Morgen', fr: 'Bonjour' } });
    const req = buildSpeechRequest(
      line,
      makeContext({ useTranslation: true, translationLang: 'de' }),
    );
    expect(req?.text).toBe('Guten Morgen');
    expect(req?.language).toBe('de');
    expect(speechTranslationLang('de', 'en', 'fr')).toBe('de');
  });

  it('migrates old speech source values to speechLang', () => {
    expect(migrateSpeechSource('original', 'en', 'fr')).toBeNull();
    expect(migrateSpeechSource('translation', 'en', 'fr')).toBe('en');
    expect(migrateSpeechSource('translation2', 'en', 'fr')).toBe('fr');
    expect(migrateSpeechSource('de', 'en', 'fr')).toBe('de');
    expect(migrateSpeechSource(null, 'en')).toBeNull();
  });

  it('uses the book language when a translation is missing for the target language', () => {
    const line = makeLine({ translations: { en: 'Hello' } });
    const req = buildSpeechRequest(
      line,
      makeContext({ bookLanguage: 'de', useTranslation: true, translationLang: 'fr' }),
    );
    expect(req?.language).toBe('de');
  });

  it('returns null for a line containing only symbols', () => {
    const line = makeLine({
      displayText: '＊ ＊ ＊',
      readingText: '……',
      customReadingText: undefined,
    });
    expect(buildSpeechRequest(line, makeContext())).toBeNull();
    const translated = makeLine({
      displayText: '…',
      readingText: '…',
      translations: { en: '---' },
    });
    expect(
      buildSpeechRequest(translated, makeContext({ useTranslation: true, translationLang: 'en' })),
    ).toBeNull();
  });

  it('keeps dialogue voice precedence in the built request', () => {
    const line = makeLine({ type: 'dialogue', character: '知らない人' });
    expect(buildSpeechRequest(line, makeContext())?.voiceId).toBe('ja-JP-KeitaNeural');
  });

  it('includes the Qwen model only for qwen-local requests and changes the cache key', () => {
    const qwenSettings: TtsVoiceSettings = {
      ...settings,
      engine: 'qwen-local',
      qwenModel: QWEN_MODEL_SMALL,
    };
    const qwenReq = buildSpeechRequest(makeLine(), makeContext({ settings: qwenSettings }))!;
    expect(qwenReq.qwenModel).toBe(QWEN_MODEL_SMALL);
    expect(speechDiskCacheKey(qwenReq)).not.toBe(
      speechDiskCacheKey({ ...qwenReq, qwenModel: QWEN_MODEL_DEFAULT }),
    );

    const edgeReq = buildSpeechRequest(
      makeLine(),
      makeContext({ settings: { ...settings, qwenModel: QWEN_MODEL_SMALL } }),
    )!;
    expect('qwenModel' in edgeReq).toBe(false);
    expect(speechDiskCacheKey(edgeReq)).toBe(speechDiskCacheKey({ ...edgeReq }));
  });
});

describe('speechDiskCacheKey', () => {
  it('keeps the original-line audio cache key unchanged', () => {
    const line = makeLine({
      displayText: '吾輩は猫である',
      readingText: '吾輩は猫である',
      translations: { en: 'I am a cat' },
    });
    const req = buildSpeechRequest(
      line,
      makeContext({ useTranslation: false, translationLang: 'en', bookLanguage: 'ja' }),
    )!;
    expect(speechDiskCacheKey(req)).toBe('3c8c463e945021f2f183e1f51f39a544');
  });

  it('matches the main-process disk cache key hash', () => {
    const req = buildSpeechRequest(makeLine(), makeContext())!;
    const parts: Array<string | number | undefined> = [
      req.engine,
      req.baseUrl ?? '',
      req.voiceId,
      req.speedScale,
      req.pitchScale,
      req.intonationScale,
      req.volumeScale,
      req.styleWeight,
      req.text,
    ];
    const expected = crypto
      .createHash('sha256')
      .update(parts.join('|'))
      .digest('hex')
      .slice(0, 32);
    expect(speechDiskCacheKey(req)).toBe(expected);
  });
});

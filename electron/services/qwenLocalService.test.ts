import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SynthesizeRequest } from '../../src/shared/types';
import {
  QWEN_LOCAL_MODEL,
  QWEN_LOCAL_MODEL_SMALL,
  QWEN_SPEAKERS,
  qwenLangCode,
  synthesizeQwenLocal,
} from './qwenLocalService';

const BASE_URL = 'http://127.0.0.1:8880';
const WORK_DIR = '/tmp/qwen-test-work';

function makeRequest(overrides: Partial<SynthesizeRequest> = {}): SynthesizeRequest {
  return {
    engine: 'qwen-local',
    text: 'Bonjour le monde',
    voiceId: 'qwen::ryan',
    speedScale: 1.25,
    pitchScale: 0,
    intonationScale: 0,
    volumeScale: 1,
    language: 'fr',
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('qwenLangCode', () => {
  it('maps primary language subtags to Qwen3-TTS language names', () => {
    expect(qwenLangCode('ja')).toBe('Japanese');
    expect(qwenLangCode('en')).toBe('English');
    expect(qwenLangCode('fr')).toBe('French');
    expect(qwenLangCode('de')).toBe('German');
    expect(qwenLangCode('es')).toBe('Spanish');
    expect(qwenLangCode('it')).toBe('Italian');
    expect(qwenLangCode('pt')).toBe('Portuguese');
    expect(qwenLangCode('zh')).toBe('Chinese');
    expect(qwenLangCode('ko')).toBe('Korean');
    expect(qwenLangCode('ru')).toBe('Russian');
  });

  it('uses the primary subtag of BCP-47 tags and ignores case', () => {
    expect(qwenLangCode('ja-JP')).toBe('Japanese');
    expect(qwenLangCode('FR-ca')).toBe('French');
    expect(qwenLangCode('zh_TW')).toBe('Chinese');
    expect(qwenLangCode('en-US')).toBe('English');
  });

  it('returns undefined for unknown or missing languages', () => {
    expect(qwenLangCode(undefined)).toBeUndefined();
    expect(qwenLangCode('')).toBeUndefined();
    expect(qwenLangCode('sv')).toBeUndefined();
    expect(qwenLangCode('xx-YY')).toBeUndefined();
  });
});

describe('QWEN_SPEAKERS', () => {
  it('exposes the nine CustomVoice speakers with ryan first', () => {
    expect(QWEN_SPEAKERS).toHaveLength(9);
    expect(QWEN_SPEAKERS[0]).toEqual({
      id: 'qwen::ryan',
      speakerName: 'Ryan',
      styleName: 'Male · English-native',
      label: 'Ryan (male, English-native)',
    });
    expect(QWEN_SPEAKERS.map((s) => s.id)).toEqual([
      'qwen::ryan',
      'qwen::serena',
      'qwen::vivian',
      'qwen::uncle_fu',
      'qwen::aiden',
      'qwen::ono_anna',
      'qwen::sohee',
      'qwen::eric',
      'qwen::dylan',
    ]);
  });
});

describe('synthesizeQwenLocal', () => {
  it('checks models, posts the exact speech body, and returns base64 WAV', async () => {
    const wavBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
    const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/models')) {
        return new Response(JSON.stringify({ object: 'list', data: [] }), { status: 200 });
      }
      if (target.endsWith('/v1/audio/speech')) {
        return new Response(wavBytes, { status: 200 });
      }
      throw new Error(`unexpected fetch: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await synthesizeQwenLocal(makeRequest(), BASE_URL, WORK_DIR);

    expect(res).toEqual({
      audioBase64: Buffer.from(wavBytes).toString('base64'),
      mimeType: 'audio/wav',
    });

    const speechCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/v1/audio/speech'),
    );
    expect(speechCall).toBeDefined();
    const [speechUrl, init] = speechCall as [string, RequestInit];
    expect(String(speechUrl)).toBe(`${BASE_URL}/v1/audio/speech`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      model: QWEN_LOCAL_MODEL,
      input: 'Bonjour le monde',
      voice: 'ryan',
      lang_code: 'French',
      speed: 1.25,
      response_format: 'wav',
    });
  });

  it('omits lang_code when the language is unknown and clamps speed', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/models')) return new Response('{}', { status: 200 });
      if (target.endsWith('/v1/audio/speech')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      throw new Error(`unexpected fetch: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await synthesizeQwenLocal(
      makeRequest({ language: 'sv', speedScale: 5, voiceId: 'serena' }),
      BASE_URL,
      WORK_DIR,
    );

    const speechCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/v1/audio/speech'),
    );
    const [, init] = speechCall as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      model: QWEN_LOCAL_MODEL,
      input: 'Bonjour le monde',
      voice: 'serena',
      speed: 2,
      response_format: 'wav',
    });
    expect('lang_code' in body).toBe(false);
  });

  it('uses the small model when requested', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/models')) return new Response('{}', { status: 200 });
      if (target.endsWith('/v1/audio/speech')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      throw new Error(`unexpected fetch: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await synthesizeQwenLocal(
      makeRequest({ qwenModel: QWEN_LOCAL_MODEL_SMALL }),
      BASE_URL,
      WORK_DIR,
    );

    const speechCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/v1/audio/speech'),
    );
    const [, init] = speechCall as [string, RequestInit];
    expect(JSON.parse(String(init.body)).model).toBe(QWEN_LOCAL_MODEL_SMALL);
  });

  it('throws with the HTTP status and response text on a 500 response', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/v1/models')) return new Response('{}', { status: 200 });
      if (target.endsWith('/v1/audio/speech')) {
        return new Response('model exploded', { status: 500 });
      }
      throw new Error(`unexpected fetch: ${target}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(synthesizeQwenLocal(makeRequest(), BASE_URL, WORK_DIR)).rejects.toThrow(
      /HTTP 500.*model exploded/,
    );
  });
});

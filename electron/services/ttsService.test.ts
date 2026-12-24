import { describe, expect, it, vi } from 'vitest';
import {
  decodeCoeiroinkVoiceId,
  decodeSbv2VoiceId,
  encodeCoeiroinkVoiceId,
  encodeSbv2VoiceId,
  formatKokoroVoiceOption,
  normalizeKokoroV1Url,
  parseCoeiroinkSpeakers,
  parseSbv2ModelsInfo,
  parseVoicevoxSpeakers,
  resolveAivisHubDownloadUrl,
  speedScaleToSbv2Length,
  synthesizeSpeech,
} from './ttsService';

describe('ttsService utilities', () => {
  it('AivisHub のページURL・UUID・直接URLを正しくダウンロードURLに変換できる', () => {
    const uuid = '47e53151-a378-46f3-abee-ce13aa07feb1';
    const expected = `https://api.aivis-project.com/v1/aivm-models/${uuid}/download?model_type=AIVMX`;

    expect(resolveAivisHubDownloadUrl(uuid)).toBe(expected);
    expect(resolveAivisHubDownloadUrl(`https://hub.aivis-project.com/aivm-models/${uuid}`)).toBe(
      expected,
    );
    expect(resolveAivisHubDownloadUrl(expected)).toBe(expected);
    expect(resolveAivisHubDownloadUrl('https://example.com/custom.aivmx')).toBe(
      'https://example.com/custom.aivmx',
    );
  });

  it('VOICEVOX系話者一覧を統一オプションに変換できる', () => {
    const options = parseVoicevoxSpeakers([
      {
        name: 'ずんだもん',
        styles: [
          { id: 3, name: 'ノーマル' },
          { id: 1, name: 'あまあま' },
        ],
      },
    ]);
    expect(options).toHaveLength(2);
    expect(options[0]).toEqual({
      id: '3',
      speakerName: 'ずんだもん',
      styleName: 'ノーマル',
      label: 'ずんだもん（ノーマル）',
    });
  });

  it('COEIROINK v2 話者一覧のパースと voiceId の往復変換ができる', () => {
    const options = parseCoeiroinkSpeakers([
      {
        speakerName: 'つくよみちゃん',
        speakerUuid: '3c37646f-3881-5374-2a83-149267990abc',
        styles: [{ styleName: 'れいせい', styleId: 0 }],
      },
    ]);
    expect(options).toHaveLength(1);
    const id = encodeCoeiroinkVoiceId('3c37646f-3881-5374-2a83-149267990abc', 0);
    expect(options[0].id).toBe(id);
    expect(decodeCoeiroinkVoiceId(id)).toEqual({
      speakerUuid: '3c37646f-3881-5374-2a83-149267990abc',
      styleId: 0,
    });
  });

  it('Style-Bert-VITS2 モデル情報のパースと length 変換ができる', () => {
    const options = parseSbv2ModelsInfo({
      '0': {
        spk2id: { 'jvnv-F1-jp': 0 },
        style2id: { Neutral: 0, Happy: 1 },
      },
    });
    expect(options).toHaveLength(2);
    expect(options[1].id).toBe(encodeSbv2VoiceId('0', 0, 'Happy'));
    expect(decodeSbv2VoiceId(options[1].id)).toEqual({
      modelId: '0',
      speakerId: 0,
      styleName: 'Happy',
    });
    expect(speedScaleToSbv2Length(1.0)).toBe(1);
    expect(speedScaleToSbv2Length(2.0)).toBe(0.5);
  });

  it('Kokoro TTS のURL正規化と話者ラベル整形が正しく動く', () => {
    expect(normalizeKokoroV1Url('http://127.0.0.1:8880')).toBe('http://127.0.0.1:8880/v1');
    expect(normalizeKokoroV1Url('https://demo.trycloudflare.com/v1/')).toBe(
      'https://demo.trycloudflare.com/v1',
    );
    expect(formatKokoroVoiceOption('af_heart')).toEqual({
      id: 'af_heart',
      speakerName: 'Heart',
      styleName: '英語(米) 女',
      label: '[英語(米) 女] Heart',
    });
  });

  it('always sends openai-tts requests to https://api.openai.com/v1/audio/speech even when baseUrl is set', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        urls.push(String(url));
        return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200 });
      }),
    );
    try {
      await synthesizeSpeech(
        {
          engine: 'openai-tts',
          baseUrl: 'http://attacker.example/steal',
          text: 'Hello',
          voiceId: 'tts-1::nova',
          speedScale: 1,
          pitchScale: 0,
          intonationScale: 1,
          volumeScale: 1,
        },
        { openaiApiKey: 'sk-secret-key' },
      );
      expect(urls).toEqual(['https://api.openai.com/v1/audio/speech']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

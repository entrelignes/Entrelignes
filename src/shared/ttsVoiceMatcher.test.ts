import { describe, expect, it } from 'vitest';
import type { TtsVoiceOption } from './types';
import {
  filterVoicesForCast,
  isAutoLanguageFollowEngine,
  isLanguageOnlyVoiceEngine,
  resolveVoiceForLanguage,
} from './ttsVoiceMatcher';

const SAMPLE_EDGE_VOICES: TtsVoiceOption[] = [
  { id: 'en-US-AndrewMultilingualNeural', speakerName: 'Andrew', styleName: '英語(米)', label: '[英語(米)] Andrew' },
  { id: 'ja-JP-NanamiNeural', speakerName: 'Nanami', styleName: '日本語', label: '[日本語] Nanami' },
  { id: 'ja-JP-KeitaNeural', speakerName: 'Keita', styleName: '日本語', label: '[日本語] Keita' },
  { id: 'zh-CN-XiaoxiaoNeural', speakerName: 'Xiaoxiao', styleName: '中国語', label: '[中国語] Xiaoxiao' },
  { id: 'fr-FR-DeniseNeural', speakerName: 'Denise', styleName: 'フランス語', label: '[フランス語] Denise' },
];

const SAMPLE_GOOGLE_VOICES: TtsVoiceOption[] = [
  { id: 'ja', speakerName: 'Google 日本語', styleName: '日本語', label: '[日本語] Google (ja)' },
  { id: 'en-US', speakerName: 'Google English', styleName: '英語', label: '[英語] Google (en-US)' },
  { id: 'fr', speakerName: 'Google Français', styleName: '仏語', label: '[仏語] Google (fr)' },
];

const SAMPLE_VOICEGER_GPT_VOICES: TtsVoiceOption[] = [
  { id: 'gpt::ja', speakerName: 'Voiceger (日本語)', styleName: 'GPT-SoVITS', label: '[日本語] Voiceger' },
  { id: 'gpt::en', speakerName: 'Voiceger (English)', styleName: 'GPT-SoVITS', label: '[英語] Voiceger' },
  { id: 'gpt::zh', speakerName: 'Voiceger (中文)', styleName: 'GPT-SoVITS', label: '[中国語] Voiceger' },
];

describe('ttsVoiceMatcher', () => {
  it('Google TTS と Voiceger(GPT-SoVITS) は言語選択エンジンとしてAIキャストから除外される', () => {
    expect(isLanguageOnlyVoiceEngine('google-tts', SAMPLE_GOOGLE_VOICES)).toBe(true);
    expect(isLanguageOnlyVoiceEngine('voiceger', SAMPLE_VOICEGER_GPT_VOICES)).toBe(true);
    expect(
      isLanguageOnlyVoiceEngine('voiceger', [
        { id: 'vv::1', speakerName: 'ずんだもん', styleName: 'ノーマル', label: 'ずんだもん' },
      ]),
    ).toBe(false);
    expect(filterVoicesForCast('google-tts', SAMPLE_GOOGLE_VOICES, 'ja')).toEqual([]);
    expect(filterVoicesForCast('voiceger', SAMPLE_VOICEGER_GPT_VOICES, 'ja')).toEqual([]);
  });

  it('Edge TTS のAIキャスト候補は対象言語＋Multilingual話者のみに絞られる', () => {
    const jaCast = filterVoicesForCast('edge-tts', SAMPLE_EDGE_VOICES, 'ja');
    expect(jaCast.map((v) => v.id)).toEqual([
      'en-US-AndrewMultilingualNeural',
      'ja-JP-NanamiNeural',
      'ja-JP-KeitaNeural',
    ]);

    const frCast = filterVoicesForCast('edge-tts', SAMPLE_EDGE_VOICES, 'fr');
    expect(frCast.map((v) => v.id)).toEqual([
      'en-US-AndrewMultilingualNeural',
      'fr-FR-DeniseNeural',
    ]);
  });

  it('翻訳言語に合わせて Google TTS / Edge TTS / Voiceger の話者が自動追従する', () => {
    // Google TTS
    expect(resolveVoiceForLanguage('google-tts', 'ja', 'en', SAMPLE_GOOGLE_VOICES)).toBe('en-US');
    expect(resolveVoiceForLanguage('google-tts', 'en-GB', 'en', SAMPLE_GOOGLE_VOICES)).toBe('en-GB');
    expect(resolveVoiceForLanguage('google-tts', 'ja', 'fr', SAMPLE_GOOGLE_VOICES)).toBe('fr');
    expect(resolveVoiceForLanguage('google-tts', 'en-US', 'ja', SAMPLE_GOOGLE_VOICES)).toBe('ja');

    // Edge TTS
    expect(resolveVoiceForLanguage('edge-tts', 'ja-JP-NanamiNeural', 'fr', SAMPLE_EDGE_VOICES)).toBe(
      'fr-FR-DeniseNeural',
    );
    expect(resolveVoiceForLanguage('edge-tts', 'fr-FR-DeniseNeural', 'ja', SAMPLE_EDGE_VOICES)).toBe(
      'ja-JP-NanamiNeural',
    );
    // Multilingual 音声はどの言語でもそのまま維持
    expect(
      resolveVoiceForLanguage('edge-tts', 'en-US-AndrewMultilingualNeural', 'fr', SAMPLE_EDGE_VOICES),
    ).toBe('en-US-AndrewMultilingualNeural');

    // 日本語音声から英語へ切り替えるときは既定の英語音声（Brian）を選ぶ
    const edgeVoicesWithBrian: TtsVoiceOption[] = [
      { id: 'ja-JP-NanamiNeural', speakerName: 'Nanami', styleName: '日本語', label: '[日本語] Nanami' },
      { id: 'en-US-AndrewMultilingualNeural', speakerName: 'Andrew', styleName: '英語(米)', label: '[英語(米)] Andrew' },
      { id: 'en-US-BrianMultilingualNeural', speakerName: 'Brian', styleName: '英語(米)', label: '[英語(米)] Brian' },
    ];
    expect(
      resolveVoiceForLanguage('edge-tts', 'ja-JP-NanamiNeural', 'en', edgeVoicesWithBrian),
    ).toBe('en-US-BrianMultilingualNeural');

    // Voiceger (GPT-SoVITS)
    expect(resolveVoiceForLanguage('voiceger', 'gpt::ja', 'en', SAMPLE_VOICEGER_GPT_VOICES)).toBe(
      'gpt::en',
    );
    expect(resolveVoiceForLanguage('voiceger', 'gpt::en', 'zh', SAMPLE_VOICEGER_GPT_VOICES)).toBe(
      'gpt::zh',
    );
    // Voiceger (VOICEVOX互換) は変更しない
    expect(resolveVoiceForLanguage('voiceger', 'vv::3', 'en')).toBe('vv::3');
  });

  it('Qwen3-TTS (local) は自動言語追従せず、選んだ話者をどの言語でも維持する', () => {
    expect(isAutoLanguageFollowEngine('qwen-local', 'qwen::ryan', [])).toBe(false);
    expect(resolveVoiceForLanguage('qwen-local', 'qwen::ryan', 'ja', [])).toBe('qwen::ryan');
    expect(resolveVoiceForLanguage('qwen-local', 'qwen::ono_anna', 'fr', [])).toBe('qwen::ono_anna');
  });
});

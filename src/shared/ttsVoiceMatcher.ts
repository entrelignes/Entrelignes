import type { TtsEngineId } from './ttsEngines';
import type { TtsVoiceOption } from './types';

export function normalizeLangCode(lang: string): string {
  const lower = (lang || 'ja').trim().toLowerCase().replace(/_/g, '-');
  if (/^zh-(tw|hk|mo|hant)(-|$)/.test(lower)) return 'zh-tw';
  if (lower.startsWith('zh')) return 'zh';
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('ko')) return 'ko';
  if (lower.startsWith('fr')) return 'fr';
  if (lower.startsWith('es')) return 'es';
  if (lower.startsWith('de')) return 'de';
  if (lower.startsWith('it')) return 'it';
  if (lower.startsWith('pt')) return 'pt';
  return lower;
}

const GOOGLE_DEFAULT_VOICE_BY_LANG: Record<string, string> = {
  ja: 'ja',
  en: 'en-US',
  zh: 'zh-CN',
  'zh-tw': 'zh-TW',
  ko: 'ko',
  fr: 'fr',
  es: 'es',
  de: 'de',
  it: 'it',
  pt: 'pt-BR',
};

const EDGE_LOCALE_PREFIX_BY_LANG: Record<string, string[]> = {
  ja: ['ja-'],
  en: ['en-'],
  zh: ['zh-cn-', 'zh-'],
  'zh-tw': ['zh-tw-', 'zh-hk-'],
  ko: ['ko-'],
  fr: ['fr-'],
  es: ['es-'],
  de: ['de-'],
  it: ['it-'],
  pt: ['pt-'],
};

const EDGE_DEFAULT_VOICE_BY_LANG: Record<string, string> = {
  ja: 'ja-JP-NanamiNeural',
  en: 'en-US-BrianMultilingualNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
  'zh-tw': 'zh-TW-HsiaoChenNeural',
  ko: 'ko-KR-SunHiNeural',
  fr: 'fr-FR-DeniseNeural',
  es: 'es-ES-ElviraNeural',
  de: 'de-DE-KatjaNeural',
  it: 'it-IT-ElsaNeural',
  pt: 'pt-BR-FranciscaNeural',
};

const VOICEGER_GPT_VOICE_BY_LANG: Record<string, string> = {
  ja: 'gpt::ja',
  en: 'gpt::en',
  zh: 'gpt::zh',
  'zh-tw': 'gpt::zh',
  ko: 'gpt::ko',
};

/**
 * 話者一覧が実質「言語選択（1言語1音声）」になっているエンジンかどうかを判定する。
 * AIキャストの登場人物別配役では、言語をキャラに誤割り当てしないために使用する。
 */
export function isLanguageOnlyVoiceEngine(
  engine: TtsEngineId,
  voices: TtsVoiceOption[],
): boolean {
  if (engine === 'gemini-tts' || engine === 'openrouter-tts') return false;
  if (engine === 'google-tts') return true;
  if (engine === 'voiceger') {
    if (voices.length === 0) return false;
    return voices.every((v) => v.id.startsWith('gpt::'));
  }
  return false;
}

/**
 * 翻訳言語への自動追従対象となる多言語エンジンかどうか
 */
export function isAutoLanguageFollowEngine(
  engine: TtsEngineId,
  voiceId?: string,
  voices?: TtsVoiceOption[],
): boolean {
  if (engine === 'gemini-tts' || engine === 'openrouter-tts') return false;
  if (engine === 'google-tts' || engine === 'edge-tts') return true;
  if (engine === 'voiceger') {
    if (voiceId?.startsWith('vv::')) return false;
    if (voiceId?.startsWith('gpt::')) return true;
    return Boolean(voices && voices.length > 0 && voices.every((v) => v.id.startsWith('gpt::')));
  }
  return false;
}

function edgeVoiceMatchesLang(voiceId: string, normLang: string): boolean {
  const lower = voiceId.toLowerCase();
  const prefixes = EDGE_LOCALE_PREFIX_BY_LANG[normLang];
  if (!prefixes) return false;
  if (normLang === 'zh' && (lower.startsWith('zh-tw-') || lower.startsWith('zh-hk-'))) return false;
  return prefixes.some((p) => lower.startsWith(p));
}

function googleVoiceMatchesLang(voiceId: string, normLang: string): boolean {
  const voiceNorm = normalizeLangCode(voiceId);
  return voiceNorm === normLang;
}

/**
 * AIキャストの配役ドロップダウンおよび「おまかせ配役」で使う話者一覧をフィルタする。
 * - Google TTS / Voiceger(GPT-SoVITS) など実質言語選択のエンジンは空配列を返す
 * - Microsoft Edge TTS は現在の対象言語に一致する話者（＋Multilingual話者）のみに絞る
 */
export function filterVoicesForCast(
  engine: TtsEngineId,
  voices: TtsVoiceOption[],
  targetLang: string,
): TtsVoiceOption[] {
  if (isLanguageOnlyVoiceEngine(engine, voices)) {
    return [];
  }
  if (engine === 'edge-tts') {
    const normLang = normalizeLangCode(targetLang);
    const matched = voices.filter(
      (v) => edgeVoiceMatchesLang(v.id, normLang) || v.id.includes('Multilingual'),
    );
    return matched.length > 0 ? matched : voices;
  }
  return voices;
}

/**
 * 指定された読み上げ言語（日本語 or 翻訳言語）に合わせて、多言語TTSの話者IDを自動追従させる。
 * - すでにその言語と一致する話者や Multilingual 話者が選ばれていれば維持する
 * - 不一致の場合は対象言語の標準音声へ切り替える
 */
export function resolveVoiceForLanguage(
  engine: TtsEngineId,
  baseVoiceId: string,
  targetLang: string,
  voices?: TtsVoiceOption[],
): string {
  if (engine === 'gemini-tts' || engine === 'openrouter-tts') return baseVoiceId;
  const normLang = normalizeLangCode(targetLang);

  if (engine === 'google-tts') {
    if (baseVoiceId && googleVoiceMatchesLang(baseVoiceId, normLang)) {
      return baseVoiceId;
    }
    const preferred = GOOGLE_DEFAULT_VOICE_BY_LANG[normLang];
    if (preferred) return preferred;
    const fromList = voices?.find((v) => googleVoiceMatchesLang(v.id, normLang));
    return fromList?.id ?? baseVoiceId;
  }

  if (engine === 'edge-tts') {
    if (baseVoiceId) {
      if (baseVoiceId.includes('Multilingual') || edgeVoiceMatchesLang(baseVoiceId, normLang)) {
        return baseVoiceId;
      }
    }
    // 選定済みの既定音声が一覧にあればそれを優先する（一覧の並び順で
    // 意図しない声に飛ばないように。既定が一覧に無い場合だけ先頭一致を使う）
    const preferred = EDGE_DEFAULT_VOICE_BY_LANG[normLang];
    if (preferred && voices?.some((v) => v.id === preferred)) {
      return preferred;
    }
    const fromList = voices?.find((v) => edgeVoiceMatchesLang(v.id, normLang));
    if (fromList) return fromList.id;
    return preferred ?? baseVoiceId;
  }

  if (engine === 'voiceger') {
    const isGptMode =
      baseVoiceId.startsWith('gpt::') ||
      (!baseVoiceId && Boolean(voices?.every((v) => v.id.startsWith('gpt::'))));
    if (!isGptMode) {
      return baseVoiceId;
    }
    const preferred = VOICEGER_GPT_VOICE_BY_LANG[normLang];
    if (preferred) return preferred;
    return baseVoiceId;
  }

  return baseVoiceId;
}

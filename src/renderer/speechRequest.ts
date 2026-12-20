import { applyPreparedDictionaryKeepingRuby, prepareDictionary } from '@shared/aozoraParser';
import { hasSpeakableText } from '@shared/speakable';
import { resolveVoiceForLanguage } from '@shared/ttsVoiceMatcher';
import type {
  DictionaryEntry,
  ScriptLine,
  SynthesizeRequest,
  TtsVoiceOption,
  TtsVoiceSettings,
} from '@shared/types';

export function resolveLineVoiceId(line: ScriptLine, settings: TtsVoiceSettings): string {
  if (line.voiceIdOverride) return line.voiceIdOverride;
  const charVoice = line.character ? settings.characterVoiceMap?.[line.character] : undefined;
  if (charVoice) return charVoice;
  if (line.type === 'dialogue' && settings.dialogueVoiceId) {
    return settings.dialogueVoiceId;
  }
  return settings.voiceId;
}

export interface SpeechRequestContext {
  settings: TtsVoiceSettings;
  baseUrl: string | undefined;
  useTranslation: boolean;
  translationLang: string;
  bookLanguage: string;
  voices: TtsVoiceOption[];
  dictionary: DictionaryEntry[];
}

export function buildSpeechRequest(
  line: ScriptLine,
  ctx: SpeechRequestContext,
): SynthesizeRequest | null {
  const { settings, baseUrl, useTranslation, translationLang, voices } = ctx;
  const translatedText = line.translations?.[translationLang]?.trim();
  const effectiveTranslation = useTranslation && translatedText ? translatedText : undefined;
  const speakingTranslation = Boolean(effectiveTranslation);
  const rawVoiceId = resolveLineVoiceId(line, settings);
  const voiceId = speakingTranslation
    ? resolveVoiceForLanguage(settings.engine, rawVoiceId, translationLang, voices)
    : rawVoiceId;

  const baseReading = effectiveTranslation ?? (line.customReadingText ?? line.readingText);
  const textToSpeak = useTranslation
    ? baseReading
    : applyPreparedDictionaryKeepingRuby(
        baseReading,
        prepareDictionary(ctx.dictionary),
        line.rubyHints,
        line.displayText,
      );
  if (!hasSpeakableText(textToSpeak)) return null;

  return {
    engine: settings.engine,
    baseUrl,
    language: speakingTranslation ? translationLang : ctx.bookLanguage,
    text: textToSpeak,
    voiceId,
    speedScale: settings.speedScale,
    pitchScale: settings.pitchScale,
    intonationScale: settings.intonationScale,
    volumeScale: settings.volumeScale,
    styleWeight: settings.styleWeight,
  };
}

export function speechRequestKey(req: SynthesizeRequest): string {
  return [
    req.engine,
    req.baseUrl,
    req.voiceId,
    req.speedScale,
    req.pitchScale,
    req.intonationScale,
    req.volumeScale,
    req.styleWeight,
    req.text,
  ].join('|');
}

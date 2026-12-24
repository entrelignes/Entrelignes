import type { AiModelListResult, AiProviderId } from './types';
import type { TtsEngineId } from './ttsEngines';

export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  'ollama-cloud': 'Ollama Cloud',
  anthropic: 'Claude',
  deepl: 'DeepL',
  local: 'Local',
  plamo: 'PLaMo',
};

export const PAID_TRANSLATION_PROVIDERS: ReadonlySet<AiProviderId> = new Set<AiProviderId>([
  'gemini',
  'openai',
  'openrouter',
  'ollama-cloud',
  'anthropic',
  'deepl',
]);

export const PAID_TTS_ENGINES: ReadonlySet<TtsEngineId> = new Set<TtsEngineId>([
  'openai-tts',
  'gemini-tts',
  'openrouter-tts',
]);

export function isPaidTranslationProvider(provider: AiProviderId): boolean {
  return PAID_TRANSLATION_PROVIDERS.has(provider);
}

export function isPaidTtsEngine(engine: TtsEngineId): boolean {
  return PAID_TTS_ENGINES.has(engine);
}

export function providerDisplayName(provider: AiProviderId | TtsEngineId): string {
  if (provider in PROVIDER_LABELS) return PROVIDER_LABELS[provider as AiProviderId];
  if (provider === 'openai-tts') return 'OpenAI';
  if (provider === 'gemini-tts') return 'Gemini';
  if (provider === 'openrouter-tts') return 'OpenRouter';
  return String(provider);
}

export function paidHttpStatusMessage(
  provider: AiProviderId | TtsEngineId,
  status: number,
): string | undefined {
  const name = providerDisplayName(provider);
  if (status === 401 || status === 403) {
    return `The key was refused by ${name}.`;
  }
  if (status === 402) {
    return `No credit left at ${name}.`;
  }
  if (status === 429) {
    return `${name} limits the speed: try again later. What is done is kept.`;
  }
  return undefined;
}

export function countLinesAndCharacters(texts: string[]): { lines: number; characters: number } {
  let characters = 0;
  for (const text of texts) characters += text.length;
  return { lines: texts.length, characters };
}

export function formatBillingNotice(
  provider: AiProviderId | TtsEngineId,
  lines: number,
  characters: number,
): string {
  return `${lines} lines, ${characters} characters — billed by ${providerDisplayName(provider)} to the owner of the key.`;
}

export async function resolveInitialModelForNewKey(
  provider: AiProviderId,
  currentModel: string,
  key: string,
  listModels: (provider: AiProviderId, key?: string) => Promise<AiModelListResult>,
): Promise<{ model: string; models?: string[] }> {
  let model = currentModel.trim();
  if (provider === 'openrouter' || provider === 'anthropic') {
    const listed = await listModels(provider, key);
    if (listed.ok) {
      if (provider === 'openrouter') {
        const preferred = 'deepseek/deepseek-v4.1-flash';
        if (!model && listed.models.includes(preferred)) model = preferred;
      } else if (!model) {
        const haiku = listed.models.find((id) => id.toLowerCase().includes('haiku'));
        model = haiku ?? listed.models[0] ?? model;
      }
      return { model, models: listed.models };
    }
    return { model };
  }
  if (provider === 'ollama-cloud' && !model) {
    model = 'deepseek-v4.1-flash:1214';
  }
  return { model };
}

import type { AiProviderId, AiSettingsPublic } from '@shared/types';

export interface TranslationEngineOption {
  id: AiProviderId;
  label: string;
  hintKey:
    | 'wizard.engine.gemini.hint'
    | 'wizard.engine.openai.hint'
    | 'wizard.engine.openrouter.hint'
    | 'wizard.engine.ollamaCloud.hint'
    | 'wizard.engine.anthropic.hint'
    | 'wizard.engine.deepl.hint'
    | 'wizard.engine.local.hint'
    | 'wizard.engine.plamo.hint';
}

export function isTranslationProviderConfigured(
  provider: AiProviderId,
  aiSettings: AiSettingsPublic,
): boolean {
  switch (provider) {
    case 'gemini':
      return aiSettings.hasGeminiKey;
    case 'openai':
      return aiSettings.hasOpenAiKey;
    case 'openrouter':
      return aiSettings.hasOpenRouterKey;
    case 'ollama-cloud':
      return aiSettings.hasOllamaCloudKey;
    case 'anthropic':
      return aiSettings.hasAnthropicKey;
    case 'deepl':
      return aiSettings.hasDeepLKey;
    case 'local':
    case 'plamo':
      return true;
    default:
      return false;
  }
}

export function getConfiguredTranslationEngines(
  aiSettings: AiSettingsPublic,
): TranslationEngineOption[] {
  const options: TranslationEngineOption[] = [];
  if (aiSettings.hasGeminiKey) {
    options.push({ id: 'gemini', label: 'Gemini', hintKey: 'wizard.engine.gemini.hint' });
  }
  if (aiSettings.hasOpenAiKey) {
    options.push({ id: 'openai', label: 'OpenAI', hintKey: 'wizard.engine.openai.hint' });
  }
  if (aiSettings.hasOpenRouterKey) {
    options.push({
      id: 'openrouter',
      label: 'OpenRouter',
      hintKey: 'wizard.engine.openrouter.hint',
    });
  }
  if (aiSettings.hasOllamaCloudKey) {
    options.push({
      id: 'ollama-cloud',
      label: 'Ollama Cloud',
      hintKey: 'wizard.engine.ollamaCloud.hint',
    });
  }
  if (aiSettings.hasAnthropicKey) {
    options.push({
      id: 'anthropic',
      label: 'Claude',
      hintKey: 'wizard.engine.anthropic.hint',
    });
  }
  if (aiSettings.hasDeepLKey) {
    options.push({ id: 'deepl', label: 'DeepL', hintKey: 'wizard.engine.deepl.hint' });
  }
  options.push({ id: 'plamo', label: 'PLaMo', hintKey: 'wizard.engine.plamo.hint' });
  options.push({ id: 'local', label: 'Local', hintKey: 'wizard.engine.local.hint' });
  return options;
}

export function defaultTranslationEngine(aiSettings: AiSettingsPublic): AiProviderId {
  const options = getConfiguredTranslationEngines(aiSettings);
  return options.some((option) => option.id === aiSettings.translationProvider)
    ? aiSettings.translationProvider
    : options[0].id;
}

export function translationModelForEngine(
  engine: string,
  aiSettings: AiSettingsPublic,
): string | undefined {
  switch (engine) {
    case 'gemini':
      return aiSettings.geminiModel || undefined;
    case 'openai':
      return aiSettings.openaiModel || undefined;
    case 'openrouter':
      return aiSettings.openrouterModel || undefined;
    case 'ollama-cloud':
      return aiSettings.ollamaCloudModel || undefined;
    case 'anthropic':
      return aiSettings.anthropicModel || undefined;
    case 'local':
      return aiSettings.localModel || undefined;
    case 'plamo':
      return aiSettings.plamoModel || undefined;
    default:
      return undefined;
  }
}

export function translationEngineLabel(engine: string): string {
  switch (engine) {
    case 'gemini':
      return 'Gemini';
    case 'openai':
      return 'OpenAI';
    case 'openrouter':
      return 'OpenRouter';
    case 'ollama-cloud':
      return 'Ollama Cloud';
    case 'anthropic':
      return 'Claude';
    case 'deepl':
      return 'DeepL';
    case 'plamo':
      return 'PLaMo';
    case 'local':
      return 'Local';
    default:
      return engine || '';
  }
}

/** Target languages offered by the wizard and book settings. */
export const TRANSLATION_LANGUAGE_OPTIONS = [
  { code: 'ja', label: '日本語 (JA)' },
  { code: 'en', label: 'English (EN)' },
  { code: 'zh', label: '简体中文 (ZH)' },
  { code: 'ko', label: '한국어 (KO)' },
  { code: 'fr', label: 'Français (FR)' },
  { code: 'es', label: 'Español (ES)' },
  { code: 'de', label: 'Deutsch (DE)' },
  { code: 'it', label: 'Italiano (IT)' },
  { code: 'pt', label: 'Português (PT)' },
] as const;

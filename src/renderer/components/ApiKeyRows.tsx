import React, { useCallback, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { AiProviderId, AiSettingsPublic, SaveAiSettingsRequest } from '@shared/types';
import type { TtsEngineId } from '@shared/ttsEngines';
import { useI18n } from '../i18n';

interface ProviderRow {
  provider: AiProviderId;
  label: string;
  capability: 'translation+voice' | 'translation';
  keyUrl: string;
  placeholder: string;
  hasKeyField: keyof AiSettingsPublic;
  keyField: keyof SaveAiSettingsRequest;
  modelField: keyof SaveAiSettingsRequest;
  modelValueField: keyof AiSettingsPublic;
  voiceEngine?: TtsEngineId;
}

const PROVIDER_ROWS: ProviderRow[] = [
  {
    provider: 'gemini',
    label: 'Gemini',
    capability: 'translation+voice',
    keyUrl: 'https://aistudio.google.com/apikey',
    placeholder: 'AIza...',
    hasKeyField: 'hasGeminiKey',
    keyField: 'geminiApiKey',
    modelField: 'geminiModel',
    modelValueField: 'geminiModel',
    voiceEngine: 'gemini-tts',
  },
  {
    provider: 'openrouter',
    label: 'OpenRouter',
    capability: 'translation+voice',
    keyUrl: 'https://openrouter.ai/keys',
    placeholder: 'sk-or-...',
    hasKeyField: 'hasOpenRouterKey',
    keyField: 'openrouterApiKey',
    modelField: 'openrouterModel',
    modelValueField: 'openrouterModel',
    voiceEngine: 'openrouter-tts',
  },
  {
    provider: 'ollama-cloud',
    label: 'Ollama Cloud',
    capability: 'translation',
    keyUrl: 'https://ollama.com/settings/keys',
    placeholder: 'Ollama Cloud key',
    hasKeyField: 'hasOllamaCloudKey',
    keyField: 'ollamaCloudApiKey',
    modelField: 'ollamaCloudModel',
    modelValueField: 'ollamaCloudModel',
  },
  {
    provider: 'anthropic',
    label: 'Claude',
    capability: 'translation',
    keyUrl: 'https://platform.claude.com/settings/keys',
    placeholder: 'sk-ant-...',
    hasKeyField: 'hasAnthropicKey',
    keyField: 'anthropicApiKey',
    modelField: 'anthropicModel',
    modelValueField: 'anthropicModel',
  },
];

const OPENAI_ROW: ProviderRow = {
  provider: 'openai',
  label: 'OpenAI',
  capability: 'translation',
  keyUrl: 'https://platform.openai.com/api-keys',
  placeholder: 'sk-...',
  hasKeyField: 'hasOpenAiKey',
  keyField: 'openaiApiKey',
  modelField: 'openaiModel',
  modelValueField: 'openaiModel',
};

interface ProviderMessage {
  kind: 'ok' | 'error';
  text: string;
}

export interface ApiKeyRowsProps {
  aiSettings: AiSettingsPublic;
  onSaveAiSettings: (req: SaveAiSettingsRequest) => Promise<boolean>;
  onOpenExternalUrl: (url: string) => void;
  settingsMode?: boolean;
  onSelectVoice?: (engine: TtsEngineId) => void;
  onKeySaved?: (provider: AiProviderId) => void;
  className?: string;
}

export const ApiKeyRows: React.FC<ApiKeyRowsProps> = ({
  aiSettings,
  onSaveAiSettings,
  onOpenExternalUrl,
  settingsMode = false,
  onSelectVoice,
  onKeySaved,
  className = '',
}) => {
  const { t } = useI18n();
  const [openProvider, setOpenProvider] = useState<AiProviderId | null>(null);
  const [showOpenAiRow, setShowOpenAiRow] = useState(false);
  const [keyInputs, setKeyInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [modelInputs, setModelInputs] = useState<Partial<Record<AiProviderId, string>>>({});
  const [modelsByProvider, setModelsByProvider] = useState<
    Partial<Record<AiProviderId, string[]>>
  >({});
  const [loadingModels, setLoadingModels] = useState<AiProviderId | null>(null);
  const [busyProvider, setBusyProvider] = useState<AiProviderId | null>(null);
  const [messages, setMessages] = useState<Partial<Record<AiProviderId, ProviderMessage>>>({});
  const [modelMessages, setModelMessages] = useState<
    Partial<Record<AiProviderId, ProviderMessage>>
  >({});
  const [savedProviders, setSavedProviders] = useState<Partial<Record<AiProviderId, boolean>>>({});
  const [voiceChecked, setVoiceChecked] = useState<Partial<Record<AiProviderId, boolean>>>({});

  const hasKey = useCallback(
    (row: ProviderRow) => Boolean(aiSettings[row.hasKeyField]) || Boolean(savedProviders[row.provider]),
    [aiSettings, savedProviders],
  );

  const currentModel = useCallback(
    (row: ProviderRow) => {
      if (modelInputs[row.provider] !== undefined) return modelInputs[row.provider] ?? '';
      const value = aiSettings[row.modelValueField];
      return typeof value === 'string' ? value : '';
    },
    [aiSettings, modelInputs],
  );

  const setMessage = (provider: AiProviderId, message: ProviderMessage) => {
    setMessages((prev) => ({ ...prev, [provider]: message }));
  };

  const setModelMessage = (provider: AiProviderId, message: ProviderMessage) => {
    setModelMessages((prev) => ({ ...prev, [provider]: message }));
  };

  const loadModels = async (provider: AiProviderId) => {
    setLoadingModels(provider);
    setModelMessage(provider, { kind: 'ok', text: '' });
    try {
      const result = await window.aozoraApi.listAiModels(provider);
      if (result.ok) {
        setModelsByProvider((prev) => ({ ...prev, [provider]: result.models }));
      } else {
        setModelMessage(provider, {
          kind: 'error',
          text: result.reason ?? t('keys.noModels'),
        });
      }
    } catch (err) {
      setModelMessage(provider, {
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingModels(null);
    }
  };

  const toggleRow = (row: ProviderRow) => {
    if (openProvider === row.provider) {
      setOpenProvider(null);
      return;
    }
    setOpenProvider(row.provider);
    if (settingsMode && hasKey(row)) {
      void loadModels(row.provider);
    }
  };

  const handlePaste = async (provider: AiProviderId) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setKeyInputs((prev) => ({ ...prev, [provider]: text.trim() }));
        setMessage(provider, { kind: 'ok', text: '' });
      }
    } catch {
      setMessage(provider, { kind: 'error', text: t('keys.clipboardFailed') });
    }
  };

  const handleTestAndSave = async (row: ProviderRow) => {
    if (busyProvider) return;
    const key = (keyInputs[row.provider] ?? '').trim();
    if (!key) {
      setMessage(row.provider, { kind: 'error', text: t('keys.enterKey') });
      return;
    }
    setBusyProvider(row.provider);
    setMessage(row.provider, { kind: 'ok', text: '' });
    try {
      const test = await window.aozoraApi.testAiKey(row.provider, key);
      if (!test.ok) {
        setMessage(row.provider, {
          kind: 'error',
          text: test.reason ?? `${row.label}: HTTP error`,
        });
        return;
      }

      let model = currentModel(row).trim();
      if (row.provider === 'openrouter' || row.provider === 'anthropic') {
        const listed = await window.aozoraApi.listAiModels(row.provider);
        if (listed.ok) {
          setModelsByProvider((prev) => ({ ...prev, [row.provider]: listed.models }));
          if (row.provider === 'openrouter') {
            const preferred = 'deepseek/deepseek-v4.1-flash';
            if (!model && listed.models.includes(preferred)) model = preferred;
          } else if (!model) {
            const haiku = listed.models.find((id) => id.toLowerCase().includes('haiku'));
            model = haiku ?? listed.models[0] ?? model;
          }
        }
      } else if (row.provider === 'ollama-cloud' && !model) {
        model = 'deepseek-v4.1-flash:1214';
      }

      const req: SaveAiSettingsRequest = {
        [row.keyField]: key,
        translationProvider: row.provider,
      };
      if (model) {
        (req as Record<string, unknown>)[row.modelField] = model;
      }
      const saved = await onSaveAiSettings(req);
      if (!saved) {
        setMessage(row.provider, { kind: 'error', text: t('notice.saveFailed') });
        return;
      }
      setKeyInputs((prev) => ({ ...prev, [row.provider]: '' }));
      if (model) setModelInputs((prev) => ({ ...prev, [row.provider]: model }));
      setSavedProviders((prev) => ({ ...prev, [row.provider]: true }));
      setMessage(row.provider, { kind: 'ok', text: t('keys.saved') });
      setModelMessage(row.provider, { kind: 'ok', text: '' });
      setVoiceChecked((prev) => ({ ...prev, [row.provider]: false }));
      onKeySaved?.(row.provider);
      if (settingsMode) void loadModels(row.provider);
    } catch (err) {
      setMessage(row.provider, {
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleRemoveKey = async (row: ProviderRow) => {
    if (busyProvider) return;
    setBusyProvider(row.provider);
    try {
      const saved = await onSaveAiSettings({ [row.keyField]: '' });
      if (!saved) {
        setMessage(row.provider, { kind: 'error', text: t('notice.saveFailed') });
        return;
      }
      setSavedProviders((prev) => ({ ...prev, [row.provider]: false }));
      setKeyInputs((prev) => ({ ...prev, [row.provider]: '' }));
      setMessage(row.provider, { kind: 'ok', text: '' });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSaveModel = async (row: ProviderRow) => {
    if (busyProvider) return;
    const model = currentModel(row).trim();
    setBusyProvider(row.provider);
    try {
      const saved = await onSaveAiSettings({ [row.modelField]: model });
      if (saved) {
        setModelInputs((prev) => ({ ...prev, [row.provider]: model }));
        setModelMessage(row.provider, { kind: 'ok', text: t('keys.saved') });
      } else {
        setModelMessage(row.provider, { kind: 'error', text: t('notice.saveFailed') });
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const renderRow = (row: ProviderRow) => {
    const isOpen = openProvider === row.provider;
    const configured = hasKey(row);
    const message = messages[row.provider];
    const modelMessage = modelMessages[row.provider];
    const loading = loadingModels === row.provider;
    const busy = busyProvider === row.provider;
    const capabilityText =
      row.capability === 'translation+voice'
        ? t('keys.capTranslationVoice')
        : t('keys.capTranslation');
    const showModelMenu =
      settingsMode || (row.provider === 'openrouter' && configured);
    const modelValue = currentModel(row);
    const datalistId = `api-key-models-${row.provider}`;
    const showVoiceOpt =
      Boolean(row.voiceEngine && onSelectVoice) && (isOpen || configured);

    return (
      <div
        key={row.provider}
        className="rounded-xl border border-slate-700 bg-slate-950/60"
      >
        <button
          type="button"
          onClick={() => toggleRow(row)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-100">{row.label}</span>
            <span className="text-[11px] text-slate-400">— {capabilityText}</span>
            {configured && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {t('keys.savedBadge')}
              </span>
            )}
          </span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>
        {row.capability === 'translation' && (
          <p className="px-3 pb-2 text-[11px] leading-relaxed text-slate-500">
            {t('keys.translationOnlyVoice')}
          </p>
        )}

        {isOpen && (
          <div className="space-y-2.5 border-t border-slate-800 p-3">
            <button
              type="button"
              onClick={() => onOpenExternalUrl(row.keyUrl)}
              className="inline-flex items-center gap-1.5 text-[11px] text-indigo-300 hover:underline"
            >
              {t('keys.where')}
              <ExternalLink className="h-3 w-3" />
            </button>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={keyInputs[row.provider] ?? ''}
                onChange={(e) => {
                  const value = e.target.value;
                  setKeyInputs((prev) => ({ ...prev, [row.provider]: value }));
                  if (message?.kind === 'error') {
                    setMessage(row.provider, { kind: 'ok', text: '' });
                  }
                }}
                placeholder={configured ? '********' : row.placeholder}
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handlePaste(row.provider)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
              >
                {t('keys.paste')}
              </button>
              <button
                type="button"
                disabled={busy || !(keyInputs[row.provider] ?? '').trim()}
                onClick={() => void handleTestAndSave(row)}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {busy ? t('keys.testing') : t('keys.testSave')}
              </button>
            </div>
            {message?.text && (
              <p
                className={`text-[11px] leading-relaxed ${
                  message.kind === 'ok' ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {message.text}
              </p>
            )}

            {showVoiceOpt && row.voiceEngine && onSelectVoice && (
              <label className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-300">
                <input
                  type="checkbox"
                  checked={Boolean(voiceChecked[row.provider])}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setVoiceChecked((prev) => ({ ...prev, [row.provider]: checked }));
                    onSelectVoice(checked ? row.voiceEngine! : 'edge-tts');
                  }}
                  className="mt-0.5"
                />
                <span>{t('keys.useVoice')}</span>
              </label>
            )}

            {showModelMenu && (
              <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 space-y-1 text-[11px] text-slate-400">
                    <span>{t('keys.model')}</span>
                    <input
                      type="text"
                      list={datalistId}
                      value={modelValue}
                      onChange={(e) => {
                        const value = e.target.value;
                        setModelInputs((prev) => ({ ...prev, [row.provider]: value }));
                      }}
                      placeholder={t('keys.modelFreeText')}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                    />
                    <datalist id={datalistId}>
                      {(modelsByProvider[row.provider] ?? []).map((model) => (
                        <option key={model} value={model} />
                      ))}
                    </datalist>
                  </label>
                  <button
                    type="button"
                    disabled={loadingModels !== null}
                    onClick={() => void loadModels(row.provider)}
                    className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    {loading ? t('keys.loadingModels') : t('keys.loadModels')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveModel(row)}
                    className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    {t('keys.saveModel')}
                  </button>
                </div>
                {modelMessage?.text && (
                  <p
                    className={`text-[11px] ${
                      modelMessage.kind === 'ok' ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {modelMessage.text}
                  </p>
                )}
              </div>
            )}

            {configured && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemoveKey(row)}
                className="inline-flex items-center gap-1.5 text-[11px] text-rose-300 hover:underline disabled:opacity-50"
              >
                <Trash2 className="h-3 w-3" />
                {t('keys.remove')}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`space-y-2 ${className}`}>
      {PROVIDER_ROWS.map(renderRow)}
      {settingsMode ? (
        <div className="pt-1">{renderRow(OPENAI_ROW)}</div>
      ) : showOpenAiRow ? (
        renderRow(OPENAI_ROW)
      ) : (
        <button
          type="button"
          onClick={() => {
            setShowOpenAiRow(true);
            setOpenProvider('openai');
          }}
          className="text-[11px] text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline"
        >
          {t('welcome.keysOpenAiLink')}
        </button>
      )}
    </div>
  );
};

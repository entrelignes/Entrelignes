import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Languages,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Users,
  Wand2,
  XCircle,
} from 'lucide-react';
import type { TtsEngineId } from '@shared/ttsEngines';
import { getLocalizedCharacterName, getLocalizedVoiceLabel } from '@shared/ttsEngineLocales';
import { filterVoicesForCast, isLanguageOnlyVoiceEngine } from '@shared/ttsVoiceMatcher';
import type {
  AiProviderId,
  AiSettingsPublic,
  AiTaskProgressEvent,
  CastCharacter,
  LlmProviderId,
  LocalAiCheckResult,
  PlamoModelsResult,
  SaveAiSettingsRequest,
  SpeechSource,
  TtsVoiceOption,
} from '@shared/types';
import { useI18n } from '../i18n';
import { speechTranslationLang } from '../speechRequest';

interface AiCastPanelProps {
  aiSettings: AiSettingsPublic;
  /** 保存できたら true を返す */
  onSaveAiSettings: (req: SaveAiSettingsRequest) => Promise<boolean>;
  characters: CastCharacter[];
  characterVoiceMap: Record<string, string>;
  voices: TtsVoiceOption[];
  onAssignCharacterVoice: (characterName: string, voiceId: string) => void;
  onAutoAssignVoices: () => void;
  onRunAutoCast: () => Promise<void>;
  engine: TtsEngineId;
  speechSource: SpeechSource;
  translationLang: string;
  translationLang2?: string;
  onTranslationLangChange: (lang: string) => void;
  onRunTranslate: (onlyMissing: boolean) => Promise<void>;
  aiRunning: boolean;
  aiProgress: AiTaskProgressEvent | null;
  bookJobRunning?: boolean;
  onCancelAiTask: () => Promise<void>;
  hasDocument: boolean;
}

const LANG_OPTIONS = [
  { code: 'ja', label: '日本語 (JA)' },
  { code: 'en', label: 'English (EN)' },
  { code: 'zh', label: '简体中文 (ZH)' },
  { code: 'ko', label: '한국어 (KO)' },
  { code: 'fr', label: 'Français (FR)' },
  { code: 'es', label: 'Español (ES)' },
  { code: 'de', label: 'Deutsch (DE)' },
  { code: 'it', label: 'Italiano (IT)' },
  { code: 'pt', label: 'Português (PT)' },
];

function shortPlamoModelName(name: string): string {
  const match = name.match(/plamo-3-translate-(\d+)b/i);
  return match ? `PLaMo ${match[1]}B` : name;
}

export const AiCastPanel: React.FC<AiCastPanelProps> = ({
  aiSettings,
  onSaveAiSettings,
  characters,
  characterVoiceMap,
  voices,
  onAssignCharacterVoice,
  onAutoAssignVoices,
  onRunAutoCast,
  engine,
  speechSource,
  translationLang,
  translationLang2,
  onTranslationLangChange,
  onRunTranslate,
  aiRunning,
  aiProgress,
  bookJobRunning = false,
  onCancelAiTask,
  hasDocument,
}) => {
  const { locale, t } = useI18n();
  const jobRunning = bookJobRunning || aiRunning;
  const jobBlockedTitle = bookJobRunning ? t('job.alreadyPreparing') : undefined;
  const [showKeyForm, setShowKeyForm] = useState(
    !aiSettings.hasGeminiKey &&
      !aiSettings.hasOpenAiKey &&
      !aiSettings.hasDeepLKey &&
      aiSettings.translationProvider !== 'local' &&
      aiSettings.translationProvider !== 'plamo',
  );
  const [llmProvider, setLlmProvider] = useState<LlmProviderId>(aiSettings.llmProvider);
  const [translationProvider, setTranslationProvider] = useState<AiProviderId>(
    aiSettings.translationProvider,
  );
  const [geminiModel, setGeminiModel] = useState(aiSettings.geminiModel);
  const [openaiModel, setOpenaiModel] = useState(aiSettings.openaiModel);
  const [localBaseUrl, setLocalBaseUrl] = useState(aiSettings.localBaseUrl);
  const [localModel, setLocalModel] = useState(aiSettings.localModel);
  const [localKeyInput, setLocalKeyInput] = useState('');
  const [localModels, setLocalModels] = useState<string[]>([]);
  const [checkingLocal, setCheckingLocal] = useState(false);
  const [localCheckResult, setLocalCheckResult] = useState<LocalAiCheckResult | null>(null);
  const [plamoBaseUrl, setPlamoBaseUrl] = useState(aiSettings.plamoBaseUrl);
  const [plamoModel, setPlamoModel] = useState(aiSettings.plamoModel);
  const [plamoModels, setPlamoModels] = useState<string[]>([]);
  const [checkingPlamo, setCheckingPlamo] = useState(false);
  const [plamoCheckResult, setPlamoCheckResult] = useState<PlamoModelsResult | null>(null);

  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [deeplKeyInput, setDeeplKeyInput] = useState('');
  const [savingKeys, setSavingKeys] = useState(false);

  useEffect(() => {
    setLlmProvider(aiSettings.llmProvider);
    setTranslationProvider(aiSettings.translationProvider);
    setGeminiModel(aiSettings.geminiModel);
    setOpenaiModel(aiSettings.openaiModel);
    setLocalBaseUrl(aiSettings.localBaseUrl);
    setLocalModel(aiSettings.localModel);
    setPlamoBaseUrl(aiSettings.plamoBaseUrl);
    setPlamoModel(aiSettings.plamoModel);
  }, [
    aiSettings.llmProvider,
    aiSettings.translationProvider,
    aiSettings.geminiModel,
    aiSettings.openaiModel,
    aiSettings.localBaseUrl,
    aiSettings.localModel,
    aiSettings.plamoBaseUrl,
    aiSettings.plamoModel,
  ]);

  const handleCheckLocalAi = async (overrideUrl?: string) => {
    setCheckingLocal(true);
    try {
      const res = await window.aozoraApi.checkLocalAi(
        overrideUrl ?? localBaseUrl,
        localKeyInput ? localKeyInput : undefined,
      );
      setLocalCheckResult(res);
      if (res.connected && res.models.length > 0) {
        setLocalModels(res.models);
        if (!localModel || !res.models.includes(localModel)) {
          setLocalModel(res.models[0]);
        }
      }
    } catch (err) {
      setLocalCheckResult({
        connected: false,
        baseUrl: overrideUrl ?? localBaseUrl,
        models: [],
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCheckingLocal(false);
    }
  };

  const handleCheckPlamoModels = async () => {
    setCheckingPlamo(true);
    try {
      const res = await window.aozoraApi.listPlamoModels(plamoBaseUrl);
      setPlamoCheckResult(res);
      if (res.connected) {
        setPlamoModels(res.models);
        if (plamoModel && !res.models.includes(plamoModel)) {
          setPlamoModel('');
        }
      }
    } catch (err) {
      setPlamoCheckResult({
        connected: false,
        models: [],
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCheckingPlamo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKeys(true);
    try {
      const saved = await onSaveAiSettings({
        llmProvider,
        translationProvider,
        geminiModel,
        openaiModel,
        localBaseUrl,
        localModel,
        plamoBaseUrl,
        plamoModel,
        geminiApiKey: geminiKeyInput ? geminiKeyInput : undefined,
        openaiApiKey: openaiKeyInput ? openaiKeyInput : undefined,
        deeplApiKey: deeplKeyInput ? deeplKeyInput : undefined,
        localApiKey: localKeyInput ? localKeyInput : undefined,
      });
      // 保存に失敗したときは、入力したキーを消さずに残す（打ち直さなくて済むように）
      if (!saved) return;
      setGeminiKeyInput('');
      setOpenaiKeyInput('');
      setDeeplKeyInput('');
      setLocalKeyInput('');
    } finally {
      setSavingKeys(false);
    }
  };

  const handleClearKey = async (
    slot: 'geminiApiKey' | 'openaiApiKey' | 'deeplApiKey' | 'localApiKey',
  ) => {
    setSavingKeys(true);
    try {
      await onSaveAiSettings({ [slot]: '' });
    } finally {
      setSavingKeys(false);
    }
  };

  const activeSpeechLang =
    speechSource === 'original'
      ? 'ja'
      : speechTranslationLang(speechSource, translationLang, translationLang2);
  const languageOnlyEngine = isLanguageOnlyVoiceEngine(engine, voices);
  const castVoices = filterVoicesForCast(engine, voices, activeSpeechLang);

  const progressPercent =
    aiProgress && aiProgress.total > 0
      ? Math.round((aiProgress.current / aiProgress.total) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* AI処理の進捗表示 */}
      {aiRunning && aiProgress && (
        <div className="space-y-2 rounded-xl border border-indigo-500/40 bg-indigo-950/40 p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-indigo-200">{aiProgress.message}</span>
            <span className="font-mono text-indigo-300">{progressPercent}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => void onCancelAiTask()}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300 hover:text-rose-200"
          >
            <XCircle className="h-3.5 w-3.5" />
            {t('ai.cancelTask')}
          </button>
        </div>
      )}

      {/* 1. AI自動キャスティング＆配役表 */}
      <div className="space-y-2.5 rounded-xl border border-amber-500/25 bg-amber-950/15 p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
            <Users className="h-3.5 w-3.5 text-amber-400" />
            <span>{t('ai.castTitle')}</span>
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">{t('ai.castDesc')}</p>

        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={!hasDocument || jobRunning}
            title={jobBlockedTitle}
            onClick={() => void onRunAutoCast()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-50"
          >
            {aiRunning && aiProgress?.task === 'cast' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {t('ai.runCast')}
          </button>

          {characters.length > 0 && castVoices.length > 0 && !languageOnlyEngine && (
            <button
              type="button"
              onClick={onAutoAssignVoices}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[11px] text-slate-200 hover:bg-slate-700"
            >
              <Wand2 className="h-3.5 w-3.5 text-amber-300" />
              {t('ai.autoAssign')}
            </button>
          )}
        </div>

        {languageOnlyEngine && (
          <p className="rounded-lg border border-amber-500/20 bg-slate-950/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-200/80">
            {locale === 'ja'
              ? '※ 選択中のエンジンは言語ごとの単一音声のため、登場人物別の話者割り当てには非対応です（複数話者に対応したエンジンで配役できます）。'
              : 'Note: This engine uses a single voice per language and does not support per-character casting. Switch to a multi-voice engine for casting.'}
          </p>
        )}

        {/* 配役リスト */}
        {characters.length > 0 && (
          <div className="max-h-52 space-y-1.5 overflow-y-auto pt-1 pr-1">
            {characters.map((ch) => {
              const displayName = getLocalizedCharacterName(ch, ch.name, locale);
              return (
                <div
                  key={ch.name}
                  className="space-y-1 rounded-lg border border-slate-800 bg-slate-950/70 p-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-semibold text-amber-200" title={ch.name}>
                      {displayName}
                      {locale !== 'ja' && displayName !== ch.name && (
                        <span className="ml-1 font-normal text-[10px] text-slate-400">
                          ({ch.name})
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-500">
                      {t('ai.linesCount', { count: ch.lineCount })}
                    </span>
                  </div>
                  {!languageOnlyEngine && (
                    <select
                      value={characterVoiceMap[ch.name] ?? ''}
                      onChange={(e) => onAssignCharacterVoice(ch.name, e.target.value)}
                      disabled={castVoices.length === 0}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:border-amber-500 focus:outline-none disabled:opacity-50"
                    >
                      <option value="">{t('ai.useDefaultDialogue')}</option>
                      {castVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {getLocalizedVoiceLabel(v, locale)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. 高精度一括翻訳 */}
      <div className="space-y-2.5 rounded-xl border border-sky-500/25 bg-sky-950/15 p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-200">
          <Languages className="h-3.5 w-3.5 text-sky-400" />
          <span>{t('ai.translateTitle')}</span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-400">{t('ai.translateDesc')}</p>

        <select
          value={translationLang}
          onChange={(e) => onTranslationLangChange(e.target.value)}
          disabled={jobRunning}
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
        >
          {LANG_OPTIONS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!hasDocument || jobRunning}
            title={jobBlockedTitle}
            onClick={() => void onRunTranslate(true)}
            className="flex items-center justify-center gap-1 rounded-lg bg-sky-600 px-2.5 py-2 text-[11px] font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
          >
            {aiRunning && aiProgress?.task === 'translate' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Languages className="h-3.5 w-3.5" />
            )}
            {t('ai.translateMissing')}
          </button>
          <button
            type="button"
            disabled={!hasDocument || jobRunning}
            title={jobBlockedTitle}
            onClick={() => void onRunTranslate(false)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            {t('ai.translateAll')}
          </button>
        </div>
      </div>

      {/* 3. APIキー＆プロバイダー設定（OS暗号化保存） */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60">
        <button
          type="button"
          onClick={() => setShowKeyForm((prev) => !prev)}
          className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold text-slate-200"
        >
          <span className="flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
            {t('ai.apiSettingsTitle')}
          </span>
          {showKeyForm ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showKeyForm && (
          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="space-y-3 border-t border-slate-800 p-3 text-[11px]"
          >
            <div className="flex items-center gap-1.5 text-emerald-300/90">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>{t('ai.encryptedHint')}</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-slate-400">{t('ai.castingProvider')}</label>
                <select
                  value={llmProvider}
                  onChange={(e) => setLlmProvider(e.target.value as LlmProviderId)}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                >
                  <option value="gemini">Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="local">{t('ai.localTitle')}</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-slate-400">{t('ai.translationProvider')}</label>
                <select
                  value={translationProvider}
                  onChange={(e) => setTranslationProvider(e.target.value as AiProviderId)}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                >
                  <option value="gemini">Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="deepl">DeepL API</option>
                  <option value="local">{t('ai.localTitle')}</option>
                  <option value="plamo">{t('ai.plamoTitle')}</option>
                </select>
              </div>
            </div>

            {/* ローカル / Google Colab AI 設定ボックス */}
            {(llmProvider === 'local' || translationProvider === 'local') && (
              <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-200">
                    <Server className="h-3.5 w-3.5 text-emerald-400" />
                    {t('ai.localTitle')}
                  </span>
                  <button
                    type="button"
                    disabled={checkingLocal}
                    onClick={() => void handleCheckLocalAi()}
                    className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-2.5 w-2.5 ${checkingLocal ? 'animate-spin' : ''}`} />
                    {t('ai.localCheck')}
                  </button>
                </div>

                {/* クイックプリセット */}
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const url = 'http://127.0.0.1:11434/v1';
                      setLocalBaseUrl(url);
                      void handleCheckLocalAi(url);
                    }}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    Ollama (11434)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = 'http://127.0.0.1:1234/v1';
                      setLocalBaseUrl(url);
                      void handleCheckLocalAi(url);
                    }}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    LM Studio (1234)
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-400">{t('ai.localUrlLabel')}</label>
                  <input
                    type="text"
                    value={localBaseUrl}
                    onChange={(e) => setLocalBaseUrl(e.target.value)}
                    placeholder="https://xxxx.trycloudflare.com/v1"
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-400">{t('ai.localModelLabel')}</label>
                  {localModels.length > 0 ? (
                    <select
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-100"
                    >
                      {localModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      placeholder={
                        locale === 'ja'
                          ? '例: gemma3:12b / qwen2.5:14b（空欄なら自動選択）'
                          : 'e.g. gemma3:12b / qwen2.5:14b (blank = auto)'
                      }
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                    />
                  )}
                </div>

                <KeyInputRow
                  label={locale === 'ja' ? '認証トークン（不要なら空欄）' : 'Auth Token (optional)'}
                  configured={aiSettings.hasLocalApiKey}
                  value={localKeyInput}
                  onChange={setLocalKeyInput}
                  onClear={() => void handleClearKey('localApiKey')}
                  placeholder={
                    locale === 'ja'
                      ? 'Colab等でBearer認証を設定した場合のみ'
                      : 'Only if Bearer auth is enabled'
                  }
                />

                {localCheckResult && (
                  <p
                    className={`text-[10px] ${
                      localCheckResult.connected ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {localCheckResult.connected
                      ? locale === 'ja'
                        ? `接続OK（${localCheckResult.models.length}個のモデルを検出）`
                        : `Connected (${localCheckResult.models.length} models found)`
                      : localCheckResult.error}
                  </p>
                )}
              </div>
            )}

            {/* PLaMo (local, via Ollama) 設定ボックス */}
            {translationProvider === 'plamo' && (
              <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-200">
                    <Server className="h-3.5 w-3.5 text-amber-400" />
                    {t('ai.plamoTitle')}
                  </span>
                  <button
                    type="button"
                    disabled={checkingPlamo}
                    onClick={() => void handleCheckPlamoModels()}
                    className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-2.5 w-2.5 ${checkingPlamo ? 'animate-spin' : ''}`} />
                    {t('ai.plamoCheck')}
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-400">{t('ai.plamoUrlLabel')}</label>
                  <input
                    type="text"
                    value={plamoBaseUrl}
                    onChange={(e) => setPlamoBaseUrl(e.target.value)}
                    placeholder="http://127.0.0.1:11434"
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-400">{t('ai.plamoModelLabel')}</label>
                  <select
                    value={plamoModel}
                    onChange={(e) => setPlamoModel(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-100"
                  >
                    <option value="">{t('ai.plamoAutomatic')}</option>
                    {(plamoModel && !plamoModels.includes(plamoModel)
                      ? [plamoModel, ...plamoModels]
                      : plamoModels
                    ).map((m) => (
                      <option key={m} value={m}>
                        {shortPlamoModelName(m)}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="text-[10px] leading-relaxed text-slate-400">{t('ai.plamoHelp')}</p>

                {plamoCheckResult && (
                  <p
                    className={`text-[10px] ${
                      plamoCheckResult.connected ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {plamoCheckResult.connected
                      ? t('ai.plamoConnected', { count: plamoCheckResult.models.length })
                      : plamoCheckResult.error}
                  </p>
                )}
              </div>
            )}

            {/* Gemini Key */}
            <KeyInputRow
              label="Gemini API Key"
              configured={aiSettings.hasGeminiKey}
              value={geminiKeyInput}
              onChange={setGeminiKeyInput}
              onClear={() => void handleClearKey('geminiApiKey')}
              placeholder="AIza..."
            />

            {/* OpenAI Key */}
            <KeyInputRow
              label={
                locale === 'ja'
                  ? 'OpenAI API Key (翻訳・多言語TTS)'
                  : 'OpenAI API Key (Translation / TTS)'
              }
              configured={aiSettings.hasOpenAiKey}
              value={openaiKeyInput}
              onChange={setOpenaiKeyInput}
              onClear={() => void handleClearKey('openaiApiKey')}
              placeholder="sk-..."
            />

            {/* DeepL Key */}
            <KeyInputRow
              label={
                locale === 'ja'
                  ? 'DeepL API Key (Free/Pro自動判別)'
                  : 'DeepL API Key (Auto Free/Pro)'
              }
              configured={aiSettings.hasDeepLKey}
              value={deeplKeyInput}
              onChange={setDeeplKeyInput}
              onClear={() => void handleClearKey('deeplApiKey')}
              placeholder="xxxxxxxx-xxxx-...:fx"
            />

            {/* モデル名 */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-slate-400">
                  {locale === 'ja' ? 'Geminiモデル' : 'Gemini Model'}
                </label>
                <input
                  type="text"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-200"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-slate-400">
                  {locale === 'ja' ? 'OpenAIモデル' : 'OpenAI Model'}
                </label>
                <input
                  type="text"
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-200"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingKeys}
              className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingKeys ? t('ai.saving') : t('ai.saveSettings')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

const KeyInputRow: React.FC<{
  label: string;
  configured: boolean;
  value: string;
  onChange: (v: string) => void;
  onClear: () => void;
  placeholder: string;
}> = ({ label, configured, value, onChange, onClear, placeholder }) => {
  const { t } = useI18n();
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label className="text-slate-400">{label}</label>
        {configured && (
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
            <CheckCircle2 className="h-3 w-3" />
            {t('ai.registered')}
            <button
              type="button"
              onClick={onClear}
              className="ml-1 text-slate-500 underline hover:text-rose-400"
            >
              {t('ai.delete')}
            </button>
          </span>
        )}
      </div>
      <input
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={configured ? '********' : placeholder}
        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
      />
    </div>
  );
};

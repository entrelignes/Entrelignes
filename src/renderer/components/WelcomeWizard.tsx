import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, X } from 'lucide-react';
import type {
  AiSettingsPublic,
  LibraryBookSummary,
  LocalToolProgressEvent,
  LocalToolsStatus,
  MachineInfo,
  PlamoSize,
  QwenModelId,
  SaveAiSettingsRequest,
  SetupRecommendation,
  TtsEngineId,
} from '@shared/types';
import { QWEN_MODEL_DEFAULT, QWEN_MODEL_SMALL } from '@shared/qwenModels';
import { UI_LOCALES, useI18n, type MessageKey } from '../i18n';
import { useLibraryStorage } from '../useLibraryStorage';
import { StarterBooksRow } from './StarterBooksRow';

interface WelcomeWizardProps {
  open: boolean;
  onClose: () => void;
  onOpenHelp: (topicId?: string) => void;
  onFindBook: () => void;
  onLoadUrl: (url: string) => void;
  libraryBooks: LibraryBookSummary[];
  onCopyBooksToFolder: (target: string) => Promise<{ copied: number; skipped: number }>;
  onLibraryChanged: () => Promise<void> | void;
  aiSettings: AiSettingsPublic;
  onSaveAiSettings: (req: SaveAiSettingsRequest) => Promise<boolean>;
  onApplyVoice: (engine: TtsEngineId, qwenModel?: QwenModelId) => void;
}

type VoiceChoice = 'online' | 'qwen' | 'qwen-small';
type TranslationChoice = 'gemini' | 'plamo' | 'not-now';
type WizardStepId = 'welcome' | 'books' | 'mac' | 'voices' | 'translation' | 'done';

const QWEN_VOICE_COMMANDS = [
  'curl -LsSf https://astral.sh/uv/install.sh | sh',
  "~/.local/bin/uv tool install 'mlx-audio[tts,server]'",
];

const PLAMO_SIZE_GB: Record<PlamoSize, string> = {
  '2b': '1.8',
  '8b': '5.3',
  '31b': '19',
};

function plamoModelName(size: PlamoSize): string {
  return `hf.co/pfnet/plamo-3-translate-${size}-GGUF:Q4_K_M`;
}

const INSTALL_STEP_KEYS: Record<string, MessageKey> = {
  'ollama-open': 'welcome.installStep.ollama-open',
  'ollama-waiting': 'welcome.installStep.ollama-waiting',
  'plamo-download': 'welcome.installStep.plamo-download',
  'uv-install': 'welcome.installStep.uv-install',
  'mlx-audio-install': 'welcome.installStep.mlx-audio-install',
  'qwen-server': 'welcome.installStep.qwen-server',
  'qwen-download': 'welcome.installStep.qwen-download',
  done: 'welcome.installStep.done',
};

function defaultPlaMoSize(recommendation: SetupRecommendation | null, info: MachineInfo | null): PlamoSize {
  if (recommendation?.translation === 'plamo-31b') return '31b';
  if (recommendation?.translation === 'plamo-8b') return '8b';
  if (recommendation?.translation === 'plamo-2b') return '2b';
  const mem = info?.totalMemGB ?? 16;
  if (mem >= 64) return '31b';
  if (mem >= 16) return '8b';
  return '2b';
}

function voiceChoiceFromRecommendation(recommendation: SetupRecommendation | null): VoiceChoice | null {
  if (!recommendation) return null;
  if (recommendation.voice === 'qwen-small') return 'qwen-small';
  if (recommendation.voice === 'qwen') return 'qwen';
  return 'online';
}

function translationChoiceFromRecommendation(
  recommendation: SetupRecommendation | null,
): TranslationChoice | null {
  if (!recommendation) return null;
  return recommendation.translation === 'online' ? 'gemini' : 'plamo';
}

export const WelcomeWizard: React.FC<WelcomeWizardProps> = ({
  open,
  onClose,
  onOpenHelp,
  onFindBook,
  onLoadUrl,
  libraryBooks,
  onCopyBooksToFolder,
  onLibraryChanged,
  aiSettings,
  onSaveAiSettings,
  onApplyVoice,
}) => {
  const { locale, setLocale, t } = useI18n();
  const [stepIndex, setStepIndex] = useState(0);
  const [machineInfo, setMachineInfo] = useState<MachineInfo | null>(null);
  const [machineLoading, setMachineLoading] = useState(false);
  const [machineError, setMachineError] = useState(false);
  const [voiceChoice, setVoiceChoice] = useState<VoiceChoice | null>(null);
  const [translationChoice, setTranslationChoice] = useState<TranslationChoice | null>(null);
  const [plamoSize, setPlaMoSize] = useState<PlamoSize>('8b');
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [localStatus, setLocalStatus] = useState<LocalToolsStatus | null>(null);
  const [ollamaNeeded, setOllamaNeeded] = useState(false);
  const [ollamaCheckMessage, setOllamaCheckMessage] = useState<string | null>(null);
  const [installTarget, setInstallTarget] = useState<'voice' | 'plamo' | 'ollama' | null>(null);
  const [installRunning, setInstallRunning] = useState(false);
  const [installProgress, setInstallProgress] = useState<LocalToolProgressEvent | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installCancelled, setInstallCancelled] = useState(false);
  const [installDone, setInstallDone] = useState<{ voice?: boolean; plamo?: boolean }>({});
  const [installLogPath, setInstallLogPath] = useState<string | null>(null);
  const installTargetRef = useRef<'voice' | 'plamo' | 'ollama' | null>(null);

  const canChooseLibrary =
    typeof window !== 'undefined' &&
    typeof window.aozoraApi?.getLibraryFolder === 'function' &&
    typeof window.aozoraApi?.chooseLibraryFolder === 'function' &&
    typeof window.aozoraApi?.setLibraryFolder === 'function';

  const {
    libraryFolder,
    pendingCopyFolder,
    copyNotice,
    applyFolder,
    chooseFolder,
    copyAndSetFolder,
  } = useLibraryStorage({
    libraryBooks,
    onCopyBooksToFolder,
    onLibraryChanged,
    active: open && canChooseLibrary,
  });

  const steps = useMemo<WizardStepId[]>(
    () =>
      canChooseLibrary
        ? ['welcome', 'books', 'mac', 'voices', 'translation', 'done']
        : ['welcome', 'mac', 'voices', 'translation', 'done'],
    [canChooseLibrary],
  );
  const currentStep = steps[Math.min(stepIndex, steps.length - 1)];

  const recommendation = useMemo(
    () => (machineInfo ? recommendSetupLocal(machineInfo) : null),
    [machineInfo],
  );

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setMachineInfo(null);
    setMachineError(false);
    setVoiceChoice(null);
    setTranslationChoice(null);
    setPlaMoSize('8b');
    setGeminiKeyInput('');
    setSavingKey(false);
    setKeySaved(false);
    setLocalStatus(null);
    setOllamaNeeded(false);
    setOllamaCheckMessage(null);
    setInstallTarget(null);
    setInstallRunning(false);
    setInstallProgress(null);
    setInstallError(null);
    setInstallCancelled(false);
    setInstallDone({});
    setInstallLogPath(null);
    installTargetRef.current = null;

    let cancelled = false;
    setMachineLoading(true);
    void window.aozoraApi
      .getMachineInfo()
      .then((info) => {
        if (cancelled) return;
        setMachineInfo(info);
        const rec = recommendSetupLocal(info);
        setVoiceChoice((prev) => prev ?? voiceChoiceFromRecommendation(rec));
        setTranslationChoice((prev) => prev ?? translationChoiceFromRecommendation(rec));
        setPlaMoSize(defaultPlaMoSize(rec, info));
      })
      .catch(() => {
        if (cancelled) return;
        setMachineError(true);
        setVoiceChoice((prev) => prev ?? 'online');
        setTranslationChoice((prev) => prev ?? 'gemini');
      })
      .finally(() => {
        if (!cancelled) setMachineLoading(false);
      });

    void window.aozoraApi
      .getLocalToolsStatus()
      .then((status) => {
        if (!cancelled) setLocalStatus(status);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [open, canChooseLibrary]);

  useEffect(() => {
    if (!open) return;
    const off = window.aozoraApi?.onLocalToolProgress?.((progress) => {
      if (installTargetRef.current) {
        setInstallProgress(progress);
        if (progress.logPath) setInstallLogPath(progress.logPath);
      }
    });
    return () => {
      off?.();
    };
  }, [open]);

  const applyVoiceChoice = useCallback(
    (choice: VoiceChoice) => {
      setVoiceChoice(choice);
      if (choice === 'online') {
        onApplyVoice('edge-tts');
      } else if (choice === 'qwen-small') {
        onApplyVoice('qwen-local', QWEN_MODEL_SMALL);
      } else {
        onApplyVoice('qwen-local', QWEN_MODEL_DEFAULT);
      }
    },
    [onApplyVoice],
  );

  const applyTranslationChoice = useCallback(
    (choice: TranslationChoice, size: PlamoSize = plamoSize) => {
      setTranslationChoice(choice);
      if (choice === 'gemini') {
        void onSaveAiSettings({ translationProvider: 'gemini' });
      } else if (choice === 'plamo') {
        void onSaveAiSettings({
          translationProvider: 'plamo',
          plamoModel: plamoModelName(size),
        });
      }
    },
    [onSaveAiSettings, plamoSize],
  );

  const refreshLocalStatus = useCallback(async (): Promise<LocalToolsStatus | null> => {
    try {
      const status = await window.aozoraApi.getLocalToolsStatus();
      setLocalStatus(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  const handleVoiceInstallNow = useCallback(async () => {
    if (installRunning) return;
    setInstallTarget('voice');
    installTargetRef.current = 'voice';
    setInstallRunning(true);
    setInstallProgress(null);
    setInstallError(null);
    setInstallCancelled(false);
    setInstallLogPath(null);
    try {
      const model = voiceChoice === 'qwen-small' ? QWEN_MODEL_SMALL : QWEN_MODEL_DEFAULT;
      const result = await window.aozoraApi.installLocalVoice(model);
      if (result.logPath) setInstallLogPath(result.logPath);
      if (result.ok) {
        setInstallDone((prev) => ({ ...prev, voice: true }));
        setInstallTarget(null);
        setInstallProgress(null);
        await refreshLocalStatus();
      } else if (result.cancelled) {
        setInstallCancelled(true);
      } else {
        setInstallError(result.error ?? 'Unknown error');
      }
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallRunning(false);
      installTargetRef.current = null;
    }
  }, [installRunning, refreshLocalStatus, voiceChoice]);

  const startPlamoInstall = useCallback(
    async (size: PlamoSize) => {
      setInstallTarget('plamo');
      installTargetRef.current = 'plamo';
      setInstallRunning(true);
      setInstallProgress(null);
      setInstallError(null);
      setInstallCancelled(false);
      setInstallLogPath(null);
      setOllamaCheckMessage(null);
      try {
        const result = await window.aozoraApi.installPlamoModel(size);
        if (result.logPath) setInstallLogPath(result.logPath);
        if (result.ok) {
          setInstallDone((prev) => ({ ...prev, plamo: true }));
          setInstallTarget(null);
          setInstallProgress(null);
          await refreshLocalStatus();
        } else if (result.cancelled) {
          setInstallCancelled(true);
        } else {
          const error = result.error ?? 'Unknown error';
          if (/ollama is not running/i.test(error)) {
            setInstallError(t('welcome.translationOllamaNotRunning'));
            setOllamaNeeded(true);
          } else {
            setInstallError(error);
          }
        }
      } catch (err) {
        setInstallError(err instanceof Error ? err.message : String(err));
      } finally {
        setInstallRunning(false);
        installTargetRef.current = null;
      }
    },
    [refreshLocalStatus, t],
  );

  const handlePlamoInstallNow = useCallback(async () => {
    if (installRunning) return;
    setInstallError(null);
    setOllamaCheckMessage(null);
    const status = await refreshLocalStatus();
    if (status?.ollama.running) {
      setOllamaNeeded(false);
      await startPlamoInstall(plamoSize);
      return;
    }
    setOllamaNeeded(true);
    setInstallTarget('ollama');
    installTargetRef.current = 'ollama';
    try {
      await window.aozoraApi.installOllamaApp();
    } catch {
      // Opening the browser can fail in unusual environments; the instructions remain visible.
    } finally {
      installTargetRef.current = null;
      setInstallTarget(null);
    }
  }, [installRunning, plamoSize, refreshLocalStatus, startPlamoInstall]);

  const handleOllamaCheck = useCallback(async () => {
    if (installRunning) return;
    setOllamaCheckMessage(null);
    const status = await refreshLocalStatus();
    if (status?.ollama.running) {
      setOllamaNeeded(false);
      await startPlamoInstall(plamoSize);
    } else {
      setOllamaCheckMessage(t('welcome.translationOllamaNotRunning'));
    }
  }, [installRunning, plamoSize, refreshLocalStatus, startPlamoInstall, t]);

  const handleCancelInstall = useCallback(async () => {
    try {
      await window.aozoraApi.cancelLocalToolInstall();
    } catch {
      // ignore
    }
  }, []);

  const voiceToolsInstalled = Boolean(
    localStatus && localStatus.uv && localStatus.mlxAudio && localStatus.qwenModelCached,
  );
  const installedPlamoSizes = useMemo(() => {
    if (!localStatus) return [] as PlamoSize[];
    const found = new Set<PlamoSize>();
    for (const name of localStatus.plamoModels) {
      const match = name.match(/plamo-3-translate-(2b|8b|31b)(?:-|:|$)/i);
      if (match) found.add(match[1].toLowerCase() as PlamoSize);
    }
    return (['2b', '8b', '31b'] as PlamoSize[]).filter((size) => found.has(size));
  }, [localStatus]);
  const plamoInstalled = installedPlamoSizes.length > 0;
  const selectedPlamoInstalled = installedPlamoSizes.includes(plamoSize);

  const handleRefreshLocalStatus = useCallback(async () => {
    const status = await refreshLocalStatus();
    if (status?.ollama.running) setOllamaNeeded(false);
  }, [refreshLocalStatus]);

  const handleSaveGeminiKey = useCallback(async () => {
    const key = geminiKeyInput.trim();
    if (!key || savingKey) return;
    setSavingKey(true);
    try {
      const ok = await onSaveAiSettings({ geminiApiKey: key, translationProvider: 'gemini' });
      if (ok) {
        setGeminiKeyInput('');
        setKeySaved(true);
      }
    } finally {
      setSavingKey(false);
    }
  }, [geminiKeyInput, onSaveAiSettings, savingKey]);

  if (!open) return null;

  const advanceStep = () => {
    if (currentStep === 'voices') {
      const choice =
        voiceChoice ?? voiceChoiceFromRecommendation(recommendation) ?? 'online';
      applyVoiceChoice(choice);
    } else if (currentStep === 'translation') {
      const choice =
        translationChoice ?? translationChoiceFromRecommendation(recommendation) ?? 'not-now';
      applyTranslationChoice(choice, plamoSize);
    }
    setStepIndex((prev) => Math.min(prev + 1, steps.length - 1));
  };

  const goNext = advanceStep;
  const goBack = () => setStepIndex((prev) => Math.max(0, prev - 1));
  const skipStep = advanceStep;

  const languageOptions = useMemo(() => {
    const first = ['en', 'fr', 'ja'];
    const ordered = [
      ...first
        .map((code) => UI_LOCALES.find((item) => item.code === code))
        .filter((item): item is (typeof UI_LOCALES)[number] => Boolean(item)),
      ...UI_LOCALES.filter((item) => !first.includes(item.code)),
    ];
    return ordered;
  }, []);

  const recommendedVoice = voiceChoiceFromRecommendation(recommendation);
  const recommendedTranslation = translationChoiceFromRecommendation(recommendation);

  const stepLabel = (step: WizardStepId): string => {
    switch (step) {
      case 'welcome':
        return t('welcome.title');
      case 'books':
        return t('welcome.booksTitle');
      case 'mac':
        return t('welcome.macTitle');
      case 'voices':
        return t('welcome.voicesTitle');
      case 'translation':
        return t('welcome.translationTitle');
      case 'done':
        return t('welcome.doneTitle');
    }
  };

  const installStepText = (progress: LocalToolProgressEvent | null): string => {
    if (!progress) return '';
    if (progress.step === 'qwen-download' && voiceChoice === 'qwen-small') {
      return t('welcome.installStep.qwen-download-small');
    }
    const key = INSTALL_STEP_KEYS[progress.step];
    return key ? t(key) : progress.message;
  };

  const installProgressBlock = (target: 'voice' | 'plamo') => {
    if (target === 'plamo' && ollamaNeeded) return null;
    const isActive = installTarget === target;
    const isDone = target === 'voice' ? installDone.voice : installDone.plamo;
    if (!isActive && !isDone) return null;
    const showProgress =
      isActive && (installRunning || installProgress || installError || installCancelled);
    return (
      <div className="mt-3 space-y-2">
        {showProgress && (
          <div className="space-y-1.5 rounded-lg border border-slate-700 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-200">
              <span className="flex items-center gap-1.5">
                {installRunning && <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />}
                {installProgress
                  ? installStepText(installProgress)
                  : installRunning
                    ? t('welcome.downloading')
                    : ''}
              </span>
              {installRunning && (
                <button
                  type="button"
                  onClick={() => void handleCancelInstall()}
                  className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  {t('welcome.cancelInstall')}
                </button>
              )}
            </div>
            {installRunning && (
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full rounded-full bg-indigo-500 transition-all ${
                    installProgress?.percent === undefined ? 'w-full animate-pulse' : ''
                  }`}
                  style={
                    installProgress?.percent !== undefined
                      ? { width: `${installProgress.percent}%` }
                      : undefined
                  }
                />
              </div>
            )}
            {installProgress?.percent !== undefined && installRunning && (
              <div className="text-right font-mono text-[10px] text-slate-400">
                {installProgress.percent}%
              </div>
            )}
          </div>
        )}
        {installCancelled && isActive && (
          <p className="text-[11px] text-amber-300">{t('welcome.installCancelled')}</p>
        )}
        {installError && isActive && (
          <div className="space-y-1 text-[11px] text-rose-300">
            <p>{t('welcome.installFailed', { error: installError })}</p>
            {installLogPath && (
              <button
                type="button"
                onClick={() => void window.aozoraApi.openLocalToolLog(installLogPath)}
                className="rounded border border-rose-500/40 px-2 py-0.5 text-rose-200 hover:bg-rose-950/40"
              >
                {t('welcome.showLog')}
              </button>
            )}
          </div>
        )}
        {isDone && !isActive && (
          <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t('welcome.installDone')}
          </p>
        )}
      </div>
    );
  };

  const renderRecommendationLabel = (): string => {
    if (!recommendation) return '';
    const voiceKey: Record<SetupRecommendation['voice'], MessageKey> = {
      online: 'welcome.macRecommendationVoiceOnline',
      qwen: 'welcome.macRecommendationVoiceQwen',
      'qwen-small': 'welcome.macRecommendationVoiceQwenSmall',
    };
    const transKey: Record<SetupRecommendation['translation'], MessageKey> = {
      online: 'welcome.macRecommendationTranslationOnline',
      'plamo-2b': 'welcome.macRecommendationTranslationPlamo2b',
      'plamo-8b': 'welcome.macRecommendationTranslationPlamo8b',
      'plamo-31b': 'welcome.macRecommendationTranslationPlamo31b',
    };
    return t('welcome.macRecommendation', {
      voice: t(voiceKey[recommendation.voice]),
      translation: t(transKey[recommendation.translation]),
    });
  };

  const currentVoiceSummary = () => {
    if (voiceChoice === 'online') return t('welcome.voiceOnline');
    if (voiceChoice === 'qwen') return t('welcome.voiceQwen');
    if (voiceChoice === 'qwen-small') return t('welcome.voiceQwenSmall');
    return t('welcome.notSet');
  };

  const currentTranslationSummary = () => {
    if (translationChoice === 'gemini') return t('welcome.translationGemini');
    if (translationChoice === 'plamo') return `${t('welcome.translationPlamo')} · PLaMo ${plamoSize.toUpperCase()}`;
    if (translationChoice === 'not-now') return t('welcome.translationNotNow');
    return t('welcome.notSet');
  };

  const geminiLink = 'https://aistudio.google.com/apikey';
  const hasSavedGeminiKey = aiSettings.hasGeminiKey || keySaved;

  const radioCardClass = (selected: boolean) =>
    `w-full rounded-xl border p-3 text-left transition ${
      selected
        ? 'border-indigo-400 bg-indigo-500/15'
        : 'border-slate-700 bg-slate-950/50 hover:border-slate-600 hover:bg-slate-900'
    }`;

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <div className="text-sm font-bold text-slate-100">{stepLabel(currentStep)}</div>
            <div className="text-[11px] text-slate-400">
              {t('welcome.stepOf', {
                current: Math.min(stepIndex + 1, steps.length),
                total: steps.length,
              })}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 text-xs">
          {currentStep === 'welcome' && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-100">{t('welcome.title')}</h2>
              <p className="text-[13px] leading-relaxed text-slate-300">{t('welcome.intro')}</p>
              <label className="block space-y-1.5">
                <span className="font-semibold text-slate-200">{t('welcome.languageLabel')}</span>
                <select
                  value={locale}
                  onChange={(e) => setLocale(e.target.value as typeof locale)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {languageOptions.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.nativeLabel}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {currentStep === 'books' && (
            <div className="space-y-3">
              <p className="text-[13px] leading-relaxed text-slate-300">{t('welcome.booksTitle')}</p>
              <button
                type="button"
                onClick={() => {
                  if (libraryFolder) void applyFolder(null);
                }}
                className={radioCardClass(!libraryFolder)}
              >
                <div className="font-semibold text-slate-100">{t('welcome.booksInside')}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  {t('welcome.booksInsideDesc')}
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!libraryFolder) void chooseFolder();
                }}
                className={radioCardClass(Boolean(libraryFolder))}
              >
                <div className="font-semibold text-slate-100">{t('welcome.booksFolder')}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  {t('welcome.booksFolderDesc')}
                </div>
              </button>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <button
                  type="button"
                  onClick={() => void chooseFolder()}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
                >
                  {t('welcome.booksChooseFolder')}
                </button>
                <span className="break-all text-[11px] text-slate-400">
                  {libraryFolder
                    ? t('welcome.booksCurrent', { path: libraryFolder })
                    : t('welcome.booksInsideCurrent')}
                </span>
              </div>
              {pendingCopyFolder && (
                <div className="space-y-2 rounded-lg border border-indigo-500/40 bg-indigo-950/30 p-3">
                  <p className="leading-relaxed text-slate-200">
                    {t('libraryStorage.copyConfirm', { count: libraryBooks.length })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyAndSetFolder(pendingCopyFolder)}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
                    >
                      {t('libraryStorage.copy')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void applyFolder(pendingCopyFolder)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                    >
                      {t('libraryStorage.dontCopy')}
                    </button>
                  </div>
                </div>
              )}
              {copyNotice && <p className="text-[11px] leading-relaxed text-slate-400">{copyNotice}</p>}
            </div>
          )}

          {currentStep === 'mac' && (
            <div className="space-y-3">
              <p className="text-[13px] leading-relaxed text-slate-300">{t('welcome.macTitle')}</p>
              {machineLoading && (
                <p className="flex items-center gap-2 text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t('welcome.downloading')}
                </p>
              )}
              {machineError && <p className="text-rose-300">{t('notice.loadFailed')}</p>}
              {machineInfo && recommendation && (
                <>
                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-4 font-mono text-[12px] text-slate-200">
                    {t('welcome.macSpecs', {
                      chip: machineInfo.chip,
                      memory: machineInfo.totalMemGB,
                      disk: machineInfo.freeDiskGB,
                    })}
                  </div>
                  <p className="text-[13px] leading-relaxed text-slate-100">
                    {renderRecommendationLabel()}
                  </p>
                  {recommendation.notes.map((note) => (
                    <p key={note} className="text-[11px] leading-relaxed text-amber-300">
                      {t(note as MessageKey)}
                    </p>
                  ))}
                </>
              )}
            </div>
          )}

          {currentStep === 'voices' && (
            <div className="space-y-3">
              <p className="text-[13px] leading-relaxed text-slate-300">{t('welcome.voicesTitle')}</p>
              {([
                { id: 'online' as VoiceChoice, title: t('welcome.voiceOnline'), desc: t('welcome.voiceOnlineDesc') },
                { id: 'qwen' as VoiceChoice, title: t('welcome.voiceQwen'), desc: t('welcome.voiceQwenDesc') },
                {
                  id: 'qwen-small' as VoiceChoice,
                  title: t('welcome.voiceQwenSmall'),
                  desc: t('welcome.voiceQwenSmallDesc'),
                },
              ]).map((option) => (
                <div key={option.id}>
                  <button
                    type="button"
                    onClick={() => applyVoiceChoice(option.id)}
                    className={radioCardClass(voiceChoice === option.id)}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-100">{option.title}</span>
                      {recommendedVoice === option.id && (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          {t('welcome.recommended')}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                      {option.desc}
                    </div>
                  </button>
                  {option.id !== 'online' && voiceChoice === option.id && (
                    <div className="mt-2 space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                      {voiceToolsInstalled && (
                        <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('welcome.alreadyInstalled')}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={installRunning}
                          onClick={() => void handleVoiceInstallNow()}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                        >
                          {voiceToolsInstalled
                            ? t('welcome.checkItWorks')
                            : t('welcome.installNow')}
                        </button>
                        <button
                          type="button"
                          disabled={installRunning}
                          onClick={() => void handleRefreshLocalStatus()}
                          className="text-[11px] text-slate-400 underline hover:text-slate-200 disabled:opacity-50"
                        >
                          {t('welcome.checkAgain')}
                        </button>
                      </div>
                      {installProgressBlock('voice')}
                      <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <summary className="cursor-pointer font-medium text-slate-300">
                          {t('welcome.installLater')}
                        </summary>
                        <div className="mt-2 font-semibold text-slate-200">
                          {t('welcome.howToInstall')}
                        </div>
                        <p className="mt-1 leading-relaxed text-slate-400">
                          {t('welcome.howToInstallVoiceNote')}
                        </p>
                        <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-indigo-200">
                          <code>{QWEN_VOICE_COMMANDS.join('\n')}</code>
                        </pre>
                        <button
                          type="button"
                          onClick={() => onOpenHelp('local-tools')}
                          className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-indigo-300 hover:underline"
                        >
                          {t('welcome.openLocalToolsHelp')}
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </details>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {currentStep === 'translation' && (
            <div className="space-y-3">
              <p className="text-[13px] leading-relaxed text-slate-300">
                {t('welcome.translationTitle')}
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => applyTranslationChoice('gemini')}
                  className={radioCardClass(translationChoice === 'gemini')}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-100">
                      {t('welcome.translationGemini')}
                    </span>
                    {recommendedTranslation === 'gemini' && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        {t('welcome.recommended')}
                      </span>
                    )}
                  </div>
                </button>
                {translationChoice === 'gemini' && (
                  <div className="mt-2 space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                    <p className="leading-relaxed text-slate-300">
                      {t('welcome.translationGeminiHow')}
                    </p>
                    <button
                      type="button"
                      onClick={() => void window.aozoraApi.openExternalUrl(geminiLink)}
                      className="inline-flex items-center gap-1.5 text-[11px] text-indigo-300 hover:underline"
                    >
                      {t('welcome.translationGeminiLink')}
                      <ExternalLink className="h-3 w-3" />
                    </button>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        value={geminiKeyInput}
                        onChange={(e) => {
                          setGeminiKeyInput(e.target.value);
                          setKeySaved(false);
                        }}
                        placeholder={t('welcome.translationKeyPlaceholder')}
                        className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!geminiKeyInput.trim() || savingKey}
                        onClick={() => void handleSaveGeminiKey()}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {savingKey ? '…' : t('welcome.translationSaveKey')}
                      </button>
                    </div>
                    {hasSavedGeminiKey && (
                      <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t('welcome.translationKeySaved')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => applyTranslationChoice('plamo')}
                  className={radioCardClass(translationChoice === 'plamo')}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-100">
                      {t('welcome.translationPlamo')}
                    </span>
                    {recommendedTranslation === 'plamo' && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        {t('welcome.recommended')}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {t('welcome.translationPlamoDesc')}
                  </div>
                </button>
                {translationChoice === 'plamo' && (
                  <div className="mt-2 space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                    {plamoInstalled && (
                      <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t('welcome.alreadyInstalled')}
                        <span className="text-emerald-200/80">
                          ({installedPlamoSizes.map((size) => size.toUpperCase()).join(', ')})
                        </span>
                      </p>
                    )}
                    <div className="font-semibold text-slate-200">{t('welcome.translationSize')}</div>
                    <div className="flex flex-wrap gap-2">
                      {(['2b', '8b', '31b'] as PlamoSize[]).map((size) => (
                        <button
                          key={size}
                          type="button"
                          disabled={installRunning}
                          onClick={() => {
                            if (installRunning) return;
                            setPlaMoSize(size);
                            setInstallDone((prev) => ({ ...prev, plamo: false }));
                            setInstallTarget(null);
                            setInstallProgress(null);
                            setInstallError(null);
                            setInstallCancelled(false);
                            setInstallLogPath(null);
                            if (translationChoice === 'plamo') {
                              void onSaveAiSettings({
                                translationProvider: 'plamo',
                                plamoModel: plamoModelName(size),
                              });
                            }
                          }}
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                            plamoSize === size
                              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                              : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {t(`welcome.translationSize${size}` as MessageKey)}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={installRunning}
                        onClick={() => void handlePlamoInstallNow()}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {selectedPlamoInstalled
                          ? t('welcome.checkItWorks')
                          : t('welcome.translationInstallPlamo', {
                              size: plamoSize.toUpperCase(),
                              sizeGb: PLAMO_SIZE_GB[plamoSize],
                            })}
                      </button>
                      <button
                        type="button"
                        disabled={installRunning}
                        onClick={() => void handleRefreshLocalStatus()}
                        className="text-[11px] text-slate-400 underline hover:text-slate-200 disabled:opacity-50"
                      >
                        {t('welcome.checkAgain')}
                      </button>
                    </div>

                    {ollamaNeeded && (
                      <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-950/20 p-3">
                        <div className="font-semibold text-amber-200">
                          {t('welcome.translationOllamaTitle')}
                        </div>
                        <ol className="space-y-1 leading-relaxed text-slate-200">
                          <li>{t('welcome.translationOllamaStep1')}</li>
                          <li>{t('welcome.translationOllamaStep2')}</li>
                          <li>{t('welcome.translationOllamaStep3')}</li>
                        </ol>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void window.aozoraApi.installOllamaApp()}
                            className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 font-medium text-slate-100 hover:bg-slate-700"
                          >
                            {t('welcome.translationOllamaOpen')}
                          </button>
                          <button
                            type="button"
                            disabled={installRunning}
                            onClick={() => void handleOllamaCheck()}
                            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                          >
                            {t('welcome.translationOllamaCheck')}
                          </button>
                        </div>
                        {ollamaCheckMessage && (
                          <p className="text-[11px] text-amber-200">{ollamaCheckMessage}</p>
                        )}
                        {localStatus && !localStatus.ollama.running && (
                          <p className="text-[11px] text-slate-400">
                            {t('welcome.translationOllamaNotRunning')}
                          </p>
                        )}
                      </div>
                    )}

                    {installProgressBlock('plamo')}

                    <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                      <summary className="cursor-pointer font-medium text-slate-300">
                        {t('welcome.installLater')}
                      </summary>
                      <div className="mt-2 space-y-2">
                        <p className="leading-relaxed text-slate-400">
                          {t('welcome.translationLaterPlamoCommands')}
                        </p>
                        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-indigo-200">
                          <code>{`ollama pull ${plamoModelName(plamoSize)}`}</code>
                        </pre>
                        <button
                          type="button"
                          onClick={() => onOpenHelp('local-tools')}
                          className="inline-flex items-center gap-1.5 text-[11px] text-indigo-300 hover:underline"
                        >
                          {t('welcome.openLocalToolsHelp')}
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </div>
                    </details>
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => applyTranslationChoice('not-now')}
                  className={radioCardClass(translationChoice === 'not-now')}
                >
                  <div className="font-semibold text-slate-100">{t('welcome.translationNotNow')}</div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {t('welcome.translationNotNowDesc')}
                  </div>
                </button>
              </div>
            </div>
          )}

          {currentStep === 'done' && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-100">{t('welcome.doneTitle')}</h2>
              <p className="text-[13px] text-slate-300">{t('welcome.doneIntro')}</p>
              <ul className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 leading-relaxed text-slate-200">
                <li>
                  {t('welcome.doneLanguage', {
                    language:
                      UI_LOCALES.find((item) => item.code === locale)?.nativeLabel ?? locale,
                  })}
                </li>
                {canChooseLibrary && (
                  <li>
                    {t('welcome.doneBooks', {
                      location: libraryFolder
                        ? t('welcome.booksFolderLabel', { path: libraryFolder })
                        : t('welcome.booksInsideLabel'),
                    })}
                  </li>
                )}
                <li>{t('welcome.doneVoices', { voice: currentVoiceSummary() })}</li>
                <li>
                  {t('welcome.doneTranslation', { translation: currentTranslationSummary() })}
                </li>
              </ul>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onOpenHelp('getting-started')}
                  className="rounded-lg bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-500"
                >
                  {t('welcome.openHelp')}
                </button>
                <button
                  type="button"
                  onClick={onFindBook}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 font-medium text-slate-100 hover:bg-slate-700"
                >
                  {t('welcome.findBook')}
                </button>
              </div>
              <StarterBooksRow onLoadUrl={onLoadUrl} />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={goBack}
            disabled={stepIndex === 0}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:invisible"
          >
            {t('welcome.back')}
          </button>
          <div className="flex items-center gap-2">
            {currentStep !== 'done' && (
              <button
                type="button"
                onClick={skipStep}
                className="rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                {t('welcome.skip')}
              </button>
            )}
            {currentStep !== 'done' ? (
              <button
                type="button"
                onClick={goNext}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {t('welcome.next')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {t('welcome.finish')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function recommendSetupLocal(info: MachineInfo): SetupRecommendation {
  if (info.arch !== 'arm64') {
    return {
      voice: 'online',
      translation: 'online',
      notes: ['welcome.note.notArm64'],
    };
  }
  const notes: string[] = [];
  let voice: SetupRecommendation['voice'];
  let translation: SetupRecommendation['translation'];
  if (info.totalMemGB <= 8) {
    voice = 'online';
    translation = 'online';
    notes.push('welcome.note.lowMem');
  } else if (info.totalMemGB <= 23) {
    voice = 'qwen';
    translation = 'plamo-8b';
    notes.push('welcome.note.dontMultitask');
  } else if (info.totalMemGB <= 63) {
    voice = 'qwen';
    translation = 'plamo-8b';
  } else {
    voice = 'qwen';
    translation = 'plamo-31b';
  }
  const voiceNeed = voice === 'qwen' ? 2.4 + 0.6 : 0;
  const plamoNeed =
    translation === 'online'
      ? 0
      : translation === 'plamo-31b'
        ? 19 + 0.5
        : translation === 'plamo-8b'
          ? 5.3 + 0.5
          : 1.8 + 0.5;
  const total = voiceNeed + plamoNeed;
  if (total > 0 && info.freeDiskGB < total + 5) {
    let downgraded = false;
    const voiceNext: Record<string, SetupRecommendation['voice']> = {
      qwen: 'qwen-small',
      'qwen-small': 'online',
      online: 'online',
    };
    const transNext: Record<string, SetupRecommendation['translation']> = {
      'plamo-31b': 'plamo-8b',
      'plamo-8b': 'plamo-2b',
      'plamo-2b': 'online',
      online: 'online',
    };
    const need = (v: SetupRecommendation['voice'], tr: SetupRecommendation['translation']) =>
      (v === 'qwen' ? 3 : v === 'qwen-small' ? 1.6 : 0) +
      (tr === 'online' ? 0 : tr === 'plamo-31b' ? 19.5 : tr === 'plamo-8b' ? 5.8 : 2.3);
    while (need(voice, translation) > 0 && info.freeDiskGB < need(voice, translation) + 5) {
      if (translation !== 'online') {
        translation = transNext[translation];
        downgraded = true;
      } else if (voice !== 'online') {
        voice = voiceNext[voice];
        downgraded = true;
      } else {
        break;
      }
    }
    if (downgraded) notes.push('welcome.note.lowDisk');
  }
  return { voice, translation, notes };
}

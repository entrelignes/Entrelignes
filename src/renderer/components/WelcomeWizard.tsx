import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type {
  AiProviderId,
  AiSettingsPublic,
  LibraryBookSummary,
  MachineInfo,
  PlamoSize,
  QwenModelId,
  SaveAiSettingsRequest,
  SetupRecommendation,
  TtsEngineId,
} from '@shared/types';
import { friendlyFolder } from '@shared/shelves';
import { providerDisplayName } from '@shared/aiProviders';
import { QWEN_MODEL_DEFAULT, QWEN_MODEL_SMALL } from '@shared/qwenModels';
import { UI_LOCALES, useI18n, type MessageKey } from '../i18n';
import { useLibraryStorage } from '../useLibraryStorage';
import { ApiKeyRows } from './ApiKeyRows';
import { StarterBooksRow } from './StarterBooksRow';
import {
  PlamoModelList,
  plamoModelForSize,
  plamoSizeFromModel,
} from './PlamoModelList';
import { QwenModelList } from './QwenModelList';

interface WelcomeWizardProps {
  open: boolean;
  onClose: () => void;
  onOpenHelp: (topicId?: string) => void;
  onFindBook: () => void;
  onLoadUrl: (url: string) => void;
  libraryBooks: LibraryBookSummary[];
  onCopyBooksToFolder: (target: string) => Promise<{ copied: number; skipped: number }>;
  onLibraryChanged: () => Promise<void> | void;
  onBeforeFolderChange?: () => Promise<boolean | void>;
  onFolderApplied?: (folder: string | null) => void;
  aiSettings: AiSettingsPublic;
  onSaveAiSettings: (req: SaveAiSettingsRequest) => Promise<boolean>;
  onApplyVoice: (engine: TtsEngineId, qwenModel?: QwenModelId) => void;
  onImportBookPackage: () => Promise<void> | void;
  currentVoiceEngine?: TtsEngineId;
  currentQwenModel?: QwenModelId;
}

type VoiceChoice = 'online' | 'qwen' | 'qwen-small';
type StartChoice = 'received' | 'online' | 'local';
type TranslationChoice = AiProviderId | 'not-now';
type WizardStepId =
  | 'welcome'
  | 'start'
  | 'keys'
  | 'books'
  | 'mac'
  | 'voices'
  | 'translation'
  | 'done';

const QWEN_VOICE_COMMANDS = [
  'curl -LsSf https://astral.sh/uv/install.sh | sh',
  "~/.local/bin/uv tool install 'mlx-audio[tts,server]'",
];

function defaultPlaMoSize(recommendation: SetupRecommendation | null, info: MachineInfo | null): PlamoSize {
  if (recommendation?.translation === 'plamo-31b') return '31b';
  if (recommendation?.translation === 'plamo-8b') return '8b';
  if (recommendation?.translation === 'plamo-2b') return '2b';
  const mem = info?.totalMemGB ?? 16;
  if (mem >= 64) return '31b';
  if (mem >= 16) return '8b';
  return '2b';
}

function voiceChoiceFromCurrent(
  engine: TtsEngineId | undefined,
  qwenModel: QwenModelId | undefined,
): VoiceChoice | null {
  if (!engine) return null;
  if (engine === 'qwen-local') return qwenModel === QWEN_MODEL_SMALL ? 'qwen-small' : 'qwen';
  if (engine === 'edge-tts' || engine === 'google-tts' || engine === 'openai-tts') return 'online';
  return null;
}

function translationChoiceFromCurrent(settings: AiSettingsPublic): TranslationChoice | null {
  if (settings.translationProvider === 'plamo') return 'plamo';
  if (settings.translationProvider === 'deepl' || settings.translationProvider === 'local') {
    return null;
  }
  return settings.translationProvider;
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
  onBeforeFolderChange,
  onFolderApplied,
  aiSettings,
  onSaveAiSettings,
  onApplyVoice,
  onImportBookPackage,
  currentVoiceEngine,
  currentQwenModel,
}) => {
  const { locale, setLocale, t } = useI18n();
  const [stepId, setStepId] = useState<WizardStepId>('welcome');
  const [startChoice, setStartChoice] = useState<StartChoice>('received');
  const [showStarters, setShowStarters] = useState(false);
  const [machineInfo, setMachineInfo] = useState<MachineInfo | null>(null);
  const [machineLoading, setMachineLoading] = useState(false);
  const [machineError, setMachineError] = useState(false);
  const [voiceChoice, setVoiceChoice] = useState<VoiceChoice | null>(null);
  const [translationChoice, setTranslationChoice] = useState<TranslationChoice | null>(null);
  const [plamoSize, setPlaMoSize] = useState<PlamoSize>('8b');
  const [qwenInstalling, setQwenInstalling] = useState(false);
  const [plamoInstalling, setPlaMoInstalling] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const plamoTouchedRef = useRef(false);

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
    onBeforeFolderChange,
    onFolderApplied,
  });

  const steps = useMemo<WizardStepId[]>(() => {
    // Where the books go is asked first, whatever the person wants to do next.
    const first: WizardStepId[] = canChooseLibrary
      ? ['welcome', 'books', 'start']
      : ['welcome', 'start'];
    if (startChoice === 'online') return [...first, 'keys', 'done'];
    if (startChoice === 'local') return [...first, 'mac', 'voices', 'translation', 'done'];
    return first;
  }, [startChoice, canChooseLibrary]);
  const currentStep = steps.includes(stepId) ? stepId : steps[0];
  const stepIndex = Math.max(0, steps.indexOf(currentStep));

  const recommendation = useMemo(
    () => (machineInfo ? recommendSetupLocal(machineInfo) : null),
    [machineInfo],
  );

  useEffect(() => {
    if (!open) return;
    setStepId('welcome');
    setStartChoice('received');
    setShowStarters(false);
    setMachineInfo(null);
    setMachineError(false);
    setQwenInstalling(false);
    setPlaMoInstalling(false);
    setConfirmLeaveOpen(false);
    plamoTouchedRef.current = false;

    const currentVoice = voiceChoiceFromCurrent(currentVoiceEngine, currentQwenModel);
    const currentTranslation = translationChoiceFromCurrent(aiSettings);
    const currentPlamoSize = plamoSizeFromModel(aiSettings.plamoModel);
    setVoiceChoice(currentVoice);
    setTranslationChoice(currentTranslation);
    setPlaMoSize(currentPlamoSize ?? '8b');

    let cancelled = false;
    setMachineLoading(true);
    void window.aozoraApi
      .getMachineInfo()
      .then((info) => {
        if (cancelled) return;
        setMachineInfo(info);
        const rec = recommendSetupLocal(info);
        if (!currentPlamoSize && !plamoTouchedRef.current) {
          setPlaMoSize(defaultPlaMoSize(rec, info));
        }
      })
      .catch(() => {
        if (cancelled) return;
        setMachineError(true);
      })
      .finally(() => {
        if (!cancelled) setMachineLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, canChooseLibrary]);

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
        setPlaMoSize(size);
        void onSaveAiSettings({
          translationProvider: 'plamo',
          plamoModel: plamoModelForSize(size),
        });
      }
    },
    [onSaveAiSettings, plamoSize],
  );

  const handleOpenElbook = useCallback(async () => {
    await onImportBookPackage();
    onClose();
  }, [onImportBookPackage, onClose]);

  const anyInstalling = qwenInstalling || plamoInstalling;

  const requestClose = useCallback(() => {
    if (anyInstalling) {
      setConfirmLeaveOpen(true);
      return;
    }
    onClose();
  }, [anyInstalling, onClose]);

  const handleStopAndClose = useCallback(async () => {
    try {
      await window.aozoraApi.cancelLocalToolInstall();
    } catch {
      // Closing the guide should not be blocked by a failed cancel call.
    }
    setConfirmLeaveOpen(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (confirmLeaveOpen) {
        setConfirmLeaveOpen(false);
        return;
      }
      if (anyInstalling) {
        setConfirmLeaveOpen(true);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmLeaveOpen, anyInstalling, onClose]);


  const goNext = () => {
    const next = steps[Math.min(stepIndex + 1, steps.length - 1)];
    setStepId(next);
  };
  const goBack = () => {
    const prev = steps[Math.max(0, stepIndex - 1)];
    setStepId(prev);
  };
  const skipStep = () => {
    if (currentStep === 'start' && startChoice === 'received') {
      requestClose();
      return;
    }
    goNext();
  };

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

  if (!open) return null;

  const recommendedVoice = voiceChoiceFromRecommendation(recommendation);
  const recommendedTranslation = translationChoiceFromRecommendation(recommendation);

  const stepLabel = (step: WizardStepId): string => {
    switch (step) {
      case 'welcome':
        return 'Entrelignes';
      case 'start':
        return t('welcome.startTitle');
      case 'keys':
        return t('welcome.keysTitle');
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
    if (translationChoice) return providerDisplayName(translationChoice);
    return t('welcome.notSet');
  };

  const activeQwenModel =
    voiceChoice === 'qwen-small'
      ? QWEN_MODEL_SMALL
      : voiceChoice === 'qwen'
        ? QWEN_MODEL_DEFAULT
        : undefined;
  const hasCurrentPlamoModel = Boolean(plamoSizeFromModel(aiSettings.plamoModel));
  const activePlamoModel =
    translationChoice === 'plamo' || hasCurrentPlamoModel
      ? plamoModelForSize(plamoSize)
      : undefined;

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
            onClick={requestClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 text-xs">
          {currentStep === 'welcome' && (
            <div className="space-y-4 py-4">
              <p className="text-[13px] leading-relaxed text-slate-300">
                {t('welcome.intro')}
              </p>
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

          {currentStep === 'start' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-bold text-slate-100">{t('welcome.startTitle')}</h2>
                <p className="mt-1 text-[13px] leading-relaxed text-slate-300">
                  {t('welcome.startPurpose')}
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setStartChoice('received')}
                  className={radioCardClass(startChoice === 'received')}
                >
                  <div className="font-semibold text-slate-100">
                    {t('welcome.startReceivedTitle')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {t('welcome.startReceivedDesc')}
                  </div>
                </button>
                {startChoice === 'received' && (
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenElbook()}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
                      >
                        {t('welcome.startOpenElbook')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowStarters(true)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-100 hover:bg-slate-700"
                      >
                        {t('welcome.startTryClassic')}
                      </button>
                    </div>
                    {showStarters && <StarterBooksRow onLoadUrl={onLoadUrl} />}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setStartChoice('online')}
                  className={radioCardClass(startChoice === 'online')}
                >
                  <div className="font-semibold text-slate-100">
                    {t('welcome.startOnlineTitle')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {t('welcome.startOnlineDesc')}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setStartChoice('local')}
                  className={radioCardClass(startChoice === 'local')}
                >
                  <div className="font-semibold text-slate-100">
                    {t('welcome.startLocalTitle')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {t('welcome.startLocalDesc')}
                  </div>
                </button>
              </div>
            </div>
          )}

          {currentStep === 'keys' && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-slate-100">{t('welcome.keysTitle')}</h2>
              <ApiKeyRows
                aiSettings={aiSettings}
                onSaveAiSettings={onSaveAiSettings}
                onOpenExternalUrl={(url) => void window.aozoraApi.openExternalUrl(url)}
                onSelectVoice={(engine) => onApplyVoice(engine)}
                onKeySaved={(provider) => setTranslationChoice(provider)}
              />
              <p className="text-[11px] leading-relaxed text-slate-400">
                {t('welcome.keysWhatIsKey')}
              </p>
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
                    ? t('welcome.booksCurrent', { path: friendlyFolder(libraryFolder) })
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
              <div>
                <button
                  type="button"
                  onClick={() => applyVoiceChoice('online')}
                  className={radioCardClass(voiceChoice === 'online')}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-100">{t('welcome.voiceOnline')}</span>
                    {recommendedVoice === 'online' && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        {t('welcome.recommended')}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    {t('welcome.voiceOnlineDesc')}
                  </div>
                </button>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-200">{t('welcome.voiceQwen')}</span>
                  {(recommendedVoice === 'qwen' || recommendedVoice === 'qwen-small') && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      {t('welcome.recommended')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  {t('welcome.voiceQwenDesc')}
                </p>
                <QwenModelList
                  activeModel={activeQwenModel}
                  onSelectModel={(model) =>
                    applyVoiceChoice(model === QWEN_MODEL_SMALL ? 'qwen-small' : 'qwen')
                  }
                  onInstallingChange={setQwenInstalling}
                  onOpenHelp={onOpenHelp}
                />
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
                </details>
              </div>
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
                  onClick={() => {
                    plamoTouchedRef.current = true;
                    applyTranslationChoice('plamo');
                  }}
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
                <div className="mt-2 space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                  <PlamoModelList
                    activeModel={activePlamoModel}
                    onSelectModel={(model) => {
                      const size = plamoSizeFromModel(model);
                      if (!size) return;
                      plamoTouchedRef.current = true;
                      applyTranslationChoice('plamo', size);
                    }}
                    onInstallingChange={setPlaMoInstalling}
                    onOpenHelp={onOpenHelp}
                  />
                  <details className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                    <summary className="cursor-pointer font-medium text-slate-300">
                      {t('welcome.installLater')}
                    </summary>
                    <div className="mt-2 space-y-2">
                      <p className="leading-relaxed text-slate-400">
                        {t('welcome.translationLaterPlamoCommands')}
                      </p>
                      <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-indigo-200">
                        <code>{`ollama pull ${plamoModelForSize(plamoSize)}`}</code>
                      </pre>
                    </div>
                  </details>
                </div>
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
                        ? t('welcome.booksFolderLabel', { path: friendlyFolder(libraryFolder) })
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
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={goBack}
              disabled={stepIndex === 0}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              {t('welcome.back')}
            </button>
            <button
              type="button"
              onClick={requestClose}
              className="text-xs text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline"
            >
              {t('welcome.finishNow')}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={currentStep === 'done' ? requestClose : skipStep}
              className="rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              {t('welcome.skip')}
            </button>
            {currentStep !== 'done' ? (
              !(currentStep === 'start' && startChoice === 'received') && (
                <button
                  type="button"
                  onClick={goNext}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  {t('welcome.next')}
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={requestClose}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {t('welcome.finish')}
              </button>
            )}
          </div>
        </div>
      </div>

      {confirmLeaveOpen && (
        <div
          data-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4"
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <p className="text-sm font-medium leading-relaxed text-slate-100">
              {t('welcome.leaveConfirm')}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                {t('welcome.keepGoing')}
              </button>
              <button
                type="button"
                onClick={() => void handleStopAndClose()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                {t('welcome.stopAndClose')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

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

import React, { useEffect, useMemo, useState } from 'react';
import { Headphones, Languages, Loader2, Trash2, X } from 'lucide-react';
import { bookLanguage } from '@shared/bookLanguage';
import {
  archiveActiveTranslation,
  beginReplaceTranslation,
  deleteTranslationVersion,
  hasActiveTranslation,
  removeLanguageTranslations,
  restoreTranslationVersion,
} from '@shared/bookVersions';
import {
  getEnginePreset,
  isTtsEngineAvailable,
  TTS_ENGINE_PRESETS,
  type TtsEngineId,
} from '@shared/ttsEngines';
import {
  countLinesAndCharacters,
  isPaidTranslationProvider,
  isPaidTtsEngine,
  providerDisplayName,
} from '@shared/aiProviders';
import { getLocalizedEngineName, getLocalizedVoiceLabel } from '@shared/ttsEngineLocales';
import { resolveVoiceForLanguage } from '@shared/ttsVoiceMatcher';
import { localAiLabel } from '../localAiLabel';
import type {
  ActiveTranslationInfo,
  AiProviderId,
  AiSettingsPublic,
  AudioVersion,
  AozoraDocument,
  DictionaryEntry,
  TtsVoiceOption,
  TtsVoiceSettings,
} from '@shared/types';
import { useI18n } from '../i18n';
import {
  UNKNOWN_AUTHOR,
  editableAuthor,
  isUnknownAuthor,
  storedAuthor,
} from '../authorDisplay';
import type { PrepareAudioState } from './ScriptEditor';
import {
  buildSpeechRequest,
  speechDiskCacheKey,
  type SpeechRequestContext,
} from '../speechRequest';
import {
  defaultTranslationEngine,
  getConfiguredTranslationEngines,
  TRANSLATION_LANGUAGE_OPTIONS,
} from '../translationEngines';
import { useSuggestedEngine } from '../engineSuggestion';

interface BookSettingsModalProps {
  open: boolean;
  doc: AozoraDocument | null;
  aiSettings: AiSettingsPublic;
  voiceSettings: TtsVoiceSettings;
  engineUrls: Record<TtsEngineId, string>;
  voices: TtsVoiceOption[];
  dictionary: DictionaryEntry[];
  prepareAudio: PrepareAudioState | null;
  bookJobRunning?: boolean;
  onClose: () => void;
  onChange: (changes: {
    document?: AozoraDocument;
    voiceSettings?: Partial<TtsVoiceSettings>;
  }) => Promise<void> | void;
  onRunTranslate: (opts: {
    targetLang?: string;
    targetLangs?: string[];
    engine: AiProviderId;
    onlyMissing?: boolean;
    skipAutoArchive?: boolean;
    dropArchiveOnComplete?: { lang: string; versionId: string };
  }) => Promise<void> | void;
  onPrepareAudioNow: () => Promise<void> | void;
}

type SettingsDialog =
  | { kind: 'translation'; lang: string; engine: AiProviderId }
  | { kind: 'audio'; engine: TtsEngineId; voiceId: string; speed: number };

function collectDiskKeys(
  doc: AozoraDocument,
  settings: TtsVoiceSettings,
  baseUrl: string | undefined,
  useTranslation: boolean,
  translationLang: string,
  voices: TtsVoiceOption[],
  dictionary: DictionaryEntry[],
): string[] {
  const ctx: SpeechRequestContext = {
    settings,
    baseUrl,
    useTranslation,
    translationLang,
    bookLanguage: bookLanguage(doc),
    voices,
    dictionary,
  };
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const line of doc.lines) {
    const request = buildSpeechRequest(line, ctx);
    if (!request) continue;
    const key = speechDiskCacheKey(request);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

export const BookSettingsModal: React.FC<BookSettingsModalProps> = ({
  open,
  doc,
  aiSettings,
  voiceSettings,
  engineUrls,
  voices,
  dictionary,
  prepareAudio,
  bookJobRunning = false,
  onClose,
  onChange,
  onRunTranslate,
  onPrepareAudioNow,
}) => {
  const { locale, t } = useI18n();
  const configuredEngines = useMemo(
    () => getConfiguredTranslationEngines(aiSettings),
    [aiSettings],
  );
  const defaultEngine = useMemo(() => defaultTranslationEngine(aiSettings), [aiSettings]);

  const [redoEngines, setRedoEngines] = useState<Record<string, AiProviderId>>({});
  const [addLangs, setAddLangs] = useState<string[]>([]);
  const [audioFormEngine, setAudioFormEngine] = useState<TtsEngineId>(voiceSettings.engine);
  const [audioFormVoiceId, setAudioFormVoiceId] = useState(voiceSettings.voiceId);
  const [formVoices, setFormVoices] = useState<TtsVoiceOption[]>([]);
  const [formVoicesLoading, setFormVoicesLoading] = useState(false);
  const [dialog, setDialog] = useState<SettingsDialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState({ ready: 0, total: 0, loading: false });
  const [countRefresh, setCountRefresh] = useState(0);
  const [titleDraft, setTitleDraft] = useState('');
  const [authorDraft, setAuthorDraft] = useState('');

  const displayLanguage = (code: string): string => {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
      if (name && name !== code) return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {
      // fall through
    }
    return code.toUpperCase();
  };

  const formatDate = (iso: string | undefined): string => {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    try {
      return new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(date);
    } catch {
      return date.toISOString().slice(0, 10);
    }
  };

  const engineName = (engine: string): string => {
    switch (engine) {
      case 'local':
        return t('bookSettings.engineLocal');
      case 'gemini':
      case 'openai':
      case 'openrouter':
      case 'ollama-cloud':
      case 'anthropic':
      case 'deepl':
      case 'plamo':
        return providerDisplayName(engine);
      default:
        return engine;
    }
  };

  const formatTranslationInfo = (info: ActiveTranslationInfo | undefined): string => {
    if (!info) return t('bookSettings.unknown');
    const name = [engineName(info.engine), info.model].filter(Boolean).join(' ') || t('bookSettings.unknown');
    const date = formatDate(info.createdAt);
    return date ? `${name}, ${date}` : name;
  };

  const languages = useMemo(() => {
    if (!doc) return [];
    const found = new Set<string>();
    for (const line of doc.lines) {
      for (const [lang, text] of Object.entries(line.translations ?? {})) {
        if (typeof text === 'string' && text.trim() !== '') found.add(lang);
      }
    }
    for (const lang of Object.keys(doc.activeTranslationInfo ?? {})) found.add(lang);
    for (const [lang, versions] of Object.entries(doc.translationVersions ?? {})) {
      if (versions.length > 0) found.add(lang);
    }
    return Array.from(found).sort();
  }, [doc]);

  const addableLanguages = useMemo(() => {
    const present = new Set(languages);
    if (doc) present.add(bookLanguage(doc));
    return TRANSLATION_LANGUAGE_OPTIONS.filter((item) => !present.has(item.code));
  }, [languages, doc]);

  const spokenLanguage = bookLanguage(doc);
  const {
    engine: addEngine,
    chooseEngine: setAddEngine,
    confirmEngine: confirmAddEngine,
  } = useSuggestedEngine({
    open,
    bookId: doc?.id,
    aiSettings,
    source: spokenLanguage,
    targets: addLangs,
  });

  useEffect(() => {
    if (!open || !doc) return;
    setRedoEngines({});
    setDialog(null);
    setBusy(false);
    setCountRefresh((v) => v + 1);
    setAddLangs([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id]);

  useEffect(() => {
    if (!open || !doc) return;
    setTitleDraft(doc.title);
    setAuthorDraft(editableAuthor(doc.author));
  }, [open, doc?.id, doc?.title, doc?.author]);

  useEffect(() => {
    if (!open) return;
    setAddLangs((prev) => prev.filter((lang) => addableLanguages.some((item) => item.code === lang)));
  }, [open, addableLanguages]);

  useEffect(() => {
    if (!open) return;
    setAudioFormEngine(voiceSettings.engine);
    setAudioFormVoiceId(voiceSettings.voiceId);
  }, [open, voiceSettings.engine, voiceSettings.voiceId, voiceSettings.speedScale]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFormVoicesLoading(true);
    window.aozoraApi
      .getTtsVoices(audioFormEngine, engineUrls[audioFormEngine])
      .then((list) => {
        if (cancelled) return;
        setFormVoices(list);
        setAudioFormVoiceId((prev) => {
          if (prev && list.some((v) => v.id === prev)) return prev;
          const preferred = resolveVoiceForLanguage(audioFormEngine, '', spokenLanguage, list);
          if (preferred && list.some((v) => v.id === preferred)) return preferred;
          return list[0]?.id ?? '';
        });
      })
      .catch(() => {
        if (!cancelled) setFormVoices([]);
      })
      .finally(() => {
        if (!cancelled) setFormVoicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, audioFormEngine]);

  useEffect(() => {
    if (!open || !doc) return;
    let cancelled = false;
    const ctx: SpeechRequestContext = {
      settings: voiceSettings,
      baseUrl: engineUrls[voiceSettings.engine],
      useTranslation: false,
      translationLang: '',
      bookLanguage: bookLanguage(doc),
      voices,
      dictionary,
    };
    const lineKeys: string[] = [];
    const unique = new Map<string, ReturnType<typeof buildSpeechRequest>>();
    for (const line of doc.lines) {
      const request = buildSpeechRequest(line, ctx);
      if (!request) continue;
      const key = speechDiskCacheKey(request);
      lineKeys.push(key);
      if (!unique.has(key)) unique.set(key, request);
    }
    const entries = Array.from(unique.entries()).filter(
      (entry): entry is [string, NonNullable<typeof entry[1]>] => entry[1] !== null,
    );
    setPrepared({ ready: 0, total: lineKeys.length, loading: true });
    void (async () => {
      const cached = new Map<string, boolean>();
      const batchSize = 12;
      for (let i = 0; i < entries.length; i += batchSize) {
        if (cancelled) return;
        const batch = entries.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(async ([key, request]) => {
            try {
              const has = await window.aozoraApi.hasCachedSpeech(request);
              return [key, has] as const;
            } catch {
              return [key, false] as const;
            }
          }),
        );
        for (const [key, has] of results) cached.set(key, has);
      }
      if (cancelled) return;
      const ready = lineKeys.filter((key) => cached.get(key)).length;
      setPrepared({ ready, total: lineKeys.length, loading: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    doc,
    voiceSettings,
    voices,
    dictionary,
    engineUrls,
    countRefresh,
    prepareAudio?.running,
  ]);

  if (!open || !doc) return null;

  const jobRunning = bookJobRunning || Boolean(prepareAudio?.running);
  const jobBlockedTitle = jobRunning ? t('job.alreadyPreparing') : undefined;
  const billingCounts = countLinesAndCharacters(
    doc.lines.map((line) => line.displayText.trim()).filter(Boolean),
  );
  const billingNotice = (provider: AiProviderId | TtsEngineId): string =>
    t('billing.notice', {
      lines: String(billingCounts.lines),
      characters: String(billingCounts.characters),
      provider: providerDisplayName(provider),
    });
  const availableAudioPresets = TTS_ENGINE_PRESETS.filter((preset) =>
    isTtsEngineAvailable(preset.id, aiSettings, voiceSettings.engine),
  );

  const runBusy = async (action: () => Promise<void>) => {
    if (busy || jobRunning) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const nextAuthor = storedAuthor(authorDraft);
  const currentAuthor = isUnknownAuthor(doc.author) ? UNKNOWN_AUTHOR : doc.author;
  const titleChanged = titleDraft.trim() !== doc.title;
  const authorChanged = nextAuthor !== currentAuthor;
  const detailsDirty = titleChanged || authorChanged;
  const canSaveDetails = detailsDirty && titleDraft.trim() !== '' && !busy;

  const handleSaveDetails = () => {
    if (!canSaveDetails) return;
    void runBusy(async () => {
      const nextDoc: AozoraDocument = {
        ...doc,
        title: titleDraft.trim(),
        author: nextAuthor,
      };
      if (titleChanged) delete nextDoc.titleRomaji;
      if (authorChanged) delete nextDoc.authorRomaji;
      await onChange({ document: nextDoc });
    });
  };

  const translationArchivedLabel = (lang: string): string => {
    const info = doc.activeTranslationInfo?.[lang];
    if (info) {
      return formatTranslationInfo(info);
    }
    return `${lang.toUpperCase()} ${formatDate(new Date().toISOString())}`;
  };

  const startRedoTranslation = (lang: string, engine: AiProviderId) => {
    setDialog({ kind: 'translation', lang, engine });
  };

  const handleDialogChoice = (choice: 'keep' | 'replace') => {
    const current = dialog;
    if (!current) return;
    setDialog(null);
    if (current.kind === 'translation') {
      const { lang, engine } = current;
      void runBusy(async () => {
        if (choice === 'keep') {
          const archived = archiveActiveTranslation(doc, lang, translationArchivedLabel(lang));
          await onChange({ document: archived });
          await onRunTranslate({ targetLang: lang, engine, onlyMissing: false, skipAutoArchive: true });
        } else {
          const { doc: archived, archiveId } = beginReplaceTranslation(
            doc,
            lang,
            translationArchivedLabel(lang),
          );
          await onChange({ document: archived });
          await onRunTranslate({
            targetLang: lang,
            engine,
            onlyMissing: false,
            skipAutoArchive: true,
            ...(archiveId ? { dropArchiveOnComplete: { lang, versionId: archiveId } } : {}),
          });
        }
      });
    } else {
      const { engine, voiceId, speed } = current;
      void runBusy(async () => {
        const oldSettings = voiceSettings;
        if (choice === 'keep') {
          const oldVoice = voices.find((v) => v.id === oldSettings.voiceId);
          const voiceLabel = oldVoice ? getLocalizedVoiceLabel(oldVoice, locale) : oldSettings.voiceId;
          const label = `${getLocalizedEngineName(getEnginePreset(oldSettings.engine), locale)} · ${voiceLabel}`;
          const version: AudioVersion = {
            id: `av-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            label,
            createdAt: new Date().toISOString(),
            engine: oldSettings.engine,
            voiceId: oldSettings.voiceId,
            speed: oldSettings.speedScale,
          };
          const nextDoc: AozoraDocument = {
            ...doc,
            audioVersions: [...(doc.audioVersions ?? []), version],
          };
          await onChange({
            document: nextDoc,
            voiceSettings: { engine, voiceId, speedScale: speed },
          });
        } else {
          const oldKeys = collectDiskKeys(
            doc,
            oldSettings,
            engineUrls[oldSettings.engine],
            false,
            '',
            voices,
            dictionary,
          );
          await onChange({
            voiceSettings: { engine, voiceId, speedScale: speed },
          });
          if (oldKeys.length > 0) {
            try {
              await window.aozoraApi.deleteSpeechCacheKeys(oldKeys);
            } catch {
              // ignore cache cleanup errors
            }
          }
        }
        setCountRefresh((v) => v + 1);
      });
    }
  };

  const handleAddLanguage = () => {
    if (addLangs.length === 0) return;
    confirmAddEngine();
    void runBusy(async () => {
      await onRunTranslate({ targetLangs: addLangs, engine: addEngine, onlyMissing: true });
    });
  };

  const formatEstimate = (langs: string[], engine: AiProviderId): string => {
    const perLineSeconds = engine === 'plamo' || engine === 'local' ? 1 : 0.3;
    const seconds = doc.lines.length * perLineSeconds * langs.length;
    return seconds < 60
      ? t('wizard.seconds', { count: Math.max(1, Math.round(seconds)) })
      : t('wizard.minutes', { count: Math.round(seconds / 60) });
  };
  const addPlamoNote =
    addEngine === 'plamo' &&
    bookLanguage(doc) !== 'ja' &&
    bookLanguage(doc) !== 'en' &&
    addLangs.some((lang) => lang !== 'ja' && lang !== 'en');

  const handleRemoveLanguage = (lang: string) => {
    if (!window.confirm(t('bookSettings.confirmRemoveLanguage', { lang: displayLanguage(lang) }))) {
      return;
    }
    void runBusy(async () => {
      await onChange({ document: removeLanguageTranslations(doc, lang) });
    });
  };

  const handleUseTranslationVersion = (lang: string, versionId: string) => {
    void runBusy(async () => {
      await onChange({ document: restoreTranslationVersion(doc, lang, versionId) });
    });
  };

  const handleDeleteTranslationVersion = (lang: string, versionId: string) => {
    void runBusy(async () => {
      await onChange({ document: deleteTranslationVersion(doc, lang, versionId) });
    });
  };

  const handleUseArchivedNarrator = (version: AudioVersion) => {
    void runBusy(async () => {
      await onChange({
        voiceSettings: {
          engine: version.engine,
          voiceId: version.voiceId,
          speedScale: version.speed,
        },
      });
    });
  };

  const handleDeleteArchivedNarrator = (version: AudioVersion) => {
    if (!window.confirm(t('bookSettings.confirmDeleteNarrator'))) return;
    void runBusy(async () => {
      const oldSettings: TtsVoiceSettings = {
        ...voiceSettings,
        engine: version.engine,
        voiceId: version.voiceId,
        speedScale: version.speed,
        dialogueVoiceId: null,
        characterVoiceMap: {},
      };
      let oldVoices = voices;
      if (version.engine !== voiceSettings.engine) {
        try {
          oldVoices = await window.aozoraApi.getTtsVoices(
            version.engine,
            engineUrls[version.engine],
          );
        } catch {
          oldVoices = voices;
        }
      }
      const keys = collectDiskKeys(
        doc,
        oldSettings,
        engineUrls[version.engine],
        false,
        '',
        oldVoices,
        dictionary,
      );
      const nextDoc: AozoraDocument = {
        ...doc,
        audioVersions: (doc.audioVersions ?? []).filter((item) => item.id !== version.id),
      };
      await onChange({ document: nextDoc });
      if (keys.length > 0) {
        try {
          await window.aozoraApi.deleteSpeechCacheKeys(keys);
        } catch {
          // ignore cache cleanup errors
        }
      }
      setCountRefresh((v) => v + 1);
    });
  };

  const handlePrepareAllAudio = () => {
    void runBusy(async () => {
      await onPrepareAudioNow();
      setCountRefresh((v) => v + 1);
    });
  };

  const currentEngineName = getLocalizedEngineName(getEnginePreset(voiceSettings.engine), locale);
  const currentVoice = voices.find((v) => v.id === voiceSettings.voiceId);
  const currentVoiceLabel = currentVoice
    ? getLocalizedVoiceLabel(currentVoice, locale)
    : voiceSettings.voiceId;
  const archivedNarrators = [...(doc.audioVersions ?? [])].reverse();

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-sm font-bold text-slate-100">{t('bookSettings.title')}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            aria-label={t('bookSettings.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 text-xs">
          <section className="space-y-3 border-b border-slate-800 pb-5">
            <h3 className="text-sm font-bold text-slate-100">
              {t('bookSettings.titleAndAuthor')}
            </h3>
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  {t('bookSettings.bookTitle')}
                </span>
                <input
                  type="text"
                  value={titleDraft}
                  disabled={busy}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  {t('bookSettings.author')}
                </span>
                <input
                  type="text"
                  value={authorDraft}
                  disabled={busy}
                  onChange={(e) => setAuthorDraft(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                />
              </label>
            </div>
            <button
              type="button"
              disabled={!canSaveDetails}
              onClick={handleSaveDetails}
              className="rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {t('bookSettings.save')}
            </button>
          </section>

          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
              <Languages className="h-4 w-4 text-indigo-400" />
              {t('bookSettings.translations')}
            </h3>

            {languages.length === 0 && (
              <p className="text-slate-400">{t('bookSettings.noActive')}</p>
            )}

            {languages.map((lang) => {
              const active = hasActiveTranslation(doc, lang);
              const versions = doc.translationVersions?.[lang] ?? [];
              const info = doc.activeTranslationInfo?.[lang];
              const redoEngine = redoEngines[lang] ?? defaultEngine;
              return (
                <div
                  key={lang}
                  className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/50 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      {displayLanguage(lang)}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRemoveLanguage(lang)}
                      className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-1 text-[10px] font-medium text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      {t('bookSettings.remove')}
                    </button>
                  </div>

                  <div className="text-[11px] text-slate-300">
                    {active ? (
                      <span>
                        <span className="text-slate-500">{t('bookSettings.active')}: </span>
                        {formatTranslationInfo(info)}
                      </span>
                    ) : (
                      <span className="text-slate-500">{t('bookSettings.noActive')}</span>
                    )}
                  </div>

                  {versions.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        {t('bookSettings.olderVersions')}
                      </div>
                      {versions.map((version) => (
                        <div
                          key={version.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-medium text-slate-200">
                              {version.label}
                            </div>
                            <div className="truncate text-[10px] text-slate-500">
                              {formatTranslationInfo({
                                engine: version.engine,
                                model: version.model,
                                createdAt: version.createdAt,
                              })}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleUseTranslationVersion(lang, version.id)}
                              className="rounded bg-indigo-500/20 px-2 py-1 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/35 disabled:opacity-50"
                            >
                              {t('bookSettings.use')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteTranslationVersion(lang, version.id)}
                              className="rounded bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-300 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-50"
                            >
                              {t('bookSettings.delete')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-slate-400">{t('bookSettings.redoWith')}</span>
                    <select
                      value={redoEngine}
                      onChange={(e) =>
                        setRedoEngines((prev) => ({
                          ...prev,
                          [lang]: e.target.value as AiProviderId,
                        }))
                      }
                      disabled={busy}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      {configuredEngines.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.id === 'local' ? localAiLabel(t, aiSettings) : engineName(item.id)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || jobRunning}
                      title={jobBlockedTitle}
                      onClick={() => startRedoTranslation(lang, redoEngine)}
                      className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {t('bookSettings.start')}
                    </button>
                  </div>
                  {isPaidTranslationProvider(redoEngine) && (
                    <p className="text-[11px] leading-relaxed text-amber-300">
                      {billingNotice(redoEngine)}
                    </p>
                  )}
                </div>
              );
            })}

            {addableLanguages.length > 0 && (
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    {t('bookSettings.addLanguage')}
                  </span>
                  {addLangs.length > 0 && (
                    <span className="text-[11px] text-slate-400">
                      {t('wizard.estimatedTime', {
                        time: formatEstimate(addLangs, addEngine),
                      })}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {addableLanguages.map((item) => {
                    const checked = addLangs.includes(item.code);
                    return (
                      <label
                        key={item.code}
                        className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-slate-200"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={(e) =>
                            setAddLangs((prev) =>
                              e.target.checked
                                ? [...prev.filter((lang) => lang !== item.code), item.code]
                                : prev.filter((lang) => lang !== item.code),
                            )
                          }
                          className="h-4 w-4 accent-indigo-500"
                        />
                        <span className="min-w-0 flex-1 truncate text-[11px]">
                          {displayLanguage(item.code)}
                        </span>
                        <span className="shrink-0 text-[10px] text-slate-500">
                          {formatEstimate([item.code], addEngine)}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {addPlamoNote && (
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {t('translation.plamoPairNote')}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={addEngine}
                    onChange={(e) => setAddEngine(e.target.value as AiProviderId)}
                    disabled={busy}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {configuredEngines.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id === 'local' ? localAiLabel(t, aiSettings) : engineName(item.id)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || addLangs.length === 0 || jobRunning}
                    title={jobBlockedTitle}
                    onClick={handleAddLanguage}
                    className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    {t('bookSettings.start')}
                  </button>
                </div>
                {addLangs.length > 0 && isPaidTranslationProvider(addEngine) && (
                  <p className="text-[11px] leading-relaxed text-amber-300">
                    {billingNotice(addEngine)}
                  </p>
                )}
              </div>
            )}
          </section>

          <section className="space-y-3 border-t border-slate-800 pt-5">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
              <Headphones className="h-4 w-4 text-indigo-400" />
              {t('bookSettings.audio')}
            </h3>

            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
              <div className="text-[11px] font-semibold text-slate-300">
                {t('bookSettings.currentNarrator')}
              </div>
              <div className="text-[11px] text-slate-200">
                {currentEngineName} · {currentVoiceLabel}
              </div>
              {voiceSettings.engine === 'openai-tts' && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {t('openai.endsWarning')}
                </p>
              )}
              <div className="text-[11px] text-slate-400">
                {prepared.loading
                  ? '…'
                  : t('bookSettings.linesReady', {
                      ready: prepared.ready,
                      total: prepared.total,
                    })}
              </div>
              {isPaidTtsEngine(voiceSettings.engine) && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {billingNotice(voiceSettings.engine)}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy || jobRunning}
                  title={jobBlockedTitle}
                  onClick={handlePrepareAllAudio}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  {prepareAudio?.running ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {prepareAudio.done}/{prepareAudio.total}
                      </span>
                    </>
                  ) : (
                    t('bookSettings.prepareAllAudioNow')
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
              <div className="text-[11px] font-semibold text-slate-300">
                {t('bookSettings.redoAudioWith')}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={audioFormEngine}
                  onChange={(e) => {
                    setAudioFormEngine(e.target.value as TtsEngineId);
                    setAudioFormVoiceId('');
                  }}
                  disabled={busy}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {availableAudioPresets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {getLocalizedEngineName(preset, locale)}
                    </option>
                  ))}
                </select>
                <select
                  value={audioFormVoiceId}
                  onChange={(e) => setAudioFormVoiceId(e.target.value)}
                  disabled={busy || formVoicesLoading || formVoices.length === 0}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                >
                  {formVoicesLoading && <option value="">…</option>}
                  {!formVoicesLoading && formVoices.length === 0 && (
                    <option value="">{t('wizard.noVoices')}</option>
                  )}
                  {formVoices.map((voice) => (
                    <option key={voice.id} value={voice.id}>
                      {getLocalizedVoiceLabel(voice, locale)}
                    </option>
                  ))}
                </select>
              </div>
              {audioFormEngine === 'openai-tts' && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {t('openai.endsWarning')}
                </p>
              )}
              {isPaidTtsEngine(audioFormEngine) && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {billingNotice(audioFormEngine)}
                </p>
              )}
              <button
                type="button"
                disabled={busy || !audioFormVoiceId || jobRunning}
                title={jobBlockedTitle}
                onClick={() =>
                  setDialog({
                    kind: 'audio',
                    engine: audioFormEngine,
                    voiceId: audioFormVoiceId,
                    speed: 1,
                  })
                }
                className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {t('bookSettings.start')}
              </button>
            </div>

            {archivedNarrators.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {t('bookSettings.archivedNarrators')}
                </div>
                {archivedNarrators.map((version) => (
                  <div
                    key={version.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-medium text-slate-200">
                        {version.label}
                      </div>
                      <div className="truncate text-[10px] text-slate-500">
                        {getLocalizedEngineName(getEnginePreset(version.engine), locale)} ·{' '}
                        {version.speed.toFixed(1)}× · {formatDate(version.createdAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleUseArchivedNarrator(version)}
                        className="rounded bg-indigo-500/20 px-2 py-1 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/35 disabled:opacity-50"
                      >
                        {t('bookSettings.use')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteArchivedNarrator(version)}
                        className="rounded bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-300 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-50"
                      >
                        {t('bookSettings.delete')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-950/50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700"
          >
            {t('bookSettings.close')}
          </button>
        </div>
      </div>

      {dialog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 p-5 shadow-2xl">
            <p className="text-sm font-semibold leading-relaxed text-slate-100">
              {dialog.kind === 'translation'
                ? t('bookSettings.keepReplaceTitle')
                : t('bookSettings.keepAudioTitle')}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700"
              >
                {t('editor.cancel')}
              </button>
              <button
                type="button"
                onClick={() => handleDialogChoice('keep')}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {t('bookSettings.keepIt')}
              </button>
              <button
                type="button"
                onClick={() => handleDialogChoice('replace')}
                className="rounded-lg bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/30"
              >
                {t('bookSettings.replaceIt')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

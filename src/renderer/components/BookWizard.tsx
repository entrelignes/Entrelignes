import React, { useEffect, useMemo, useState } from 'react';
import { Check, Headphones, Languages, X } from 'lucide-react';
import { bookLanguage } from '@shared/bookLanguage';
import { hasActiveTranslation } from '@shared/bookVersions';
import { TTS_ENGINE_PRESETS, isTtsEngineAvailable, type TtsEngineId } from '@shared/ttsEngines';
import {
  countLinesAndCharacters,
  isPaidTranslationProvider,
  isPaidTtsEngine,
  providerDisplayName,
} from '@shared/aiProviders';
import { getLocalizedEngineName, getLocalizedVoiceLabel } from '@shared/ttsEngineLocales';
import { resolveVoiceForLanguage } from '@shared/ttsVoiceMatcher';
import type {
  AiProviderId,
  AiSettingsPublic,
  AozoraDocument,
  TtsVoiceOption,
  TtsVoiceSettings,
} from '@shared/types';
import { useI18n } from '../i18n';
import {
  getConfiguredTranslationEngines,
  TRANSLATION_LANGUAGE_OPTIONS,
} from '../translationEngines';
import { useSuggestedEngine } from '../engineSuggestion';

export const WIZARD_SKIP_KEY = 'entrelignes.wizard.skip';

export interface BookWizardPlan {
  language: string;
  translationLangs: string[];
  translationEngine: AiProviderId;
  translateNow: boolean;
  audioEnabled: boolean;
  audioEngine: TtsEngineId;
  audioVoiceId: string;
  audioSpeed: number;
  prepareAudioNow: boolean;
}

interface BookWizardProps {
  open: boolean;
  doc: AozoraDocument | null;
  aiSettings: AiSettingsPublic;
  voiceSettings: TtsVoiceSettings;
  engineUrls: Record<TtsEngineId, string>;
  bookJobRunning?: boolean;
  onLanguageChange: (lang: string) => void;
  onClose: () => void;
  onStart: (plan: BookWizardPlan) => void | Promise<void>;
}

const BOOK_LANGUAGE_CHOICES = ['en', 'fr', 'de', 'es', 'it', 'ja'] as const;

export const BookWizard: React.FC<BookWizardProps> = ({
  open,
  doc,
  aiSettings,
  voiceSettings,
  engineUrls,
  bookJobRunning = false,
  onLanguageChange,
  onClose,
  onStart,
}) => {
  const { locale, t } = useI18n();
  const [step, setStep] = useState(0);
  const [languageChoice, setLanguageChoice] = useState('ja');
  const [otherLanguage, setOtherLanguage] = useState('');
  const [targetLangs, setTargetLangs] = useState<string[]>([]);
  const [translateNow, setTranslateNow] = useState(true);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [audioEngine, setAudioEngine] = useState<TtsEngineId>('voicevox');
  const [audioVoiceId, setAudioVoiceId] = useState('');
  const [audioSpeed, setAudioSpeed] = useState(1);
  const [prepareAudioNow, setPrepareAudioNow] = useState(true);
  const [voices, setVoices] = useState<TtsVoiceOption[]>([]);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  const displayLanguage = (code: string): string => {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
      if (name && name !== code) {
        return name.charAt(0).toUpperCase() + name.slice(1);
      }
    } catch {
      // fall through
    }
    return code.toUpperCase();
  };

  useEffect(() => {
    if (!open || !doc) return;
    const lang = bookLanguage(doc);
    if ((BOOK_LANGUAGE_CHOICES as readonly string[]).includes(lang)) {
      setLanguageChoice(lang);
      setOtherLanguage('');
    } else {
      setLanguageChoice('other');
      setOtherLanguage(lang);
    }
    const defaultTarget = lang === 'ja' ? 'en' : lang === 'en' ? 'ja' : 'en';
    setTargetLangs([defaultTarget]);
    setTranslateNow(true);
    setAudioEnabled(true);
    setAudioEngine(voiceSettings.engine);
    setAudioVoiceId(voiceSettings.voiceId);
    setAudioSpeed(voiceSettings.speedScale || 1);
    setPrepareAudioNow(true);
    setStep(0);
    try {
      setDontShowAgain(localStorage.getItem(WIZARD_SKIP_KEY) === '1');
    } catch {
      setDontShowAgain(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id]);

  const effectiveLanguage = useMemo(() => {
    if (languageChoice === 'other') {
      return otherLanguage.trim().toLowerCase() || bookLanguage(doc);
    }
    return languageChoice;
  }, [languageChoice, otherLanguage, doc]);

  const spokenLanguage = effectiveLanguage;
  const { engine, isSuggestion, chooseEngine, confirmEngine } = useSuggestedEngine({
    open,
    bookId: doc?.id,
    aiSettings,
    source: effectiveLanguage,
    targets: targetLangs,
  });

  useEffect(() => {
    if (!open) return;
    setTargetLangs((prev) => {
      const next = prev.filter((lang) => lang !== effectiveLanguage);
      if (next.length > 0) return next;
      return [effectiveLanguage === 'ja' ? 'en' : 'ja'];
    });
  }, [open, effectiveLanguage]);

  useEffect(() => {
    if (!open || !doc) return;
    let cancelled = false;
    setVoicesLoading(true);
    window.aozoraApi
      .getTtsVoices(audioEngine, engineUrls[audioEngine])
      .then((list) => {
        if (cancelled) return;
        setVoices(list);
        setAudioVoiceId((prev) => {
          if (prev && list.some((v) => v.id === prev)) return prev;
          const preferred = resolveVoiceForLanguage(audioEngine, '', spokenLanguage, list);
          if (preferred && list.some((v) => v.id === preferred)) return preferred;
          return list[0]?.id ?? '';
        });
      })
      .catch(() => {
        if (!cancelled) setVoices([]);
      })
      .finally(() => {
        if (!cancelled) setVoicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id, audioEngine]);

  useEffect(() => {
    if (!open || voices.length === 0) return;
    setAudioVoiceId((prev) => {
      const preferred = resolveVoiceForLanguage(audioEngine, prev, spokenLanguage, voices);
      if (preferred && voices.some((v) => v.id === preferred)) return preferred;
      return prev;
    });
  }, [open, spokenLanguage, voices, audioEngine]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !doc) return null;

  const configuredEngines = getConfiguredTranslationEngines(aiSettings);
  const languageOptions = TRANSLATION_LANGUAGE_OPTIONS.filter(
    (item) => item.code !== effectiveLanguage,
  );
  const selectedEngineOption =
    configuredEngines.find((item) => item.id === engine) ?? configuredEngines[0];
  const engineLabel = engine === 'local' ? t('bookSettings.engineLocal') : providerDisplayName(engine);
  const voiceLabel =
    voices.find((v) => v.id === audioVoiceId)?.label || audioVoiceId || '—';
  const selectedVoice = voices.find((v) => v.id === audioVoiceId);
  const formattedVoiceLabel = selectedVoice
    ? getLocalizedVoiceLabel(selectedVoice, locale)
    : voiceLabel;
  const willTranslate = translateNow && targetLangs.length > 0;
  const keepsTranslated =
    willTranslate && targetLangs.some((lang) => hasActiveTranslation(doc, lang));
  const willPrepareAudio = audioEnabled && prepareAudioNow;
  const lineCount = doc.lines.length;
  const formattedCount = new Intl.NumberFormat(locale).format(lineCount);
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
    isTtsEngineAvailable(preset.id, aiSettings, audioEngine),
  );
  const formatList = (items: string[]): string => {
    if (items.length === 0) return '';
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} ${t('wizard.listAnd')} ${items[1]}`;
    return `${items.slice(0, -1).join(', ')} ${t('wizard.listAnd')} ${items[items.length - 1]}`;
  };
  const languageNames = formatList(targetLangs.map(displayLanguage));

  let summary: string;
  if (willTranslate && willPrepareAudio) {
    summary = t('wizard.summaryTranslateAudio', {
      count: formattedCount,
      langs: languageNames,
      engine: engineLabel,
      voice: formattedVoiceLabel,
    });
  } else if (willTranslate) {
    summary = t('wizard.summaryTranslateOnly', {
      count: formattedCount,
      langs: languageNames,
      engine: engineLabel,
    });
  } else if (willPrepareAudio) {
    summary = t('wizard.summaryAudioOnly', { voice: formattedVoiceLabel });
  } else {
    summary = t('wizard.summaryNothing');
  }

  const perLineSeconds = engine === 'plamo' || engine === 'local' ? 1 : 0.3;
  const estimatedTimeFor = (langs: string[]): string | null => {
    if (langs.length === 0) return null;
    const seconds = lineCount * perLineSeconds * langs.length;
    return seconds < 60
      ? t('wizard.seconds', { count: Math.max(1, Math.round(seconds)) })
      : t('wizard.minutes', { count: Math.round(seconds / 60) });
  };
  const estimatedTime = willTranslate ? estimatedTimeFor(targetLangs) : null;
  const showPlamoNote =
    engine === 'plamo' &&
    effectiveLanguage !== 'ja' &&
    effectiveLanguage !== 'en' &&
    targetLangs.some((lang) => lang !== 'ja' && lang !== 'en');

  const handleLanguageChoice = (value: string) => {
    setLanguageChoice(value);
    if (value !== 'other') {
      setOtherLanguage('');
      onLanguageChange(value);
    }
  };

  const handleOtherLanguage = (value: string) => {
    setOtherLanguage(value);
    const trimmed = value.trim().toLowerCase();
    if (trimmed) onLanguageChange(trimmed);
  };

  const handleAudioEngineChange = (next: TtsEngineId) => {
    setAudioEngine(next);
    setAudioVoiceId('');
  };

  const handleDontShowAgainChange = (checked: boolean) => {
    setDontShowAgain(checked);
    try {
      if (checked) {
        localStorage.setItem(WIZARD_SKIP_KEY, '1');
      } else {
        localStorage.removeItem(WIZARD_SKIP_KEY);
      }
    } catch {
      // ignore storage failures
    }
  };

  const handleStart = () => {
    if (bookJobRunning) return;
    confirmEngine();
    const langs = targetLangs.filter(Boolean);
    void onStart({
      language: effectiveLanguage,
      translationLangs: langs,
      translationEngine: engine,
      translateNow: translateNow && langs.length > 0,
      audioEnabled,
      audioEngine,
      audioVoiceId,
      audioSpeed,
      prepareAudioNow: audioEnabled && prepareAudioNow,
    });
  };

  const steps = [
    t('wizard.stepLanguage'),
    t('wizard.stepTranslations'),
    t('wizard.stepAudio'),
    t('wizard.stepSummary'),
  ];

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-indigo-500/40 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Languages className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-bold text-slate-100">{t('wizard.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            aria-label={t('bookSettings.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-800 px-5 py-3">
          <div className="flex items-center justify-between gap-2">
            {steps.map((label, index) => (
              <button
                key={label}
                type="button"
                onClick={() => setStep(index)}
                className="flex flex-1 flex-col items-center gap-1.5"
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                      index === step
                        ? 'bg-indigo-500 text-white'
                        : index < step
                          ? 'bg-indigo-500/30 text-indigo-200'
                          : 'bg-slate-800 text-slate-500'
                    }`}
                  >
                    {index < step ? <Check className="h-3 w-3" /> : index + 1}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      index === step ? 'text-indigo-200' : 'text-slate-500'
                    }`}
                  >
                    {label}
                  </span>
                </span>
                <span
                  className={`h-1 w-full rounded-full ${
                    index === step ? 'bg-indigo-500' : 'bg-slate-800'
                  }`}
                />
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-[260px] flex-1 space-y-4 overflow-y-auto px-5 py-5 text-xs">
          {step === 0 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-100">{t('wizard.stepLanguage')}</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {t('wizard.languageHint')}
                </p>
              </div>
              <label className="block space-y-1.5">
                <span className="text-slate-300">{t('wizard.stepLanguage')}</span>
                <select
                  value={languageChoice}
                  onChange={(e) => handleLanguageChoice(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {BOOK_LANGUAGE_CHOICES.map((code) => (
                    <option key={code} value={code}>
                      {displayLanguage(code)}
                    </option>
                  ))}
                  <option value="other">{t('wizard.languageOther')}</option>
                </select>
              </label>
              {languageChoice === 'other' && (
                <label className="block space-y-1.5">
                  <span className="text-slate-300">{t('wizard.languageOther')}</span>
                  <input
                    type="text"
                    value={otherLanguage}
                    onChange={(e) => handleOtherLanguage(e.target.value)}
                    placeholder={t('wizard.languageOtherPlaceholder')}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                </label>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-100">{t('wizard.stepTranslations')}</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {t('wizard.showTranslation')}
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-300">{t('wizard.stepTranslations')}</span>
                  {estimatedTime && (
                    <span className="text-[11px] text-slate-400">
                      {t('wizard.estimatedTime', { time: estimatedTime })}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {languageOptions.map((item) => {
                    const checked = targetLangs.includes(item.code);
                    const perLangTime = estimatedTimeFor([item.code]);
                    return (
                      <label
                        key={item.code}
                        className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2 text-slate-200"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setTargetLangs((prev) =>
                              e.target.checked
                                ? [...prev.filter((lang) => lang !== item.code), item.code]
                                : prev.filter((lang) => lang !== item.code),
                            )
                          }
                          className="h-4 w-4 accent-indigo-500"
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {displayLanguage(item.code)}
                        </span>
                        {checked && perLangTime && (
                          <span className="shrink-0 text-[10px] text-slate-500">
                            {perLangTime}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
                {showPlamoNote && (
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {t('translation.plamoPairNote')}
                  </p>
                )}
              </div>

              <label className="block space-y-1.5">
                <span className="text-slate-300">{t('wizard.engine')}</span>
                <select
                  value={engine}
                  onChange={(e) => chooseEngine(e.target.value as AiProviderId)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  {configuredEngines.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id === 'local' ? t('bookSettings.engineLocal') : item.label}
                    </option>
                  ))}
                </select>
                {selectedEngineOption && (
                  <span className="block text-[11px] text-slate-400">
                    {t(selectedEngineOption.hintKey)}
                    {isSuggestion && targetLangs.length > 0 && (
                      <span className="block">{t('wizard.engineSuggested')}</span>
                    )}
                  </span>
                )}
              </label>

              {targetLangs.length === 0 && (
                <p className="text-[11px] text-slate-400">{t('wizard.noTranslation')}</p>
              )}
              <label className="flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={translateNow}
                  onChange={(e) => setTranslateNow(e.target.checked)}
                  className="h-4 w-4 accent-indigo-500"
                />
                {t('wizard.translateNow')}
              </label>
              {keepsTranslated && (
                <p className="text-[11px] leading-relaxed text-slate-300">
                  {t('wizard.keepsTranslated')}
                </p>
              )}
              {willTranslate && isPaidTranslationProvider(engine) && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {billingNotice(engine)}
                </p>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
                  <Headphones className="h-4 w-4 text-indigo-400" />
                  {t('wizard.stepAudio')}
                </h3>
              </div>
              <label className="flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={audioEnabled}
                  onChange={(e) => setAudioEnabled(e.target.checked)}
                  className="h-4 w-4 accent-indigo-500"
                />
                {t('wizard.readAloud')}
              </label>
              {audioEnabled && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                  <label className="block space-y-1.5">
                    <span className="text-slate-300">{t('wizard.audioEngine')}</span>
                    <select
                      value={audioEngine}
                      onChange={(e) => handleAudioEngineChange(e.target.value as TtsEngineId)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 focus:border-indigo-500 focus:outline-none"
                    >
                      {availableAudioPresets.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {getLocalizedEngineName(preset, locale)}
                        </option>
                      ))}
                    </select>
                    {audioEngine === 'openai-tts' && (
                      <span className="block text-[11px] leading-relaxed text-amber-300">
                        {t('openai.endsWarning')}
                      </span>
                    )}
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-slate-300">{t('wizard.audioVoice')}</span>
                    <select
                      value={audioVoiceId}
                      onChange={(e) => setAudioVoiceId(e.target.value)}
                      disabled={voicesLoading || voices.length === 0}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
                    >
                      {voicesLoading && <option value="">…</option>}
                      {!voicesLoading && voices.length === 0 && (
                        <option value="">{t('wizard.noVoices')}</option>
                      )}
                      {voices.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {getLocalizedVoiceLabel(opt, locale)}
                        </option>
                      ))}
                    </select>
                    {!voicesLoading && voices.length === 0 && (
                      <span className="block text-[11px] text-amber-300">
                        {t('wizard.noVoices')}
                      </span>
                    )}
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-slate-300">
                      {t('wizard.audioSpeed')} ({audioSpeed.toFixed(1)}×)
                    </span>
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.1}
                      value={audioSpeed}
                      onChange={(e) => setAudioSpeed(Number(e.target.value))}
                      className="w-full accent-indigo-500"
                    />
                  </label>
                  <label className="flex items-start gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={prepareAudioNow}
                      onChange={(e) => setPrepareAudioNow(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-indigo-500"
                    />
                    <span>{t('wizard.prepareAudioNow')}</span>
                  </label>
                  {prepareAudioNow && isPaidTtsEngine(audioEngine) && (
                    <p className="text-[11px] leading-relaxed text-amber-300">
                      {billingNotice(audioEngine)}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-100">{t('wizard.stepSummary')}</h3>
              </div>
              <p className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-sm leading-relaxed text-slate-200">
                {summary}
              </p>
              {keepsTranslated && (
                <p className="text-[11px] leading-relaxed text-slate-300">
                  {t('wizard.keepsTranslated')}
                </p>
              )}
              {willTranslate && isPaidTranslationProvider(engine) && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {billingNotice(engine)}
                </p>
              )}
              {willPrepareAudio && isPaidTtsEngine(audioEngine) && (
                <p className="text-[11px] leading-relaxed text-amber-300">
                  {billingNotice(audioEngine)}
                </p>
              )}
              {estimatedTime && (
                <p className="text-[11px] text-slate-400">
                  {t('wizard.estimatedTime', { time: estimatedTime })}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/50 px-5 py-3.5">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => handleDontShowAgainChange(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            {t('wizard.dontShowAgain')}
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              {t('wizard.skip')}
            </button>
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((prev) => Math.max(0, prev - 1))}
                className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700"
              >
                {t('wizard.back')}
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((prev) => Math.min(3, prev + 1))}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {t('wizard.next')}
              </button>
            ) : (
              <button
                type="button"
                disabled={bookJobRunning}
                title={bookJobRunning ? t('job.alreadyPreparing') : undefined}
                onClick={handleStart}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t('wizard.start')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

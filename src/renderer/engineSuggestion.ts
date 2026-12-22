import { useEffect, useRef, useState } from 'react';
import type { AiProviderId, AiSettingsPublic } from '@shared/types';
import { defaultTranslationEngine, isTranslationProviderConfigured } from './translationEngines';

/** PLaMo is made for Japanese <-> English; every other pair is a different case. */
export type LanguagePairKind = 'ja-en' | 'other';

const STORAGE_KEY = 'entrelignes:engine-choice';

export function languagePairKind(source: string, targets: readonly string[]): LanguagePairKind {
  const all = [source, ...targets].map((lang) => lang.toLowerCase().split('-')[0]);
  return targets.length > 0 && all.every((lang) => lang === 'ja' || lang === 'en')
    ? 'ja-en'
    : 'other';
}

/** The engine ticked beforehand. The user's own last choice for this kind of pair always wins. */
export function suggestTranslationEngine(opts: {
  aiSettings: AiSettingsPublic;
  kind: LanguagePairKind;
  plamoInstalled: boolean;
  chosenBefore?: AiProviderId;
}): AiProviderId {
  const { aiSettings, kind, plamoInstalled, chosenBefore } = opts;
  if (chosenBefore && isTranslationProviderConfigured(chosenBefore, aiSettings)) {
    return chosenBefore;
  }
  if (kind === 'ja-en' && plamoInstalled) return 'plamo';
  if (kind === 'other' && aiSettings.hasGeminiKey) return 'gemini';
  return defaultTranslationEngine(aiSettings);
}

function readChoices(): Partial<Record<LanguagePairKind, AiProviderId>> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function rememberChoice(kind: LanguagePairKind, engine: AiProviderId): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readChoices(), [kind]: engine }));
  } catch {
    // ignore storage failures
  }
}

/** Preselects an engine for the languages; stops as soon as the user picks one. */
export function useSuggestedEngine(opts: {
  open: boolean;
  bookId: string | undefined;
  aiSettings: AiSettingsPublic;
  source: string;
  targets: readonly string[];
}): {
  engine: AiProviderId;
  isSuggestion: boolean;
  chooseEngine: (engine: AiProviderId) => void;
  confirmEngine: () => void;
} {
  const { open, bookId, aiSettings, source, targets } = opts;
  const [engine, setEngine] = useState<AiProviderId>(() => defaultTranslationEngine(aiSettings));
  const [chosen, setChosen] = useState(false);
  const [plamoInstalled, setPlamoInstalled] = useState(false);
  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;
  const kind = languagePairKind(source, targets);

  useEffect(() => {
    if (!open) return;
    setChosen(false);
    let alive = true;
    window.aozoraApi
      .listPlamoModels()
      .then((result) => {
        if (alive) setPlamoInstalled(result.connected && result.models.length > 0);
      })
      .catch(() => {
        if (alive) setPlamoInstalled(false);
      });
    return () => {
      alive = false;
    };
  }, [open, bookId]);

  useEffect(() => {
    if (!open || chosen) return;
    setEngine(
      suggestTranslationEngine({
        aiSettings,
        kind,
        plamoInstalled,
        chosenBefore: readChoices()[kind],
      }),
    );
  }, [open, bookId, chosen, kind, plamoInstalled, aiSettings]);

  return {
    engine,
    // Say "suggested" only for a real recommendation, not for a fallback.
    isSuggestion: !chosen && engine === (kind === 'ja-en' ? 'plamo' : 'gemini'),
    chooseEngine: (next) => {
      setChosen(true);
      setEngine(next);
    },
    confirmEngine: () => {
      if (chosenRef.current) rememberChoice(kind, engine);
    },
  };
}

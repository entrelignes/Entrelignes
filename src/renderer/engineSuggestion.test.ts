import { describe, expect, it } from 'vitest';
import type { AiSettingsPublic } from '@shared/types';
import { languagePairKind, suggestTranslationEngine } from './engineSuggestion';

const settings = (extra: Partial<AiSettingsPublic> = {}) =>
  ({ translationProvider: 'local', hasGeminiKey: true, ...extra }) as AiSettingsPublic;

describe('engine suggestion', () => {
  it('recognises Japanese-English pairs', () => {
    expect(languagePairKind('ja', ['en'])).toBe('ja-en');
    expect(languagePairKind('en', ['ja'])).toBe('ja-en');
    expect(languagePairKind('ja', ['en', 'fr'])).toBe('other');
    expect(languagePairKind('fr', ['ja'])).toBe('other');
  });
  it('suggests PLaMo for Japanese-English and Gemini for the rest', () => {
    const aiSettings = settings();
    expect(suggestTranslationEngine({ aiSettings, kind: 'ja-en', plamoInstalled: true })).toBe('plamo');
    expect(suggestTranslationEngine({ aiSettings, kind: 'other', plamoInstalled: true })).toBe('gemini');
  });
  it('keeps the usual engine when the suggested one is not available', () => {
    const aiSettings = settings({ hasGeminiKey: false });
    expect(suggestTranslationEngine({ aiSettings, kind: 'ja-en', plamoInstalled: false })).toBe('local');
    expect(suggestTranslationEngine({ aiSettings, kind: 'other', plamoInstalled: true })).toBe('local');
  });
  it('follows what the user chose before, if it still works', () => {
    const base = { kind: 'other' as const, plamoInstalled: true, chosenBefore: 'plamo' as const };
    expect(suggestTranslationEngine({ aiSettings: settings(), ...base })).toBe('plamo');
    expect(
      suggestTranslationEngine({ aiSettings: settings(), ...base, chosenBefore: 'openai' }),
    ).toBe('gemini');
  });
});

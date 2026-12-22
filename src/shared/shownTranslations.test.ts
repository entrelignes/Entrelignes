import { describe, expect, it } from 'vitest';
import {
  availableTranslations,
  moveShown,
  resolveShown,
  toggleShown,
} from './shownTranslations';

const doc = (lines: Array<Record<string, string>>) => ({
  lines: lines.map((translations, index) => ({ id: `l${index}`, translations })),
});

describe('availableTranslations', () => {
  it('lists non-empty translation languages in order of first appearance', () => {
    expect(
      availableTranslations(
        doc([
          { fr: 'bonjour', en: '   ' },
          { en: 'hello', ja: 'こんにちは' },
        ]),
      ),
    ).toEqual(['fr', 'en', 'ja']);
    expect(availableTranslations({ lines: [] })).toEqual([]);
    expect(availableTranslations(null)).toEqual([]);
  });
});

describe('resolveShown', () => {
  it('keeps explicit choices that the book has, in order', () => {
    expect(
      resolveShown(
        { shownTranslations: ['ja', 'fr', 'de'], translationLang: 'en' },
        ['fr', 'ja', 'en'],
      ),
    ).toEqual(['ja', 'fr']);
  });

  it('derives from the old fields when shownTranslations is absent', () => {
    expect(
      resolveShown({ translationLang: 'fr', translationLang2: 'ja' }, ['ja', 'fr']),
    ).toEqual(['fr', 'ja']);
    expect(resolveShown({ translationLang: 'fr' }, ['fr', 'ja'])).toEqual(['fr']);
  });

  it('falls back to the first two available when none of the choices exists', () => {
    expect(
      resolveShown({ translationLang: 'de', translationLang2: 'it' }, ['fr', 'ja', 'en']),
    ).toEqual(['fr', 'ja']);
    expect(resolveShown({ translationLang: 'fr' }, [])).toEqual([]);
  });

  it('keeps an explicit empty list hidden', () => {
    expect(resolveShown({ shownTranslations: [], translationLang: 'fr' }, ['fr', 'ja'])).toEqual(
      [],
    );
  });
});

describe('toggleShown and moveShown', () => {
  it('adds and removes languages without duplicates', () => {
    expect(toggleShown(['fr'], 'ja')).toEqual(['fr', 'ja']);
    expect(toggleShown(['fr', 'ja'], 'fr')).toEqual(['ja']);
    expect(toggleShown(['fr'], 'fr')).toEqual([]);
  });

  it('moves a language up or down and ignores moves past the ends', () => {
    expect(moveShown(['fr', 'ja', 'en'], 'ja', -1)).toEqual(['ja', 'fr', 'en']);
    expect(moveShown(['fr', 'ja', 'en'], 'ja', 1)).toEqual(['fr', 'en', 'ja']);
    expect(moveShown(['fr', 'ja'], 'fr', -1)).toEqual(['fr', 'ja']);
    expect(moveShown(['fr', 'ja'], 'ja', 1)).toEqual(['fr', 'ja']);
    expect(moveShown(['fr'], 'en', 1)).toEqual(['fr']);
  });
});

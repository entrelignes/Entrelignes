import { describe, expect, it } from 'vitest';
import { hoverGlossPreference, posLabel } from './hoverGloss';

describe('hoverGlossPreference', () => {
  it('follows the translations shown, in their order', () => {
    expect(hoverGlossPreference('', ['ja', 'en'], 'fr')).toEqual(['ja', 'en', 'fr']);
    expect(hoverGlossPreference(undefined, ['en'], 'ja')).toEqual(['en', 'ja']);
  });
  it('puts a chosen language first', () => {
    expect(hoverGlossPreference('en', ['ja'], 'fr')).toEqual(['en', 'ja', 'fr']);
  });
  it('uses the language of the app when nothing is translated', () => {
    expect(hoverGlossPreference('', [], 'ja')).toEqual(['ja', 'en']);
  });
});

describe('posLabel', () => {
  it('is Japanese beside a Japanese meaning', () => {
    expect(posLabel('verb', 'ja')).toBe('動');
    expect(posLabel('verb', 'en')).toBe('verb');
    expect(posLabel('prep', 'fr')).toBe('prép.');
    expect(posLabel('particle', 'ja')).toBe('');
  });
});

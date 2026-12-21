import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, normalizeTheme, THEME_IDS, themeVars } from './themes';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('themeVars', () => {
  it('defines the same keys for every theme', () => {
    const keys = Object.keys(themeVars('night')).sort();
    for (const theme of THEME_IDS) {
      expect(Object.keys(themeVars(theme)).sort()).toEqual(keys);
    }
  });

  it('keeps body and translation text at 4.5:1 contrast or better against the background', () => {
    for (const theme of THEME_IDS) {
      const vars = themeVars(theme);
      expect(contrastRatio(vars['--text'], vars['--bg'])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(vars['--translation'], vars['--bg'])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('falls back to night for existing or invalid theme ids', () => {
    expect(normalizeTheme('default')).toBe(DEFAULT_THEME);
    expect(normalizeTheme('black')).toBe(DEFAULT_THEME);
    expect(normalizeTheme('pink')).toBe(DEFAULT_THEME);
    expect(normalizeTheme('paper')).toBe('paper');
    expect(normalizeTheme('sepia')).toBe('sepia');
  });
});

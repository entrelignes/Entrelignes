import type { ThemeId } from '@shared/types';

export const THEME_IDS: readonly ThemeId[] = ['night', 'paper', 'sepia'];
export const DEFAULT_THEME: ThemeId = 'night';

export function normalizeTheme(value: unknown): ThemeId {
  if (value === 'paper' || value === 'sepia' || value === 'night') return value;
  return DEFAULT_THEME;
}

export function themeVars(theme: ThemeId): Record<string, string> {
  if (theme === 'paper') {
    return {
      '--bg': '#FFFFFF',
      '--bg-elevated': '#FFFFFF',
      '--surface': '#FFFFFF',
      '--hover-bg': '#F3F4F6',
      '--current-line': '#F5F7FF',
      '--text': '#1F2328',
      '--text-secondary': '#3D444D',
      '--text-muted': '#57606A',
      '--translation': '#57606A',
      '--translation-soft': '#F0F3F7',
      '--accent': '#4338CA',
      '--accent-strong': '#3730A3',
      '--accent-soft': '#EEF2FF',
      '--accent-ink': '#312E81',
      '--on-accent': '#FFFFFF',
      '--border': '#ECEDEF',
      '--border-strong': '#D0D7DE',
      '--furigana': '#4338CA',
      '--book-font': '"Source Serif 4", Georgia, "Yu Mincho", "Hiragino Mincho ProN", serif',
      '--ui-font': '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
      '--scrollbar-track': '#F0F1F3',
      '--scrollbar-thumb': '#C9CDD2',
    };
  }
  if (theme === 'sepia') {
    return {
      '--bg': '#F4ECD8',
      '--bg-elevated': '#F4ECD8',
      '--surface': '#F7F0DF',
      '--hover-bg': '#EADFC4',
      '--current-line': '#EADFC4',
      '--text': '#3B2F1E',
      '--text-secondary': '#54462F',
      '--text-muted': '#6B5B45',
      '--translation': '#6B5B45',
      '--translation-soft': '#EADFC4',
      '--accent': '#8A4B2A',
      '--accent-strong': '#743D21',
      '--accent-soft': '#EADFC4',
      '--accent-ink': '#5C2E17',
      '--on-accent': '#FFFFFF',
      '--border': '#DCCDAE',
      '--border-strong': '#C9B58F',
      '--furigana': '#8A4B2A',
      '--book-font': '"Source Serif 4", Georgia, "Yu Mincho", "Hiragino Mincho ProN", serif',
      '--ui-font': '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
      '--scrollbar-track': '#EAE0C8',
      '--scrollbar-thumb': '#BFAE8E',
    };
  }
  return {
    '--bg': '#020617',
    '--bg-elevated': '#0F172A',
    '--surface': '#0F172A',
    '--hover-bg': 'rgba(30, 41, 59, 0.6)',
    '--current-line': 'rgba(49, 46, 129, 0.35)',
    '--text': '#F1F5F9',
    '--text-secondary': '#CBD5E1',
    '--text-muted': '#94A3B8',
    '--translation': '#E0F2FE',
    '--translation-soft': 'rgba(8, 47, 73, 0.25)',
    '--accent': '#818CF8',
    '--accent-strong': '#4F46E5',
    '--accent-soft': '#1E1B4B',
    '--accent-ink': '#C7D2FE',
    '--on-accent': '#FFFFFF',
    '--border': '#1E293B',
    '--border-strong': '#334155',
    '--furigana': '#7DD3FC',
    '--book-font': '"Yu Mincho", "BIZ UDPMincho", "Hiragino Mincho ProN", Georgia, serif',
    '--ui-font': '"Segoe UI", "Inter", system-ui, -apple-system, sans-serif',
    '--scrollbar-track': 'rgba(15, 23, 42, 0.5)',
    '--scrollbar-thumb': 'rgba(100, 116, 139, 0.45)',
  };
}

import React from 'react';
import type { ThemeId } from '@shared/types';
import { useI18n } from '../i18n';
import { THEME_IDS, themeVars } from '../themes';

export const ThemeSwatches: React.FC<{
  value: ThemeId;
  onChange: (theme: ThemeId) => void;
}> = ({ value, onChange }) => {
  const { t } = useI18n();
  const labelKey = (theme: ThemeId) =>
    theme === 'paper'
      ? 'settings.themePaper'
      : theme === 'sepia'
        ? 'settings.themeSepia'
        : 'settings.themeNight';
  return (
    <div className="flex flex-wrap items-start gap-4">
      {THEME_IDS.map((theme) => {
        const vars = themeVars(theme);
        const selected = value === theme;
        return (
          <button
            key={theme}
            type="button"
            onClick={() => onChange(theme)}
            aria-pressed={selected}
            className={`flex flex-col items-center gap-1.5 rounded-xl px-1.5 py-1 text-[11px] font-medium transition ${
              selected ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            <span
              className="block h-8 w-8 rounded-full border-2 shadow-sm"
              style={{
                background: vars['--bg'],
                borderColor: selected ? vars['--accent'] : vars['--border-strong'],
                boxShadow: selected ? `0 0 0 2px ${vars['--bg']}, 0 0 0 4px ${vars['--accent']}` : undefined,
              }}
            />
            <span>{t(labelKey(theme))}</span>
          </button>
        );
      })}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Package, X } from 'lucide-react';
import type { BookAudioEstimate } from '@shared/types';
import { resolveSharePackageOptions } from '@shared/sharePackageOptions';
import { useI18n } from '../i18n';

interface SharePackageModalProps {
  open: boolean;
  title: string;
  languages: string[];
  audioEstimate: BookAudioEstimate | null;
  bookmarkCount?: number;
  onClose: () => void;
  onConfirm: (opts: {
    languages: string[];
    includeAudio: boolean;
    includeNotes: boolean;
    includeBookmarks: boolean;
  }) => void;
}

export const SharePackageModal: React.FC<SharePackageModalProps> = ({
  open,
  title,
  languages,
  audioEstimate,
  bookmarkCount = 0,
  onClose,
  onConfirm,
}) => {
  const { locale, t } = useI18n();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includeBookmarks, setIncludeBookmarks] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(languages));
    setIncludeAudio(true);
    setIncludeNotes(true);
    setIncludeBookmarks(false);
    // Only reset when the dialog opens; the language list is fixed while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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

  if (!open) return null;

  const displayLanguage = (code: string): string => {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
      if (name && name !== code) return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {
      // fall through
    }
    return code.toUpperCase();
  };

  const size = audioEstimate
    ? (audioEstimate.bytes / (1024 * 1024)).toFixed(1)
    : '…';
  const selectedLanguages = languages.filter((lang) => selected.has(lang));

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('share.title')}
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Package className="h-4 w-4 text-indigo-400" />
              {t('share.title')}
            </h2>
            <p className="mt-1 text-xs text-slate-400">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('share.cancel')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs text-slate-400">{t('share.intro')}</p>

        <div className="mt-4 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            {t('share.languages')}
          </div>
          {languages.length === 0 ? (
            <p className="text-xs text-slate-500">{t('share.noTranslations')}</p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {languages.map((lang) => (
                <label
                  key={lang}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(lang)}
                    onChange={(e) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(lang);
                        else next.delete(lang);
                        return next;
                      })
                    }
                    className="h-3.5 w-3.5 accent-indigo-500"
                  />
                  {displayLanguage(lang)}
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 space-y-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={includeAudio && audioEstimate?.files !== 0}
              disabled={audioEstimate?.files === 0}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            {audioEstimate && audioEstimate.files === 0
              ? t('share.noAudio')
              : t('share.includeAudio', { size })}
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={includeNotes}
              onChange={(e) => setIncludeNotes(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            {t('share.includeNotes')}
          </label>
          <label
            className={`flex items-center gap-2 text-xs text-slate-200 ${
              bookmarkCount > 0 ? 'cursor-pointer' : 'cursor-default opacity-60'
            }`}
          >
            <input
              type="checkbox"
              checked={includeBookmarks && bookmarkCount > 0}
              disabled={bookmarkCount === 0}
              onChange={(e) => setIncludeBookmarks(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            {t('share.includeBookmarks', { count: bookmarkCount })}
          </label>
        </div>

        <p className="mt-4 text-[11px] leading-relaxed text-slate-500">{t('share.libraryNote')}</p>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            {t('share.cancel')}
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm(
                resolveSharePackageOptions({
                  languages: selectedLanguages,
                  includeAudio,
                  audioEstimate,
                  includeNotes,
                  includeBookmarks,
                  bookmarkCount,
                }),
              )
            }
            className="rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
          >
            {t('share.continue')}
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { BookOpen, Loader2, X } from 'lucide-react';
import { suggestedParts } from '@shared/splitBook';
import { useI18n } from '../i18n';

interface SplitBookModalProps {
  open: boolean;
  mode: 'new' | 'library';
  title: string;
  lineCount: number;
  busy?: boolean;
  onClose: () => void;
  onSplit: (parts: number) => void;
}

export const SplitBookModal: React.FC<SplitBookModalProps> = ({
  open,
  mode,
  title,
  lineCount,
  busy = false,
  onClose,
  onSplit,
}) => {
  const { locale, t } = useI18n();
  const [partsInput, setPartsInput] = useState('2');

  useEffect(() => {
    if (!open) return;
    const suggested = Math.max(2, Math.min(50, suggestedParts(lineCount)));
    setPartsInput(String(suggested));
  }, [open, lineCount]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const parsed = Number.parseInt(partsInput, 10);
  const parts = Number.isFinite(parsed) ? Math.max(2, Math.min(50, parsed)) : 2;
  const formatNumber = (value: number) => new Intl.NumberFormat(locale).format(value);
  const perPart = Math.max(1, Math.round(lineCount / parts));

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('split.title')}
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BookOpen className="h-4 w-4 text-indigo-400" />
              {t('split.title')}
            </h2>
            <p className="mt-1 text-xs text-slate-400">{title}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={t('split.cancel')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs text-slate-300">
          {t('split.longBook', { count: formatNumber(lineCount) })}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          {t('split.explanation')}
        </p>
        {mode === 'library' && (
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {t('split.libraryNote')}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            {t('split.numberOfVolumes')}
            <input
              type="number"
              min={2}
              max={50}
              value={partsInput}
              disabled={busy}
              onChange={(e) => setPartsInput(e.target.value)}
              onBlur={() => setPartsInput(String(parts))}
              className="w-24 rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 text-xs font-normal text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            />
          </label>
          <span className="pb-1.5 text-xs text-slate-400">
            {t('split.aboutLinesEach', { count: formatNumber(perPart) })}
          </span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
          >
            {mode === 'library' ? t('split.cancel') : t('split.keepOnePiece')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSplit(parts)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('split.splitButton', { count: parts })}
          </button>
        </div>
      </div>
    </div>
  );
};

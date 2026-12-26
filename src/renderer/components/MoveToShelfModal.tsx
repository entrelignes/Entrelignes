import React, { useEffect, useState } from 'react';
import { FolderInput, X } from 'lucide-react';
import type { LibraryBookSummary } from '@shared/types';
import { useI18n } from '../i18n';

interface MoveToShelfModalProps {
  book: LibraryBookSummary;
  shelves: string[];
  onMove: (id: string, shelf: string) => Promise<void>;
  onClose: () => void;
}

/** Moves a book into a subfolder of the library folder, or makes a new one. */
export const MoveToShelfModal: React.FC<MoveToShelfModalProps> = ({
  book,
  shelves,
  onMove,
  onClose,
}) => {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = book.shelf ?? '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const move = async (shelf: string) => {
    setBusy(true);
    setFailed(false);
    try {
      await onMove(book.id, shelf);
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-100">
            <FolderInput className="h-4 w-4 shrink-0 text-indigo-400" />
            <span className="truncate">{t('shelves.moveTitle', { title: book.title })}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('share.cancel')}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="space-y-1.5">
            {[...shelves, ''].map((shelf) => (
              <button
                key={shelf || '-'}
                type="button"
                disabled={busy || shelf === current}
                onClick={() => void move(shelf)}
                className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-left font-medium text-slate-100 transition hover:border-indigo-400 disabled:opacity-50"
              >
                {shelf ? shelf.split('/').join(' › ') : t('shelves.none')}
                {shelf === current && (
                  <span className="text-[11px] font-normal text-slate-400">{t('shelves.here')}</span>
                )}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void move(name);
            }}
            className="flex gap-2"
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label={t('shelves.new')}
              placeholder={t('shelves.new')}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="rounded-lg bg-indigo-600 px-3.5 py-2 font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {t('shelves.create')}
            </button>
          </form>
          {failed && <p className="text-rose-300">{t('shelves.failed')}</p>}
          <p className="text-[11px] leading-relaxed text-slate-400">{t('shelves.hint')}</p>
        </div>
      </div>
    </div>
  );
};

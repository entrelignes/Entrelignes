import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  aozoraStarterUrl,
  findAozoraStarterItem,
  gutenbergStarterUrl,
  orderStarterBooks,
  type StarterBook,
} from '../starterBooks';

interface StarterBooksRowProps {
  onLoadUrl: (url: string) => void;
  loadingDoc?: boolean;
}

export const StarterBooksRow: React.FC<StarterBooksRowProps> = ({
  onLoadUrl,
  loadingDoc = false,
}) => {
  const { locale, t } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const books = orderStarterBooks(locale);

  const handleSelect = async (book: StarterBook) => {
    if (loadingDoc || busyId) return;
    setError(null);
    if (book.kind === 'gutenberg' && typeof book.gutenbergId === 'number') {
      onLoadUrl(gutenbergStarterUrl(book.gutenbergId));
      return;
    }
    if (book.kind === 'aozora' && book.aozoraKeyword) {
      setBusyId(book.id);
      try {
        const res = await window.aozoraApi.searchAozoraCatalog({
          keyword: book.aozoraKeyword,
          onlyPublicDomain: true,
          onlyModernKana: false,
          limit: 50,
        });
        const item = findAozoraStarterItem(res.items, book.title, book.author);
        if (!item) {
          setError(t('starter.notFound'));
          return;
        }
        onLoadUrl(aozoraStarterUrl(item));
      } catch (err) {
        setError(err instanceof Error ? err.message : t('starter.notFound'));
      } finally {
        setBusyId(null);
      }
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-950/15 p-3">
      <div className="text-xs font-semibold text-amber-200">{t('starter.title')}</div>
      <div className="flex flex-wrap gap-1.5">
        {books.map((book) => (
          <button
            key={book.id}
            type="button"
            disabled={loadingDoc || busyId !== null}
            onClick={() => void handleSelect(book)}
            title={`${book.title} — ${book.author}`}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-slate-950/60 px-2 py-1 text-[10px] font-medium text-slate-200 transition hover:border-amber-400/60 hover:bg-amber-950/30 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyId === book.id && <Loader2 className="h-3 w-3 animate-spin text-amber-300" />}
            <span className="font-semibold text-amber-200">{book.languageLabel}</span>
            <span className="text-slate-400">{book.title}</span>
          </button>
        ))}
      </div>
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  );
};

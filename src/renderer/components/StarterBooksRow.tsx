import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { displayedAuthor } from '../authorDisplay';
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
    <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
      <div className="text-xs font-semibold text-[var(--text)]">{t('starter.title')}</div>
      <div className="flex flex-wrap gap-1.5">
        {books.map((book) => (
          <button
            key={book.id}
            type="button"
            disabled={loadingDoc || busyId !== null}
            onClick={() => void handleSelect(book)}
            title={`${book.title} — ${displayedAuthor(book.author, t)}`}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-[10px] font-medium text-[var(--text)] transition hover:border-[var(--accent)] hover:bg-[var(--hover-bg)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyId === book.id && <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />}
            <span className="font-semibold text-[var(--accent)]">{book.languageLabel}</span>
            <span className="text-[var(--text-muted)]">{book.title}</span>
          </button>
        ))}
      </div>
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  );
};

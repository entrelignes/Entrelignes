import React, { useEffect, useRef, useState } from 'react';
import { Globe, Loader2, Search } from 'lucide-react';
import type { GutenbergBook, GutenbergSearchResult } from '@shared/types';
import { useI18n } from '../i18n';
import { oneOf, usePersistedState } from '../persistedState';
import type { FindBookFocusRequest } from '../searchFocus';

interface GutenbergSearchProps {
  onSelectUrl: (url: string) => void;
  loadingDoc: boolean;
  focusRequest?: FindBookFocusRequest | null;
  onFocusRequestHandled?: () => void;
}

const LANGUAGES = ['', 'en', 'fr', 'de', 'es', 'it', 'pt'] as const;
type LanguageCode = (typeof LANGUAGES)[number];

export const GutenbergSearch: React.FC<GutenbergSearchProps> = ({
  onSelectUrl,
  loadingDoc,
  focusRequest,
  onFocusRequestHandled,
}) => {
  const { locale } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [language, setLanguage] = usePersistedState<LanguageCode>(
    'aozora-voice:gutenberg-language',
    'en',
    oneOf(...LANGUAGES),
  );
  const [query, setQuery] = useState('');
  const [books, setBooks] = useState<GutenbergBook[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [source, setSource] = useState<GutenbergSearchResult['source'] | null>(null);
  const [page, setPage] = useState(1);
  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!focusRequest || focusRequest.target !== 'gutenberg') return;
    inputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    inputRef.current?.focus();
    onFocusRequestHandled?.();
    // Only react to a new focus request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const runSearch = async (pageNumber: number, append: boolean) => {
    setSearching(true);
    setError(null);
    try {
      const res = await window.aozoraApi.searchGutenberg({
        query,
        languages: language ? [language] : undefined,
        page: pageNumber,
        next: append && next ? next : undefined,
      });
      setBooks((prev) => (append ? [...prev, ...res.books] : res.books));
      setNext(res.next);
      setSource(res.source);
      setPage(pageNumber);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    void runSearch(1, false);
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
        <Globe className="h-3.5 w-3.5 text-emerald-400" />
        <span>Project Gutenberg</span>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-400">
        {locale === 'ja'
          ? '英・仏・独・西などの名作（無料・著作権切れ）'
          : 'Free classics in English, French, German, Spanish…'}
      </p>

      <form onSubmit={handleSubmit} className="space-y-2">
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as LanguageCode)}
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
        >
          <option value="en">English</option>
          <option value="fr">Français</option>
          <option value="de">Deutsch</option>
          <option value="es">Español</option>
          <option value="it">Italiano</option>
          <option value="pt">Português</option>
          <option value="">All languages</option>
        </select>
        <div className="flex gap-1.5">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Title or author"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {searching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </form>

      {error && <p className="text-[11px] text-rose-300">{error}</p>}

      {source === 'catalog' && (
        <p className="text-[10px] text-slate-500">
          {locale === 'ja'
            ? 'オフライン目録で検索（人気順ではありません）'
            : 'Searched the offline catalogue (not sorted by popularity)'}
        </p>
      )}

      {hasSearched && (
        <div className="space-y-1.5">
          {books.length === 0 && !searching ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-[11px] text-slate-500">
              No results
            </div>
          ) : (
            <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
              {books.map((book) => (
                <div
                  key={book.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/75 p-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-xs font-semibold leading-snug text-slate-100">
                        {book.title}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {book.authors.join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={loadingDoc || !book.epubUrl}
                      onClick={() => {
                        if (book.epubUrl) onSelectUrl(book.epubUrl);
                      }}
                      className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      Open
                    </button>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                    {book.languages.map((lang) => (
                      <span
                        key={lang}
                        className="rounded bg-slate-800 px-1 py-0.5 text-[9px] uppercase text-slate-400"
                      >
                        {lang}
                      </span>
                    ))}
                    {source !== 'catalog' && (
                      <span className="ml-auto text-emerald-400">
                        ↓ {book.downloadCount.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {next && (
            <button
              type="button"
              onClick={() => void runSearch(page + 1, true)}
              disabled={searching}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2 py-1 text-[11px] text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
            >
              {searching && <Loader2 className="h-3 w-3 animate-spin" />}
              More
            </button>
          )}
        </div>
      )}
    </div>
  );
};

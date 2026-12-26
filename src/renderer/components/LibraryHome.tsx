import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  BookOpen,
  Database,
  ExternalLink,
  FolderInput,
  FolderOpen,
  Globe,
  HelpCircle,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AozoraCatalogItem,
  AozoraCatalogStatus,
  Bookmark,
  GutenbergBook,
  LibraryBookSummary,
} from '@shared/types';
import { BOOKMARK_COLOR_HEX } from '@shared/bookmarks';
import { createSearchSequence } from '@shared/searchSeq';
import { useI18n } from '../i18n';
import { oneOf, usePersistedState } from '../persistedState';
import type { FindBookFocusRequest } from '../searchFocus';
import { StarterBooksRow } from './StarterBooksRow';
import { displayedAuthor } from '../authorDisplay';
import { MoveToShelfModal } from './MoveToShelfModal';
import { friendlyFolder, shelfTabs } from '@shared/shelves';

const HOME_LANGUAGES = ['', 'en', 'fr', 'de', 'es', 'it', 'pt', 'ja'] as const;
type HomeLanguage = (typeof HOME_LANGUAGES)[number];

const LANGUAGE_LABELS: Record<HomeLanguage, string> = {
  '': 'All languages',
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  it: 'Italiano',
  pt: 'Português',
  ja: '日本語',
};

const BOOK_COLORS = [
  'bg-rose-500/15 text-rose-200 ring-rose-500/25',
  'bg-amber-500/15 text-amber-200 ring-amber-500/25',
  'bg-emerald-500/15 text-emerald-200 ring-emerald-500/25',
  'bg-sky-500/15 text-sky-200 ring-sky-500/25',
  'bg-violet-500/15 text-violet-200 ring-violet-500/25',
];

interface HomeSearchResult {
  key: string;
  title: string;
  author: string;
  languages: string[];
  url: string | null;
}

interface LibraryHomeProps {
  locale: string;
  libraryBooks: LibraryBookSummary[];
  libraryShelves: string[];
  onMoveToShelf: (id: string, shelf: string) => Promise<void>;
  onRefreshLibrary: () => Promise<void> | void;
  libraryFolder: string | null;
  loadingDoc: boolean;
  showSamples: boolean;
  findBookRequest?: FindBookFocusRequest | null;
  onFindBookRequestHandled?: () => void;
  onOpenLibraryBook: (id: string, lineIndex?: number) => void;
  onDeleteLibraryBook: (id: string) => void;
  onLoadUrl: (url: string) => void;
  onLoadWebInput: (input: string) => Promise<void>;
  onLoadDemo: () => void;
  onAddBook: () => void;
  onOpenDroppedFile: (filePath: string) => void;
  onOpenAozoraBrowser: () => void;
  onOpenSettings: () => void;
  onOpenLibrarySettings: () => void;
  onOpenHelp: () => void;
}

function pickBestAozoraUrl(item: AozoraCatalogItem): string {
  return item.xhtmlUrl || item.textZipUrl || item.cardUrl;
}

export const LibraryHome: React.FC<LibraryHomeProps> = ({
  locale,
  libraryBooks,
  libraryShelves,
  onMoveToShelf,
  onRefreshLibrary,
  libraryFolder,
  loadingDoc,
  showSamples,
  findBookRequest,
  onFindBookRequestHandled,
  onOpenLibraryBook,
  onDeleteLibraryBook,
  onLoadUrl,
  onLoadWebInput,
  onLoadDemo,
  onAddBook,
  onOpenDroppedFile,
  onOpenAozoraBrowser,
  onOpenSettings,
  onOpenLibrarySettings,
  onOpenHelp,
}) => {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchSeqRef = useRef(createSearchSequence());
  const [language, setLanguage] = usePersistedState<HomeLanguage>(
    'aozora-voice:home-search-language',
    locale === 'ja' ? 'ja' : 'en',
    oneOf(...HOME_LANGUAGES),
  );
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<HomeSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [gutenbergNext, setGutenbergNext] = useState<string | null>(null);
  const [gutenbergPage, setGutenbergPage] = useState(1);
  const [gutenbergQuery, setGutenbergQuery] = useState('');
  const [gutenbergLanguage, setGutenbergLanguage] = useState<HomeLanguage>('');
  const [gutenbergSource, setGutenbergSource] = useState<'gutendex' | 'catalog' | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [catalogStatus, setCatalogStatus] = useState<AozoraCatalogStatus>({
    loaded: false,
    totalWorks: 0,
  });
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [menuBookId, setMenuBookId] = useState<string | null>(null);
  const [movingBook, setMovingBook] = useState<LibraryBookSummary | null>(null);
  // null = all the books, '' = the ones on no shelf
  const [chosenShelf, setChosenShelf] = usePersistedState<string | null>(
    'aozora-voice:home-shelf',
    null,
    (value): value is string | null => value === null || typeof value === 'string',
  );
  const tabs = useMemo(() => shelfTabs(libraryBooks, libraryShelves), [libraryBooks, libraryShelves]);
  const shelf = tabs.some((tab) => tab.shelf === chosenShelf) ? chosenShelf : null;
  const shownBooks =
    shelf === null ? libraryBooks : libraryBooks.filter((book) => (book.shelf ?? '') === shelf);
  // Folders made or moved in the Finder appear when coming back to the window.
  const refreshRef = useRef(onRefreshLibrary);
  refreshRef.current = onRefreshLibrary;
  useEffect(() => {
    if (!libraryFolder) return;
    const onFocus = () => void refreshRef.current();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [libraryFolder]);
  const [urlDialogOpen, setUrlDialogOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [allBookmarks, setAllBookmarks] = useState<Bookmark[]>([]);
  const [bookmarksLoading, setBookmarksLoading] = useState(false);

  useEffect(() => {
    if (!bookmarksOpen) return;
    let alive = true;
    setBookmarksLoading(true);
    window.aozoraApi
      .listBookmarks()
      .then((list) => {
        if (!alive) return;
        setAllBookmarks(list);
        setBookmarksLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setBookmarksLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [bookmarksOpen]);

  const bookmarkGroups = useMemo(() => {
    const knownBooks = new Map(libraryBooks.map((book) => [book.id, book]));
    const groups = new Map<
      string,
      {
        bookId: string;
        title: string;
        author: string;
        missing: boolean;
        bookmarks: Bookmark[];
      }
    >();
    const sorted = [...allBookmarks].sort(
      (a, b) =>
        a.bookTitle.localeCompare(b.bookTitle) ||
        a.bookId.localeCompare(b.bookId) ||
        a.lineIndex - b.lineIndex,
    );
    for (const bookmark of sorted) {
      if (bookmark.deleted) continue;
      const known = knownBooks.get(bookmark.bookId);
      const existing = groups.get(bookmark.bookId);
      if (existing) {
        existing.bookmarks.push(bookmark);
      } else {
        groups.set(bookmark.bookId, {
          bookId: bookmark.bookId,
          title: known?.title || bookmark.bookTitle || bookmark.bookId,
          author: known?.author || bookmark.bookAuthor || '',
          missing: !known,
          bookmarks: [bookmark],
        });
      }
    }
    return Array.from(groups.values());
  }, [allBookmarks, libraryBooks]);

  useEffect(() => {
    void window.aozoraApi
      .getAozoraCatalogStatus()
      .then((status) => setCatalogStatus(status))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!findBookRequest) return;
    if (findBookRequest.target === 'aozora') {
      setLanguage('ja');
    }
    inputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    inputRef.current?.focus();
    onFindBookRequestHandled?.();
    // Only react to a new focus request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findBookRequest?.nonce]);

  useEffect(() => {
    if (!menuBookId) return;
    const close = () => setMenuBookId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuBookId]);

  useEffect(() => {
    if (!urlDialogOpen) return;
    setUrlError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUrlDialogOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [urlDialogOpen]);

  const runSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      searchSeqRef.current.invalidate();
      setSearching(false);
      setLoadingMore(false);
      setSearchError(t('home.searchEmpty'));
      setResults([]);
      setHasSearched(false);
      return;
    }
    const seq = searchSeqRef.current.startNew();
    setSearching(true);
    setLoadingMore(false);
    setSearchError(null);
    setHasSearched(true);
    setResults([]);
    setGutenbergNext(null);
    setGutenbergPage(1);
    setGutenbergQuery(trimmed);
    setGutenbergLanguage(language);
    const includeAozora = language === 'ja' || /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(trimmed);
    const gutenbergPromise = window.aozoraApi.searchGutenberg({
      query: trimmed,
      languages: language ? [language] : undefined,
      page: 1,
    });
    const aozoraPromise = includeAozora
      ? window.aozoraApi.searchAozoraCatalog({
          keyword: trimmed,
          onlyModernKana: true,
          onlyPublicDomain: true,
          limit: 30,
        })
      : Promise.resolve(null);
    const [gutenbergResult, aozoraResult] = await Promise.allSettled([
      gutenbergPromise,
      aozoraPromise,
    ]);
    if (!searchSeqRef.current.isCurrent(seq)) return;
    const nextResults: HomeSearchResult[] = [];
    const errors: string[] = [];
    if (gutenbergResult.status === 'fulfilled') {
      const res = gutenbergResult.value;
      setGutenbergNext(res.next);
      setGutenbergSource(res.source);
      nextResults.push(
        ...res.books.map((book: GutenbergBook) => ({
          key: `g-${book.id}`,
          title: book.title,
          author: book.authors.join(', '),
          languages: book.languages,
          url: book.epubUrl,
        })),
      );
    } else {
      errors.push(
        gutenbergResult.reason instanceof Error
          ? gutenbergResult.reason.message
          : String(gutenbergResult.reason),
      );
    }
    if (aozoraResult.status === 'fulfilled' && aozoraResult.value) {
      const res = aozoraResult.value;
      nextResults.push(
        ...res.items.map((item) => ({
          key: `a-${item.workId}`,
          title: item.title,
          author: item.author,
          languages: ['ja'],
          url: pickBestAozoraUrl(item),
        })),
      );
    } else if (aozoraResult.status === 'rejected') {
      errors.push(
        aozoraResult.reason instanceof Error
          ? aozoraResult.reason.message
          : String(aozoraResult.reason),
      );
    }
    setResults(nextResults);
    setSearchError(errors.length > 0 ? errors.join(' / ') : null);
    setSearching(false);
  };

  const handleMore = async () => {
    if (!gutenbergNext || loadingMore) return;
    const seq = searchSeqRef.current.current();
    setLoadingMore(true);
    setSearchError(null);
    try {
      const res = await window.aozoraApi.searchGutenberg({
        query: gutenbergQuery,
        languages: gutenbergLanguage ? [gutenbergLanguage] : undefined,
        page: gutenbergPage + 1,
        next: gutenbergNext,
      });
      if (!searchSeqRef.current.isCurrent(seq)) return;
      setResults((prev) => [
        ...prev,
        ...res.books.map((book: GutenbergBook) => ({
          key: `g-${book.id}`,
          title: book.title,
          author: book.authors.join(', '),
          languages: book.languages,
          url: book.epubUrl,
        })),
      ]);
      setGutenbergNext(res.next);
      setGutenbergSource(res.source);
      setGutenbergPage((page) => page + 1);
    } catch (err) {
      if (!searchSeqRef.current.isCurrent(seq)) return;
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      if (searchSeqRef.current.isCurrent(seq)) {
        setLoadingMore(false);
      }
    }
  };

  const handleSyncCatalog = async () => {
    setSyncingCatalog(true);
    setSearchError(null);
    try {
      const status = await window.aozoraApi.syncAozoraCatalog(true);
      setCatalogStatus(status);
      if (query.trim()) await runSearch();
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingCatalog(false);
    }
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = urlInput.trim();
    if (!input || loadingDoc) return;
    setUrlError(null);
    try {
      await onLoadWebInput(input);
      setUrlDialogOpen(false);
      setUrlInput('');
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <main
      className={`relative flex min-h-0 flex-1 flex-col overflow-y-auto bg-slate-950 text-slate-100 ${
        dragOver ? 'ring-2 ring-inset ring-indigo-400' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        const filePath = window.aozoraApi.getPathForFile?.(file);
        if (filePath) onOpenDroppedFile(filePath);
        else onAddBook();
      }}
    >
      <div className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col px-6 pb-10 sm:px-10">
        <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-3 py-4">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Entrelignes
            </div>
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-slate-50">
              {t('home.libraryTitle')}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={loadingDoc}
              onClick={onAddBook}
              title={t('home.addBookTip')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-50"
            >
              <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
              {t('home.addBook')}
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              title={t('settings.title')}
              aria-label={t('settings.title')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenHelp}
              title={t('help.title')}
              aria-label={t('help.title')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-slate-500 hover:bg-slate-800 hover:text-slate-100"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </header>

        <section className="mt-6 space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as HomeLanguage)}
              aria-label={t('settings.language')}
              className="shrink-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              {HOME_LANGUAGES.map((code) => (
                <option key={code || 'all'} value={code}>
                  {code === '' ? t('home.allLanguages') : code === 'ja' ? t('home.languageJa') : LANGUAGE_LABELS[code]}
                </option>
              ))}
            </select>
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('home.searchPlaceholder')}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-10 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {t('home.search')}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <button
              type="button"
              onClick={onOpenAozoraBrowser}
              className="inline-flex items-center gap-1.5 text-indigo-300 transition hover:text-indigo-200"
            >
              <Database className="h-3.5 w-3.5" />
              {t('home.browseAozora')}
              <ExternalLink className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setUrlDialogOpen(true)}
              className="inline-flex items-center gap-1.5 text-slate-300 transition hover:text-slate-100"
            >
              <Globe className="h-3.5 w-3.5" />
              {t('home.loadFromUrl')}
            </button>
            {showSamples && (
              <button
                type="button"
                disabled={loadingDoc}
                onClick={onLoadDemo}
                className="inline-flex items-center gap-1.5 text-slate-400 transition hover:text-slate-200 disabled:opacity-50"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {t('source.offlineDemo')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setBookmarksOpen(true)}
              className="inline-flex items-center gap-1.5 text-slate-300 transition hover:text-slate-100"
            >
              <BookmarkIcon className="h-3.5 w-3.5" />
              {t('home.bookmarks')}
            </button>
            {!catalogStatus.loaded && (
              <button
                type="button"
                disabled={syncingCatalog}
                onClick={() => void handleSyncCatalog()}
                className="inline-flex items-center gap-1.5 text-slate-400 transition hover:text-slate-200 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
                {t('home.syncCatalog')}
              </button>
            )}
          </div>

          {searchError && <p className="text-xs text-rose-300">{searchError}</p>}
          {gutenbergSource === 'catalog' && hasSearched && (
            <p className="text-[11px] text-slate-500">{t('home.offlineCatalogNote')}</p>
          )}

          {hasSearched && (
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
              {results.length === 0 && !searching ? (
                <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-sm text-slate-500">
                  {t('home.noResults')}
                </div>
              ) : (
                <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
                  {results.map((result) => (
                    <div
                      key={result.key}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3"
                    >
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-sm font-semibold leading-snug text-slate-100">
                          {result.title}
                        </div>
                        <div className="truncate text-xs text-slate-400">
                          {result.author ? displayedAuthor(result.author, t) : '—'}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {result.languages.map((lang) => (
                            <span
                              key={lang}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-400"
                            >
                              {lang}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={loadingDoc || !result.url}
                        onClick={() => {
                          if (result.url) onLoadUrl(result.url);
                        }}
                        className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {t('home.openAction')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {gutenbergNext && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void handleMore()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('home.more')}
                </button>
              )}
            </div>
          )}
        </section>

        {libraryBooks.length > 0 && (
          <section className="mt-10 space-y-3">
            <h2 className="text-sm font-semibold text-slate-200">{t('home.continueReading')}</h2>
            {tabs.length > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('shelves.label')}>
                {tabs.map((tab) => (
                  <button
                    key={tab.shelf ?? '*'}
                    type="button"
                    aria-pressed={tab.shelf === shelf}
                    onClick={() => setChosenShelf(tab.shelf)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      tab.shelf === shelf
                        ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {tab.shelf === null
                      ? t('shelves.all')
                      : tab.shelf === ''
                        ? t('shelves.none')
                        : tab.shelf.split('/').join(' › ')}
                    <span className="ml-1.5 tabular-nums text-slate-500">{tab.count}</span>
                  </button>
                ))}
              </div>
            )}
            {shownBooks.length === 0 && (
              <p className="py-6 text-center text-sm text-slate-500">{t('shelves.empty')}</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {shownBooks.map((book, index) => {
                const progress =
                  book.lineCount > 0
                    ? Math.max(0, Math.min(1, (book.lastLineIndex ?? 0) / book.lineCount))
                    : 0;
                const translated = book.translatedLangs.filter(Boolean);
                const color = BOOK_COLORS[index % BOOK_COLORS.length];
                return (
                  <div
                    key={book.id}
                    className="relative rounded-xl border border-slate-800 bg-slate-900/60 transition hover:border-indigo-500/40"
                  >
                    <button
                      type="button"
                      disabled={loadingDoc}
                      onClick={() => onOpenLibraryBook(book.id)}
                      className="flex w-full items-start gap-3 rounded-xl p-4 pr-12 text-left disabled:opacity-50"
                    >
                      <div
                        className={`flex h-16 w-12 shrink-0 items-center justify-center rounded-lg font-serif text-lg font-semibold ring-1 ${color}`}
                      >
                        {(book.title.trim().charAt(0) || 'B').toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 font-serif text-base font-semibold leading-snug text-slate-50">
                          {book.title}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-400">
                          {displayedAuthor(book.author, t)}
                        </div>
                        {shelf === null && book.shelf && (
                          <div className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-400">
                            <FolderOpen className="h-3 w-3 shrink-0" />
                            {book.shelf.split('/').join(' › ')}
                          </div>
                        )}
                        {translated.length > 0 && (
                          <div className="mt-1 text-[11px] font-medium text-indigo-300/90">
                            {(book.language || 'ja').toUpperCase()} →{' '}
                            {translated
                              .slice(0, 3)
                              .map((lang) => lang.toUpperCase())
                              .join(', ')}
                            {translated.length > 3 ? ` +${translated.length - 3}` : ''}
                          </div>
                        )}
                        <div className="mt-2 flex items-center gap-2">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-indigo-400"
                              style={{ width: `${Math.round(progress * 100)}%` }}
                            />
                          </div>
                          <span className="shrink-0 text-[10px] tabular-nums text-slate-500">
                            {t('home.progress', {
                              current: book.lastLineIndex === undefined ? 0 : book.lastLineIndex + 1,
                              total: book.lineCount,
                            })}
                          </span>
                        </div>
                      </div>
                    </button>
                    <div className="absolute right-2 top-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuBookId((prev) => (prev === book.id ? null : book.id));
                        }}
                        title={t('home.bookMenu')}
                        aria-label={t('home.bookMenu')}
                        className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                      >
                        <span className="text-base leading-none">…</span>
                      </button>
                      {menuBookId === book.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-8 z-10 min-w-[120px] rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl"
                        >
                          {libraryFolder && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuBookId(null);
                                setMovingBook(book);
                              }}
                              className="flex w-full items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-xs text-slate-200 transition hover:bg-slate-800"
                            >
                              <FolderInput className="h-3.5 w-3.5" />
                              {t('shelves.move')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setMenuBookId(null);
                              onDeleteLibraryBook(book.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-rose-300 transition hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {t('home.removeFromLibrary')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="mt-10">
          <StarterBooksRow onLoadUrl={onLoadUrl} loadingDoc={loadingDoc} />
        </section>

        <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-5 text-[11px] text-slate-500">
          <span className="flex min-w-0 items-center gap-1.5">
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="break-all">
              {t('home.libraryFolder', {
                path: libraryFolder ? friendlyFolder(libraryFolder) : t('libraryStorage.internal'),
              })}
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenLibrarySettings}
            className="shrink-0 font-medium text-indigo-300 transition hover:text-indigo-200"
          >
            {t('home.change')}
          </button>
        </footer>
      </div>

      {bookmarksOpen && (
        <div
          data-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <BookmarkIcon className="h-4 w-4 text-indigo-400" />
                {t('bookmarks.title')}
              </div>
              <button
                type="button"
                onClick={() => setBookmarksOpen(false)}
                aria-label={t('bookmarks.close')}
                title={t('bookmarks.close')}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {bookmarksLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : bookmarkGroups.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  {t('bookmarks.empty')}
                </p>
              ) : (
                <div className="space-y-5">
                  {bookmarkGroups.map((group) => (
                    <section
                      key={group.bookId}
                      className={group.missing ? 'opacity-50' : ''}
                    >
                      <h3 className="font-serif text-sm font-semibold text-slate-100">
                        {group.title}
                      </h3>
                      {group.missing ? (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {t('bookmarks.missingBook')}
                        </p>
                      ) : (
                        group.author && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {displayedAuthor(group.author, t)}
                          </p>
                        )
                      )}
                      <div className="mt-2 space-y-1">
                        {group.bookmarks.map((bookmark) => (
                          <button
                            key={bookmark.id}
                            type="button"
                            disabled={group.missing || loadingDoc}
                            onClick={() => {
                              setBookmarksOpen(false);
                              onOpenLibraryBook(bookmark.bookId, bookmark.lineIndex);
                            }}
                            className="flex w-full items-start gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-slate-600 hover:bg-slate-950 disabled:cursor-not-allowed"
                          >
                            <BookmarkIcon
                              className="mt-0.5 h-3.5 w-3.5 shrink-0"
                              style={{ color: BOOKMARK_COLOR_HEX[bookmark.color] }}
                              fill={BOOKMARK_COLOR_HEX[bookmark.color]}
                            />
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                              {(bookmark.lineIndex + 1).toLocaleString()}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs text-slate-200">
                                {bookmark.excerpt || '—'}
                              </span>
                              {bookmark.note && (
                                <span className="mt-0.5 block truncate text-[11px] text-slate-400">
                                  {bookmark.note}
                                </span>
                              )}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {movingBook && (
        <MoveToShelfModal
          book={movingBook}
          shelves={libraryShelves}
          onMove={onMoveToShelf}
          onClose={() => setMovingBook(null)}
        />
      )}

      {urlDialogOpen && (
        <div
          data-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Globe className="h-4 w-4 text-indigo-400" />
                {t('home.urlTitle')}
              </div>
              <button
                type="button"
                onClick={() => setUrlDialogOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleUrlSubmit(e)} className="space-y-4 p-5">
              <div className="space-y-2">
                <textarea
                  autoFocus
                  rows={4}
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (urlError) setUrlError(null);
                  }}
                  placeholder={t('home.urlPlaceholder')}
                  className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <p className="text-[11px] leading-relaxed text-slate-500">
                  {t('home.webCopyright')}
                </p>
                {urlError && (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {urlError}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUrlDialogOpen(false)}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                >
                  {t('share.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!urlInput.trim() || loadingDoc}
                  className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  {t('home.urlLoad')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
};

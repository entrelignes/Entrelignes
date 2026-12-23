import React, { useEffect, useRef, useState } from 'react';
import { Database, Loader2, RefreshCw, Search } from 'lucide-react';
import type { AozoraCatalogItem, AozoraCatalogStatus } from '@shared/types';
import { useI18n } from '../i18n';
import { usePersistedState } from '../persistedState';
import { displayedAuthor } from '../authorDisplay';
import type { FindBookFocusRequest } from '../searchFocus';

interface AozoraCatalogSearchProps {
  onSelectUrl: (url: string) => void;
  loadingDoc: boolean;
  focusRequest?: FindBookFocusRequest | null;
  onFocusRequestHandled?: () => void;
}

export const AozoraCatalogSearch: React.FC<AozoraCatalogSearchProps> = ({
  onSelectUrl,
  loadingDoc,
  focusRequest,
  onFocusRequestHandled,
}) => {
  const { locale, t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const showRomaji = locale !== 'ja';
  const [status, setStatus] = useState<AozoraCatalogStatus>({
    loaded: false,
    totalWorks: 0,
  });
  const [keyword, setKeyword] = usePersistedState('aozora-voice:catalog-keyword', '');
  const [onlyModernKana, setOnlyModernKana] = usePersistedState(
    'aozora-voice:catalog-only-modern-kana',
    true,
  );
  const [onlyPublicDomain, setOnlyPublicDomain] = usePersistedState(
    'aozora-voice:catalog-only-public-domain',
    true,
  );
  const [syncing, setSyncing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<AozoraCatalogItem[]>([]);
  const [totalMatched, setTotalMatched] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const s = await window.aozoraApi.getAozoraCatalogStatus();
        setStatus(s);
      } catch {
        // 無視
      }
    })();
  }, []);

  useEffect(() => {
    if (!focusRequest || focusRequest.target !== 'aozora') return;
    inputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    inputRef.current?.focus();
    onFocusRequestHandled?.();
    // Only react to a new focus request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.nonce]);

  const handleSync = async (forceRefresh = false) => {
    setSyncing(true);
    setError(null);
    try {
      const next = await window.aozoraApi.syncAozoraCatalog(forceRefresh);
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'カタログの取得に失敗しました。');
    } finally {
      setSyncing(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSearching(true);
    setError(null);
    try {
      const res = await window.aozoraApi.searchAozoraCatalog({
        keyword,
        onlyModernKana,
        onlyPublicDomain,
        limit: 30,
      });
      setResults(res.items);
      setTotalMatched(res.totalMatched);
      if (!status.loaded && res.catalogTotal > 0) {
        const s = await window.aozoraApi.getAozoraCatalogStatus();
        setStatus(s);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '検索に失敗しました。');
    } finally {
      setSearching(false);
    }
  };

  const pickBestUrl = (item: AozoraCatalogItem): string => {
    return item.xhtmlUrl || item.textZipUrl || item.cardUrl;
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
          <Database className="h-3.5 w-3.5 text-indigo-400" />
          <span>{t('catalog.title')}</span>
        </div>
        <button
          type="button"
          onClick={() => void handleSync(true)}
          disabled={syncing}
          className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 transition hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-2.5 w-2.5 ${syncing ? 'animate-spin' : ''}`} />
          {status.loaded
            ? t('catalog.worksCount', { count: status.totalWorks.toLocaleString() })
            : t('catalog.fetchCatalog')}
        </button>
      </div>

      <form onSubmit={(e) => void handleSearch(e)} className="space-y-2">
        <div className="flex gap-1.5">
          <input
            ref={inputRef}
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('catalog.placeholder')}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching || syncing}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {searching || syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
          <label className="inline-flex cursor-pointer items-center gap-1">
            <input
              type="checkbox"
              checked={onlyModernKana}
              onChange={(e) => setOnlyModernKana(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
            />
            {t('catalog.modernKanaOnly')}
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1">
            <input
              type="checkbox"
              checked={onlyPublicDomain}
              onChange={(e) => setOnlyPublicDomain(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 accent-indigo-500"
            />
            {t('catalog.publicDomainOnly')}
          </label>
        </div>
      </form>

      {error && <p className="text-[11px] text-rose-300">{error}</p>}

      {totalMatched !== null && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>
              {t('catalog.hits', { count: totalMatched.toLocaleString() })}
              {totalMatched > results.length
                ? t('catalog.topShown', { limit: results.length })
                : ''}
            </span>
          </div>

          {results.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-[11px] text-slate-500">
              {t('catalog.noResults')}
            </div>
          ) : (
            <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
              {results.map((item) => (
                <button
                  key={item.workId}
                  type="button"
                  disabled={loadingDoc}
                  onClick={() => onSelectUrl(pickBestUrl(item))}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950/75 p-2 text-left transition hover:border-indigo-500/60 hover:bg-slate-800/80 disabled:opacity-50"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold leading-snug text-slate-100">
                        {item.title}
                      </div>
                      {showRomaji && item.titleRomaji && (
                        <div className="truncate text-[10px] text-indigo-300/85">
                          {item.titleRomaji}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                      {item.orthography}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate">
                      {displayedAuthor(item.author, t)}
                      {showRomaji && item.authorRomaji ? ` (${item.authorRomaji})` : ''}
                    </span>
                    <span className="shrink-0 text-[10px] text-indigo-400">
                      {t('catalog.loadAction')}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!status.loaded && totalMatched === null && (
        <p className="text-[11px] leading-relaxed text-slate-400">{t('catalog.firstSyncHint')}</p>
      )}
    </div>
  );
};

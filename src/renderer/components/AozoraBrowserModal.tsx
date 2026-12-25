import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  CircleCheck,
  Download,
  Gauge,
  HardDrive,
  Library,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  AozoraAuthorSummary,
  AozoraCatalogItem,
  AozoraCatalogStatus,
  BulkCacheInfo,
  BulkDownloadProgress,
  BulkDownloadSummary,
  MorphemeToken,
  WorkLevelInfo,
} from '@shared/types';
import { lookupOwnRecord } from '@shared/exportModes';
import { computeVocabLevel } from '@shared/vocabLevel';
import { useI18n } from '../i18n';
import { oneOf, usePersistedState } from '../persistedState';
import { displayedAuthor } from '../authorDisplay';

interface AozoraBrowserModalProps {
  open: boolean;
  onClose: () => void;
  onSelectUrl: (url: string) => void;
  /** 作品の読み込み中は選択を受け付けない（読み込みの競合防止） */
  loadingDoc?: boolean;
}

const KANA_GROUPS: Array<{ rowLabel: string; chars: string[] }> = [
  { rowLabel: 'あ行', chars: ['あ', 'い', 'う', 'え', 'お'] },
  { rowLabel: 'か行', chars: ['か', 'き', 'く', 'け', 'こ'] },
  { rowLabel: 'さ行', chars: ['さ', 'し', 'す', 'せ', 'そ'] },
  { rowLabel: 'た行', chars: ['た', 'ち', 'つ', 'て', 'と'] },
  { rowLabel: 'な行', chars: ['な', 'に', 'ぬ', 'ね', 'の'] },
  { rowLabel: 'は行', chars: ['は', 'ひ', 'ふ', 'へ', 'ほ'] },
  { rowLabel: 'ま行', chars: ['ま', 'み', 'む', 'め', 'も'] },
  { rowLabel: 'や行', chars: ['や', 'ゆ', 'よ'] },
  { rowLabel: 'ら行', chars: ['ら', 'り', 'る', 'れ', 'ろ'] },
  { rowLabel: 'わ行', chars: ['わ', 'を', 'ん', 'その他'] },
];

const KANA_ROMAJI: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', を: 'wo', ん: 'n', その他: 'Other',
};

const PAGE_SIZE = 80;
// レベル判定バッチ: 先頭から判定に使う行数と、形態素解析を投げる行数の単位
const LEVEL_SAMPLE_LINES = 100;
const LEVEL_ANALYZE_CHUNK = 50;

export const AozoraBrowserModal: React.FC<AozoraBrowserModalProps> = ({
  open,
  onClose,
  onSelectUrl,
  loadingDoc = false,
}) => {
  const { locale, t } = useI18n();
  const showRomaji = locale !== 'ja';
  const [mode, setMode] = usePersistedState<'authors' | 'works'>('aozora-voice:browser-mode', 'authors', oneOf('authors', 'works'));
  const [selectedInitial, setSelectedInitial] = usePersistedState('aozora-voice:browser-initial', 'た'); // 太宰治など定番が見やすい初期値
  const [keyword, setKeyword] = usePersistedState('aozora-voice:browser-keyword', '');
  // 実際に検索に使う語（入力のたびではなく「検索」ボタン／Enter で確定したときだけ変わる）
  const [submittedKeyword, setSubmittedKeyword] = useState('');
  // 古い検索結果が後から届いて新しい結果を上書きしないための通し番号
  const listRequestSeqRef = useRef(0);
  const authorWorksRequestSeqRef = useRef(0);
  const [onlyModernKana, setOnlyModernKana] = usePersistedState('aozora-voice:browser-only-modern-kana', true);
  const [onlyPublicDomain, setOnlyPublicDomain] = usePersistedState('aozora-voice:browser-only-public-domain', true);

  const [catalogStatus, setCatalogStatus] = useState<AozoraCatalogStatus>({
    loaded: false,
    totalWorks: 0,
  });
  const [syncing, setSyncing] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingWorks, setLoadingWorks] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 一括ダウンロード＆実体キャッシュ管理用
  const [bulkInfo, setBulkInfo] = useState<BulkCacheInfo | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<BulkDownloadProgress | null>(null);
  const [bulkSummary, setBulkSummary] = useState<BulkDownloadSummary | null>(null);
  const [showBulkNotice, setShowBulkNotice] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  // 語彙レベル判定（全冊バッチ・絞り込み・チップ表示）用
  const [workLevels, setWorkLevels] = useState<Record<string, WorkLevelInfo>>({});
  const [levelFilter, setLevelFilter] = usePersistedState<number | null>(
    'aozora-voice:browser-level-filter',
    null,
    (v): v is number | null =>
      v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5),
  );
  const [levelRunning, setLevelRunning] = useState(false);
  const [levelProgress, setLevelProgress] = useState<{
    done: number;
    total: number;
    failed: number;
    currentTitle?: string;
  } | null>(null);
  const [levelSummary, setLevelSummary] = useState<{
    judged: number;
    failed: number;
    cancelled: boolean;
  } | null>(null);
  const levelCancelRef = useRef(false);

  const cachedIds = useMemo(() => new Set(bulkInfo?.cachedWorkIds ?? []), [bulkInfo]);

  const judgedCount = useMemo(() => Object.keys(workLevels).length, [workLevels]);
  // キャッシュ済みだがまだレベル未判定の作品数（判定ボタンの活性判定に使う）
  const unjudgedCachedCount = useMemo(() => {
    if (!bulkInfo) return 0;
    let n = 0;
    for (const id of bulkInfo.cachedWorkIds) {
      if (!workLevels[id]) n += 1;
    }
    return n;
  }, [bulkInfo, workLevels]);

  const refreshWorkLevels = useCallback(async () => {
    try {
      const levels = await window.aozoraApi.getWorkLevels();
      setWorkLevels(levels);
    } catch {
      // レベル情報が取れなくてもカタログ機能自体は止めない
    }
  }, []);

  const refreshBulkInfo = useCallback(async () => {
    try {
      const info = await window.aozoraApi.getBulkCacheInfo();
      setBulkInfo(info);
      // 開き直した時点の実際の状態に合わせる（閉じている間に終わっていたら「実行中」を解く）
      setBulkRunning(info.downloading);
    } catch {
      // キャッシュ情報が取れなくてもカタログ機能自体は止めない
    }
  }, []);

  // 作家別モード用
  const [authors, setAuthors] = useState<AozoraAuthorSummary[]>([]);
  const [selectedAuthor, setSelectedAuthor] = usePersistedState<string | null>(
    'aozora-voice:browser-author',
    null,
    (v): v is string | null => v === null || typeof v === 'string',
  );
  const [authorWorks, setAuthorWorks] = useState<AozoraCatalogItem[]>([]);

  // 作品別モード用
  const [works, setWorks] = useState<AozoraCatalogItem[]>([]);
  const [worksTotal, setWorksTotal] = useState(0);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await window.aozoraApi.getAozoraCatalogStatus();
      setCatalogStatus(s);
    } catch {
      // 無視
    }
  }, []);

  const fetchAuthors = useCallback(async () => {
    const seq = ++listRequestSeqRef.current;
    setLoadingList(true);
    setError(null);
    try {
      const list = await window.aozoraApi.browseAozoraAuthors({
        initial: submittedKeyword ? 'すべて' : selectedInitial,
        keyword: submittedKeyword || undefined,
        onlyModernKana,
        onlyPublicDomain,
      });
      if (seq !== listRequestSeqRef.current) return;
      setAuthors(list);
      await refreshStatus();
      // 選択中の作家が新しい一覧に無ければ先頭を自動選択
      if (list.length > 0) {
        setSelectedAuthor((prev) =>
          prev && list.some((a) => a.author === prev) ? prev : list[0].author,
        );
      } else {
        setSelectedAuthor(null);
        setAuthorWorks([]);
      }
    } catch (err) {
      if (seq !== listRequestSeqRef.current) return;
      setError(err instanceof Error ? err.message : '作家一覧の取得に失敗しました。');
    } finally {
      if (seq === listRequestSeqRef.current) setLoadingList(false);
    }
  }, [submittedKeyword, onlyModernKana, onlyPublicDomain, refreshStatus, selectedInitial]);

  const fetchAuthorWorks = useCallback(
    async (authorName: string) => {
      const seq = ++authorWorksRequestSeqRef.current;
      setLoadingWorks(true);
      setError(null);
      try {
        const list = await window.aozoraApi.getAozoraWorksByAuthor({
          author: authorName,
          onlyModernKana,
          onlyPublicDomain,
          level: levelFilter ?? undefined,
        });
        if (seq !== authorWorksRequestSeqRef.current) return;
        setAuthorWorks(list);
      } catch (err) {
        if (seq !== authorWorksRequestSeqRef.current) return;
        setError(err instanceof Error ? err.message : '作品一覧の取得に失敗しました。');
      } finally {
        if (seq === authorWorksRequestSeqRef.current) setLoadingWorks(false);
      }
    },
    [onlyModernKana, onlyPublicDomain, levelFilter],
  );

  const fetchWorks = useCallback(
    async (offset = 0, append = false) => {
      const seq = ++listRequestSeqRef.current;
      setLoadingList(true);
      setError(null);
      try {
        const res = await window.aozoraApi.browseAozoraWorks({
          initial: submittedKeyword ? 'すべて' : selectedInitial,
          keyword: submittedKeyword || undefined,
          onlyModernKana,
          onlyPublicDomain,
          level: levelFilter ?? undefined,
          offset,
          limit: PAGE_SIZE,
        });
        if (seq !== listRequestSeqRef.current) return;
        setWorks((prev) => (append ? [...prev, ...res.items] : res.items));
        setWorksTotal(res.total);
        await refreshStatus();
      } catch (err) {
        if (seq !== listRequestSeqRef.current) return;
        setError(err instanceof Error ? err.message : '作品一覧の取得に失敗しました。');
      } finally {
        if (seq === listRequestSeqRef.current) setLoadingList(false);
      }
    },
    [submittedKeyword, onlyModernKana, onlyPublicDomain, refreshStatus, selectedInitial, levelFilter],
  );

  useEffect(() => {
    if (!open) return;
    if (mode === 'authors') {
      void fetchAuthors();
    } else {
      void fetchWorks(0, false);
    }
  }, [open, mode, fetchAuthors, fetchWorks]);

  useEffect(() => {
    if (!open || mode !== 'authors' || !selectedAuthor) return;
    void fetchAuthorWorks(selectedAuthor);
  }, [open, mode, selectedAuthor, fetchAuthorWorks]);

  useEffect(() => {
    if (!open) return;
    void refreshBulkInfo();
    void refreshWorkLevels();
    const off = window.aozoraApi.onBulkDownloadProgress((p) => {
      if (p.status === 'downloading') {
        setBulkRunning(true);
        setBulkProgress(p);
      } else {
        setBulkRunning(false);
        setBulkProgress(null);
        if (p.status === 'done' || p.status === 'cancelled') {
          setBulkSummary({
            total: p.total,
            downloaded: p.downloaded,
            fallbackDownloaded: p.fallbackDownloaded,
            skipped: p.skipped,
            failed: p.failed,
            cancelled: p.status === 'cancelled',
          });
        }
        void refreshBulkInfo();
      }
    });
    return off;
  }, [open, refreshBulkInfo, refreshWorkLevels]);

  if (!open) return null;

  const handleSyncCatalog = async () => {
    setSyncing(true);
    setError(null);
    try {
      const s = await window.aozoraApi.syncAozoraCatalog(true);
      setCatalogStatus(s);
      if (mode === 'authors') {
        await fetchAuthors();
      } else {
        await fetchWorks(0, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'カタログの更新に失敗しました。');
    } finally {
      setSyncing(false);
    }
  };

  const formatCacheSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
  };

  // 注意モーダルで確認が取れてから初めて一括ダウンロードを開始する
  const handleConfirmBulkDownload = () => {
    setShowBulkNotice(false);
    setBulkSummary(null);
    setError(null);
    setBulkRunning(true);
    window.aozoraApi
      .startBulkDownload()
      .then((summary) => {
        // 画面を閉じていて終了の通知を受け取れなかった場合も、結果をここで反映する
        setBulkRunning(false);
        setBulkProgress(null);
        setBulkSummary(summary);
        void refreshBulkInfo();
      })
      .catch((err) => {
        setBulkRunning(false);
        setError(err instanceof Error ? err.message : '一括ダウンロードに失敗しました。');
      });
  };

  const handleCancelBulkDownload = () => {
    void window.aozoraApi.cancelBulkDownload().catch(() => undefined);
  };

  const handleClearBulkCache = async () => {
    setShowClearConfirm(false);
    // 削除の最中はレベル判定・一括ダウンロードを開始させない（消えゆくキャッシュを
    // 判定対象にしたり、削除中のフォルダへ書き込みに行ったりしないため）
    setClearingCache(true);
    try {
      await window.aozoraApi.clearBulkCache();
      setBulkSummary(null);
      await refreshBulkInfo();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'キャッシュの削除に失敗しました。');
    } finally {
      setClearingCache(false);
    }
  };

  // 全冊レベル判定: キャッシュ済み＆未判定の作品を逐次判定する。
  // 作品は通常の読み込み経路（キャッシュ優先）で開き、先頭100行だけ形態素解析して
  // 語彙レベルを推定する。結果は約20冊ごとにまとめて保存し、中止しても続きから再開できる。
  const handleStartLevelJudge = async () => {
    if (levelRunning || bulkRunning || clearingCache || bulkInfo?.downloading) return;
    if (!bulkInfo) return;
    const targetIds = bulkInfo.cachedWorkIds.filter((id) => !workLevels[id]);
    if (targetIds.length === 0) return;

    setLevelSummary(null);
    setError(null);
    levelCancelRef.current = false;
    setLevelRunning(true);
    let done = 0;
    let failed = 0;
    let judged = 0;
    const pending: Record<string, WorkLevelInfo> = {};
    const flushLevels = async () => {
      const keys = Object.keys(pending);
      if (keys.length === 0) return;
      const batch: Record<string, WorkLevelInfo> = {};
      for (const k of keys) {
        batch[k] = pending[k];
        delete pending[k];
      }
      try {
        await window.aozoraApi.saveWorkLevels(batch);
        setWorkLevels((prev) => {
          const next = { ...prev };
          for (const [k, v] of Object.entries(batch)) {
            // 全文解析の確定値（full）をサンプル推定（sample）で格下げしない（保存側と同じ規則）
            if (next[k]?.source === 'full' && v.source === 'sample') continue;
            next[k] = v;
          }
          return next;
        });
      } catch {
        // 保存に失敗した分は手元に戻し、次の flush で再試行する
        Object.assign(pending, batch);
      }
    };

    try {
      const items = await window.aozoraApi.getCatalogItemsByIds(targetIds);
      setLevelProgress({ done: 0, total: items.length, failed: 0 });
      for (const item of items) {
        if (levelCancelRef.current) break;
        const url = item.xhtmlUrl || item.textZipUrl;
        if (url) {
          try {
            const doc = await window.aozoraApi.loadFromUrl(url);
            const sampled = doc.lines
              .filter((l) => l.displayText.trim().length > 0)
              .slice(0, LEVEL_SAMPLE_LINES);
            const tokenLists: MorphemeToken[][] = [];
            for (let i = 0; i < sampled.length; i += LEVEL_ANALYZE_CHUNK) {
              if (levelCancelRef.current) break;
              const chunk = sampled.slice(i, i + LEVEL_ANALYZE_CHUNK);
              const analyzed = await window.aozoraApi.analyzeMorphemesBatch(
                chunk.map((l) => l.displayText),
              );
              for (const line of chunk) {
                const tokens = lookupOwnRecord(analyzed, line.displayText);
                if (tokens) tokenLists.push(tokens);
              }
            }
            if (!levelCancelRef.current) {
              const result = computeVocabLevel(tokenLists);
              if (result) {
                pending[item.workId] = {
                  headline: result.headline,
                  shares: result.shares,
                  taggedShare: result.taggedShare,
                  tokenCount: result.tokenCount,
                  sampledLines: result.countedLines,
                  computedAt: new Date().toISOString(),
                  source: 'sample',
                };
                judged += 1;
                if (Object.keys(pending).length >= 20) await flushLevels();
              }
            }
          } catch {
            failed += 1;
          }
        }
        done += 1;
        setLevelProgress({ done, total: items.length, failed, currentTitle: item.title });
        // 描画とキャンセル操作に機会を渡す
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'レベル判定の対象取得に失敗しました。');
    } finally {
      await flushLevels();
      setLevelRunning(false);
      setLevelProgress(null);
      setLevelSummary({ judged, failed, cancelled: levelCancelRef.current });
      // レベル絞り込み中は、判定結果が一覧へ反映されるよう取り直す
      if (levelFilter != null) {
        if (mode === 'authors' && selectedAuthor) {
          void fetchAuthorWorks(selectedAuthor);
        } else if (mode === 'works') {
          void fetchWorks(0, false);
        }
      }
    }
  };

  const handleKeywordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = keyword.trim();
    if (next !== submittedKeyword) {
      // 確定語が変わると上の useEffect が自動で取り直す
      setSubmittedKeyword(next);
      return;
    }
    if (mode === 'authors') {
      void fetchAuthors();
    } else {
      void fetchWorks(0, false);
    }
  };

  const pickBestUrl = (item: AozoraCatalogItem) => item.xhtmlUrl || item.textZipUrl || item.cardUrl;

  const handlePickWork = (item: AozoraCatalogItem) => {
    if (loadingDoc) return;
    onSelectUrl(pickBestUrl(item));
    onClose();
  };

  return (
    <div data-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
      <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* ヘッダー */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400">
              <Library className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">{t('browser.title')}</h3>
              <p className="text-[11px] text-slate-400">
                {t('browser.subtitle')}
                {catalogStatus.loaded
                  ? ` (${t('catalog.worksCount', { count: catalogStatus.totalWorks.toLocaleString() })})`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* モード切替 */}
            <div className="inline-flex overflow-hidden rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('authors')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                  mode === 'authors'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                {t('browser.tabAuthors')}
              </button>
              <button
                type="button"
                onClick={() => setMode('works')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                  mode === 'works'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                {t('browser.tabWorks')}
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleSyncCatalog()}
              disabled={syncing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {t('browser.refresh')}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 50音インデックスバー＆検索・フィルタ */}
        <div className="space-y-2.5 border-b border-slate-800 bg-slate-950/60 px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <form onSubmit={handleKeywordSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={
                  showRomaji
                    ? mode === 'authors'
                      ? 'Filter author (Kanji / Kana / Romaji, e.g. Dazai, Poe)'
                      : 'Filter title or author (Kanji / Kana / Romaji)'
                    : mode === 'authors'
                      ? '作家名で絞り込み（ひらがな・ローマ字可）'
                      : '作品名・作家名で絞り込み（ローマ字可）'
                }
                className="w-64 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <Search className="h-3.5 w-3.5" />
                {t('browser.search')}
              </button>
              {keyword && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('');
                    setSubmittedKeyword('');
                  }}
                  className="rounded-lg bg-slate-800 px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
                >
                  {t('browser.clear')}
                </button>
              )}
            </form>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={onlyModernKana}
                  onChange={(e) => setOnlyModernKana(e.target.checked)}
                  className="accent-indigo-500"
                />
                {t('catalog.modernKanaOnly')}
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={onlyPublicDomain}
                  onChange={(e) => setOnlyPublicDomain(e.target.checked)}
                  className="accent-indigo-500"
                />
                {t('catalog.publicDomainOnly')}
              </label>
            </div>
          </div>

          {/* 語彙レベル絞り込み（判定済みの作品だけが対象） */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400">{t('level.filterLabel')}</span>
            <button
              type="button"
              onClick={() => setLevelFilter(null)}
              className={`rounded px-2 py-1 text-xs font-medium transition ${
                levelFilter === null
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white'
              }`}
            >
              {t('level.filterAll')}
            </button>
            {[5, 4, 3, 2, 1].map((lv) => (
              <button
                key={lv}
                type="button"
                onClick={() => setLevelFilter(lv)}
                className={`rounded px-2 py-1 text-xs font-medium transition ${
                  levelFilter === lv
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                N{lv}
              </button>
            ))}
          </div>

          {/* 50音ボタン群 */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {KANA_GROUPS.map((group) => (
              <div key={group.rowLabel} className="inline-flex items-center gap-0.5">
                {group.chars.map((ch) => {
                  const active = !submittedKeyword && selectedInitial === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setKeyword('');
                        setSubmittedKeyword('');
                        setSelectedInitial(ch);
                      }}
                      className={`min-w-7 rounded px-1.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white'
                      }`}
                    >
                      {showRomaji && KANA_ROMAJI[ch] ? (
                        ch === 'その他' ? (
                          <span>{KANA_ROMAJI[ch]}</span>
                        ) : (
                          <span className="inline-flex items-baseline gap-0.5">
                            <span>{ch}</span>
                            <span className="text-[9px] font-normal opacity-75">
                              {KANA_ROMAJI[ch]}
                            </span>
                          </span>
                        )
                      ) : (
                        ch
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">{t('browser.kanaNote')}</p>
        </div>

        {/* エラー */}
        {error && (
          <div className="border-b border-rose-500/30 bg-rose-950/50 px-5 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* コンテンツ領域 */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {mode === 'authors' ? (
            <>
              {/* 左ペイン：作家一覧 */}
              <div className="flex w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-950/40">
                <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2 text-xs text-slate-400">
                  <span>
                    {submittedKeyword ? `検索「${submittedKeyword}」` : `「${selectedInitial}」の作家`}
                  </span>
                  <span className="font-mono text-slate-300">{authors.length}人</span>
                </div>
                <div className="flex-1 overflow-y-auto p-2">
                  {loadingList ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-slate-400">
                      <span className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                        読み込み中...
                      </span>
                      {!catalogStatus.loaded && (
                        <p className="text-[11px] text-slate-500">
                          {t('browser.firstLoadDownloading')}
                        </p>
                      )}
                    </div>
                  ) : authors.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      該当する作家がいません
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {authors.map((a) => {
                        const isSelected = a.author === selectedAuthor;
                        return (
                          <button
                            key={a.author}
                            type="button"
                            onClick={() => setSelectedAuthor(a.author)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition ${
                              isSelected
                                ? 'bg-indigo-600/25 text-indigo-100 ring-1 ring-indigo-500/50'
                                : 'text-slate-300 hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold">
                                {displayedAuthor(a.author, t)}
                              </div>
                              {showRomaji && a.authorRomaji ? (
                                <div className="truncate text-[10px] text-indigo-300/90">
                                  {a.authorRomaji}
                                </div>
                              ) : (
                                a.authorReading && (
                                  <div className="truncate text-[10px] text-slate-500">
                                    {a.authorReading}
                                  </div>
                                )
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1 text-[11px] text-slate-400">
                              <span>{a.workCount}</span>
                              <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 右ペイン：選択した作家の全作品一覧 */}
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-2 text-xs text-slate-400">
                  <span>
                    {selectedAuthor ? (
                      <>
                        <strong className="text-slate-100">{selectedAuthor}</strong> の公開作品
                      </>
                    ) : (
                      '左から作家を選択してください'
                    )}
                  </span>
                  {selectedAuthor && (
                    <span className="font-mono text-slate-300">{authorWorks.length}作品</span>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  {loadingWorks ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-slate-400">
                      <span className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                        作品一覧を読み込み中...
                      </span>
                      {!catalogStatus.loaded && (
                        <p className="text-[11px] text-slate-500">
                          {t('browser.firstLoadDownloading')}
                        </p>
                      )}
                    </div>
                  ) : authorWorks.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      該当する作品がありません
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {authorWorks.map((item) => (
                        <button
                          key={item.workId}
                          type="button"
                          onClick={() => handlePickWork(item)}
                          className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-left transition hover:border-indigo-500/60 hover:bg-slate-800/70"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-100 group-hover:text-indigo-200">
                              {item.title}
                            </div>
                            {showRomaji && item.titleRomaji && (
                              <div className="mt-0.5 text-[11px] text-indigo-300/85">
                                {item.titleRomaji}
                              </div>
                            )}
                            {item.subtitle && (
                              <div className="mt-0.5 text-[11px] text-slate-400">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                                {item.orthography}
                              </span>
                              {cachedIds.has(item.workId) && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                  <CircleCheck className="h-3 w-3" />
                                  {t('bulk.cachedBadge')}
                                </span>
                              )}
                              {workLevels[item.workId] && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                  {t('level.chip', {
                                    level: `N${workLevels[item.workId].headline}`,
                                  })}
                                </span>
                              )}
                            </span>
                            <span className="font-medium text-indigo-400 opacity-80 group-hover:opacity-100">
                              {t('browser.pickWork')}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* 作品別（50音）モード */
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-2 text-xs text-slate-400">
                <span>
                  {submittedKeyword ? `検索「${submittedKeyword}」` : `「${selectedInitial}」の作品一覧`}
                </span>
                <span className="font-mono text-slate-300">
                  {works.length.toLocaleString()} / {worksTotal.toLocaleString()} 作品
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                {loadingList && works.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-slate-400">
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                      作品一覧を読み込み中...
                    </span>
                    {!catalogStatus.loaded && (
                      <p className="text-[11px] text-slate-500">
                        {t('browser.firstLoadDownloading')}
                      </p>
                    )}
                  </div>
                ) : works.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    該当する作品がありません
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {works.map((item) => (
                        <button
                          key={item.workId}
                          type="button"
                          onClick={() => handlePickWork(item)}
                          className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-left transition hover:border-indigo-500/60 hover:bg-slate-800/70"
                        >
                          <div>
                            <div className="text-sm font-semibold text-slate-100 group-hover:text-indigo-200">
                              {item.title}
                            </div>
                            {showRomaji && item.titleRomaji && (
                              <div className="mt-0.5 text-[11px] text-indigo-300/85">
                                {item.titleRomaji}
                              </div>
                            )}
                            <div className="mt-0.5 text-xs text-slate-400">
                              {displayedAuthor(item.author, t)}
                              {showRomaji && item.authorRomaji ? ` (${item.authorRomaji})` : ''}
                            </div>
                          </div>
                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                                {item.orthography}
                              </span>
                              {cachedIds.has(item.workId) && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                  <CircleCheck className="h-3 w-3" />
                                  {t('bulk.cachedBadge')}
                                </span>
                              )}
                              {workLevels[item.workId] && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                  {t('level.chip', {
                                    level: `N${workLevels[item.workId].headline}`,
                                  })}
                                </span>
                              )}
                            </span>
                            <span className="font-medium text-indigo-400">
                              {t('catalog.loadAction')}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>

                    {works.length < worksTotal && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          disabled={loadingList}
                          onClick={() => void fetchWorks(works.length, true)}
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                        >
                          {loadingList && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          {t('browser.loadMore', {
                            count: (worksTotal - works.length).toLocaleString(),
                          })}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 一括ダウンロード＆実体キャッシュ管理フッター */}
        <div className="space-y-2 border-t border-slate-800 bg-slate-950/60 px-5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <HardDrive className="h-3.5 w-3.5 text-slate-500" />
              <span>
                {bulkInfo
                  ? t('bulk.cacheInfo', {
                      count: bulkInfo.cachedWorkIds.length.toLocaleString(),
                      size: formatCacheSize(bulkInfo.totalBytes),
                    })
                  : '—'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                disabled={
                  bulkRunning ||
                  levelRunning ||
                  clearingCache ||
                  !bulkInfo ||
                  bulkInfo.cachedWorkIds.length === 0
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('bulk.clearButton')}
              </button>
              <button
                type="button"
                onClick={() => setShowBulkNotice(true)}
                disabled={bulkRunning || levelRunning || clearingCache || !catalogStatus.loaded}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {t('bulk.button')}
              </button>
            </div>
          </div>

          {/* 語彙レベル判定の行: 判定済み件数と全冊バッチの開始 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-slate-400">
              {t('level.judgedCount', { count: judgedCount.toLocaleString() })}
            </div>
            <button
              type="button"
              onClick={() => void handleStartLevelJudge()}
              disabled={
                levelRunning ||
                bulkRunning ||
                clearingCache ||
                bulkInfo?.downloading ||
                !bulkInfo ||
                unjudgedCachedCount === 0
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <Gauge className="h-3.5 w-3.5" />
              {t('level.judgeButton')}
            </button>
          </div>

          {bulkRunning && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                  {bulkProgress && (
                    <span className="shrink-0 font-mono">
                      {t('bulk.progress', {
                        done: bulkProgress.done.toLocaleString(),
                        total: bulkProgress.total.toLocaleString(),
                      })}
                    </span>
                  )}
                  {bulkProgress?.phase === 'fallback' && (
                    <span className="shrink-0 text-sky-300">{t('bulk.phaseFallback')}</span>
                  )}
                  {bulkProgress?.currentTitle && (
                    <span className="truncate text-slate-400">{bulkProgress.currentTitle}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleCancelBulkDownload}
                  className="shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  {t('bulk.cancelButton')}
                </button>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all duration-300"
                  style={{
                    width:
                      bulkProgress && bulkProgress.total > 0
                        ? `${Math.min(100, (bulkProgress.done / bulkProgress.total) * 100)}%`
                        : '100%',
                  }}
                />
              </div>
              {bulkProgress && (
                <div className="text-[11px] text-slate-500">
                  {t('bulk.summary', {
                    downloaded: bulkProgress.downloaded.toLocaleString(),
                    skipped: bulkProgress.skipped.toLocaleString(),
                    failed: bulkProgress.failed.toLocaleString(),
                  })}
                  {bulkProgress.fallbackDownloaded > 0 && (
                    <span className="ml-2">
                      {t('bulk.fallbackCount', {
                        count: bulkProgress.fallbackDownloaded.toLocaleString(),
                      })}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {!bulkRunning && bulkSummary && (
            <div className="text-[11px] text-slate-400">
              {t('bulk.summary', {
                downloaded: bulkSummary.downloaded.toLocaleString(),
                skipped: bulkSummary.skipped.toLocaleString(),
                failed: bulkSummary.failed.toLocaleString(),
              })}
              {bulkSummary.fallbackDownloaded > 0 && (
                <span className="ml-2">
                  {t('bulk.fallbackCount', {
                    count: bulkSummary.fallbackDownloaded.toLocaleString(),
                  })}
                </span>
              )}
              {bulkSummary.cancelled ? ` (${t('bulk.cancelledNote')})` : ''}
            </div>
          )}

          {levelRunning && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                  {levelProgress && (
                    <span className="shrink-0 font-mono">
                      {t('level.progress', {
                        done: levelProgress.done.toLocaleString(),
                        total: levelProgress.total.toLocaleString(),
                      })}
                    </span>
                  )}
                  {levelProgress?.currentTitle && (
                    <span className="truncate text-slate-400">{levelProgress.currentTitle}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    levelCancelRef.current = true;
                  }}
                  className="shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  {t('bulk.cancelButton')}
                </button>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-slate-800">
                <div
                  className="h-full bg-sky-500 transition-all duration-300"
                  style={{
                    width:
                      levelProgress && levelProgress.total > 0
                        ? `${Math.min(100, (levelProgress.done / levelProgress.total) * 100)}%`
                        : '100%',
                  }}
                />
              </div>
              {levelProgress && levelProgress.failed > 0 && (
                <div className="text-[11px] text-slate-500">
                  {t('level.failedCount', { count: levelProgress.failed.toLocaleString() })}
                </div>
              )}
            </div>
          )}

          {!levelRunning && levelSummary && (
            <div className="text-[11px] text-slate-400">
              {t('level.summary', {
                judged: levelSummary.judged.toLocaleString(),
                failed: levelSummary.failed.toLocaleString(),
              })}
              {levelSummary.cancelled ? ` (${t('level.cancelledNote')})` : ''}
            </div>
          )}
        </div>
      </div>

      {/* 一括ダウンロード前の著作権確認モーダル（開始のたびに必ず表示する） */}
      {showBulkNotice && (
        <div data-modal="true" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-100">{t('bulk.noticeTitle')}</h3>
            <p className="mt-3 text-xs leading-relaxed text-slate-300">{t('bulk.noticeIntro')}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-300">
              <li>{t('bulk.noticePoint1')}</li>
              <li>{t('bulk.noticePoint2')}</li>
              <li>{t('bulk.noticePoint3')}</li>
              <li>{t('bulk.noticePoint4')}</li>
            </ul>
            <p className="mt-3 text-[11px] text-slate-500">{t('bulk.noticeSource')}</p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkNotice(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                {t('bulk.noticeCancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDownload}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                {t('bulk.noticeConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* キャッシュ全削除の確認モーダル */}
      {showClearConfirm && (
        <div data-modal="true" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-100">{t('bulk.clearConfirmTitle')}</h3>
            <p className="mt-3 text-xs leading-relaxed text-slate-300">
              {t('bulk.clearConfirmBody', {
                count: (bulkInfo?.cachedWorkIds.length ?? 0).toLocaleString(),
                size: formatCacheSize(bulkInfo?.totalBytes ?? 0),
              })}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                {t('bulk.noticeCancel')}
              </button>
              <button
                type="button"
                onClick={() => void handleClearBulkCache()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
              >
                {t('bulk.clearConfirmOk')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

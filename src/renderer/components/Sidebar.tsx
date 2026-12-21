import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Loader2,
  PackageOpen,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { AOZORA_SAMPLES } from '@shared/samples';
import {
  buildDictionaryShareUrl,
  exportDictionaryToCsv,
  exportDictionaryToJson,
  GITHUB_DICTIONARY_BROWSE_URL,
  parseImportedDictionary,
  type ImportedDictionaryItem,
} from '@shared/dictionaryIO';
import {
  getLocalizedEngineDescription,
  getLocalizedEngineGuideHint,
  getLocalizedEngineName,
  getLocalizedEngineVersion,
  getLocalizedVoiceLabel,
} from '@shared/ttsEngineLocales';
import { getEnginePreset, TTS_ENGINE_PRESETS, type TtsEngineId } from '@shared/ttsEngines';
import { QWEN_MODEL_DEFAULT, QWEN_MODEL_SMALL, resolveQwenModel } from '@shared/qwenModels';
import { lookupLearnerReading } from '@shared/learnerDict';
import { kanaToHepburnRomajiSimple } from '@shared/morphemeDictionary';
import type {
  AiSettingsPublic,
  AiTaskProgressEvent,
  CastCharacter,
  DictionaryEntry,
  LibraryBookSummary,
  MorphemeDownloadProgress,
  MorphemeEnginePreference,
  MorphemeEngineSetting,
  MorphemeEnginesStatus,
  SaveAiSettingsRequest,
  SuggestedReadingEntry,
  TtsEngineStatus,
  TtsVoiceOption,
  TtsVoiceSettings,
} from '@shared/types';
import { AiCastPanel } from './AiCastPanel';
import { AozoraCatalogSearch } from './AozoraCatalogSearch';
import { GutenbergSearch } from './GutenbergSearch';
import { StarterBooksRow } from './StarterBooksRow';
import { useI18n } from '../i18n';
import { oneOf, usePersistedState } from '../persistedState';
import type { FindBookFocusRequest } from '../searchFocus';

interface SidebarProps {
  engineUrls: Record<TtsEngineId, string>;
  onEngineUrlChange: (engine: TtsEngineId, url: string) => void;
  engineStatus: TtsEngineStatus;
  voices: TtsVoiceOption[];
  onRefreshEngine: () => void;
  checkingEngine: boolean;
  voiceSettings: TtsVoiceSettings;
  onVoiceSettingsChange: (next: TtsVoiceSettings) => void;
  onSelectEngine: (engine: TtsEngineId) => void;
  dictionary: DictionaryEntry[];
  bookDictionary: DictionaryEntry[];
  onAddDictionary: (
    surface: string,
    reading: string,
    romaji?: string,
    scope?: 'book' | 'global',
  ) => void;
  onRemoveDictionary: (id: string, scope?: 'book' | 'global') => void;
  onImportDictionary: (items: ImportedDictionaryItem[], scope?: 'book' | 'global') => void;
  onLoadUrl: (url: string) => void;
  onLoadLocalFile: () => void;
  onLoadDemo: () => void;
  loadingDoc: boolean;
  onInstallAivisHubModel: (input: string) => Promise<boolean>;
  onInstallAivisLocalModel: () => Promise<void>;
  installingAivisModel: boolean;
  onOpenExternalUrl: (url: string) => void;
  aiSettings: AiSettingsPublic;
  onSaveAiSettings: (req: SaveAiSettingsRequest) => Promise<boolean>;
  characters: CastCharacter[];
  onAssignCharacterVoice: (characterName: string, voiceId: string) => void;
  onAutoAssignVoices: () => void;
  onRunAutoCast: () => Promise<void>;
  translationLang: string;
  onTranslationLangChange: (lang: string) => void;
  onRunTranslate: (onlyMissing: boolean) => Promise<void>;
  suggestedReadings: SuggestedReadingEntry[];
  onRunSuggestReadings: () => Promise<void>;
  onDismissSuggestedReading: (surface: string) => void;
  onClearSuggestedReadings: () => void;
  aiRunning: boolean;
  aiProgress: AiTaskProgressEvent | null;
  bookJobRunning?: boolean;
  onCancelAiTask: () => Promise<void>;
  hasDocument: boolean;
  libraryBooks: LibraryBookSummary[];
  currentDocumentId?: string;
  currentDocumentTitle?: string;
  onOpenLibraryBook: (id: string) => void;
  onDeleteLibraryBook: (id: string) => void;
  onImportPackage: () => void;
  onOpenLibraryStorage: () => void;
  onOpenAozoraBrowser: () => void;
  showSamples: boolean;
  findBookRequest?: FindBookFocusRequest | null;
  onFindBookRequestHandled?: () => void;
  speechSource: 'original' | 'translation';
  onMorphemeEngineChanged?: () => void;
  /** 本文の右クリック「読み辞書に登録」で選ばれた語（読み辞書の入力欄に入れる） */
  dictPrefill?: { text: string; reading?: string; nonce: number } | null;
  /** 入力欄に入れ終わったら呼ぶ（左パネルを開き直したときに同じ語が入り直さないようにする） */
  onDictPrefillConsumed?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  engineUrls,
  onEngineUrlChange,
  engineStatus,
  voices,
  onRefreshEngine,
  checkingEngine,
  voiceSettings,
  onVoiceSettingsChange,
  onSelectEngine,
  dictionary,
  bookDictionary,
  onAddDictionary,
  onRemoveDictionary,
  onImportDictionary,
  onLoadUrl,
  onLoadLocalFile,
  onLoadDemo,
  loadingDoc,
  onInstallAivisHubModel,
  onInstallAivisLocalModel,
  installingAivisModel,
  onOpenExternalUrl,
  aiSettings,
  onSaveAiSettings,
  characters,
  onAssignCharacterVoice,
  onAutoAssignVoices,
  onRunAutoCast,
  translationLang,
  onTranslationLangChange,
  onRunTranslate,
  suggestedReadings,
  onRunSuggestReadings,
  onDismissSuggestedReading,
  onClearSuggestedReadings,
  aiRunning,
  aiProgress,
  bookJobRunning = false,
  onCancelAiTask,
  hasDocument,
  libraryBooks,
  currentDocumentId,
  currentDocumentTitle,
  onOpenLibraryBook,
  onDeleteLibraryBook,
  onImportPackage,
  onOpenLibraryStorage,
  onOpenAozoraBrowser,
  showSamples,
  findBookRequest,
  onFindBookRequestHandled,
  speechSource,
  onMorphemeEngineChanged,
  dictPrefill,
  onDictPrefillConsumed,
}) => {
  const { locale, t } = useI18n();
  const showRomaji = locale !== 'ja';
  const [urlInput, setUrlInput] = usePersistedState('aozora-voice:url-input', '');
  const [dictSurface, setDictSurface] = useState('');
  const [dictReading, setDictReading] = useState('');
  const [dictRomaji, setDictRomaji] = useState('');
  const [dictScope, setDictScope] = usePersistedState<'book' | 'global'>(
    'aozora-voice:dict-scope',
    'book',
    oneOf('book', 'global'),
  );
  const [dictIoError, setDictIoError] = useState<string | null>(null);
  const dictFileInputRef = useRef<HTMLInputElement | null>(null);
  const [aivisHubInput, setAivisHubInput] = useState('');
  const [activeTab, setActiveTab] = usePersistedState<'source' | 'voice' | 'ai' | 'dict'>(
    'aozora-voice:sidebar-tab',
    'source',
    oneOf('source', 'voice', 'ai', 'dict'),
  );
  const dictReadingInputRef = useRef<HTMLInputElement | null>(null);
  // ローマ字欄を手で触ったかどうか（触っている間は読みからの自動導出で上書きしない）
  const dictRomajiTouchedRef = useRef(false);
  // 非同期の読み自動補完が「まだ読みが空か／表記が変わっていないか」を判定するためのミラー
  const dictReadingRef = useRef('');
  const dictSurfaceRef = useRef('');
  useEffect(() => {
    dictReadingRef.current = dictReading;
  }, [dictReading]);
  useEffect(() => {
    dictSurfaceRef.current = dictSurface;
  }, [dictSurface]);

  // 読みの変更はここを通す: ローマ字を手で触っていなければ、読みから自動で追随させる
  const updateDictReading = (reading: string) => {
    setDictReading(reading);
    if (!dictRomajiTouchedRef.current) {
      setDictRomaji(kanaToHepburnRomajiSimple(reading));
    }
  };

  // 表記のフォーカスが外れたら読みを自動補完する（読みが空のときだけ。手入力は上書きしない）
  // 学習者辞書 → 形態素解析 の順に引く
  const handleDictSurfaceBlur = () => {
    const surface = dictSurface.trim();
    if (!surface || dictReadingRef.current.trim()) return;
    const fromLearner = lookupLearnerReading(surface);
    if (fromLearner && fromLearner !== surface) {
      updateDictReading(fromLearner);
      return;
    }
    const analyze = window.aozoraApi?.analyzeMorphemesBatch;
    if (!analyze) return;
    void (async () => {
      try {
        const analyzed = await analyze([surface]);
        const tokens = Object.prototype.hasOwnProperty.call(analyzed, surface)
          ? analyzed[surface]
          : undefined;
        const reading = tokens?.map((t) => t.hiragana || t.surface).join('') ?? '';
        if (!reading || reading === surface) return;
        // 待っている間に読みが入力されたり表記が変わったりしていたら何もしない
        if (dictReadingRef.current.trim() || dictSurfaceRef.current.trim() !== surface) return;
        updateDictReading(reading);
      } catch {
        // 補完できない場合は手入力のまま
      }
    })();
  };

  // 右クリック「読み辞書に登録」: 辞書タブを開き、選んだ語と（分かれば）読みを入れる
  // 読みが入らなかったときだけ、読みの欄にカーソルを置く
  useEffect(() => {
    if (!findBookRequest) return;
    setActiveTab('source');
  }, [findBookRequest?.nonce]);

  useEffect(() => {
    if (!dictPrefill) return;
    setActiveTab('dict');
    setDictSurface(dictPrefill.text);
    dictRomajiTouchedRef.current = false;
    const reading = dictPrefill.reading?.trim() ?? '';
    setDictReading(reading);
    setDictRomaji(reading ? kanaToHepburnRomajiSimple(reading) : '');
    onDictPrefillConsumed?.();
    if (!reading) {
      // 消費の通知で再実行されても取り消されないよう、後片付けでタイマーは止めない
      window.setTimeout(() => dictReadingInputRef.current?.focus(), 50);
    }
  }, [dictPrefill?.nonce]);

  const effectiveDictScope: 'book' | 'global' =
    dictScope === 'book' && hasDocument ? 'book' : 'global';
  const activeDictionary = effectiveDictScope === 'book' ? bookDictionary : dictionary;

  const currentPreset = getEnginePreset(voiceSettings.engine);
  const currentEngineUrl = engineUrls[voiceSettings.engine] ?? currentPreset.defaultUrl;

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    onLoadUrl(urlInput.trim());
  };

  // 本文の右クリックと同じ検索先（コトバンク・漢字ペディア・Google など）をメニューで選べるようにする
  const openDictionarySearchMenu = (word: string) => {
    const q = word.trim();
    if (!q) return;
    if (window.aozoraApi?.showSearchMenu) {
      window.aozoraApi.showSearchMenu(q);
      return;
    }
    onOpenExternalUrl(`https://www.google.com/search?q=${encodeURIComponent(`${q} 読み方`)}`);
  };
  const searchMenuTitle =
    locale === 'ja' ? '辞書サイトで調べる（検索先を選べます）' : 'Look up (choose a site)';

  const handleDictSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dictSurface.trim() || (!dictReading.trim() && !dictRomaji.trim())) return;
    onAddDictionary(
      dictSurface.trim(),
      dictReading.trim(),
      dictRomaji.trim() || undefined,
      effectiveDictScope,
    );
    setDictSurface('');
    setDictReading('');
    setDictRomaji('');
    dictRomajiTouchedRef.current = false;
  };

  const triggerDownloadText = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportDictFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDictIoError(null);
    try {
      const text = await file.text();
      const items = parseImportedDictionary(text);
      if (items.length === 0) {
        setDictIoError(
          locale === 'ja'
            ? '読み込める辞書データが見つかりませんでした（CSV / TSV / JSON対応）。'
            : 'No valid dictionary entries found (CSV / TSV / JSON supported).',
        );
        return;
      }
      onImportDictionary(items, effectiveDictScope);
    } catch (err) {
      setDictIoError(err instanceof Error ? err.message : 'Import failed');
    }
  };

  const handleImportDictFromClipboard = async () => {
    setDictIoError(null);
    try {
      const text = await navigator.clipboard.readText();
      const items = parseImportedDictionary(text);
      if (items.length === 0) {
        setDictIoError(
          locale === 'ja'
            ? 'クリップボードに読み込める辞書データがありません。'
            : 'No valid dictionary data found in clipboard.',
        );
        return;
      }
      onImportDictionary(items, effectiveDictScope);
    } catch (err) {
      setDictIoError(err instanceof Error ? err.message : 'Clipboard read failed');
    }
  };

  const handleShareDictionaryToGitHub = async () => {
    if (activeDictionary.length === 0) return;
    setDictIoError(null);
    const { url, csvText, truncated } = buildDictionaryShareUrl(activeDictionary, {
      bookTitle: effectiveDictScope === 'book' ? currentDocumentTitle : undefined,
      locale,
    });
    if (truncated) {
      try {
        await navigator.clipboard.writeText(csvText);
      } catch {
        // クリップボード失敗時はそのまま開く
      }
    }
    onOpenExternalUrl(url);
  };

  const handleAivisHubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aivisHubInput.trim()) return;
    const installed = await onInstallAivisHubModel(aivisHubInput.trim());
    // 失敗したときは入力を残して、直してやり直せるようにする
    if (installed) setAivisHubInput('');
  };

  return (
    <aside className="flex h-full w-88 shrink-0 flex-col border-r border-slate-800 bg-slate-900/80">
      {/* ヘッダー */}
      <div className="border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/30">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-100">Entrelignes</h1>
          </div>
        </div>
      </div>

      {/* タブ切り替え */}
      <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/40 p-1 text-[11px]">
        <button
          type="button"
          onClick={() => setActiveTab('source')}
          className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-medium transition ${
            activeTab === 'source'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Globe className="h-3 w-3" />
          {t('tab.works')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('voice')}
          className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-medium transition ${
            activeTab === 'voice'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Volume2 className="h-3 w-3" />
          {t('tab.voice')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ai')}
          className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-medium transition ${
            activeTab === 'ai'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="h-3 w-3" />
          {t('tab.ai')}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dict')}
          className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-medium transition ${
            activeTab === 'dict'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sliders className="h-3 w-3" />
          {t('tab.dict')}
        </button>
      </div>

      {/* タブ中身 */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'source' && (
          <div className="space-y-5">
            {/* マイライブラリ（保存済みの本） */}
            <div className="space-y-2 rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                  <BookMarked className="h-3.5 w-3.5 text-emerald-400" />
                  {t('library.title')} ({libraryBooks.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onOpenLibraryStorage}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200"
                    title={t('library.folderButton')}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {t('library.folderButton')}
                  </button>
                  <button
                    type="button"
                    disabled={loadingDoc}
                    onClick={onImportPackage}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-50"
                    title="Import a .elbook package"
                  >
                    <PackageOpen className="h-3.5 w-3.5" />
                    {locale === 'ja' ? 'インポート' : 'Import'}
                  </button>
                </div>
              </div>

              {libraryBooks.length === 0 ? (
                <p className="text-[11px] leading-relaxed text-slate-400">
                  {t('library.emptyHint')}
                </p>
              ) : (
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {libraryBooks.map((book) => {
                    const isCurrent = book.id === currentDocumentId;
                    return (
                      <div
                        key={book.id}
                        className={`flex items-start gap-1.5 rounded-lg border p-2 transition ${
                          isCurrent
                            ? 'border-emerald-500/60 bg-emerald-950/40'
                            : 'border-slate-800 bg-slate-950/70 hover:border-emerald-500/40'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={loadingDoc}
                          onClick={() => onOpenLibraryBook(book.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-semibold text-slate-100">
                            {book.title}
                          </div>
                          {showRomaji && book.titleRomaji && (
                            <div className="truncate text-[10px] text-indigo-300/85">
                              {book.titleRomaji}
                            </div>
                          )}
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                            <span className="truncate">
                              {book.author}
                              {showRomaji && book.authorRomaji ? ` (${book.authorRomaji})` : ''}
                            </span>
                            <span>
                              • {book.lineCount} {t('library.linesUnit')}
                            </span>
                            {typeof book.lastLineIndex === 'number' &&
                              book.lastLineIndex > 0 &&
                              book.lineCount > 0 && (
                                <span className="rounded bg-indigo-500/20 px-1 text-[9px] font-medium text-indigo-300">
                                  {Math.min(
                                    100,
                                    Math.round(((book.lastLineIndex + 1) / book.lineCount) * 100),
                                  )}
                                  %
                                </span>
                              )}
                            {book.translatedLangs.map((lang) => (
                              <span
                                key={lang}
                                className="rounded bg-sky-500/20 px-1 py-0.2 text-[9px] text-sky-300"
                              >
                                {lang.toUpperCase()}
                              </span>
                            ))}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteLibraryBook(book.id)}
                          className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                          title={t('library.deleteTitle')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 青空文庫 50音インデックス・ブラウザ起動ボタン */}
            <button
              type="button"
              onClick={onOpenAozoraBrowser}
              disabled={loadingDoc}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
            >
              <BookOpen className="h-4 w-4" />
              {t('source.open50on')}
            </button>

            <StarterBooksRow onLoadUrl={onLoadUrl} loadingDoc={loadingDoc} />

            {/* 青空文庫 全作品カタログ検索 */}
            <AozoraCatalogSearch
              onSelectUrl={onLoadUrl}
              loadingDoc={loadingDoc}
              focusRequest={findBookRequest?.target === 'aozora' ? findBookRequest : null}
              onFocusRequestHandled={onFindBookRequestHandled}
            />

            {/* Project Gutenberg 検索 */}
            <GutenbergSearch
              onSelectUrl={onLoadUrl}
              loadingDoc={loadingDoc}
              focusRequest={findBookRequest?.target === 'gutenberg' ? findBookRequest : null}
              onFocusRequestHandled={onFindBookRequestHandled}
            />

            {/* 青空文庫URL入力 */}
            <form onSubmit={handleUrlSubmit} className="space-y-2 border-t border-slate-800 pt-4">
              <label className="block text-xs font-semibold text-slate-300">
                {t('source.urlLabel')}
              </label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://www.aozora.gr.jp/cards/..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loadingDoc || !urlInput.trim()}
                className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loadingDoc ? t('source.loading') : t('source.urlSubmit')}
              </button>
              <p className="text-[11px] text-slate-500">{t('source.urlHint')}</p>
            </form>

            {/* ローカルファイル */}
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <div className="text-xs font-semibold text-slate-300">{t('source.localTitle')}</div>
              <button
                type="button"
                onClick={onLoadLocalFile}
                disabled={loadingDoc}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
              >
                <FolderOpen className="h-4 w-4 text-indigo-400" />
                {t('source.localButton')}
              </button>
            </div>

            {/* クイックサンプル（メニューバー「表示」からオン/オフ可能） */}
            {showSamples && (
              <div className="space-y-2 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">
                    {t('source.samplesTitle')}
                  </span>
                  <button
                    type="button"
                    onClick={onLoadDemo}
                    disabled={loadingDoc}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    <Sparkles className="h-3 w-3" />
                    {t('source.offlineDemo')}
                  </button>
                </div>
                <div className="space-y-2">
                  {AOZORA_SAMPLES.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      disabled={loadingDoc}
                      onClick={() => onLoadUrl(sample.url)}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-left transition hover:border-indigo-500/50 hover:bg-slate-800/60 disabled:opacity-50"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">{sample.title}</span>
                        <span className="text-[11px] text-slate-400">{sample.author}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-slate-500">
                        {sample.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'voice' && (
          <div className="space-y-5">
            {/* エンジン選択カード */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-300">
                {t('voice.engineSelect')}
              </label>
              <select
                value={voiceSettings.engine}
                onChange={(e) => onSelectEngine(e.target.value as TtsEngineId)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {TTS_ENGINE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {getLocalizedEngineName(preset, locale)}
                  </option>
                ))}
              </select>
              <p className="text-[11px] leading-relaxed text-slate-500">
                {getLocalizedEngineDescription(voiceSettings.engine, locale)}
              </p>

              {/* エンジン接続状態帯＆再確認ボタン */}
              <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
                    {engineStatus.connected ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        <span className="truncate text-emerald-300">
                          {currentPreset.shortName} {t('tts.connected')}{' '}
                          {engineStatus.version
                            ? `(${getLocalizedEngineVersion(engineStatus.version, locale)})`
                            : ''}
                        </span>
                      </>
                    ) : (
                      <>
                        <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="truncate text-amber-300">
                          {currentPreset.shortName} {t('tts.disconnected')}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onRefreshEngine}
                    disabled={checkingEngine}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${checkingEngine ? 'animate-spin' : ''}`} />
                    {t('tts.recheck')}
                  </button>
                </div>
                {!engineStatus.connected && (
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {getLocalizedEngineGuideHint(voiceSettings.engine, locale)}
                  </p>
                )}
              </div>
            </div>

            {/* ナレーター話者 */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {t('voice.narrator')}
              </label>
              <select
                value={voiceSettings.voiceId}
                onChange={(e) =>
                  onVoiceSettingsChange({ ...voiceSettings, voiceId: e.target.value })
                }
                disabled={voices.length === 0}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
              >
                {voices.length === 0 ? (
                  <option value={voiceSettings.voiceId}>
                    {t('voice.noVoices', { engine: currentPreset.shortName })}
                  </option>
                ) : (
                  voices.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {getLocalizedVoiceLabel(opt, locale)}
                    </option>
                  ))
                )}
              </select>
            </div>

            {/* セリフ専用話者 */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                {t('voice.dialogue')}
              </label>
              <select
                value={voiceSettings.dialogueVoiceId ?? ''}
                onChange={(e) =>
                  onVoiceSettingsChange({
                    ...voiceSettings,
                    dialogueVoiceId: e.target.value === '' ? null : e.target.value,
                  })
                }
                disabled={voices.length === 0}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
              >
                <option value="">{t('voice.sameAsNarrator')}</option>
                {voices.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {getLocalizedVoiceLabel(opt, locale)}
                  </option>
                ))}
              </select>
            </div>

            {/* AivisHub 追加モデル導入パネル（AivisSpeech選択時のみ） */}
            {currentPreset.supportsAivisHub && (
              <div className="space-y-2.5 rounded-xl border border-indigo-500/30 bg-indigo-950/25 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-200">
                    {t('voice.aivisHubTitle')}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenExternalUrl('https://hub.aivis-project.com/')}
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    {t('voice.aivisHubOpen')}
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  {t('voice.aivisHubDesc')}
                </p>

                <form onSubmit={(e) => void handleAivisHubSubmit(e)} className="space-y-2">
                  <input
                    type="text"
                    value={aivisHubInput}
                    onChange={(e) => setAivisHubInput(e.target.value)}
                    placeholder="https://hub.aivis-project.com/aivm-models/... / UUID"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="submit"
                      disabled={installingAivisModel || !aivisHubInput.trim()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {installingAivisModel ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {t('voice.aivisInstallUrl')}
                    </button>
                    <button
                      type="button"
                      disabled={installingAivisModel}
                      onClick={() => void onInstallAivisLocalModel()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {t('voice.aivisInstallFile')}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {voiceSettings.engine === 'qwen-local' && (
              <div className="space-y-1.5 border-t border-slate-800 pt-4">
                <div className="text-xs font-semibold text-slate-300">
                  {t('voice.qwenModelLabel')}
                </div>
                <select
                  value={resolveQwenModel(voiceSettings.qwenModel)}
                  onChange={(e) =>
                    onVoiceSettingsChange({
                      ...voiceSettings,
                      qwenModel: e.target.value === QWEN_MODEL_SMALL ? QWEN_MODEL_SMALL : QWEN_MODEL_DEFAULT,
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none"
                >
                  <option value={QWEN_MODEL_DEFAULT}>{t('voice.qwenModelLarge')}</option>
                  <option value={QWEN_MODEL_SMALL}>{t('voice.qwenModelSmall')}</option>
                </select>
              </div>
            )}

            {/* 音声パラメータ */}
            <div className="space-y-3 border-t border-slate-800 pt-4">
              <div className="text-xs font-semibold text-slate-300">{t('voice.paramsTitle')}</div>

              <SliderRow
                label={t('voice.speed')}
                value={voiceSettings.speedScale}
                min={0.5}
                max={2.0}
                step={0.05}
                display={`${voiceSettings.speedScale.toFixed(2)}x`}
                onChange={(v) => onVoiceSettingsChange({ ...voiceSettings, speedScale: v })}
              />

              {currentPreset.supportsStyleWeight ? (
                <SliderRow
                  label={t('voice.styleWeight')}
                  value={voiceSettings.styleWeight}
                  min={0.0}
                  max={20.0}
                  step={0.5}
                  display={voiceSettings.styleWeight.toFixed(1)}
                  onChange={(v) => onVoiceSettingsChange({ ...voiceSettings, styleWeight: v })}
                />
              ) : (
                <>
                  <SliderRow
                    label={t('voice.pitch')}
                    value={voiceSettings.pitchScale}
                    min={-0.15}
                    max={0.15}
                    step={0.01}
                    display={voiceSettings.pitchScale.toFixed(2)}
                    onChange={(v) => onVoiceSettingsChange({ ...voiceSettings, pitchScale: v })}
                  />
                  <SliderRow
                    label={t('voice.intonation')}
                    value={voiceSettings.intonationScale}
                    min={0.0}
                    max={2.0}
                    step={0.05}
                    display={voiceSettings.intonationScale.toFixed(2)}
                    onChange={(v) =>
                      onVoiceSettingsChange({ ...voiceSettings, intonationScale: v })
                    }
                  />
                </>
              )}
            </div>

            {/* 間（ポーズ）設定 */}
            <div className="space-y-3 border-t border-slate-800 pt-4">
              <div className="text-xs font-semibold text-slate-300">{t('voice.pausesTitle')}</div>
              <SliderRow
                label={t('voice.pauseSentence')}
                value={voiceSettings.pauseSentenceMs}
                min={0}
                max={1500}
                step={50}
                display={t('voice.seconds', {
                  sec: (voiceSettings.pauseSentenceMs / 1000).toFixed(2),
                })}
                onChange={(v) => onVoiceSettingsChange({ ...voiceSettings, pauseSentenceMs: v })}
              />
              <SliderRow
                label={t('voice.pauseParagraph')}
                value={voiceSettings.pauseParagraphMs}
                min={0}
                max={2500}
                step={50}
                display={t('voice.seconds', {
                  sec: (voiceSettings.pauseParagraphMs / 1000).toFixed(2),
                })}
                onChange={(v) => onVoiceSettingsChange({ ...voiceSettings, pauseParagraphMs: v })}
              />
              <SliderRow
                label={t('voice.pauseChapter')}
                value={voiceSettings.pauseChapterMs}
                min={0}
                max={3500}
                step={100}
                display={t('voice.seconds', {
                  sec: (voiceSettings.pauseChapterMs / 1000).toFixed(2),
                })}
                onChange={(v) => onVoiceSettingsChange({ ...voiceSettings, pauseChapterMs: v })}
              />
            </div>

            {/* 接続先URL */}
            <div className="space-y-1.5 border-t border-slate-800 pt-4">
              <label className="block text-xs font-semibold text-slate-300">
                {t('voice.endpointLabel', {
                  engine: getLocalizedEngineName(currentPreset, locale),
                })}
              </label>
              <input
                type="text"
                value={currentEngineUrl}
                onChange={(e) => onEngineUrlChange(voiceSettings.engine, e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {activeTab === 'ai' && (
          <AiCastPanel
            aiSettings={aiSettings}
            onSaveAiSettings={onSaveAiSettings}
            characters={characters}
            characterVoiceMap={voiceSettings.characterVoiceMap ?? {}}
            voices={voices}
            onAssignCharacterVoice={onAssignCharacterVoice}
            onAutoAssignVoices={onAutoAssignVoices}
            onRunAutoCast={onRunAutoCast}
            engine={voiceSettings.engine}
            speechSource={speechSource}
            translationLang={translationLang}
            onTranslationLangChange={onTranslationLangChange}
            onRunTranslate={onRunTranslate}
            aiRunning={aiRunning}
            aiProgress={aiProgress}
            bookJobRunning={bookJobRunning}
            onCancelAiTask={onCancelAiTask}
            hasDocument={hasDocument}
          />
        )}

        {activeTab === 'dict' && (
          <div className="space-y-4">
            <SudachiStatusCard onEngineChanged={onMorphemeEngineChanged} />

            <p className="text-[11px] leading-relaxed text-slate-400">{t('dict.desc')}</p>

            {/* 辞書スコープ切替（作品専用 ＞ 全作品共通） */}
            <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-2">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={!hasDocument}
                  onClick={() => setDictScope('book')}
                  className={`rounded-md px-2 py-1.5 font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    effectiveDictScope === 'book'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={
                    hasDocument
                      ? currentDocumentTitle || (locale === 'ja' ? 'この作品専用の辞書' : 'This book only')
                      : locale === 'ja'
                        ? '作品を開くと利用できます'
                        : 'Open a book to use per-book dictionary'
                  }
                >
                  {locale === 'ja'
                    ? `この作品専用 (${bookDictionary.length})`
                    : `This Book (${bookDictionary.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setDictScope('global')}
                  className={`rounded-md px-2 py-1.5 font-medium transition ${
                    effectiveDictScope === 'global'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {locale === 'ja'
                    ? `全作品共通 (${dictionary.length})`
                    : `All Books (${dictionary.length})`}
                </button>
              </div>
              <p className="px-1 text-[10px] leading-relaxed text-slate-400">
                {effectiveDictScope === 'book'
                  ? locale === 'ja'
                    ? `対象: 「${currentDocumentTitle || '現在の作品'}」専用（人名・作品特有の当て字向け）。全作品共通辞書より優先されます。`
                    : `Scope: "${currentDocumentTitle || 'Current book'}" only (overrides All Books).`
                  : locale === 'ja'
                    ? '対象: すべての作品で共通適用（一般的な難読漢字・古語向け）。作品専用辞書がある場合はそちらが優先されます。'
                    : 'Scope: Shared across all books (overridden by per-book entries).'}
              </p>
            </div>

            <form onSubmit={handleDictSubmit} className="space-y-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={dictSurface}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next !== dictSurface && dictRomajiTouchedRef.current) {
                      // 別の語に書き換えたらローマ字の手動入力は無効にして、読みから導出し直す
                      dictRomajiTouchedRef.current = false;
                      setDictRomaji(kanaToHepburnRomajiSimple(dictReading));
                    }
                    setDictSurface(next);
                  }}
                  onBlur={handleDictSurfaceBlur}
                  placeholder={t('dict.surfacePlaceholder')}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!dictSurface.trim()}
                  onClick={() => openDictionarySearchMenu(dictSurface)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-indigo-500/60 hover:bg-slate-800 disabled:opacity-40"
                  title={searchMenuTitle}
                >
                  <Search className="h-3.5 w-3.5 text-sky-400" />
                  <span>{locale === 'ja' ? '検索' : 'Search'}</span>
                </button>
              </div>
              <input
                ref={dictReadingInputRef}
                type="text"
                value={dictReading}
                onChange={(e) => updateDictReading(e.target.value)}
                placeholder={t('dict.readingPlaceholder')}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={dictRomaji}
                onChange={(e) => {
                  dictRomajiTouchedRef.current = true;
                  setDictRomaji(e.target.value);
                }}
                placeholder={
                  locale === 'ja'
                    ? 'ローマ字（読みから自動入力・手直し可）'
                    : 'Romaji (auto-filled from reading, editable)'
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!dictSurface.trim() || (!dictReading.trim() && !dictRomaji.trim())}
                className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50 ${
                  effectiveDictScope === 'book'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-indigo-600 hover:bg-indigo-500'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                {locale === 'ja'
                  ? effectiveDictScope === 'book'
                    ? '作品専用辞書に追加'
                    : '全作品共通辞書に追加'
                  : effectiveDictScope === 'book'
                    ? 'Add to Book Dictionary'
                    : 'Add to Common Dictionary'}
              </button>
            </form>

            {/* AI 難読語チェック＆辞書候補提案 */}
            <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-950/15 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  {locale === 'ja' ? 'AI 難読語・固有名詞チェック' : 'AI Difficult Kanji Check'}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                {locale === 'ja'
                  ? '作品内の読み間違いやすい難読漢字・古語・人名をAIが文脈から抽出し、辞書候補を提案します。'
                  : 'Use AI to detect difficult kanji, archaic words, and names from context as dictionary candidates.'}
              </p>

              {aiRunning && aiProgress?.task === 'readings' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-amber-200">
                    <span className="truncate">{aiProgress.message}</span>
                    <span className="shrink-0 font-mono">
                      {aiProgress.total > 0
                        ? Math.round((aiProgress.current / aiProgress.total) * 100)
                        : 0}
                      %
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-amber-500 transition-all"
                      style={{
                        width: `${
                          aiProgress.total > 0
                            ? Math.round((aiProgress.current / aiProgress.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void onCancelAiTask()}
                    className="text-[10px] text-rose-300 underline hover:text-rose-200"
                  >
                    {t('ai.cancelTask')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!hasDocument || bookJobRunning || aiRunning}
                  title={bookJobRunning ? t('job.alreadyPreparing') : undefined}
                  onClick={() => void onRunSuggestReadings()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600/90 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-45"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {locale === 'ja' ? 'AIで難読語の読みを抽出' : 'Find Difficult Readings with AI'}
                </button>
              )}

              {suggestedReadings.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold text-amber-200">
                      {locale === 'ja'
                        ? `提案候補 (${suggestedReadings.length}語)`
                        : `Suggestions (${suggestedReadings.length})`}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onImportDictionary(
                            suggestedReadings.map((s) => ({
                              surface: s.surface,
                              reading: s.reading,
                              ...(s.romaji ? { romaji: s.romaji } : {}),
                            })),
                            effectiveDictScope,
                          );
                          onClearSuggestedReadings();
                        }}
                        className="font-semibold text-emerald-300 hover:text-emerald-200"
                      >
                        {locale === 'ja' ? 'すべて追加' : 'Add All'}
                      </button>
                      <button
                        type="button"
                        onClick={onClearSuggestedReadings}
                        className="text-slate-400 hover:text-slate-200"
                      >
                        {locale === 'ja' ? 'クリア' : 'Clear'}
                      </button>
                    </div>
                  </div>
                  <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
                    {suggestedReadings.map((s) => (
                      <div
                        key={s.surface}
                        className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-semibold text-slate-100">{s.surface}</span>
                            <span className="text-slate-500">→</span>
                            <span className="text-amber-300">{s.reading}</span>
                            {s.romaji && (
                              <span className="rounded bg-sky-500/15 px-1 py-0.5 font-mono text-[10px] text-sky-300">
                                {s.romaji}
                              </span>
                            )}
                          </div>
                          {s.reason && (
                            <p className="truncate text-[10px] text-slate-500">{s.reason}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openDictionarySearchMenu(s.surface)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                            title={searchMenuTitle}
                          >
                            <Search className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onAddDictionary(s.surface, s.reading, s.romaji, effectiveDictScope);
                              onDismissSuggestedReading(s.surface);
                            }}
                            className="rounded bg-emerald-600/80 p-1 text-white hover:bg-emerald-500"
                            title={locale === 'ja' ? '辞書へ追加' : 'Add to dictionary'}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDismissSuggestedReading(s.surface)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                            title={locale === 'ja' ? '除外' : 'Dismiss'}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 辞書のインポート / エクスポート / コミュニティ共有 */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
              <input
                ref={dictFileInputRef}
                type="file"
                accept=".csv,.tsv,.json,.txt"
                onChange={(e) => void handleImportDictFile(e)}
                className="hidden"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => dictFileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800"
                  title={locale === 'ja' ? 'CSV / TSV / JSON を読み込み' : 'Import CSV / TSV / JSON'}
                >
                  <Upload className="h-3 w-3 text-indigo-400" />
                  {locale === 'ja' ? 'ファイル取込' : 'Import File'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportDictFromClipboard()}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800"
                  title={
                    locale === 'ja'
                      ? 'コピーしたGitHub投稿やCSVをそのまま取込'
                      : 'Import dictionary text from clipboard'
                  }
                >
                  <Upload className="h-3 w-3 text-amber-400" />
                  {locale === 'ja' ? '貼付で取込' : 'Paste Import'}
                </button>
                <button
                  type="button"
                  disabled={activeDictionary.length === 0}
                  onClick={() =>
                    triggerDownloadText(
                      exportDictionaryToCsv(activeDictionary),
                      effectiveDictScope === 'book'
                        ? 'aozora-book-dictionary.csv'
                        : 'aozora-common-dictionary.csv',
                      'text/csv;charset=utf-8',
                    )
                  }
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
                >
                  <Download className="h-3 w-3 text-emerald-400" />
                  {locale === 'ja' ? 'CSV出力' : 'Export CSV'}
                </button>
                <button
                  type="button"
                  disabled={activeDictionary.length === 0}
                  onClick={() =>
                    triggerDownloadText(
                      exportDictionaryToJson(activeDictionary),
                      effectiveDictScope === 'book'
                        ? 'aozora-book-dictionary.json'
                        : 'aozora-common-dictionary.json',
                      'application/json;charset=utf-8',
                    )
                  }
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
                >
                  <Download className="h-3 w-3 text-sky-400" />
                  {locale === 'ja' ? 'JSON出力' : 'Export JSON'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={activeDictionary.length === 0}
                  onClick={() => void handleShareDictionaryToGitHub()}
                  className="inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600/90 px-2 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-40"
                  title={
                    locale === 'ja'
                      ? 'タイトルと辞書CSVを入力した状態でGitHub投稿画面を開く'
                      : 'Open GitHub Discussions with title & CSV prefilled'
                  }
                >
                  <ExternalLink className="h-3 w-3" />
                  {locale === 'ja' ? 'GitHubへ投稿' : 'Post to GitHub'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExternalUrl(GITHUB_DICTIONARY_BROWSE_URL)}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-950/30 px-2 py-1.5 text-[11px] font-medium text-indigo-300 transition hover:bg-indigo-950/60"
                >
                  <ExternalLink className="h-3 w-3" />
                  {locale === 'ja' ? '共有辞書を探す' : 'Browse Dicts'}
                </button>
              </div>
              {dictIoError && <p className="text-[10px] text-rose-300">{dictIoError}</p>}
            </div>

            <div className="space-y-1.5">
              {activeDictionary.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                  {t('dict.empty')}
                </div>
              ) : (
                activeDictionary.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-100">{entry.surface}</span>
                      {entry.reading && (
                        <>
                          <span className="text-slate-500">→</span>
                          <span className="text-indigo-300">{entry.reading}</span>
                        </>
                      )}
                      {entry.romaji && (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                          {entry.romaji}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openDictionarySearchMenu(entry.surface)}
                        className="text-slate-500 hover:text-sky-300"
                        title={searchMenuTitle}
                      >
                        <Search className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveDictionary(entry.id, effectiveDictScope)}
                        className="text-slate-500 hover:text-rose-400"
                        title={t('ai.delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

const MORPHEME_ENGINE_META: Record<
  MorphemeEnginePreference,
  {
    labelJa: string;
    labelEn: string;
    descJa: string;
    descEn: string;
    downloadLabelJa?: string;
    downloadLabelEn?: string;
  }
> = {
  sudachi: {
    labelJa: 'Sudachi (Rust + SudachiDict full)',
    labelEn: 'Sudachi (Rust + SudachiDict full)',
    descJa: '現代語・固有名詞・複合語に強い Apache-2.0 の高速 Rust 解析器。',
    descEn: 'Fast Rust analyzer with SudachiDict full for modern Japanese & proper nouns.',
    downloadLabelJa: 'SudachiDict full をダウンロード (~121MB)',
    downloadLabelEn: 'Download SudachiDict full (~121 MB)',
  },
  vibrato: {
    labelJa: 'Vibrato (Rust + UniDic 3.1.1)',
    labelEn: 'Vibrato (Rust + UniDic 3.1.1)',
    descJa: 'MeCab 互換の超高速 Rust 解析器。国語研 UniDic-CWJ 3.1.1 辞書で小説・文語に高精度。',
    descEn: 'Ultra-fast MeCab-compatible Rust analyzer with UniDic-CWJ 3.1.1 for literary text.',
    downloadLabelJa: 'UniDic-CWJ 3.1.1 辞書をダウンロード (~150MB)',
    downloadLabelEn: 'Download UniDic-CWJ 3.1.1 (~150 MB)',
  },
  lindera: {
    labelJa: 'Lindera (Rust + UniDic-CWJ)',
    labelEn: 'Lindera (Rust + UniDic-CWJ)',
    descJa: '公式バイナリ＋UniDic-CWJ 辞書をアプリ内からまとめて導入できる Rust 解析器。',
    descEn: 'Rust analyzer with official CLI & UniDic-CWJ downloadable directly in-app.',
    downloadLabelJa: 'Lindera + UniDic-CWJ をダウンロード',
    downloadLabelEn: 'Download Lindera + UniDic-CWJ',
  },
  ginza: {
    labelJa: 'GiNZA (spaCy + ELECTRA)',
    labelEn: 'GiNZA (spaCy + ELECTRA)',
    descJa: 'Transformer (ja_ginza_electra) を用いる最高精度の文脈解析器（Python 3 連携）。',
    descEn: 'Highest-accuracy Transformer analyzer (ja_ginza_electra) via Python 3.',
    downloadLabelJa: 'GiNZA (ja_ginza_electra) をインストール',
    downloadLabelEn: 'Install GiNZA (ja_ginza_electra)',
  },
  kuromoji: {
    labelJa: 'kuromoji (内蔵 IPADic)',
    labelEn: 'kuromoji (Built-in IPADic)',
    descJa: '追加ダウンロード不要で完全オフライン動作する軽量・内蔵解析器。',
    descEn: 'Lightweight built-in offline analyzer requiring no extra downloads.',
  },
};

const MORPHEME_ENGINE_ORDER: MorphemeEnginePreference[] = [
  'sudachi',
  'vibrato',
  'lindera',
  'ginza',
  'kuromoji',
];

const SudachiStatusCard: React.FC<{ onEngineChanged?: () => void }> = ({ onEngineChanged }) => {
  const { locale, t } = useI18n();
  const [status, setStatus] = useState<MorphemeEnginesStatus | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [progress, setProgress] = useState<MorphemeDownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.aozoraApi?.getMorphemeEnginesStatus?.().then(setStatus).catch(() => {});
    const off = window.aozoraApi?.onMorphemeDownloadProgress?.((p) => {
      setProgress(p);
    });
    return () => {
      off?.();
    };
  }, []);

  // 設定値: 'auto'（自動・推奨）か、保存済みエンジン名（手動ピン）。未取得時は自動扱い
  const setting: MorphemeEngineSetting = status?.preferredEngine ?? 'auto';
  const isAuto = setting === 'auto';
  const activeEngine: MorphemeEnginePreference = status?.activeEngine ?? 'kuromoji';
  // 手動モードでピン留めされているエンジン（自動→手動に切り替えた直後は使用中エンジンを引き継ぐ）
  const pinnedEngine: MorphemeEnginePreference = isAuto ? activeEngine : setting;
  // 説明・導入ボタンの対象エンジン。手動時はピン留め先、自動時は「導入済みか、
  // 導入すれば最優先になる」順で最初に意味のあるエンジン（通常は Sudachi）
  const displayEngine: MorphemeEnginePreference = isAuto
    ? (MORPHEME_ENGINE_ORDER.find((id) => {
        const item = status?.engines?.[id];
        return item?.available || item?.canDownload;
      }) ?? activeEngine)
    : pinnedEngine;
  const selectedItem = status?.engines?.[displayEngine];
  const selectedMeta = MORPHEME_ENGINE_META[displayEngine];

  const handleSelectEngine = async (engine: MorphemeEngineSetting) => {
    if (!window.aozoraApi?.setMorphemeEngine) return;
    setSwitching(true);
    setError(null);
    try {
      const next = await window.aozoraApi.setMorphemeEngine(engine);
      setStatus(next);
      onEngineChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Switch failed');
    } finally {
      setSwitching(false);
    }
  };

  const handleSelectMode = (mode: 'auto' | 'manual') => {
    if (mode === 'auto') {
      if (!isAuto) void handleSelectEngine('auto');
    } else if (isAuto) {
      // 手動に切り替えたら、いま自動で使われているエンジンをそのままピン留めする
      void handleSelectEngine(activeEngine);
    }
  };

  const handleInstall = async () => {
    if (!window.aozoraApi?.installMorphemeEngine) return;
    setDownloading(true);
    setError(null);
    try {
      const next = await window.aozoraApi.installMorphemeEngine(displayEngine);
      setStatus(next);
      onEngineChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Install failed');
      // 失敗後もエンジンの状態を最新にする
      void window.aozoraApi.getMorphemeEnginesStatus?.().then(setStatus).catch(() => {});
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  };

  const isJa = locale === 'ja';

  return (
    <div className="space-y-2.5 rounded-xl border border-indigo-500/25 bg-indigo-950/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-indigo-200">
          {isJa ? '形態素解析エンジン (ルビ)' : 'Morphological Engine (Ruby)'}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            activeEngine === displayEngine && selectedItem?.available
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-amber-500/20 text-amber-300'
          }`}
        >
          {activeEngine}
        </span>
      </div>

      {/* 自動 / 手動の切替 */}
      <select
        value={isAuto ? 'auto' : 'manual'}
        disabled={switching || downloading}
        onChange={(e) => handleSelectMode(e.target.value as 'auto' | 'manual')}
        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
      >
        <option value="auto">{t('engine.modeAuto')}</option>
        <option value="manual">{t('engine.modeManual')}</option>
      </select>

      {isAuto ? (
        <p className="text-[11px] leading-relaxed text-slate-400">{t('engine.autoDesc')}</p>
      ) : (
        <>
          {/* 詳細設定: エンジンの手動指定（従来のエンジン一覧そのまま） */}
          <div className="space-y-1">
            <span className="text-[10px] font-semibold tracking-wide text-slate-500">
              {t('engine.detailLabel')}
            </span>
            <select
              value={pinnedEngine}
              disabled={switching || downloading}
              onChange={(e) =>
                void handleSelectEngine(e.target.value as MorphemeEnginePreference)
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            >
              {MORPHEME_ENGINE_ORDER.map((id) => {
                const item = status?.engines?.[id];
                const meta = MORPHEME_ENGINE_META[id];
                const readyMark = item?.available ? '✓ ' : '';
                return (
                  <option key={id} value={id}>
                    {readyMark}
                    {isJa ? meta.labelJa : meta.labelEn}
                  </option>
                );
              })}
            </select>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-400">
            {isJa ? selectedMeta.descJa : selectedMeta.descEn}
          </p>
        </>
      )}

      {/* 未導入エンジンのアプリ内ダウンロード／インストール */}
      {selectedItem?.canDownload && (
        <div className="space-y-1.5">
          {downloading ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[10px] text-indigo-200">
                <span className="truncate">{progress?.message ?? 'Installing...'}</span>
                <span className="shrink-0 font-mono">{progress?.percent ?? 0}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all"
                  style={{ width: `${progress?.percent ?? 0}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => void window.aozoraApi.cancelMorphemeInstall()}
                className="text-[10px] text-rose-300 underline hover:text-rose-200"
              >
                {isJa ? '中止' : 'Cancel'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleInstall()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              <Download className="h-3.5 w-3.5" />
              {isJa
                ? (selectedMeta.downloadLabelJa ?? '辞書をダウンロード')
                : (selectedMeta.downloadLabelEn ?? 'Download')}
            </button>
          )}
        </div>
      )}

      {selectedItem && !selectedItem.available && !selectedItem.canDownload && selectedItem.detailNote && (
        <p className="text-[10px] leading-snug text-amber-300">{selectedItem.detailNote}</p>
      )}

      {selectedItem?.available && selectedItem.detailNote && (
        <p className="text-[10px] leading-snug text-slate-400">{selectedItem.detailNote}</p>
      )}

      {selectedItem && !selectedItem.available && (
        <p className="text-[10px] text-slate-500">
          {isJa
            ? '※ 未導入の間は自動で kuromoji（内蔵）へフォールバックします。'
            : 'Automatically falls back to built-in kuromoji until installed.'}
        </p>
      )}

      {error && <p className="text-[10px] text-rose-300">{error}</p>}
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-slate-400">{label}</span>
      <span className="font-mono text-slate-200">{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-indigo-500"
    />
  </div>
);

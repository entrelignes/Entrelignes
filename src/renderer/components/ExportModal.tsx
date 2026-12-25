import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileAudio,
  FileText,
  FolderOpen,
  ListChecks,
  Loader2,
  Subtitles,
  X,
  XCircle,
} from 'lucide-react';
import {
  resolveBodyCssFontFamily,
  resolveBodyPrimaryFontName,
  resolveTranslationCssFontFamily,
  resolveTranslationPrimaryFontName,
} from '@shared/fonts';
import type {
  AozoraDocument,
  AudioCacheStats,
  AudiobookFormat,
  BookExportContentMode,
  BookExportFormat,
  BookExportRubyMode,
  DictionaryEntry,
  DisplaySettings,
  ExportAudiobookResult,
  ExportBookResult,
  ExportProgressEvent,
  LibraryBookSummary,
  SubtitleMode,
  TtsVoiceOption,
  TtsVoiceSettings,
} from '@shared/types';
import { bookLanguage } from '@shared/bookLanguage';
import { resolveBookContentMode, resolveSrtMode } from '@shared/exportModes';
import { availableTranslations } from '@shared/shownTranslations';
import { useI18n } from '../i18n';
import { oneOf, usePersistedState } from '../persistedState';
import { displayedAuthor } from '../authorDisplay';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  document: AozoraDocument;
  voiceSettings: TtsVoiceSettings;
  engineBaseUrl: string;
  voices: TtsVoiceOption[];
  dictionary: DictionaryEntry[];
  translationLang: string;
  displaySettings: DisplaySettings;
  libraryBooks: LibraryBookSummary[];
  globalDictionary: DictionaryEntry[];
}

type BatchJobStatus = 'pending' | 'running' | 'done' | 'error' | 'cancelled';

interface BatchJobState {
  id: string;
  title: string;
  author: string;
  status: BatchJobStatus;
  detail?: string;
}

function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}時間${m}分${s}秒`;
  return `${m}分${s}秒`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  document,
  voiceSettings,
  engineBaseUrl,
  voices,
  dictionary,
  translationLang,
  displaySettings,
  libraryBooks,
  globalDictionary,
}) => {
  const { locale, t } = useI18n();
  // 新しい文言は日本語と英語のみ。それ以外の言語では英語で表示する
  const tl = (ja: string, en: string) => (locale === 'ja' ? ja : en);
  const translationLangs = availableTranslations(document);
  const bookLang = bookLanguage(document);
  const displayLanguage = (code: string): string => {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
      if (name && name !== code) return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {
      // fall through
    }
    return code.toUpperCase();
  };
  const bookLangName = displayLanguage(bookLang);
  const [targetLang, setTargetLang] = useState(translationLang);
  const [exportTab, setExportTab] = usePersistedState<'audio' | 'book'>('aozora-voice:export-tab', 'audio', oneOf('audio', 'book'));
  const [outputDir, setOutputDir] = usePersistedState('aozora-voice:export-output-dir', '');
  const [format, setFormat] = usePersistedState<AudiobookFormat>('aozora-voice:export-format', 'm4b', oneOf('mp3', 'm4b', 'flac', 'wav'));
  const [speechSource, setSpeechSource] = usePersistedState<'original' | 'translation'>('aozora-voice:export-speech-source', 'original', oneOf('original', 'translation'));
  const [splitByChapter, setSplitByChapter] = usePersistedState('aozora-voice:export-split-by-chapter', false);
  const [normalizeLoudness, setNormalizeLoudness] = usePersistedState('aozora-voice:export-normalize-loudness', true);
  const [exportSrt, setExportSrt] = usePersistedState('aozora-voice:export-srt', true);
  const [srtIncludeSpeaker, setSrtIncludeSpeaker] = usePersistedState('aozora-voice:export-srt-speaker', true);
  const [srtMaxCharsPerLine, setSrtMaxCharsPerLine] = usePersistedState('aozora-voice:export-srt-max-chars', 24);
  const [srtMode, setSrtMode] = usePersistedState<SubtitleMode>('aozora-voice:export-srt-mode', 'original', oneOf('original', 'translation', 'bilingual'));
  const [srtApplyFont, setSrtApplyFont] = usePersistedState('aozora-voice:export-srt-font', true);
  const [exportCredits, setExportCredits] = usePersistedState('aozora-voice:export-credits', true);

  // 翻訳本書き出し用ステート
  const [bookFormat, setBookFormat] = usePersistedState<BookExportFormat>('aozora-voice:export-book-format', 'html', oneOf('html', 'md', 'txt'));
  const [bookContentMode, setBookContentMode] = usePersistedState<BookExportContentMode>('aozora-voice:export-book-content', 'bilingual', oneOf('translation', 'bilingual', 'original'));
  const [bookRubyMode, setBookRubyMode] = usePersistedState<BookExportRubyMode>(
    'aozora-voice:export-book-ruby',
    displaySettings.readingMode === 'romaji-ruby'
      ? 'romaji'
      : displaySettings.readingMode === 'furigana'
        ? 'furigana'
        : 'none',
    oneOf('none', 'furigana', 'romaji'),
  );
  const [includeColophon, setIncludeColophon] = usePersistedState('aozora-voice:export-book-colophon', true);
  const [bookResult, setBookResult] = useState<ExportBookResult | null>(null);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgressEvent | null>(null);
  const [result, setResult] = useState<ExportAudiobookResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 書き出さない章（除外された章の index を保持する。初期値は全章を書き出す）
  const [excludedChapters, setExcludedChapters] = useState<Set<number>>(() => new Set());
  const [cacheStats, setCacheStats] = useState<AudioCacheStats | null>(null);
  // 章ごとの分割は MP3 / M4B のときだけ（FLAC / WAV は .cue で章を伝える）
  const canSplitByChapter = format === 'mp3' || format === 'm4b';

  // 一括書き出し（ライブラリの複数作品を順番に書き出すキュー）
  const [batchSelected, setBatchSelected] = useState<Set<string>>(new Set());
  const [batchJobs, setBatchJobs] = useState<BatchJobState[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const batchCancelRef = useRef(false);

  useEffect(() => {
    setTargetLang((prev) => {
      if (translationLangs.includes(prev)) return prev;
      return translationLangs[0] ?? translationLang;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document.id, translationLangs.join('|')]);

  // 別の作品に切り替えたら、章の選択を「すべて書き出す」に戻す
  useEffect(() => {
    setExcludedChapters(new Set());
    // 前の作品の書き出し結果・進捗が残らないようにする
    setResult(null);
    setBookResult(null);
    setProgress(null);
    setError(null);
    setBatchJobs([]);
    setBatchSelected(new Set());
  }, [document.id]);

  useEffect(() => {
    if (!open) return;
    const unsubscribe = window.aozoraApi.onExportProgress((ev) => {
      setProgress(ev);
    });
    return () => unsubscribe();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void window.aozoraApi
      .getAudioCacheStats()
      .then(setCacheStats)
      .catch(() => setCacheStats(null));
  }, [open]);

  if (!open) return null;

  const targetLangName = displayLanguage(targetLang);
  const effectiveSpeechSource =
    speechSource === 'translation' && translationLangs.includes(targetLang)
      ? 'translation'
      : 'original';
  const effectiveBookContentMode = resolveBookContentMode(bookContentMode, translationLangs);
  const effectiveSrtMode = resolveSrtMode(srtMode, translationLangs);

  // 書き出せる章の一覧（導入部分は index 0）
  const chapterOptions: Array<{ index: number; title: string }> = [
    ...(document.lines.some((l) => l.chapterIndex === 0)
      ? [{ index: 0, title: tl('導入', 'Introduction') }]
      : []),
    ...document.chapters.map((c) => ({ index: c.index, title: c.title })),
  ];

  const refreshCacheStats = async () => {
    try {
      setCacheStats(await window.aozoraApi.getAudioCacheStats());
    } catch {
      setCacheStats(null);
    }
  };

  const handleClearCache = async () => {
    const message = tl(
      '音声キャッシュを削除しますか？\n次回の書き出しで、音声を作り直します。',
      'Delete the audio cache? Audio will be generated again next time.',
    );
    if (!window.confirm(message)) return;
    await window.aozoraApi.clearAudioCache();
    await refreshCacheStats();
  };

  const handleSelectDir = async () => {
    const dir = await window.aozoraApi.selectOutputDirectory();
    if (dir) setOutputDir(dir);
  };

  const handleStartExport = async () => {
    if (!outputDir) {
      const dir = await window.aozoraApi.selectOutputDirectory();
      if (!dir) return;
      setOutputDir(dir);
      await runExport(dir);
      return;
    }
    await runExport(outputDir);
  };

  const runExport = async (targetDir: string) => {
    const selectedChapterIndices = chapterOptions
      .map((o) => o.index)
      .filter((i) => !excludedChapters.has(i));
    if (selectedChapterIndices.length === 0) {
      setError(tl('書き出す章を1つ以上選んでください。', 'Select at least one chapter to export.'));
      return;
    }
    const allChaptersSelected = selectedChapterIndices.length === chapterOptions.length;
    const selectedLineCount = document.lines.filter((l) =>
      selectedChapterIndices.includes(l.chapterIndex),
    ).length;

    setExporting(true);
    setError(null);
    setResult(null);
    setProgress({
      phase: 'synthesizing',
      current: 0,
      total: selectedLineCount,
      cachedHits: 0,
      message: '書き出しを準備しています...',
    });

    const voiceLabels: Record<string, string> = {};
    for (const v of voices) {
      voiceLabels[v.id] = v.label;
    }

    try {
      const res = await window.aozoraApi.exportAudiobook({
        document,
        voiceSettings,
        engineBaseUrl,
        voiceLabels,
        dictionary,
        outputDir: targetDir,
        format,
        chapterIndices: allChaptersSelected ? undefined : selectedChapterIndices,
        speechSource: effectiveSpeechSource,
        splitByChapter: splitByChapter && canSplitByChapter,
        normalizeLoudness,
        exportSrt,
        srtIncludeSpeaker,
        // 入力欄の範囲（10〜60文字）を超えた値は範囲内に収める
        srtMaxCharsPerLine: Math.min(60, Math.max(10, Math.round(srtMaxCharsPerLine) || 24)),
        srtMode: effectiveSrtMode,
        translationLang: targetLang,
        exportCredits,
        srtApplyFont,
        bodyFontFamily: resolveBodyPrimaryFontName(displaySettings),
        translationFontFamily: resolveTranslationPrimaryFontName(displaySettings),
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '書き出し中にエラーが発生しました。');
    } finally {
      setExporting(false);
      void refreshCacheStats();
    }
  };

  const handleStartBookExport = async () => {
    let targetDir = outputDir;
    if (!targetDir) {
      const dir = await window.aozoraApi.selectOutputDirectory();
      if (!dir) return;
      setOutputDir(dir);
      targetDir = dir;
    }

    setExporting(true);
    setError(null);
    setBookResult(null);
    try {
      const res = await window.aozoraApi.exportBook({
        document,
        outputDir: targetDir,
        format: bookFormat,
        contentMode: effectiveBookContentMode,
        translationLang: targetLang,
        includeColophon,
        rubyMode: bookFormat === 'html' ? bookRubyMode : 'none',
        bodyFontFamily: resolveBodyCssFontFamily(displaySettings),
        translationFontFamily: resolveTranslationCssFontFamily(displaySettings),
        dictionary,
      });
      setBookResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '本の書き出しに失敗しました。');
    } finally {
      setExporting(false);
    }
  };

  const handleCancel = async () => {
    await window.aozoraApi.cancelExportAudiobook();
  };

  const handleStartBatch = async () => {
    if (batchSelected.size === 0) {
      setError(tl('一括書き出しする作品を1つ以上選んでください。', 'Select at least one book for batch export.'));
      return;
    }
    if (!outputDir) {
      const dir = await window.aozoraApi.selectOutputDirectory();
      if (!dir) return;
      setOutputDir(dir);
      await runBatchExport(dir);
      return;
    }
    await runBatchExport(outputDir);
  };

  // 選択されたライブラリ作品を、現在の音声設定のまま1冊ずつ順番に書き出す。
  // 作品はアプリに読み込まず、保存データから直接書き出すので、開いている作品は切り替わらない。
  const runBatchExport = async (targetDir: string) => {
    const books = libraryBooks.filter((b) => batchSelected.has(b.id));
    if (books.length === 0) return;

    batchCancelRef.current = false;
    setBatchRunning(true);
    setExporting(true);
    setError(null);
    setResult(null);
    setProgress(null);
    setBatchJobs(
      books.map((b) => ({ id: b.id, title: b.title, author: b.author, status: 'pending' as BatchJobStatus })),
    );

    const voiceLabels: Record<string, string> = {};
    for (const v of voices) {
      voiceLabels[v.id] = v.label;
    }
    const updateJob = (id: string, patch: Partial<BatchJobState>) =>
      setBatchJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));

    try {
      for (const book of books) {
        if (batchCancelRef.current) {
          updateJob(book.id, { status: 'cancelled' });
          continue;
        }
        updateJob(book.id, { status: 'running' });
        try {
          let jobDocument: AozoraDocument;
          let jobVoiceSettings: TtsVoiceSettings;
          let jobDictionary: DictionaryEntry[];
          if (book.id === document.id) {
            // 開いている作品は、未保存の変更も含めて今の状態で書き出す
            jobDocument = document;
            jobVoiceSettings = voiceSettings;
            jobDictionary = dictionary;
          } else {
            const project = await window.aozoraApi.loadLibraryBook(book.id);
            // 作品を読み込んでいる間に中止が押された場合は、書き出しを始めない
            if (batchCancelRef.current) {
              updateJob(book.id, { status: 'cancelled' });
              continue;
            }
            jobDocument = project.document;
            // 作品を開いたときと同じ規則: 保存時のエンジンが現在のエンジンと
            // 一致する場合だけ、登場人物ごとの声割り当てを引き継ぐ
            const engineMatches = !project.engine || project.engine === voiceSettings.engine;
            jobVoiceSettings = {
              ...voiceSettings,
              characterVoiceMap: engineMatches ? (project.characterVoiceMap ?? {}) : {},
            };
            // 辞書は「作品専用を優先し、全作品共通で補う」2層マージ
            const projectDict = Array.isArray(project.dictionary) ? project.dictionary : [];
            const projectSurfaces = new Set(projectDict.map((e) => e.surface));
            jobDictionary = [
              ...projectDict,
              ...globalDictionary.filter((e) => !projectSurfaces.has(e.surface)),
            ];
          }

          const res = await window.aozoraApi.exportAudiobook({
            document: jobDocument,
            voiceSettings: jobVoiceSettings,
            engineBaseUrl,
            voiceLabels,
            dictionary: jobDictionary,
            outputDir: targetDir,
            format,
            speechSource: effectiveSpeechSource,
            splitByChapter: splitByChapter && canSplitByChapter,
            normalizeLoudness,
            exportSrt,
            srtIncludeSpeaker,
            srtMaxCharsPerLine: Math.min(60, Math.max(10, Math.round(srtMaxCharsPerLine) || 24)),
            srtMode: resolveSrtMode(srtMode, availableTranslations(jobDocument)),
            translationLang: targetLang,
            exportCredits,
            srtApplyFont,
            bodyFontFamily: resolveBodyPrimaryFontName(displaySettings),
            translationFontFamily: resolveTranslationPrimaryFontName(displaySettings),
          });

          if (res.cancelled) {
            updateJob(book.id, { status: 'cancelled' });
            // キャンセルされたら後続のジョブも止める
            batchCancelRef.current = true;
          } else if (res.success) {
            updateJob(book.id, {
              status: 'done',
              detail: `${res.audioFiles.length} files / ${formatDuration(res.totalDurationMs)}`,
            });
          } else {
            updateJob(book.id, { status: 'error', detail: res.error ?? 'unknown error' });
          }
        } catch (err) {
          updateJob(book.id, {
            status: 'error',
            detail: err instanceof Error ? err.message : String(err),
          });
        }
      }
    } finally {
      setBatchRunning(false);
      setExporting(false);
      void refreshCacheStats();
    }
  };

  const handleCancelBatch = async () => {
    batchCancelRef.current = true;
    await window.aozoraApi.cancelExportAudiobook();
  };

  const percent =
    progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div data-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        {/* ヘッダ */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
              <FileAudio className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">{t('export.title')}</h3>
              <p className="text-[11px] text-slate-400">
                {document.title}（{displayedAuthor(document.author, t)}） /{' '}
                {t('editor.totalLines', { count: document.lines.length })}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 書き出し種別タブ */}
        <div className="grid grid-cols-2 border-b border-slate-800 bg-slate-950/60 p-1.5 text-xs">
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              setExportTab('audio');
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold transition ${
              exportTab === 'audio'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileAudio className="h-3.5 w-3.5" />
            {t('export.tabAudio')}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              setExportTab('book');
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 font-semibold transition ${
              exportTab === 'book'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            {t('export.tabBook')}
          </button>
        </div>

        {/* 本体 */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {/* 出力先フォルダ */}
          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-300">{t('export.outputDir')}</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={outputDir}
                readOnly
                placeholder={t('export.outputDirPlaceholder')}
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500"
              />
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleSelectDir()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
                {t('export.selectDir')}
              </button>
            </div>
          </div>

          {exportTab === 'book' ? (
            <>
              {/* 翻訳本・電子書籍出力設定 */}
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="font-semibold text-slate-200">{t('export.bookFormat')}</div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['html', 'export.bookHtmlTitle', 'export.bookHtmlDesc'],
                      ['md', 'export.bookMdTitle', 'export.bookMdDesc'],
                      ['txt', 'export.bookTxtTitle', 'export.bookTxtDesc'],
                    ] as const
                  ).map(([fmt, titleKey, descKey]) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={exporting}
                      onClick={() => setBookFormat(fmt)}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        bookFormat === fmt
                          ? 'border-sky-500 bg-sky-950/40 text-sky-200'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-bold">{t(titleKey)}</div>
                      <div className="mt-0.5 text-[10px] leading-snug opacity-80">{t(descKey)}</div>
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <span className="text-slate-400">{t('export.bookContentMode')}</span>
                  <select
                    value={effectiveBookContentMode}
                    disabled={exporting}
                    onChange={(e) => setBookContentMode(e.target.value as BookExportContentMode)}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                  >
                    <option value="bilingual" disabled={translationLangs.length === 0}>
                      {t('export.bookModeBilingual', {
                        original: bookLangName,
                        lang: targetLangName,
                      })}
                    </option>
                    <option value="translation" disabled={translationLangs.length === 0}>
                      {t('export.bookModeTranslation', { lang: targetLangName })}
                    </option>
                    <option value="original">{t('export.bookModeOriginal', { lang: bookLangName })}</option>
                  </select>
                  {effectiveBookContentMode !== 'original' && translationLangs.length > 0 && (
                    <select
                      value={targetLang}
                      disabled={exporting}
                      aria-label={t('export.translationLanguage')}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                    >
                      {translationLangs.map((lang) => (
                        <option key={lang} value={lang}>
                          {displayLanguage(lang)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {bookFormat === 'html' && effectiveBookContentMode !== 'translation' && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-slate-400">
                      {locale === 'ja' ? '日本語ルビ:' : 'Japanese Ruby:'}
                    </span>
                    <select
                      value={bookRubyMode}
                      disabled={exporting}
                      onChange={(e) => setBookRubyMode(e.target.value as BookExportRubyMode)}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                    >
                      <option value="none">{locale === 'ja' ? 'ルビなし' : 'None'}</option>
                      <option value="romaji">
                        {locale === 'ja' ? 'ローマ字ルビ付き (0.78em)' : 'Romaji Ruby (0.78em)'}
                      </option>
                      <option value="furigana">
                        {locale === 'ja' ? 'ふりがなルビ付き' : 'Furigana Ruby'}
                      </option>
                    </select>
                  </div>
                )}

                <label className="flex cursor-pointer items-start gap-2 pt-1 text-slate-300">
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={includeColophon}
                    onChange={(e) => setIncludeColophon(e.target.checked)}
                    className="mt-0.5 accent-sky-500"
                  />
                  <span className="leading-relaxed">{t('export.bookColophon')}</span>
                </label>
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-rose-200">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {bookResult?.success && (
                <div className="space-y-2 rounded-xl border border-sky-500/40 bg-sky-950/30 p-3.5">
                  <div className="flex items-center gap-2 font-semibold text-sky-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {t('export.bookDone', {
                        translated: bookResult.translatedLines,
                        total: bookResult.totalLines,
                      })}
                    </span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-300">
                    📖 {bookResult.bookFile}
                  </div>
                  <button
                    type="button"
                    onClick={() => void window.aozoraApi.openFolderInExplorer(bookResult.outputDir)}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {t('export.openFolder')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
          {/* オーディオ設定 */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="font-semibold text-slate-200">{t('export.audioSettings')}</div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('m4b')}
                className={`rounded-lg border p-2.5 text-left transition ${
                  format === 'm4b'
                    ? 'border-emerald-500 bg-emerald-950/40 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-bold">{t('export.m4bTitle')}</div>
                <div className="mt-0.5 text-[11px] opacity-80">{t('export.m4bDesc')}</div>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('mp3')}
                className={`rounded-lg border p-2.5 text-left transition ${
                  format === 'mp3'
                    ? 'border-emerald-500 bg-emerald-950/40 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-bold">{t('export.mp3Title')}</div>
                <div className="mt-0.5 text-[11px] opacity-80">{t('export.mp3Desc')}</div>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('flac')}
                className={`rounded-lg border p-2.5 text-left transition ${
                  format === 'flac'
                    ? 'border-emerald-500 bg-emerald-950/40 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-bold">FLAC</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  {tl('無圧縮（音質劣化なし）。章は .cue ファイルで伝えます', 'Lossless. Chapters go in a .cue file')}
                </div>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('wav')}
                className={`rounded-lg border p-2.5 text-left transition ${
                  format === 'wav'
                    ? 'border-emerald-500 bg-emerald-950/40 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-bold">WAV</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  {tl('無圧縮。編集ソフトで使いやすい形式。章は .cue ファイルで伝えます', 'Uncompressed, easy to edit. Chapters go in a .cue file')}
                </div>
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">{t('export.speechText')}</span>
                <select
                  value={effectiveSpeechSource === 'original' ? 'original' : targetLang}
                  disabled={exporting}
                  onChange={(e) => {
                    if (e.target.value === 'original') {
                      setSpeechSource('original');
                    } else {
                      setSpeechSource('translation');
                      setTargetLang(e.target.value);
                    }
                  }}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                >
                  <option value="original">
                    {t('export.speechOriginal', { lang: bookLangName })}
                  </option>
                  {translationLangs.map((lang) => (
                    <option key={lang} value={lang}>
                      {t('export.speechTranslation', { lang: displayLanguage(lang) })}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={normalizeLoudness}
                  onChange={(e) => setNormalizeLoudness(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>{t('export.normalize')}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  disabled={
                    exporting ||
                    document.chapters.length < 2 ||
                    !canSplitByChapter
                  }
                  checked={splitByChapter && canSplitByChapter}
                  onChange={(e) => setSplitByChapter(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span className={document.chapters.length < 2 ? 'text-slate-500' : ''}>
                  {t('export.splitChapter', { count: document.chapters.length })}
                </span>
              </label>
            </div>
          </div>

          {/* 書き出す章 */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-200">{tl('書き出す章', 'Chapters to export')}</div>
              <button
                type="button"
                disabled={exporting || excludedChapters.size === 0}
                onClick={() => setExcludedChapters(new Set())}
                className="text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-40"
              >
                {tl('すべて選ぶ', 'Select all')}
              </button>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
              {chapterOptions.map((opt) => (
                <label
                  key={opt.index}
                  className="flex cursor-pointer items-center gap-2 text-slate-300"
                >
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={!excludedChapters.has(opt.index)}
                    onChange={(e) =>
                      setExcludedChapters((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) {
                          next.delete(opt.index);
                        } else {
                          next.add(opt.index);
                        }
                        return next;
                      })
                    }
                    className="accent-emerald-500"
                  />
                  <span className="truncate">{opt.title}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 一括書き出し（ライブラリの複数作品を順番に） */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <ListChecks className="h-4 w-4 text-emerald-400" />
                {tl('一括書き出し（ライブラリ）', 'Batch export (Library)')}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={exporting || libraryBooks.length === 0}
                  onClick={() => setBatchSelected(new Set(libraryBooks.map((b) => b.id)))}
                  className="text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-40"
                >
                  {tl('すべて選ぶ', 'Select all')}
                </button>
                <button
                  type="button"
                  disabled={exporting || batchSelected.size === 0}
                  onClick={() => setBatchSelected(new Set())}
                  className="text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-40"
                >
                  {tl('選択を解除', 'Clear')}
                </button>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              {tl(
                '選んだ作品を、上の音声設定のまま1冊ずつ順番に書き出します（全章対象）。開いている作品は切り替わりません。',
                'Exports the selected books one by one with the audio settings above (all chapters). The open book is not switched.',
              )}
            </p>
            {libraryBooks.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                {tl('ライブラリに保存された作品がありません。', 'No books saved in the library yet.')}
              </p>
            ) : (
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {libraryBooks.map((book) => {
                  const job = batchJobs.find((j) => j.id === book.id);
                  return (
                    <div key={book.id} className="flex items-center gap-2">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-slate-300">
                        <input
                          type="checkbox"
                          disabled={exporting}
                          checked={batchSelected.has(book.id)}
                          onChange={(e) =>
                            setBatchSelected((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) {
                                next.add(book.id);
                              } else {
                                next.delete(book.id);
                              }
                              return next;
                            })
                          }
                          className="accent-emerald-500"
                        />
                        <span className="truncate">
                          {book.title}（{displayedAuthor(book.author, t)}）
                          {book.id === document.id && (
                            <span className="ml-1 text-[10px] text-indigo-300">
                              {tl('開いている作品', 'open now')}
                            </span>
                          )}
                        </span>
                      </label>
                      {job && (
                        <span className="flex shrink-0 items-center gap-1 text-[11px]">
                          {job.status === 'running' && (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                              <span className="text-indigo-300">{tl('書き出し中', 'Exporting')}</span>
                            </>
                          )}
                          {job.status === 'done' && (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              <span className="text-emerald-300">{job.detail}</span>
                            </>
                          )}
                          {job.status === 'error' && (
                            <>
                              <XCircle className="h-3.5 w-3.5 text-rose-400" />
                              <span className="max-w-44 truncate text-rose-300" title={job.detail}>
                                {job.detail}
                              </span>
                            </>
                          )}
                          {job.status === 'cancelled' && (
                            <span className="text-slate-400">{tl('中止', 'Cancelled')}</span>
                          )}
                          {job.status === 'pending' && (
                            <span className="text-slate-500">{tl('待機中', 'Queued')}</span>
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              {batchRunning ? (
                <button
                  type="button"
                  onClick={() => void handleCancelBatch()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {tl('キューを中止', 'Stop queue')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={exporting || batchSelected.size === 0}
                  onClick={() => void handleStartBatch()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  {tl('一括書き出しを開始', 'Start batch export')}
                  {batchSelected.size > 0 && ` (${batchSelected.size})`}
                </button>
              )}
            </div>
          </div>

          {/* 音声キャッシュ */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div>
              <div className="font-semibold text-slate-200">{tl('音声キャッシュ', 'Audio cache')}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {cacheStats
                  ? `${cacheStats.fileCount} ${tl('件', 'files')} / ${formatBytes(cacheStats.totalBytes)}`
                  : '—'}
              </div>
            </div>
            <button
              type="button"
              disabled={exporting || !cacheStats || cacheStats.fileCount === 0}
              onClick={() => void handleClearCache()}
              className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              {tl('キャッシュを削除', 'Clear cache')}
            </button>
          </div>

          {/* 字幕（.srt）＆クレジット設定 */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-200">
                <input
                  type="checkbox"
                  disabled={exporting}
                  checked={exportSrt}
                  onChange={(e) => setExportSrt(e.target.checked)}
                  className="accent-indigo-500"
                />
                <Subtitles className="h-4 w-4 text-indigo-400" />
                <span>{t('export.srtToggle')}</span>
              </label>
            </div>

            {exportSrt && (
              <div className="space-y-2.5 border-t border-slate-800/80 pt-2.5 pl-6">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                    <input
                      type="checkbox"
                      disabled={exporting}
                      checked={srtIncludeSpeaker}
                      onChange={(e) => setSrtIncludeSpeaker(e.target.checked)}
                      className="accent-indigo-500"
                    />
                    {t('export.srtSpeaker')}
                  </label>

                  <label className="flex items-center gap-1.5 text-slate-300">
                    <span>{t('export.srtMaxChars')}</span>
                    <input
                      type="number"
                      min={10}
                      max={60}
                      disabled={exporting}
                      value={srtMaxCharsPerLine}
                      onChange={(e) => setSrtMaxCharsPerLine(Number(e.target.value) || 24)}
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-center text-slate-100"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-400">{t('export.srtModeLabel')}</span>
                  <select
                    value={effectiveSrtMode}
                    disabled={exporting}
                    onChange={(e) => setSrtMode(e.target.value as SubtitleMode)}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                  >
                    <option value="original">
                      {t('export.srtOriginal', { lang: bookLangName })}
                    </option>
                    <option value="translation" disabled={translationLangs.length === 0}>
                      {t('export.srtTranslation', { lang: targetLangName })}
                    </option>
                    <option value="bilingual" disabled={translationLangs.length === 0}>
                      {t('export.srtBilingual', {
                        original: bookLangName,
                        lang: targetLangName,
                      })}
                    </option>
                  </select>
                  {effectiveSrtMode !== 'original' && translationLangs.length > 0 && (
                    <select
                      value={targetLang}
                      disabled={exporting}
                      aria-label={t('export.translationLanguage')}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                    >
                      {translationLangs.map((lang) => (
                        <option key={lang} value={lang}>
                          {displayLanguage(lang)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={srtApplyFont}
                    onChange={(e) => setSrtApplyFont(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  <span>
                    {locale === 'ja'
                      ? `選択中のフォントを字幕に埋め込む (<font face="...">: ${resolveBodyPrimaryFontName(displaySettings)})`
                      : `Embed selected font in .srt (<font face="...">: ${resolveBodyPrimaryFontName(displaySettings)})`}
                  </span>
                </label>
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 border-t border-slate-800/80 pt-2.5 text-slate-300">
              <input
                type="checkbox"
                disabled={exporting}
                checked={exportCredits}
                onChange={(e) => setExportCredits(e.target.checked)}
                className="accent-indigo-500"
              />
              <FileText className="h-3.5 w-3.5 text-slate-400" />
              <span>{t('export.creditsToggle')}</span>
            </label>
          </div>

          {/* 進捗表示 */}
          {progress && (
            <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-indigo-950/30 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-indigo-200">{progress.message}</span>
                <span className="font-mono text-indigo-300">{percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <div className="text-[11px] text-slate-400">
                {t('export.cacheInfo', { hits: progress.cachedHits })}
              </div>
            </div>
          )}

          {/* エラー表示 */}
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-rose-200">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* 完了サマリー */}
          {result?.success && (
            <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3.5">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {t('export.doneSummary', {
                    duration: formatDuration(result.totalDurationMs),
                    hits: result.cachedHits,
                  })}
                </span>
              </div>
              <ul className="space-y-0.5 text-[11px] text-slate-300">
                {result.audioFiles.slice(0, 3).map((f) => (
                  <li key={f} className="truncate font-mono">
                    🎵 {f}
                  </li>
                ))}
                {result.audioFiles.length > 3 && (
                  <li className="text-slate-400">+{result.audioFiles.length - 3} files</li>
                )}
                {result.srtFile && <li className="truncate font-mono">📝 {result.srtFile}</li>}
                {result.creditsFile && (
                  <li className="truncate font-mono">📄 {result.creditsFile}</li>
                )}
              </ul>
              <button
                type="button"
                onClick={() => void window.aozoraApi.openFolderInExplorer(result.outputDir)}
                className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {t('export.openFolder')}
              </button>
            </div>
          )}
            </>
          )}
        </div>

        {/* フッタ */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3.5">
          {exporting && exportTab === 'audio' ? (
            <button
              type="button"
              onClick={() => void (batchRunning ? handleCancelBatch() : handleCancel())}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              <XCircle className="h-3.5 w-3.5" />
              {t('export.cancel')}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={exporting}
                onClick={onClose}
                className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 disabled:opacity-50"
              >
                {t('export.close')}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() =>
                  void (exportTab === 'book' ? handleStartBookExport() : handleStartExport())
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  exportTab === 'book'
                    ? 'bg-sky-600 hover:bg-sky-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {exportTab === 'book' ? t('export.bookStart') : t('export.start')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

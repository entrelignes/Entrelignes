import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BookOpen,
  Bookmark as BookmarkIcon,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Eye,
  Globe,
  GripVertical,
  Headphones,
  HelpCircle,
  Languages,
  Loader2,
  BookMarked,
  Maximize2,
  Mic,
  Minimize2,
  Moon,
  NotebookText,
  Package,
  Pause,
  Play,
  Repeat1,
  RotateCcw,
  Save,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { applyPreparedDictionaryKeepingRuby, prepareDictionary } from '@shared/aozoraParser';
import {
  applyDictionaryToMorphemes,
  applyRubyHintsAndDictionary,
} from '@shared/morphemeDictionary';
import {
  FONT_PRESETS,
  resolveBodyCssFontFamily,
  resolveTranslationCssFontFamily,
} from '@shared/fonts';
import { getLocalizedCharacterName } from '@shared/ttsEngineLocales';
import { computeVocabLevel } from '@shared/vocabLevel';
import { bookLanguage, isJapaneseBook } from '@shared/bookLanguage';
import {
  availableTranslations,
  moveShown,
  resolveShown,
  toggleShown,
} from '@shared/shownTranslations';
import {
  dictionaryFormLabel,
  lookupLearnerPitchForToken,
  learnerGloss,
  lookupLearnerWordForToken,
  trimGlossSenses,
  type LearnerPitch,
} from '@shared/learnerDict';
import { EuroHoverText } from './EuroHoverText';
import { PitchAccentView, pitchPatternLabel } from './PitchAccentView';
import {
  computeTextDifficulty,
  isFuriganaLevel,
  needsFurigana,
  type FuriganaLevel,
} from '@shared/kanjiLevels';
import {
  BOOKMARK_COLORS,
  BOOKMARK_COLOR_HEX,
  BOOKMARK_NOTE_MAX,
  displayMachineName,
  isBookmarkColor,
  makeExcerpt,
  resolveBookmarkLine,
  type Bookmark,
  type BookmarkColor,
  type ReadingPosition,
} from '@shared/bookmarks';
import type {
  AozoraDocument,
  BookImage,
  CastCharacter,
  DictionaryEntry,
  DisplaySettings,
  FontPresetId,
  FontSizeId,
  MorphemeToken,
  PracticeMode,
  ReadingDisplayMode,
  ScriptLine,
  SleepTimerMode,
  WorkLevelInfo,
} from '@shared/types';
import { UI_LOCALES, useI18n, type MessageKey, type UiLocale } from '../i18n';
import { usePersistedState } from '../persistedState';
import { SpeakWordContext } from '../speakWordContext';
import { useHoverTip } from '../useHoverTip';
import { normalizeTheme } from '../themes';
import { ThemeSwatches } from './ThemeSwatches';
import { BookNotesPanel } from './BookNotesPanel';
import type { PendingNoteDraft } from '@shared/noteDraft';
import { BookmarksPanel } from './BookmarksPanel';
import { scrollToRow } from '../scrollToRow';
import { displayedAuthor } from '../authorDisplay';
import { JapaneseGlossContext } from '../japaneseGlossContext';
import { hoverGlossPreference } from '@shared/hoverGloss';

export interface PrepareAudioState {
  running: boolean;
  done: number;
  total: number;
  cached: number;
  errors: number;
}

export interface BookJobProgress {
  message: string;
  percent: number | null;
  details?: string;
}

interface ScriptEditorProps {
  document: AozoraDocument | null;
  dictionary: DictionaryEntry[];
  displaySettings: DisplaySettings;
  onDisplaySettingsChange: (next: DisplaySettings) => void;
  bookmarks?: Bookmark[];
  libraryPositions?: ReadingPosition[];
  furtherPosition?: ReadingPosition | null;
  onDismissFurtherPosition?: () => void;
  onGoToFurtherPosition?: () => void;
  onSaveBookmark?: (bookmark: Bookmark) => Promise<Bookmark> | void;
  onDeleteBookmark?: (id: string) => void;
  onGoToLine?: (lineIndex: number) => void;
  onRefreshBookmarks?: () => void;
  lineRequest?: { bookId: string; lineIndex: number; nonce: number } | null;
  characters: CastCharacter[];
  playingIndex: number | null;
  bookmarkIndex: number | null;
  synthesizingIndex: number | null;
  isContinuousPlaying: boolean;
  isPaused: boolean;
  repeatSingleLine: boolean;
  onToggleRepeatSingleLine: () => void;
  onPlaySingleLine: (index: number) => void;
  /** カードの数字ボタン: その行だけを count 回、間をあけて繰り返し再生する */
  onPlayLineRepeat: (index: number, count: number) => void;
  onStartContinuous: (startIndex: number) => void;
  onTogglePause: () => void;
  onStop: () => void;
  /** 再生音量（0〜1） */
  playbackVolume: number;
  onPlaybackVolumeChange: (volume: number) => void;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number | null;
  onSleepTimerChange: (mode: SleepTimerMode) => void;
  compactMode: boolean;
  onToggleCompactMode: () => void;
  practiceMode: PracticeMode;
  onPracticeModeChange: (mode: PracticeMode) => void;
  /** リピーティング練習で再生中の行の残り回数（現在の回を含む）。再生中でなければ null */
  practiceRemaining: number | null;
  /** 「あなたの番」の間の表示。待っていなければ null */
  practicePause: {
    lineIndex: number;
    pass: number;
    total: number;
    durationMs: number;
  } | null;
  onUpdateLineReading: (lineId: string, customReading: string | undefined) => void;
  onUpdateLineTranslation: (lineId: string, lang: string, text: string) => void;
  onUpdateLineCharacter: (lineId: string, character: string) => void;
  onOpenExportModal: () => void;
  prepareAudio: PrepareAudioState | null;
  prepareAudioNotice?: string | null;
  bookJobRunning?: boolean;
  bookJobProgress?: BookJobProgress | null;
  translatingLangs?: string[];
  onStopBookJob?: () => void;
  onPrepareAudio: () => void;
  onCancelPrepareAudio: () => void;
  onOpenBookWizard: () => void;
  onOpenBookSettings: () => void;
  onOpenSplitBook: () => void;
  onExportPackage: () => void;
  onRemoveFromLibrary: () => void;
  hasUnsavedChanges: boolean;
  savingLibrary: boolean;
  speedScale: number;
  onSpeedScaleChange: (speed: number) => void;
  loadingDoc?: boolean;
  morphemeRevision?: number;
  onSaveToLibrary: () => void;
  onOpenHelp: () => void;
  onOpenSettings: (section?: 'voices' | 'ai' | 'reading') => void;
  onReturnToLibrary: () => void;
  vocabCount: number;
  onOpenVocab: () => void;
  onOpenExternalUrl?: (url: string) => void;
  /** ホバーした単語の読み上げ（読み仮名の短文を渡す） */
  onSpeakWord?: (speechText: string) => Promise<void>;
  onPendingNoteDraftChange?: (draft: PendingNoteDraft | null) => void;
  onFlushPendingNoteDraft?: () => Promise<boolean>;
}

/**
 * ホバー単語の読み上げコールバック。本文カードのmemo比較を崩さないよう、
 * propsのバケツリレーではなくcontextでRubyTokensまで届ける
 */

/**
 * 解析結果の表から、その行の結果だけを取り出す。
 * 本文がちょうど「constructor」などの語のとき、表に元からある仕組みを結果と取り違えて画面が壊れるのを防ぐ。
 */
function lookupTokens(
  map: Record<string, MorphemeToken[]>,
  text: string,
): MorphemeToken[] | undefined {
  return Object.prototype.hasOwnProperty.call(map, text) ? map[text] : undefined;
}

const LEGACY_FONT_SCALE: Record<FontSizeId, number> = {
  sm: 90,
  base: 100,
  lg: 110,
  xl: 130,
};

interface FontPxSizes {
  chapter: number;
  body: number;
  sub: number;
}

function displayLanguageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
    if (name && name !== code) {
      return name.charAt(0).toUpperCase() + name.slice(1);
    }
  } catch {
    // fall through
  }
  return code.toUpperCase();
}

const READING_MODES: Array<{ id: ReadingDisplayMode; labelKey: MessageKey }> = [
  { id: 'plain', labelKey: 'editor.readingMode.plain' },
  { id: 'romaji-ruby', labelKey: 'editor.readingMode.romaji-ruby' },
  { id: 'furigana', labelKey: 'editor.readingMode.furigana' },
  { id: 'romaji-line', labelKey: 'editor.readingMode.romaji-line' },
];

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  document,
  dictionary,
  displaySettings,
  onDisplaySettingsChange,
  bookmarks = [],
  libraryPositions = [],
  furtherPosition = null,
  onDismissFurtherPosition,
  onGoToFurtherPosition,
  onSaveBookmark,
  onDeleteBookmark,
  onGoToLine,
  onRefreshBookmarks,
  lineRequest = null,
  characters,
  playingIndex,
  bookmarkIndex,
  synthesizingIndex,
  isContinuousPlaying,
  isPaused,
  repeatSingleLine,
  onToggleRepeatSingleLine,
  onPlaySingleLine,
  onPlayLineRepeat,
  onStartContinuous,
  onTogglePause,
  onStop,
  playbackVolume,
  onPlaybackVolumeChange,
  sleepTimerMode,
  sleepRemainingSec,
  onSleepTimerChange,
  compactMode,
  onToggleCompactMode,
  practiceMode,
  onPracticeModeChange,
  practiceRemaining,
  practicePause,
  onUpdateLineReading,
  onUpdateLineTranslation,
  onUpdateLineCharacter,
  onOpenExportModal,
  prepareAudio,
  prepareAudioNotice,
  bookJobRunning = false,
  bookJobProgress = null,
  translatingLangs = [],
  onStopBookJob,
  onPrepareAudio,
  onCancelPrepareAudio,
  onOpenBookWizard,
  onOpenBookSettings,
  onOpenSplitBook,
  onExportPackage,
  onRemoveFromLibrary,
  hasUnsavedChanges,
  savingLibrary,
  speedScale,
  onSpeedScaleChange,
  loadingDoc = false,
  morphemeRevision = 0,
  onSaveToLibrary,
  onOpenHelp,
  onOpenSettings,
  onReturnToLibrary,
  vocabCount,
  onOpenVocab,
  onOpenExternalUrl,
  onSpeakWord,
  onPendingNoteDraftChange,
  onFlushPendingNoteDraft,
}) => {
  const { locale, setLocale, t } = useI18n();
  const japaneseBook = isJapaneseBook(document);
  const bookLang = bookLanguage(document);
  const availableLangs = React.useMemo(
    () => availableTranslations(document),
    [document?.lines],
  );
  const [glossLangs, setGlossLangs] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    void window.aozoraApi
      .listWordDictionaries()
      .then((list) => {
        if (!current) return;
        const langs = list.filter((d) => d.src === bookLang).map((d) => d.gloss);
        // The English meanings of Japanese words are part of the learner dictionary.
        setGlossLangs(bookLang === 'ja' ? ['en', ...langs] : langs);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [bookLang]);
  const shownLangs = React.useMemo(
    () => resolveShown(displaySettings, availableLangs),
    [displaySettings, availableLangs],
  );
  const japaneseGlossLang =
    bookLang === 'ja'
      ? (hoverGlossPreference(displaySettings.hoverGlossLang, shownLangs, locale).find((lang) =>
          glossLangs.includes(lang),
        ) ?? 'en')
      : 'en';
  const [japaneseGloss, setJapaneseGloss] = useState<
    React.ContextType<typeof JapaneseGlossContext>
  >({ lang: 'en', glosses: null });
  useEffect(() => {
    let current = true;
    if (japaneseGlossLang === 'en') {
      setJapaneseGloss({ lang: 'en', glosses: null });
      return undefined;
    }
    void window.aozoraApi
      .loadWordGlosses('ja', japaneseGlossLang)
      .then((glosses) => {
        if (current) setJapaneseGloss({ lang: japaneseGlossLang, glosses });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [japaneseGlossLang]);
  const bookImages = document?.images ?? [];
  const hasPictures = bookImages.length > 0;
  const showPictures = displaySettings.showPictures !== false;
  const picturesByLine = React.useMemo(() => {
    const map = new Map<number, BookImage[]>();
    for (const image of bookImages) {
      const list = map.get(image.beforeLine);
      if (list) list.push(image);
      else map.set(image.beforeLine, [image]);
    }
    return map;
  }, [document?.images]);
  const [pictureUrls, setPictureUrls] = useState<Record<string, string | null>>({});
  const [pictureViewer, setPictureViewer] = useState<{ url: string; alt: string } | null>(null);
  const handlePictureLoaded = React.useCallback((file: string, url: string | null) => {
    setPictureUrls((prev) => (prev[file] === url ? prev : { ...prev, [file]: url }));
  }, []);
  useEffect(() => {
    setPictureUrls({});
    setPictureViewer(null);
  }, [document?.id]);
  useEffect(() => {
    if (!pictureViewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPictureViewer(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pictureViewer]);
  const renderPicturesBefore = (lineIndex: number) => {
    if (!showPictures) return null;
    const pictures = picturesByLine.get(lineIndex);
    if (!pictures?.length) return null;
    return pictures.map((picture) => (
      <BookPicture
        key={`${picture.file}-${lineIndex}`}
        bookId={document?.id ?? ''}
        picture={picture}
        url={pictureUrls[picture.file]}
        onLoaded={handlePictureLoaded}
        onOpen={setPictureViewer}
      />
    ));
  };
  const effectiveReadingMode: ReadingDisplayMode = japaneseBook
    ? displaySettings.readingMode
    : 'plain';
  // 学習者向けの新しい文言は日本語と英語のみ。それ以外の言語では英語で表示する
  const [editingReadingId, setEditingReadingId] = useState<string | null>(null);
  const [readingDraft, setReadingDraft] = useState('');
  const [editingTranslationId, setEditingTranslationId] = useState<string | null>(null);
  const [editingTranslationLang, setEditingTranslationLang] = useState('');
  const [translationDraft, setTranslationDraft] = useState('');
  const [morphemeMap, setMorphemeMap] = useState<Record<string, MorphemeToken[]>>({});
  const morphemeMapRef = useRef<Record<string, MorphemeToken[]>>(morphemeMap);
  morphemeMapRef.current = morphemeMap;
  const [analyzingMorphemes, setAnalyzingMorphemes] = useState(false);
  // 語彙レベル（全文・確定値）の保存用: 解析中フラグの立ち下がり検出と同一作品への重複保存防止
  const prevAnalyzingRef = useRef(false);
  const levelSavedKeyRef = useRef<string | null>(null);
  const [morphemeProgress, setMorphemeProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const displayWrapRef = useRef<HTMLDivElement | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesOpenByBookRef = useRef<Map<string, boolean>>(new Map());
  const [bookNotes, setBookNotes] = useState<Record<string, string>>({});
  const [noteConflictFiles, setNoteConflictFiles] = useState<string[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const hasBookNotes = Object.values(bookNotes).some((value) => value.trim().length > 0);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [bookmarkPopover, setBookmarkPopover] = useState<{
    bookmarkId: string;
    lineIndex: number;
  } | null>(null);
  const bookmarkPopoverRef = useRef<HTMLDivElement | null>(null);
  const [bookmarkNoteDraft, setBookmarkNoteDraft] = useState('');
  const [lastBookmarkColor, setLastBookmarkColor] = useState<BookmarkColor>(() => {
    try {
      const raw = localStorage.getItem('entrelignes:bookmark-color');
      return isBookmarkColor(raw) ? raw : 'red';
    } catch {
      return 'red';
    }
  });
  const [bookmarkColorDraft, setBookmarkColorDraft] = useState<BookmarkColor>(lastBookmarkColor);
  const [highlightLineIndex, setHighlightLineIndex] = useState<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToValue, setGoToValue] = useState('');
  const goToWrapRef = useRef<HTMLDivElement | null>(null);
  const goToInputRef = useRef<HTMLInputElement | null>(null);

  const rememberBookmarkColor = (color: BookmarkColor) => {
    setLastBookmarkColor(color);
    try {
      localStorage.setItem('entrelignes:bookmark-color', color);
    } catch {
      // ignore storage failures
    }
  };

  const setNotesPanelOpen = (open: boolean) => {
    if (open) {
      setBookmarksOpen(false);
      setBookmarkPopover(null);
      if (document?.id) notesOpenByBookRef.current.set(document.id, true);
      setNotesOpen(true);
      return;
    }
    void (async () => {
      const ok = (await onFlushPendingNoteDraft?.()) ?? true;
      if (!ok) return;
      if (document?.id) notesOpenByBookRef.current.set(document.id, false);
      setNotesOpen(false);
    })();
  };

  const setBookmarksPanelOpen = (open: boolean) => {
    if (open) {
      void (async () => {
        if (notesOpen) {
          const ok = (await onFlushPendingNoteDraft?.()) ?? true;
          if (!ok) return;
        }
        if (document?.id) notesOpenByBookRef.current.set(document.id, false);
        setNotesOpen(false);
        setBookmarkPopover(null);
        onRefreshBookmarks?.();
        setBookmarksOpen(true);
      })();
      return;
    }
    setBookmarksOpen(false);
  };

  const translationLanguages = availableLangs;

  useEffect(() => {
    if (!displayOpen && !menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (displayOpen && !displayWrapRef.current?.contains(target)) setDisplayOpen(false);
      if (menuOpen && !menuWrapRef.current?.contains(target)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDisplayOpen(false);
        setMenuOpen(false);
      }
    };
    window.document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [displayOpen, menuOpen]);

  // フローティング操作ウィンドウ（オールプレイ/一時停止/停止/左パネル/表示設定バー）。
  // ヘッダーを畳んだ状態でも再生操作ができるよう常時表示し、掴んで移動できる。
  // 位置は表示設定に保存する（未設定なら右下に表示）。
  const [floatPos, setFloatPos] = useState<{ x: number; y: number } | null>(() =>
    typeof displaySettings.floatingControlsX === 'number' &&
    typeof displaySettings.floatingControlsY === 'number'
      ? { x: displaySettings.floatingControlsX, y: displaySettings.floatingControlsY }
      : null,
  );
  const floatRef = useRef<HTMLDivElement | null>(null);
  const floatDragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);
  const [floatDragging, setFloatDragging] = useState(false);
  // フロートウィンドウの音量スライダー（縦）の開閉
  const [volumeOpen, setVolumeOpen] = useState(false);
  const volumeWrapRef = useRef<HTMLDivElement | null>(null);

  // 音量スライダーは外側クリックと Esc で閉じる
  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!volumeWrapRef.current?.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVolumeOpen(false);
    };
    window.document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [volumeOpen]);

  const clampFloatPos = (x: number, y: number, width: number, height: number) => ({
    x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - width)),
    y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - height)),
  });

  // ウィンドウが小さくなったときに画面外へ残らないよう寄せる
  useEffect(() => {
    const onResize = () => {
      setFloatPos((prev) => {
        if (!prev) return prev;
        const rect = floatRef.current?.getBoundingClientRect();
        return clampFloatPos(prev.x, prev.y, rect?.width ?? 280, rect?.height ?? 52);
      });
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFloatPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // ボタン・スライダー上ではドラッグを始めない（クリック・音量調整を優先する）
    if ((e.target as HTMLElement).closest('button, input, [data-float-no-drag]')) return;
    const rect = floatRef.current?.getBoundingClientRect();
    if (!rect) return;
    floatDragRef.current = {
      pointerId: e.pointerId,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setFloatDragging(true);
  };

  const handleFloatPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = floatDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    drag.moved = true;
    setFloatPos(
      clampFloatPos(e.clientX - drag.offsetX, e.clientY - drag.offsetY, drag.width, drag.height),
    );
  };

  const handleFloatPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = floatDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    floatDragRef.current = null;
    setFloatDragging(false);
    if (!drag.moved) return;
    const pos = clampFloatPos(
      e.clientX - drag.offsetX,
      e.clientY - drag.offsetY,
      drag.width,
      drag.height,
    );
    setFloatPos(pos);
    onDisplaySettingsChange({
      ...displaySettings,
      floatingControlsX: Math.round(pos.x),
      floatingControlsY: Math.round(pos.y),
    });
  };

  useEffect(() => {
    void window.aozoraApi?.listSystemFonts?.().then((fonts) => {
      if (Array.isArray(fonts) && fonts.length > 0) {
        setSystemFonts(fonts);
      }
    });
  }, []);

  // Ctrl+F 作品内検索
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = usePersistedState('aozora-voice:find-query', '');
  const [findCursor, setFindCursor] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  // 長い作品を軽くするため、画面の近くにある行だけ本格的に描く（ルビ・吹き出し・
  // 読み・翻訳など）。遠い行は本文だけの簡易表示にし、近づいたら切り替える。
  // 一度描いた行の大きさは覚えておき、簡易表示でも同じ大きさにして
  // スクロール位置がずれないようにする。
  const [nearLines, setNearLines] = useState<ReadonlySet<number>>(() => new Set());
  const lineSizesRef = useRef<Map<number, number>>(new Map());
  const lineObserverRef = useRef<IntersectionObserver | null>(null);
  const [scrollRoot, setScrollRoot] = useState<HTMLElement | null>(null);

  const lineRefs = useRef<Record<number, HTMLElement | null>>({});
  const registerLineRef = React.useCallback((index: number, el: HTMLElement | null) => {
    const prevEl = lineRefs.current[index];
    if (prevEl && prevEl !== el) lineObserverRef.current?.unobserve(prevEl);
    lineRefs.current[index] = el;
    if (el && el !== prevEl) lineObserverRef.current?.observe(el);
  }, []);
  // 縦書きの行用に、行ごとに変わらない ref 関数を使い回す
  // （描き直すたびに監視の外し・付け直しが起きないように）
  const goToLineIndex = (raw: number, notify = true) => {
    if (!document || document.lines.length === 0) return;
    const clamped = Math.max(0, Math.min(Math.trunc(raw), document.lines.length - 1));
    setHighlightLineIndex(clamped);
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightLineIndex(null);
      highlightTimerRef.current = null;
    }, 1600);
    if (notify) onGoToLine?.(clamped);
    window.setTimeout(() => {
      scrollToRow(lineRefs.current[clamped]);
    }, 20);
  };

  const findBookmarkAtLine = (lineIndex: number): Bookmark | undefined => {
    if (!document) return undefined;
    return bookmarks.find(
      (bookmark) =>
        !bookmark.deleted &&
        bookmark.bookId === document.id &&
        resolveBookmarkLine(bookmark, document.lines) === lineIndex,
    );
  };

  const openBookmarkPopover = (bookmark: Bookmark, lineIndex: number) => {
    setBookmarkPopover({ bookmarkId: bookmark.id, lineIndex });
    setBookmarkNoteDraft(bookmark.note ?? '');
    setBookmarkColorDraft(bookmark.color);
  };

  const addBookmarkAtLine = async (lineIndex: number) => {
    if (!document || !onSaveBookmark) return;
    const line = document.lines[lineIndex];
    if (!line) return;
    const now = new Date().toISOString();
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `bookmark-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const candidate: Bookmark = {
      id,
      bookId: document.id,
      bookTitle: document.title,
      bookAuthor: document.author,
      lineIndex,
      excerpt: makeExcerpt(line.displayText),
      color: lastBookmarkColor,
      createdAt: now,
      updatedAt: now,
      machine: '',
    };
    try {
      const saved = (await onSaveBookmark(candidate)) ?? candidate;
      setBookmarkPopover({ bookmarkId: saved.id, lineIndex });
      setBookmarkNoteDraft('');
      setBookmarkColorDraft(saved.color);
    } catch {
      // App reports the error in its banner.
    }
  };

  const toggleBookmarkAtLine = (lineIndex: number) => {
    const existing = findBookmarkAtLine(lineIndex);
    if (existing) {
      onDeleteBookmark?.(existing.id);
      if (bookmarkPopover?.bookmarkId === existing.id) setBookmarkPopover(null);
    } else {
      void addBookmarkAtLine(lineIndex);
    }
  };

  const handleBookmarkClick = (lineIndex: number) => {
    const existing = findBookmarkAtLine(lineIndex);
    if (existing) openBookmarkPopover(existing, lineIndex);
    else void addBookmarkAtLine(lineIndex);
  };

  const saveBookmarkPopover = async () => {
    if (!bookmarkPopover || !onSaveBookmark) return;
    const existing = bookmarks.find((bookmark) => bookmark.id === bookmarkPopover.bookmarkId);
    if (!existing) {
      setBookmarkPopover(null);
      return;
    }
    const trimmed = bookmarkNoteDraft.trim();
    try {
      await onSaveBookmark({
        ...existing,
        color: bookmarkColorDraft,
        note: trimmed ? trimmed : undefined,
      });
      rememberBookmarkColor(bookmarkColorDraft);
      setBookmarkPopover(null);
    } catch {
      // App reports the error in its banner.
    }
  };

  const removeBookmarkPopover = () => {
    if (!bookmarkPopover) return;
    onDeleteBookmark?.(bookmarkPopover.bookmarkId);
    setBookmarkPopover(null);
  };

  const verticalLineRefCallbacks = useRef<Map<number, (el: HTMLElement | null) => void>>(new Map());
  const getVerticalLineRef = React.useCallback(
    (index: number) => {
      let cb = verticalLineRefCallbacks.current.get(index);
      if (!cb) {
        cb = (el: HTMLElement | null) => registerLineRef(index, el);
        verticalLineRefCallbacks.current.set(index, cb);
      }
      return cb;
    },
    [registerLineRef],
  );
  const verticalContainerRef = useRef<HTMLDivElement | null>(null);
  const setVerticalContainer = React.useCallback((el: HTMLDivElement | null) => {
    verticalContainerRef.current = el;
    if (el) setScrollRoot(el);
  }, []);
  const setHorizontalContainer = React.useCallback((el: HTMLDivElement | null) => {
    if (el) setScrollRoot(el);
  }, []);
  const isVerticalLayout = displaySettings.writingMode === 'vertical';

  // オール再生中に本文をホイールで動かしたら一時停止する。
  // 再生中の行へ自動で戻されて、読み返したい場所を見られなくなるのを防ぐため。
  // ホイールは一度に何回も届くので、一時停止を取り消してしまわないよう
  // 一時停止の反映待ちの間は無視する（一時停止ボタンは押すたびに停止・再開が切り替わるため）。
  // 反映されたら（または念のため1.5秒たったら）待ちを解く。時間だけで区切ると、
  // 一時停止→すぐ再開→すぐホイール、のときに止まらなくなるため。
  // Ctrl+ホイール（画面の拡大縮小）は本文を動かす操作ではないので止めない。
  const wheelPausePendingRef = useRef(false);
  const wheelPauseTimerRef = useRef<number | null>(null);
  const clearWheelPausePending = React.useCallback(() => {
    wheelPausePendingRef.current = false;
    if (wheelPauseTimerRef.current !== null) {
      window.clearTimeout(wheelPauseTimerRef.current);
      wheelPauseTimerRef.current = null;
    }
  }, []);
  useEffect(() => {
    clearWheelPausePending();
  }, [isPaused, isContinuousPlaying, clearWheelPausePending]);
  useEffect(() => clearWheelPausePending, [clearWheelPausePending]);
  const pauseOnWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) return;
    if (!isContinuousPlaying || isPaused || wheelPausePendingRef.current) return;
    wheelPausePendingRef.current = true;
    wheelPauseTimerRef.current = window.setTimeout(clearWheelPausePending, 1500);
    onTogglePause();
  };

  useEffect(() => {
    if (!scrollRoot || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entering: number[] = [];
        const leaving: number[] = [];
        for (const entry of entries) {
          const idx = Number((entry.target as HTMLElement).dataset.lineIndex);
          if (!Number.isInteger(idx)) continue;
          if (entry.isIntersecting) {
            entering.push(idx);
          } else {
            leaving.push(idx);
          }
        }
        setNearLines((prev) => {
          let next: Set<number> | null = null;
          for (const idx of entering) {
            if (!prev.has(idx)) {
              next ??= new Set(prev);
              next.add(idx);
            }
          }
          for (const idx of leaving) {
            if (prev.has(idx)) {
              next ??= new Set(prev);
              next.delete(idx);
            }
          }
          return next ?? prev;
        });
        // 本格表示のまま画面から離れた行の大きさを覚える（簡易表示に切り替わる前の値）
        for (const entry of entries) {
          if (entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          if (el.dataset.lite === 'true') continue;
          const idx = Number(el.dataset.lineIndex);
          const r = entry.boundingClientRect;
          const size = isVerticalLayout ? r.width : r.height;
          if (Number.isInteger(idx) && size > 0) lineSizesRef.current.set(idx, size);
        }
      },
      // 画面の前後それぞれ約1500pxを「近い」とみなし、見える前に描き終える
      { root: scrollRoot, rootMargin: isVerticalLayout ? '0px 1500px' : '1500px 0px' },
    );
    lineObserverRef.current = observer;
    for (const el of Object.values(lineRefs.current)) {
      if (el) observer.observe(el);
    }
    return () => {
      observer.disconnect();
      if (lineObserverRef.current === observer) lineObserverRef.current = null;
    };
  }, [scrollRoot, isVerticalLayout, document?.id]);

  // 表示設定（縦横・文字の大きさ・読みや翻訳の表示など）が変わると行の大きさも変わるので、
  // 覚えた値は捨てる。描く前に捨てないと古い大きさで一度描いてしまうため、描画中に確かめる
  const lineSizesSettingsRef = useRef(displaySettings);
  if (lineSizesSettingsRef.current !== displaySettings) {
    lineSizesSettingsRef.current = displaySettings;
    lineSizesRef.current.clear();
  }

  // 作品内検索の一致行インデックス一覧（本文・読み・翻訳を対象）
  const matchedLineIndices = React.useMemo(() => {
    if (!document || !findQuery.trim()) return [];
    const q = findQuery.trim().toLowerCase();
    const hits: number[] = [];
    for (const line of document.lines) {
      const hay = [
        line.displayText,
        line.customReadingText ?? line.readingText,
        ...shownLangs.map((lang) => line.translations?.[lang] ?? ''),
      ]
        .join(' ')
        .toLowerCase();
      if (hay.includes(q)) {
        hits.push(line.index);
      }
    }
    return hits;
  }, [document, findQuery, shownLangs]);

  // Ctrl+F / Cmd+F で作品内検索を開く
  useEffect(() => {
    const onFindShortcut = (e: KeyboardEvent) => {
      // 作品一覧・書き出しなどの画面を開いている間は、後ろの検索バーを開かない
      if (window.document.querySelector('[data-modal="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (!document) return;
        e.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 10);
      } else if (e.key === 'Escape' && findOpen && !e.isComposing) {
        setFindOpen(false);
      }
    };
    window.addEventListener('keydown', onFindShortcut);
    return () => window.removeEventListener('keydown', onFindShortcut);
  }, [document, findOpen]);

  useEffect(() => {
    const id = document?.id;
    if (!id) {
      setBookNotes({});
      setNoteConflictFiles([]);
      setNotesOpen(false);
      return;
    }
    setBookNotes({});
    setNoteConflictFiles([]);
    setNotesOpen(notesOpenByBookRef.current.get(id) ?? false);
    setBookmarksOpen(false);
    setBookmarkPopover(null);
    setHighlightLineIndex(null);
    setGoToOpen(false);
  }, [document?.id]);

  useEffect(() => {
    const id = document?.id;
    // Load even while the panel is closed: the dot on the button tells that the book has notes.
    if (!id) return;
    let cancelled = false;
    const load = async () => {
      setNotesLoading(true);
      try {
        const [notes, conflicts] = await Promise.all([
          window.aozoraApi.readBookNotes(id),
          window.aozoraApi.listBookNoteConflicts?.(id).catch(() => [] as string[]) ??
            Promise.resolve([] as string[]),
        ]);
        if (!cancelled) {
          setBookNotes(notes ?? {});
          setNoteConflictFiles(conflicts ?? []);
        }
      } catch {
        // Keep whatever notes are already shown.
      } finally {
        if (!cancelled) setNotesLoading(false);
      }
    };
    void load();
    const onFocus = () => {
      void load();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [document?.id, notesOpen]);

  useEffect(() => {
    const onNotesShortcut = (e: KeyboardEvent) => {
      if (window.document.querySelector('[data-modal="true"]')) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'i') {
        if (!document) return;
        e.preventDefault();
        setNotesPanelOpen(!notesOpen);
      }
    };
    window.addEventListener('keydown', onNotesShortcut);
    return () => window.removeEventListener('keydown', onNotesShortcut);
  }, [document, notesOpen]);

  useEffect(() => {
    const onBookmarkShortcut = (e: KeyboardEvent) => {
      if (window.document.querySelector('[data-modal="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        if (e.key.toLowerCase() === 'd') {
          if (!document || document.lines.length === 0) return;
          e.preventDefault();
          const raw = playingIndex ?? bookmarkIndex ?? 0;
          const lineIndex = Math.max(0, Math.min(raw, document.lines.length - 1));
          toggleBookmarkAtLine(lineIndex);
        } else if (e.key.toLowerCase() === 'l') {
          if (!document) return;
          e.preventDefault();
          setGoToValue(String((playingIndex ?? bookmarkIndex ?? 0) + 1));
          setGoToOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onBookmarkShortcut);
    return () => window.removeEventListener('keydown', onBookmarkShortcut);
  }, [document, playingIndex, bookmarkIndex, bookmarks, bookmarkPopover, lastBookmarkColor]);

  useEffect(() => {
    if (!bookmarkPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      if (bookmarkPopoverRef.current?.contains(e.target as Node)) return;
      setBookmarkPopover(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBookmarkPopover(null);
    };
    window.document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [bookmarkPopover]);

  useEffect(() => {
    if (!goToOpen) return;
    const focusTimer = window.setTimeout(() => {
      goToInputRef.current?.focus();
      goToInputRef.current?.select();
    }, 10);
    const onPointerDown = (e: PointerEvent) => {
      if (goToWrapRef.current?.contains(e.target as Node)) return;
      setGoToOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGoToOpen(false);
    };
    window.document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [goToOpen]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    },
    [],
  );

  const saveBookNote = async (lang: string, text: string) => {
    const id = document?.id;
    if (!id) throw new Error('No document');
    await window.aozoraApi.writeBookNote(id, lang, text);
    setBookNotes((prev) => {
      const next = { ...prev };
      if (text === '') delete next[lang];
      else next[lang] = text;
      return next;
    });
  };

  // 作品が切り替わったら作品内検索クエリとレンダラー側形態素マップをクリア
  // （メインプロセス側の10,000文キャッシュは保持されるため再読み込みも高速）
  useEffect(() => {
    setFindQuery('');
    setFindCursor(0);
    morphemeMapRef.current = {};
    setMorphemeMap({});
    lineSizesRef.current.clear();
    setNearLines(new Set());
    // 編集中の読み・翻訳ドラフトも破棄する。行IDは作品ごとに同じ採番
    // （line-連番）のため、残すと別作品の同番号行に前の作品のドラフトが
    // 表示され、そのまま保存できてしまう
    setEditingReadingId(null);
    setReadingDraft('');
    setEditingTranslationId(null);
    setTranslationDraft('');
  }, [document?.id]);

  // 形態素解析エンジン切替（Sudachi ↔ kuromoji）時はレンダラー側マップをリセットして即座に再解析
  useEffect(() => {
    if (morphemeRevision === 0) return;
    morphemeMapRef.current = {};
    setMorphemeMap({});
  }, [morphemeRevision]);

  const preparedDictionary = React.useMemo(() => prepareDictionary(dictionary), [dictionary]);
  const matchedLineSet = React.useMemo(() => new Set(matchedLineIndices), [matchedLineIndices]);
  const characterMap = React.useMemo(
    () => new Map(characters.map((c) => [c.name, c])),
    [characters],
  );
  // 作品の難しさの目安（漢字の割合・漢字のレベル・文の長さから計算）
  const difficulty = React.useMemo(
    () => (document ? computeTextDifficulty(document.lines) : null),
    [document?.lines],
  );
  // 語彙レベル: 形態素解析済みの行の語について、学習者辞書の JLPT レベル分布から
  // 「そのレベルまで分かれば語彙の約9割をカバーできる」レベルを推定する（語彙ベースの目安。
  // 解析が済んだ行だけが対象なので、読み進めるにつれて精度が上がる）
  // 計算自体は全冊レベル判定バッチと共有の computeVocabLevel に委ねる
  const vocabLevel = React.useMemo(() => {
    if (!document || !japaneseBook) return null;
    const tokenLists: MorphemeToken[][] = [];
    for (const line of document.lines) {
      const tokens = lookupTokens(morphemeMap, line.displayText);
      if (tokens) tokenLists.push(tokens);
    }
    return computeVocabLevel(tokenLists);
  }, [document?.lines, morphemeMap, japaneseBook]);
  const activeFindLineIndex =
    findOpen && matchedLineIndices.length > 0 ? matchedLineIndices[findCursor] : null;

  // 検索語を変えたときだけ、カーソルを先頭に戻して最初のヒットへスクロールする。
  // （本文の編集や翻訳の進行で一致行が計算し直されるたびに、先頭へ飛び戻らないようにするため）
  useEffect(() => {
    setFindCursor(0);
    if (matchedLineIndices.length > 0) {
      scrollToRow(lineRefs.current[matchedLineIndices[0]]);
    }
    // 検索語（findQuery）が変わったときだけ動かす
  }, [findQuery]);

  // 一致行が減ったときは、カーソルが範囲外を指さないようにそろえる
  useEffect(() => {
    if (findCursor > 0 && findCursor >= matchedLineIndices.length) {
      setFindCursor(Math.max(0, matchedLineIndices.length - 1));
    }
  }, [findCursor, matchedLineIndices.length]);

  const jumpToFindMatch = (delta: number) => {
    if (matchedLineIndices.length === 0) return;
    const next = (findCursor + delta + matchedLineIndices.length) % matchedLineIndices.length;
    setFindCursor(next);
    scrollToRow(lineRefs.current[matchedLineIndices[next]]);
  };

  // 題名のローマ字ルビ用形態素解析（日本語UI以外のときのみ実行）
  useEffect(() => {
    if (!japaneseBook) return;
    if (locale === 'ja') return;
    const title = document?.title?.trim();
    if (!title || lookupTokens(morphemeMapRef.current, document!.title)) {
      return;
    }
    let cancelled = false;
    void window.aozoraApi
      .analyzeMorphemesBatch([document!.title])
      .then((analyzed) => {
        if (!cancelled && analyzed) {
          setMorphemeMap((prev) => ({ ...prev, ...analyzed }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [document?.id, document?.title, locale, morphemeRevision, japaneseBook]);

  // 形態素解析モードが選択されている場合、未解析の行をバックグラウンドで一括解析
  // （初回30行で先頭を即座に描画し、以降は60行ずつ解析＋毎チャンクUIへ描画・スクロール時間を譲る）
  useEffect(() => {
    if (!japaneseBook) {
      setAnalyzingMorphemes(false);
      setMorphemeProgress(null);
      return;
    }
    const needMorphemes =
      (effectiveReadingMode !== 'plain' &&
        (displaySettings.showReadingText || displaySettings.writingMode === 'vertical')) ||
      // マウスを乗せて読みを出すには、本文の単語分割が必要
      (Boolean(displaySettings.showHoverReading) &&
        (displaySettings.showDisplayText || displaySettings.writingMode === 'vertical'));
    if (!document || !needMorphemes) {
      setAnalyzingMorphemes(false);
      setMorphemeProgress(null);
      return;
    }

    const currentMap = morphemeMapRef.current;
    const seen = new Set<string>();
    const targets: string[] = [];
    for (const l of document.lines) {
      const txt = l.displayText;
      if (txt.trim().length > 0 && !lookupTokens(currentMap, txt) && !seen.has(txt)) {
        seen.add(txt);
        targets.push(txt);
      }
    }

    if (targets.length === 0) {
      setAnalyzingMorphemes(false);
      setMorphemeProgress(null);
      return;
    }

    let cancelled = false;
    setAnalyzingMorphemes(true);
    // 進捗バーは未解析分が確定してから出す（キャッシュ済みだけなら出さない）
    setMorphemeProgress(null);

    const yieldToBrowser = () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => {
          window.setTimeout(resolve, 16);
        });
      });

    void (async () => {
      try {
        // 保存済みキャッシュにある分は一括で受け取り、進捗バーなしで即描画する。
        // 起動のたびに全行を解析しているように見えるのを防ぐため。
        let pending = targets;
        try {
          const { cached, missing } = await window.aozoraApi.getCachedMorphemes(targets);
          if (cancelled) return;
          if (cached && Object.keys(cached).length > 0) {
            setMorphemeMap((prev) => ({ ...prev, ...cached }));
          }
          pending = missing ?? targets;
        } catch {
          pending = targets;
        }
        if (pending.length === 0) return;
        setMorphemeProgress({ done: 0, total: pending.length });
        let offset = 0;
        let chunkSize = 30;
        while (offset < pending.length) {
          if (cancelled) break;
          const chunk = pending.slice(offset, offset + chunkSize);
          offset += chunk.length;
          chunkSize = 60;
          let analyzed: Record<string, MorphemeToken[]> | null = null;
          try {
            analyzed = await window.aozoraApi.analyzeMorphemesBatch(chunk);
          } catch (err) {
            // 1 かたまりが失敗しても、残りの行の解析は続ける
            console.warn('形態素解析に失敗した行があります（続行します）', err);
          }
          if (cancelled) break;
          if (analyzed) {
            const result = analyzed;
            setMorphemeMap((prev) => ({ ...prev, ...result }));
          }
          setMorphemeProgress({ done: Math.min(offset, pending.length), total: pending.length });
          if (offset < pending.length) {
            await yieldToBrowser();
          }
        }
      } finally {
        if (!cancelled) {
          setAnalyzingMorphemes(false);
          setMorphemeProgress(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    document,
    japaneseBook,
    effectiveReadingMode,
    displaySettings.showReadingText,
    displaySettings.writingMode,
    displaySettings.showHoverReading,
    displaySettings.showDisplayText,
    morphemeRevision,
  ]);

  // 形態素解析が完了した作品は、語彙レベル（全文・確定値）を保存して全冊レベル判定の
  // サンプル推定を上書きする。作品IDは sourceUrl とカタログURL（XHTML / テキストZIP）の
  // 完全一致でのみ特定し、特定できなければ保存しない（タイトル等からの推測はしない）。
  useEffect(() => {
    const wasAnalyzing = prevAnalyzingRef.current;
    prevAnalyzingRef.current = analyzingMorphemes;
    if (!wasAnalyzing || analyzingMorphemes) return;
    if (!document || document.sourceType !== 'aozora-url' || !document.sourceUrl) return;
    if (!vocabLevel) return;
    // 解析が途中で止まった場合（表示設定を切り替えた・一部の行の解析に失敗した など）は
    // 全文の確定値ではないので保存しない。本文のある行がすべて解析済みのときだけ保存する
    const map = morphemeMapRef.current;
    const fullyAnalyzed = document.lines.every(
      (l) => l.displayText.trim().length === 0 || Boolean(lookupTokens(map, l.displayText)),
    );
    if (!fullyAnalyzed) return;
    const saveKey = `${document.id}:${morphemeRevision}`;
    if (levelSavedKeyRef.current === saveKey) return;
    levelSavedKeyRef.current = saveKey;
    const info: WorkLevelInfo = {
      headline: vocabLevel.headline,
      shares: vocabLevel.shares,
      taggedShare: vocabLevel.taggedShare,
      tokenCount: vocabLevel.tokenCount,
      sampledLines: vocabLevel.countedLines,
      computedAt: new Date().toISOString(),
      source: 'full',
    };
    const sourceUrl = document.sourceUrl;
    void (async () => {
      try {
        const workId = await window.aozoraApi.findCatalogWorkIdByUrl(sourceUrl);
        if (workId) {
          await window.aozoraApi.saveWorkLevels({ [workId]: info });
        }
      } catch {
        // レベルの保存に失敗しても閲覧・読み上げには影響させない
      }
    })();
  }, [analyzingMorphemes, document, vocabLevel, morphemeRevision]);

  useEffect(() => {
    if (playingIndex !== null && lineRefs.current[playingIndex]) {
      scrollToRow(lineRefs.current[playingIndex]);
    }
  }, [playingIndex]);

  // 作品を開いたとき、前回の再生位置（しおりの行）までスクロールを戻す。
  // 閉じる前に保存された位置からそのまま読み続けられるようにするため。
  // 同じ作品では1回だけ（再生でしおりが進んでも勝手にスクロールしない）。
  const scrollRestoredDocIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!document || bookmarkIndex === null) return;
    if (scrollRestoredDocIdRef.current === document.id) return;
    scrollRestoredDocIdRef.current = document.id;
    if (bookmarkIndex <= 0) return;
    const target = bookmarkIndex;
    const timer = window.setTimeout(() => {
      scrollToRow(lineRefs.current[target], 'start');
    }, 80);
    return () => window.clearTimeout(timer);
  }, [document, bookmarkIndex]);

  useEffect(() => {
    if (!document || !lineRequest || lineRequest.bookId !== document.id) return;
    const timer = window.setTimeout(() => {
      goToLineIndex(lineRequest.lineIndex, false);
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineRequest?.nonce, document?.id]);

  const bodyCssFont = resolveBodyCssFontFamily(displaySettings);
  const translationCssFont = resolveTranslationCssFontFamily(displaySettings);
  const fontScale = Math.min(
    250,
    Math.max(
      80,
      Math.round((displaySettings.fontScale ?? LEGACY_FONT_SCALE[displaySettings.fontSize] ?? 100) / 10) *
        10,
    ),
  );
  const fontPx = React.useMemo<FontPxSizes>(
    () => ({
      chapter: Math.round((16 * fontScale) / 100),
      body: Math.round((14 * fontScale) / 100),
      sub: Math.round((12 * fontScale) / 100),
    }),
    [fontScale],
  );
  const rubyScale = displaySettings.rubyScale ?? 0.78;
  const furiganaLevel: FuriganaLevel = isFuriganaLevel(displaySettings.furiganaLevel)
    ? displaySettings.furiganaLevel
    : 'all';
  const activeTheme = normalizeTheme(displaySettings.theme);

  const adjustFontScale = (delta: number) => {
    const next = Math.min(250, Math.max(80, fontScale + delta));
    onDisplaySettingsChange({ ...displaySettings, fontScale: next });
  };

  const adjustRubyScale = (delta: number) => {
    const next = Math.round(Math.min(1.3, Math.max(0.45, rubyScale + delta)) * 100) / 100;
    onDisplaySettingsChange({ ...displaySettings, rubyScale: next });
  };

  if (!document) return null;

  const startReadingEdit = (line: ScriptLine) => {
    setEditingTranslationId(null);
    setEditingReadingId(line.id);
    setReadingDraft(line.customReadingText ?? line.readingText);
  };

  const commitReadingEdit = (line: ScriptLine) => {
    const trimmed = readingDraft.trim();
    if (!trimmed || trimmed === line.readingText) {
      onUpdateLineReading(line.id, undefined);
    } else {
      onUpdateLineReading(line.id, trimmed);
    }
    setEditingReadingId(null);
  };

  const updateShownTranslations = (shown: string[]) => {
    onDisplaySettingsChange({
      ...displaySettings,
      shownTranslations: shown,
      translationLang: shown[0] ?? displaySettings.translationLang,
      translationLang2: shown[1] ?? '',
      showTranslation: shown.length > 0,
    });
  };

  const startTranslationEdit = (line: ScriptLine, lang: string) => {
    setEditingReadingId(null);
    setEditingTranslationId(line.id);
    setEditingTranslationLang(lang);
    setTranslationDraft(line.translations?.[lang] ?? '');
  };

  const commitTranslationEdit = (line: ScriptLine) => {
    onUpdateLineTranslation(line.id, editingTranslationLang, translationDraft.trim());
    setEditingTranslationId(null);
    setEditingTranslationLang('');
  };

  const scrollToLine = (idx: number) => {
    scrollToRow(lineRefs.current[idx], 'start');
  };

  const toggleLayer = (key: 'showDisplayText' | 'showReadingText' | 'showTranslation') => {
    const next = { ...displaySettings, [key]: !displaySettings[key] };
    // 全部OFFにならないように最低1つは残す
    if (!next.showDisplayText && !next.showReadingText && !next.showTranslation) {
      return;
    }
    onDisplaySettingsChange(next);
  };

  const formatSleepRemaining = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  // スリープタイマーの選択UI（通常バーとミニプレイヤーで共用）
  const renderSleepTimerControl = () => (
    <div
      className="theme-field inline-flex h-9 items-center gap-1.5 rounded-lg px-2"
      title={t('editor.sleepTimer')}
    >
      <Moon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
      <span className="whitespace-nowrap text-[11px] font-semibold text-[var(--text-muted)]">
        {t('editor.sleepTimer')}
      </span>
      <select
        value={sleepTimerMode === 'off' ? 'off' : sleepTimerMode === 'chapter' ? 'chapter' : String(sleepTimerMode)}
        onChange={(e) => {
          const v = e.target.value;
          onSleepTimerChange(v === 'off' ? 'off' : v === 'chapter' ? 'chapter' : Number(v));
        }}
        aria-label={t('editor.sleepTimer')}
        className="bg-transparent text-[11px] font-semibold text-[var(--text-secondary)] focus:outline-none"
      >
        <option value="off" className="bg-[var(--bg-elevated)] text-[var(--text)]">{t('editor.sleepOff')}</option>
        {[10, 20, 30, 45, 60].map((m) => (
          <option key={m} value={String(m)} className="bg-[var(--bg-elevated)] text-[var(--text)]">
            {t('editor.sleepMinutes', { count: m })}
          </option>
        ))}
        <option value="chapter" className="bg-[var(--bg-elevated)] text-[var(--text)]">{t('editor.sleepChapterEnd')}</option>
      </select>
      {sleepRemainingSec !== null && (
        <span className="font-mono text-[11px] tabular-nums text-[var(--accent)]">
          {t('editor.sleepRemaining', { time: formatSleepRemaining(sleepRemainingSec) })}
        </span>
      )}
    </div>
  );

  // ミニプレイヤー: 再生操作だけのコンパクト表示
  if (compactMode) {
    const cur = playingIndex ?? bookmarkIndex ?? 0;
    const goPrev = () => {
      const idx = Math.max(0, cur - 1);
      if (isContinuousPlaying) {
        onStartContinuous(idx);
      } else {
        onPlaySingleLine(idx);
      }
    };
    const goNext = () => {
      const idx = Math.min(document.lines.length - 1, cur + 1);
      if (isContinuousPlaying) {
        onStartContinuous(idx);
      } else {
        onPlaySingleLine(idx);
      }
    };
    return (
      <main className="flex flex-1 items-center justify-center overflow-hidden bg-slate-950 px-6">
        <div className="flex w-full max-w-xl flex-col items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-6 py-5">
          <div className="w-full min-w-0 text-center">
            <div className="truncate text-sm font-bold text-slate-100">{document.title}</div>
            <div className="mt-0.5 truncate text-xs text-slate-400">
              {displayedAuthor(document.author, t)}
              {' / '}
              {t('editor.playingProgress', {
                current: (playingIndex ?? bookmarkIndex ?? 0) + 1,
                total: document.lines.length,
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={goPrev}
              className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            {!isContinuousPlaying && playingIndex === null ? (
              <button
                type="button"
                onClick={() => onStartContinuous(playingIndex ?? bookmarkIndex ?? 0)}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500"
              >
                <Play className="h-4 w-4 fill-current" />
                {bookmarkIndex !== null && bookmarkIndex > 0
                  ? t('editor.playContinue')
                  : t('editor.playFromStart')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/40 transition hover:bg-amber-500/30"
                >
                  {isPaused ? (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      {t('editor.resume')}
                    </>
                  ) : (
                    <>
                      <Pause className="h-4 w-4 fill-current" />
                      {t('editor.pause')}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onStop}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25"
                >
                  <Square className="h-4 w-4 fill-current" />
                  {t('editor.stop')}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={goNext}
              className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {renderSleepTimerControl()}
            <button
              type="button"
              onClick={onToggleCompactMode}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
              title={t('editor.miniPlayer')}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              {t('editor.miniPlayer')}
            </button>
            <button
              type="button"
              onClick={onReturnToLibrary}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
              title={t('editor.backToLibrary')}
            >
              <BookOpen className="h-3.5 w-3.5" />
              {t('editor.backToLibrary')}
            </button>
            <button
              type="button"
              onClick={() => onOpenSettings()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:bg-slate-800 hover:text-slate-100"
              title={t('editor.settings')}
            >
              <Settings className="h-3.5 w-3.5" />
              {t('editor.settings')}
            </button>
          </div>
        </div>
      </main>
    );
  }

  // フローティング操作ウィンドウ。ヘッダーを畳んでも再生・停止・パネル切替ができる。
  // ミニプレイヤー（compactMode）ではそちらに同じ操作があるため表示しない。
  const renderFloatingControls = () => {
    const isActivePlayback = isContinuousPlaying || playingIndex !== null;
    const floatButtonClass =
      'shrink-0 rounded-lg border p-2 transition disabled:cursor-not-allowed disabled:opacity-40';
    return (
      <div
        ref={floatRef}
        onPointerDown={handleFloatPointerDown}
        onPointerMove={handleFloatPointerMove}
        onPointerUp={handleFloatPointerUp}
        onPointerCancel={handleFloatPointerUp}
        className={`fixed z-40 flex touch-none items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-900/90 px-2 py-1.5 shadow-xl backdrop-blur select-none ${
          floatDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={
          floatPos
            ? { left: floatPos.x, top: floatPos.y }
            : { right: 24, bottom: 24 }
        }
        title={t('editor.dragToMove')}
      >
        <GripVertical className="h-4 w-4 shrink-0 text-slate-500" />
        <button
          type="button"
          disabled={isActivePlayback && !isPaused}
          onClick={() =>
            isPaused
              ? onTogglePause()
              : onStartContinuous(playingIndex ?? bookmarkIndex ?? 0)
          }
          className={`${floatButtonClass} border-indigo-500/50 bg-indigo-600 text-white shadow-sm hover:bg-indigo-500`}
          title={
            isPaused
              ? t('editor.resume')
              : bookmarkIndex !== null && bookmarkIndex > 0
                ? t('editor.playContinue')
                : t('editor.playFromStart')
          }
          aria-label={
            isPaused
              ? t('editor.resume')
              : bookmarkIndex !== null && bookmarkIndex > 0
                ? t('editor.playContinue')
                : t('editor.playFromStart')
          }
        >
          <Play className="h-4 w-4 fill-current" />
        </button>
        <button
          type="button"
          disabled={!isActivePlayback}
          onClick={onTogglePause}
          className={`${floatButtonClass} ${
            isPaused
              ? 'border-amber-400/60 bg-amber-500/30 text-amber-200'
              : 'border-amber-500/40 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
          }`}
          title={isPaused ? t('editor.resume') : t('editor.pause')}
          aria-label={isPaused ? t('editor.resume') : t('editor.pause')}
        >
          <Pause className="h-4 w-4 fill-current" />
        </button>
        <button
          type="button"
          disabled={!isActivePlayback}
          onClick={onStop}
          className={`${floatButtonClass} border-rose-500/30 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25`}
          title={t('editor.stop')}
          aria-label={t('editor.stop')}
        >
          <Square className="h-4 w-4 fill-current" />
        </button>
        <div ref={volumeWrapRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setVolumeOpen((prev) => !prev)}
            className={`${floatButtonClass} ${
              volumeOpen
                ? 'border-indigo-500/50 bg-indigo-600/20 text-indigo-200 hover:bg-indigo-600/30'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
            title={`${t('editor.volume')} ${Math.round(playbackVolume * 100)}%`}
            aria-label={`${t('editor.volume')} ${Math.round(playbackVolume * 100)}%`}
            aria-expanded={volumeOpen}
            aria-haspopup="true"
          >
            {playbackVolume <= 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : playbackVolume < 0.5 ? (
              <Volume1 className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
          {volumeOpen && (
            <div
              data-float-no-drag
              className={`absolute left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-900/95 px-2 py-2.5 shadow-xl backdrop-blur ${
                floatPos && floatPos.y < 220 ? 'top-full mt-2' : 'bottom-full mb-2'
              }`}
            >
              <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                {Math.round(playbackVolume * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(playbackVolume * 100)}
                onChange={(e) => onPlaybackVolumeChange(Number(e.target.value) / 100)}
                className="h-28 w-6 cursor-pointer accent-indigo-500"
                style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                aria-label={t('editor.volume')}
              />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onReturnToLibrary}
          className={`${floatButtonClass} border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-100`}
          title={t('editor.backToLibrary')}
          aria-label={t('editor.backToLibrary')}
        >
          <BookOpen className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onOpenSettings()}
          className={`${floatButtonClass} border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-100`}
          title={t('editor.settings')}
          aria-label={t('editor.settings')}
        >
          <Settings className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() =>
            onDisplaySettingsChange({
              ...displaySettings,
              displayToolbarCollapsed: !displaySettings.displayToolbarCollapsed,
            })
          }
          className={`${floatButtonClass} ${
            displaySettings.displayToolbarCollapsed
              ? 'border-indigo-500/50 bg-indigo-600/20 text-indigo-200 hover:bg-indigo-600/30'
              : 'border-slate-700 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-100'
          }`}
          title={t('editor.toggleDisplayBar')}
          aria-label={t('editor.toggleDisplayBar')}
          aria-pressed={displaySettings.displayToolbarCollapsed}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>
      </div>
    );
  };

  const legacyReaderRender = () => (
    <JapaneseGlossContext.Provider value={japaneseGloss}>
    <SpeakWordContext.Provider value={onSpeakWord}>
    <main className="flex flex-1 flex-col overflow-hidden bg-slate-950">
      {/* 作品ヘッダ＆プレイヤーバー */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-900/60 px-6 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onReturnToLibrary}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-indigo-500/50 hover:text-indigo-200"
          >
            {t('editor.backToLibrary')}
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                className={`${
                  locale !== 'ja' ? 'aozora-title-ruby ' : ''
                }truncate text-lg font-bold text-slate-100`}
              >
                {locale !== 'ja' && lookupTokens(morphemeMap, document.title)
                  ? (
                      applyDictionaryToMorphemes(lookupTokens(morphemeMap, document.title), dictionary) ??
                      lookupTokens(morphemeMap, document.title) ??
                      []
                    ).map((tok, idx) =>
                      tok.isSymbol || !tok.romaji ? (
                        <React.Fragment key={`${idx}-${tok.surface}`}>{tok.surface}</React.Fragment>
                      ) : (
                        <ruby key={`${idx}-${tok.surface}`}>
                          {tok.surface}
                          <rt>{tok.romaji}</rt>
                        </ruby>
                      ),
                    )
                  : document.title}
              </h2>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
                {displayedAuthor(document.author, t)}
              </span>
            </div>
          {!displaySettings.displayToolbarCollapsed && (
          <div className="mt-0.5 flex items-center gap-3 text-xs text-slate-400">
            {difficulty && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  difficulty.level === 1
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : difficulty.level === 2
                      ? 'bg-sky-500/15 text-sky-300'
                      : difficulty.level === 3
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-rose-500/15 text-rose-300'
                }`}
                title={t('editor.difficultyDetails', {
                  score: difficulty.score,
                  kanji: Math.round(difficulty.kanjiRatio * 100),
                  nonKyoiku: Math.round(difficulty.nonKyoikuRatio * 100),
                  hyogai: Math.round(difficulty.hyogaiRatio * 100),
                  avg: Math.round(difficulty.avgSentenceLength),
                  unique: difficulty.uniqueKanji,
                })}
              >
                {
                  [
                    t('editor.difficulty.easy'),
                    t('editor.difficulty.medium'),
                    t('editor.difficulty.hard'),
                    t('editor.difficulty.veryHard'),
                  ][difficulty.level - 1]
                }
              </span>
            )}
            {vocabLevel && (
              <span className="flex items-center gap-1.5" title={t('editor.vocabLevelTitle')}>
                <span className="font-medium text-slate-300">
                  {t('editor.vocabLevel', { level: `N${vocabLevel.headline}` })}
                </span>
                <span className="flex h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                  {[5, 4, 3, 2, 1].map((lv) => (
                    <span
                      key={lv}
                      style={{ width: `${vocabLevel.shares[lv - 1] * 100}%` }}
                      className={
                        lv === 5
                          ? 'bg-emerald-400'
                          : lv === 4
                            ? 'bg-sky-400'
                            : lv === 3
                              ? 'bg-amber-400'
                              : lv === 2
                                ? 'bg-orange-400'
                                : 'bg-rose-400'
                      }
                    />
                  ))}
                </span>
                <span className="text-[10px] text-slate-500">
                  {t('editor.vocabTaggedShare', {
                    percent: Math.round(vocabLevel.taggedShare * 100),
                  })}
                </span>
              </span>
            )}
            <span>{t('editor.totalLines', { count: document.lines.length })}</span>
            {document.chapters.length > 0 && (
              <span>{t('editor.chaptersCount', { count: document.chapters.length })}</span>
            )}
            {playingIndex !== null ? (
              <span className="font-medium text-indigo-400">
                {t('editor.playingProgress', {
                  current: playingIndex + 1,
                  total: document.lines.length,
                })}{' '}
                ({Math.min(100, Math.round(((playingIndex + 1) / document.lines.length) * 100))}%)
              </span>
            ) : (
              bookmarkIndex !== null &&
              bookmarkIndex > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToLine(bookmarkIndex)}
                  className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[11px] font-medium text-indigo-300 transition hover:bg-indigo-500/25"
                  title={t('editor.bookmarkResume')}
                >
                  <BookmarkIcon className="h-3 w-3" />
                  {bookmarkIndex + 1} / {document.lines.length} (
                  {Math.min(100, Math.round(((bookmarkIndex + 1) / document.lines.length) * 100))}%)
                </button>
              )
            )}
          </div>
          )}
          </div>
        </div>

        {bookJobRunning && (
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-1.5 text-xs">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-rose-300" />
            <span
              className="min-w-0 max-w-[70vw] truncate text-rose-100"
              title={bookJobProgress?.details ?? bookJobProgress?.message ?? t('job.preparing')}
            >
              {bookJobProgress?.message ?? t('job.preparing')}
            </span>
            {typeof bookJobProgress?.percent === 'number' && (
              <span className="shrink-0 font-mono text-[11px] text-rose-200">
                {bookJobProgress.percent}%
              </span>
            )}
            <button
              type="button"
              onClick={onStopBookJob}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-500"
            >
              <Square className="h-3 w-3 fill-current" />
              {t('editor.stop')}
            </button>
          </div>
        )}

        {/* 再生・書き出しコントロール＆JA/EN切替（表示設定バー切替で題名・作者以外を畳む） */}
        {!displaySettings.displayToolbarCollapsed && (
        <div className="flex flex-wrap items-center gap-2">
          {/* リピーティング練習の回数（通常の再生でも1文ずつ間をあけてくり返す） */}
          <div
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 ${
              practiceMode !== 'off'
                ? 'border-emerald-500/50 bg-emerald-500/15'
                : 'border-slate-700 bg-slate-900'
            }`}
            title={t('editor.practiceTip')}
          >
            <Mic
              className={`h-3.5 w-3.5 shrink-0 ${practiceMode !== 'off' ? 'text-emerald-300' : 'text-slate-400'}`}
            />
            <span className="text-[11px] font-semibold text-slate-400">
              {t('editor.practiceLabel')}
            </span>
            <select
              value={practiceMode}
              onChange={(e) => onPracticeModeChange(e.target.value as PracticeMode)}
              className="bg-transparent text-[11px] font-semibold text-slate-200 focus:outline-none"
            >
              <option value="off" className="bg-slate-900">
                {t('editor.practiceOff')}
              </option>
              <option value="gap1" className="bg-slate-900">
                1×
              </option>
              <option value="gap2" className="bg-slate-900">
                2×
              </option>
              <option value="gap3" className="bg-slate-900">
                3×
              </option>
            </select>
          </div>

          {/* 1行リピート（シャドーイング）＆ 作品内検索 (Ctrl+F) */}
          <button
            type="button"
            onClick={onToggleRepeatSingleLine}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              repeatSingleLine
                ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60'
                : 'border border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
            title={t('editor.repeatLine')}
          >
            <Repeat1 className="h-3.5 w-3.5" />
          </button>

          {renderSleepTimerControl()}

          <button
            type="button"
            onClick={onToggleCompactMode}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-400 transition hover:text-slate-200"
            title={t('editor.miniPlayer')}
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFindOpen((prev) => {
                const next = !prev;
                if (next) {
                  window.setTimeout(() => findInputRef.current?.focus(), 10);
                }
                return next;
              });
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              findOpen
                ? 'bg-indigo-600/30 text-indigo-200 ring-1 ring-indigo-500/50'
                : 'border border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
            title="Ctrl+F"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={savingLibrary}
            onClick={onSaveToLibrary}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
              hasUnsavedChanges
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/50 hover:bg-amber-500/30'
                : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
            title="Ctrl+S"
          >
            <Save className="h-3.5 w-3.5" />
            {savingLibrary
              ? t('ai.saving')
              : hasUnsavedChanges
                ? t('editor.saveLibrary')
                : t('editor.savedLibrary')}
          </button>

          <button
            type="button"
            onClick={onOpenBookWizard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/20"
            title={t('editor.prepareBookTip')}
          >
            <Languages className="h-3.5 w-3.5" />
            {t('editor.prepareBook')}
          </button>

          <button
            type="button"
            onClick={onOpenBookSettings}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
            title={t('editor.bookSettingsTip')}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {t('editor.bookSettings')}
          </button>

          <button
            type="button"
            disabled={bookJobRunning && !prepareAudio?.running}
            onClick={() => {
              if (prepareAudio?.running) {
                onCancelPrepareAudio();
              } else {
                void onPrepareAudio();
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
              prepareAudio?.running
                ? 'bg-indigo-600/30 text-indigo-100 ring-1 ring-indigo-500/50 hover:bg-indigo-600/40'
                : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
            }`}
            title={
              bookJobRunning && !prepareAudio?.running
                ? t('job.alreadyPreparing')
                : prepareAudio?.running
                  ? t('editor.cancelPrepareAudio')
                  : t('editor.prepareAudioTip')
            }
          >
            {prepareAudio?.running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {prepareAudio.done}/{prepareAudio.total}
                </span>
              </>
            ) : prepareAudio ? (
              <>
                <Headphones className="h-3.5 w-3.5" />
                <span>{t('editor.audioReady')}</span>
                <span className="text-[10px] font-normal opacity-80">
                  {prepareAudio.done}/{prepareAudio.total}
                </span>
                {prepareAudio.errors > 0 && (
                  <span className="text-[10px] text-amber-300">⚠ {prepareAudio.errors}</span>
                )}
              </>
            ) : (
              <>
                <Headphones className="h-3.5 w-3.5" />
                {t('editor.prepareAudio')}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onExportPackage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
            title={t('editor.exportPackageTip')}
          >
            <Package className="h-3.5 w-3.5" />
            {t('editor.sharePackage')}
          </button>

          <button
            type="button"
            onClick={onOpenExportModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500"
          >
            <Download className="h-3.5 w-3.5" />
            {t('editor.export')}
          </button>

          {/* ヘッダー右上：テーマ切替・UI言語切替 (10言語) ＆ ヘルプ */}
          <div className="ml-1 inline-flex items-center gap-1.5">
            {null}
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px]"
              title={t('editor.uiLanguage')}
            >
              <Globe className="h-3.5 w-3.5 text-indigo-400" />
              <select
                value={locale}
                onChange={(e) => setLocale(e.target.value as UiLocale)}
                className="bg-slate-900 text-[11px] font-semibold text-slate-200 focus:outline-none"
              >
                {UI_LOCALES.map((loc) => (
                  <option key={loc.code} value={loc.code}>
                    {loc.nativeLabel}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenVocab}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-200"
            title={t('editor.vocabListTip')}
          >
            <BookMarked className="h-3.5 w-3.5 text-emerald-400" />
            {t('editor.vocabList')}
            {vocabCount > 0 && (
              <span className="rounded-full bg-emerald-500/20 px-1.5 text-[10px] font-semibold text-emerald-300">
                {vocabCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenHelp}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/50 hover:text-rose-200"
            title={t('help.title')}
          >
            <HelpCircle className="h-3.5 w-3.5 text-indigo-400" />
            {t('help.button')}
          </button>
        </div>
        )}
      </header>

      {prepareAudioNotice && (
        <div className="border-b border-amber-500/20 bg-amber-950/20 px-6 py-1.5 text-[11px] leading-relaxed text-amber-200">
          {prepareAudioNotice}
        </div>
      )}

      {/* 表示設定バー（フォント・文字サイズ・3段カード表示切替） */}
      {!displaySettings.displayToolbarCollapsed && (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-900/35 px-6 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {/* 本文フォント選択（プリセット ＋ PCフォント） */}
          <div className="flex items-center gap-1.5" title={t('editor.bodyFont')}>
            <Type className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={
                displaySettings.customBodyFont
                  ? `sys:${displaySettings.customBodyFont}`
                  : `preset:${displaySettings.fontPreset}`
              }
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('sys:')) {
                  onDisplaySettingsChange({
                    ...displaySettings,
                    customBodyFont: val.slice(4),
                  });
                } else {
                  onDisplaySettingsChange({
                    ...displaySettings,
                    fontPreset: val.slice(7) as FontPresetId,
                    customBodyFont: undefined,
                  });
                }
              }}
              className="max-w-44 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <optgroup label="Presets">
                {FONT_PRESETS.map((f) => (
                  <option key={f.id} value={`preset:${f.id}`}>
                    {t(`editor.font.${f.id}`)}
                  </option>
                ))}
              </optgroup>
              {systemFonts.length > 0 && (
                <optgroup label={`PC Fonts (${systemFonts.length})`}>
                  {systemFonts.map((fontName) => (
                    <option key={fontName} value={`sys:${fontName}`}>
                      {fontName}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          {/* 翻訳フォント選択（本文と同じ or PCフォント） */}
          <div className="flex items-center gap-1" title={t('editor.translationFont')}>
            <Languages className="h-3.5 w-3.5 text-sky-400" />
            <select
              value={displaySettings.translationFont ?? ''}
              onChange={(e) =>
                onDisplaySettingsChange({
                  ...displaySettings,
                  translationFont: e.target.value || undefined,
                })
              }
              className="max-w-40 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-sky-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="">
                {t('editor.translationFontSame')}
              </option>
              {systemFonts.map((fontName) => (
                <option key={fontName} value={fontName}>
                  {fontName}
                </option>
              ))}
            </select>
          </div>

          {/* 本文文字サイズ（80%〜250%、10%刻み） */}
          <div
            className="inline-flex items-center overflow-hidden rounded-md border border-slate-700 bg-slate-900"
            title={t('editor.textSizeControlTip')}
          >
            <span className="border-r border-slate-700/80 px-2 py-1 text-[10px] font-semibold text-slate-400">
              {t('editor.textLabel')}
            </span>
            <button
              type="button"
              onClick={() => adjustFontScale(-10)}
              disabled={fontScale <= 80}
              className="px-2 py-1 text-[11px] font-bold text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => onDisplaySettingsChange({ ...displaySettings, fontScale: 100 })}
              className="min-w-11 px-1.5 py-1 text-center font-mono text-[10px] text-slate-200 transition hover:bg-slate-800"
            >
              {fontScale}%
            </button>
            <button
              type="button"
              onClick={() => adjustFontScale(10)}
              disabled={fontScale >= 250}
              className="px-2 py-1 text-[11px] font-bold text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-35"
            >
              ＋
            </button>
          </div>

          {/* 横書き / 縦書き（文庫本モード）切替 */}
          <div className="inline-flex overflow-hidden rounded-md border border-slate-700 bg-slate-900">
            <button
              type="button"
              onClick={() =>
                onDisplaySettingsChange({ ...displaySettings, writingMode: 'horizontal' })
              }
              className={`px-2 py-1 text-[11px] font-medium transition ${
                displaySettings.writingMode !== 'vertical'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {t('editor.writingHorizontal')}
            </button>
            <button
              type="button"
              onClick={() =>
                onDisplaySettingsChange({ ...displaySettings, writingMode: 'vertical' })
              }
              className={`px-2 py-1 text-[11px] font-medium transition ${
                displaySettings.writingMode === 'vertical'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {t('editor.writingVertical')}
            </button>
          </div>

          {/* 読み表示モード（通常 / 形態素ローマ字ルビ / 形態素ふりがなルビ / ローマ字文） */}
          <div className="flex items-center gap-1.5">
            {japaneseBook && (
              <>
                <select
                  value={displaySettings.readingMode}
                  onChange={(e) =>
                    onDisplaySettingsChange({
                      ...displaySettings,
                      readingMode: e.target.value as ReadingDisplayMode,
                      showReadingText: e.target.value !== 'plain',
                    })
                  }
                  className="rounded-md border border-indigo-500/40 bg-slate-900 px-2 py-1 text-[11px] text-indigo-200 focus:border-indigo-400 focus:outline-none"
                >
                  {READING_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {t(`editor.readingMode.${m.id}`)}
                    </option>
                  ))}
                </select>
                {(effectiveReadingMode === 'romaji-ruby' ||
                  effectiveReadingMode === 'furigana') && (
                  <div
                    className="inline-flex items-center overflow-hidden rounded-md border border-slate-700 bg-slate-900 text-[11px]"
                    title={t('editor.adjustRubySize')}
                  >
                    <span className="px-1.5 text-[10px] text-slate-400">
                      {t('editor.ruby')}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustRubyScale(-0.05)}
                      className="px-1.5 py-1 text-slate-300 transition hover:bg-slate-800 hover:text-white"
                      title="-5%"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onDisplaySettingsChange({ ...displaySettings, rubyScale: 0.78 })
                      }
                      className="min-w-10 px-1 py-1 text-center font-mono text-[10px] text-indigo-200 hover:bg-slate-800"
                      title={t('editor.resetRuby78')}
                    >
                      {Math.round(rubyScale * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustRubyScale(0.05)}
                      className="px-1.5 py-1 text-slate-300 transition hover:bg-slate-800 hover:text-white"
                      title="+5%"
                    >
                      +
                    </button>
                  </div>
                )}
                {effectiveReadingMode === 'furigana' && (
                  <select
                    value={furiganaLevel}
                    onChange={(e) =>
                      onDisplaySettingsChange({
                        ...displaySettings,
                        furiganaLevel: e.target.value as FuriganaLevel,
                      })
                    }
                    className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 focus:border-indigo-400 focus:outline-none"
                    title={t('editor.furiganaRangeTip')}
                  >
                    <option value="all">{t('editor.furiganaAll')}</option>
                    <option value="non-kyoiku">{t('editor.furiganaNonKyoiku')}</option>
                    <option value="non-joyo">{t('editor.furiganaNonJoyo')}</option>
                  </select>
                )}
              </>
            )}
            {analyzingMorphemes && (
              <span title={t('editor.analyzing')} className="inline-flex">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              </span>
            )}
          </div>
        </div>

        {/* カード3段表示トグル */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <Eye className="h-3.5 w-3.5" />
            {t('editor.cardDisplay')}
          </span>
          <TogglePill
            label={t('editor.layerBody')}
            active={displaySettings.showDisplayText}
            onClick={() => toggleLayer('showDisplayText')}
          />
          <TogglePill
            label={t('editor.layerReading')}
            active={displaySettings.showReadingText}
            onClick={() => toggleLayer('showReadingText')}
          />
          <TogglePill
            label={t('editor.layerTranslation')}
            active={displaySettings.showTranslation}
            onClick={() => toggleLayer('showTranslation')}
          />
          <TogglePill
            label={t('editor.hoverReading')}
            active={Boolean(displaySettings.showHoverReading)}
            onClick={() =>
              onDisplaySettingsChange({
                ...displaySettings,
                showHoverReading: !displaySettings.showHoverReading,
              })
            }
          />
          <TogglePill
            label={t('editor.hoverGloss')}
            active={displaySettings.showHoverGloss !== false}
            onClick={() =>
              onDisplaySettingsChange({
                ...displaySettings,
                showHoverGloss: displaySettings.showHoverGloss === false,
              })
            }
          />

          {displaySettings.showTranslation && shownLangs.length > 0 && (
            <div className="ml-1 flex flex-wrap items-center gap-1">
              <Languages className="h-3.5 w-3.5 text-sky-400" />
              {shownLangs.map((lang) => (
                <span
                  key={lang}
                  className="rounded-md border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-sky-200"
                >
                  {displayLanguageName(lang, locale)}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* 読書進捗バー */}
      {document.lines.length > 0 && (playingIndex !== null || bookmarkIndex !== null) && (
        <div className="h-0.5 w-full bg-slate-800">
          <div
            className="h-full bg-indigo-500 transition-all duration-300"
            style={{
              width: `${Math.min(
                100,
                Math.round((((playingIndex ?? bookmarkIndex ?? 0) + 1) / document.lines.length) * 100),
              )}%`,
            }}
          />
        </div>
      )}

      {/* Ctrl+F 作品内検索バー */}
      {findOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-indigo-500/30 bg-slate-900/90 px-6 py-2 text-xs">
          <Search className="h-3.5 w-3.5 text-indigo-400" />
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              // 日本語入力の変換を確定するための Enter では、次の一致へ移動しない
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault();
                jumpToFindMatch(e.shiftKey ? -1 : 1);
              }
            }}
            placeholder={t('editor.findPlaceholder')}
            className="w-64 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <span className="font-mono text-[11px] text-slate-400">
            {findQuery.trim()
              ? matchedLineIndices.length > 0
                ? `${findCursor + 1} / ${matchedLineIndices.length}`
                : '0 / 0'
              : ''}
          </span>
          <button
            type="button"
            disabled={matchedLineIndices.length === 0}
            onClick={() => jumpToFindMatch(-1)}
            className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            title="Shift+Enter"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={matchedLineIndices.length === 0}
            onClick={() => jumpToFindMatch(1)}
            className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
            title="Enter"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setFindQuery('');
            }}
            className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            title="Esc"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 作品読み込み中 / ルビ解析中のプログレスバー */}
      {(loadingDoc || (analyzingMorphemes && morphemeProgress)) && (
        <div className="border-b border-indigo-500/30 bg-indigo-950/50 px-6 py-2">
          {loadingDoc ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-indigo-200">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  {t('source.loading')}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div className="aozora-indeterminate-bar h-full rounded-full bg-indigo-400" />
              </div>
            </div>
          ) : (
            morphemeProgress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] text-indigo-200">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                    {t('editor.analyzing')} ({morphemeProgress.done} / {morphemeProgress.total})
                  </span>
                  <span className="font-mono text-indigo-300">
                    {Math.round(
                      (morphemeProgress.done / Math.max(1, morphemeProgress.total)) * 100,
                    )}
                    %
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-indigo-400 transition-all duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (morphemeProgress.done / Math.max(1, morphemeProgress.total)) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* チャプタージャンプバー */}
      {document.chapters.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-800/80 bg-slate-900/20 px-6 py-1.5">
          <span className="shrink-0 text-[11px] font-semibold text-slate-500">
            {t('editor.chapterJump')}
          </span>
          {document.chapters.map((ch) => (
            <button
              key={ch.index}
              type="button"
              onClick={() => scrollToLine(ch.startLineIndex)}
              className="shrink-0 rounded-md bg-slate-800/80 px-2.5 py-0.5 text-xs text-slate-300 transition hover:bg-indigo-600/30 hover:text-indigo-200"
            >
              {ch.title}
            </button>
          ))}
        </div>
      )}

      {/* 台本ビュー：縦書き（文庫本モード） or 横書き（3段カードモード） */}
      {displaySettings.writingMode === 'vertical' ? (
        <div className="flex flex-1 flex-col overflow-hidden bg-slate-950">
          <div className="border-b border-slate-800/60 bg-slate-900/30 px-6 py-1 text-[11px] text-slate-400">
            {t('editor.verticalHint')}
          </div>
          <div
            ref={setVerticalContainer}
            onWheel={(e) => {
              pauseOnWheel(e);
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && verticalContainerRef.current) {
                verticalContainerRef.current.scrollLeft -= e.deltaY;
              }
            }}
            className="aozora-vertical-reader flex-1 overflow-x-auto overflow-y-hidden px-12 py-10 text-slate-100"
            style={{ fontFamily: bodyCssFont }}
          >
            {/* 扉（タイトル・著者） */}
            <div className="ml-10 border-l border-slate-800/80 pl-8">
              <h1 className="text-2xl font-bold tracking-widest text-indigo-200">
                {document.title}
              </h1>
              <p className="mt-6 text-base text-slate-400">
                {displayedAuthor(document.author, t)}
              </p>
            </div>

            {/* 本文（縦書き） */}
            <div className="space-x-reverse" style={{ fontSize: `${fontPx.body}px` }}>
              {document.lines.map((line) => {
                const isPlaying = playingIndex === line.index;
                const isFindActive = activeFindLineIndex === line.index;
                const isFindMatched = findOpen && matchedLineSet.has(line.index);
                // 画面から遠い行はルビなしの本文だけにして軽くする
                const lite = !nearLines.has(line.index) && !isPlaying && !isFindActive;
                const liteSize = lite ? lineSizesRef.current.get(line.index) : undefined;
                const tokens = lite
                  ? undefined
                  : applyRubyHintsAndDictionary(
                      lookupTokens(morphemeMap, line.displayText),
                      line.rubyHints,
                      dictionary,
                    );
                const useFurigana =
                  effectiveReadingMode === 'furigana' && Boolean(tokens);

                return (
                  <p
                    key={line.id}
                    data-line-index={line.index}
                    data-lite={lite ? 'true' : undefined}
                    style={liteSize ? { width: `${liteSize}px` } : undefined}
                    ref={getVerticalLineRef(line.index)}
                    onClick={() => onStartContinuous(line.index)}
                    className={`cursor-pointer rounded-md px-1.5 py-1 transition ${
                      line.type === 'chapter'
                        ? 'mx-6 font-bold text-indigo-300'
                        : line.isParagraphEnd
                          ? 'ml-3'
                          : 'ml-0.5'
                    } ${
                      isPlaying
                        ? 'bg-indigo-600/30 text-white ring-1 ring-indigo-400/60'
                        : isFindActive
                          ? 'bg-amber-500/30 text-white ring-1 ring-amber-400/70'
                          : isFindMatched
                            ? 'bg-amber-500/15 text-amber-100'
                            : line.type === 'dialogue'
                              ? 'text-amber-100/95 hover:bg-slate-800/60'
                              : 'text-slate-100/95 hover:bg-slate-800/60'
                    }`}
                  >
                    {tokens && (useFurigana || displaySettings.showHoverReading) ? (
                      <RubyTokens
                        tokens={tokens}
                        furigana={useFurigana}
                        furiganaLevel={furiganaLevel}
                        hover={Boolean(displaySettings.showHoverReading)}
                        hoverGloss={displaySettings.showHoverGloss !== false}
                      />
                    ) : (
                      line.displayText
                    )}
                  </p>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={setHorizontalContainer}
          onWheel={pauseOnWheel}
          className="flex-1 overflow-y-auto px-6 py-4"
        >
        <div
          className="mx-auto max-w-4xl space-y-2.5"
          style={
            {
              fontFamily: bodyCssFont,
              '--aozora-ruby-scale': String(rubyScale),
            } as React.CSSProperties
          }
        >
          {document.lines.map((line) => {
            const isEditingReading = editingReadingId === line.id;
            const isEditingTranslation = editingTranslationId === line.id;
            const isPlayingLine = playingIndex === line.index;
            const isFindActiveLine = activeFindLineIndex === line.index;

            // 画面から遠い行は簡易表示（再生中・検索中・編集中・合成中の行は常に本格表示）
            const lite =
              !nearLines.has(line.index) &&
              !isPlayingLine &&
              !isFindActiveLine &&
              !isEditingReading &&
              !isEditingTranslation &&
              synthesizingIndex !== line.index;
            return (
              <ScriptLineCard
                key={line.id}
                lite={lite}
                liteSize={lite ? lineSizesRef.current.get(line.index) : undefined}
                line={line}
                dictionary={dictionary}
                preparedDictionary={preparedDictionary}
                tokens={lookupTokens(morphemeMap, line.displayText)}
                characters={characters}
                characterEntry={characterMap.get(line.character)}
                displaySettings={displaySettings}
                effectiveReadingMode={effectiveReadingMode}
                japaneseBook={japaneseBook}
                bookLang={bookLang}
                fontPx={fontPx}
                translationCssFont={translationCssFont}
                isPlaying={playingIndex === line.index}
                practiceMode={practiceMode}
                practiceRemaining={playingIndex === line.index ? practiceRemaining : null}
                practicePause={
                  practicePause && practicePause.lineIndex === line.index ? practicePause : null
                }
                onPlayLineRepeat={onPlayLineRepeat}
                isSynthesizing={synthesizingIndex === line.index}
                isFindActive={activeFindLineIndex === line.index}
                isFindMatched={findOpen && matchedLineSet.has(line.index)}
                shownLangs={shownLangs}
                translatingLangs={translatingLangs}
                editingTranslationLang={editingTranslationLang}
                isEditingReading={isEditingReading}
                readingDraft={isEditingReading ? readingDraft : ''}
                isEditingTranslation={isEditingTranslation}
                translationDraft={isEditingTranslation ? translationDraft : ''}
                registerLineRef={registerLineRef}
                onStartContinuous={onStartContinuous}
                onUpdateLineCharacter={onUpdateLineCharacter}
                onUpdateLineReading={onUpdateLineReading}
                onStartReadingEdit={startReadingEdit}
                onChangeReadingDraft={setReadingDraft}
                onCommitReadingEdit={commitReadingEdit}
                onCancelReadingEdit={() => setEditingReadingId(null)}
                onStartTranslationEdit={startTranslationEdit}
                onChangeTranslationDraft={setTranslationDraft}
                onCommitTranslationEdit={commitTranslationEdit}
                onCancelTranslationEdit={() => setEditingTranslationId(null)}
              />
            );
          })}
        </div>
      </div>
      )}
      {createPortal(renderFloatingControls(), window.document.body)}
    </main>
    </SpeakWordContext.Provider>
    </JapaneseGlossContext.Provider>
  );
  void legacyReaderRender;

  const activePlayback = isContinuousPlaying || playingIndex !== null;
  const currentLineForNav = playingIndex ?? bookmarkIndex ?? 0;
  const navigatePrev = () => {
    const idx = Math.max(0, currentLineForNav - 1);
    if (isContinuousPlaying) onStartContinuous(idx);
    else onPlaySingleLine(idx);
  };
  const navigateNext = () => {
    const idx = Math.min(document.lines.length - 1, currentLineForNav + 1);
    if (isContinuousPlaying) onStartContinuous(idx);
    else onPlaySingleLine(idx);
  };
  const layerToggle = (label: string, active: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
        active ? 'theme-accent-bg' : 'theme-field opacity-70 hover:opacity-100'
      }`}
    >
      {label}
    </button>
  );

  const bookmarkByLine = new Map<number, Bookmark>();
  for (const bookmark of bookmarks) {
    if (bookmark.deleted || bookmark.bookId !== document.id) continue;
    const lineIndex = resolveBookmarkLine(bookmark, document.lines);
    if (!bookmarkByLine.has(lineIndex)) bookmarkByLine.set(lineIndex, bookmark);
  }
  const docBookmarkCount = bookmarks.filter(
    (bookmark) => !bookmark.deleted && bookmark.bookId === document.id,
  ).length;

  const renderBookmarkPopover = () => {
    const popover = bookmarkPopover;
    if (!popover) return null;
    return (
      <div
        ref={bookmarkPopoverRef}
        className="theme-popover absolute left-10 top-10 z-40 w-64 space-y-2 p-2.5 text-xs shadow-2xl"
      >
        <div className="flex items-center gap-1.5">
          {BOOKMARK_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => {
                setBookmarkColorDraft(color);
                rememberBookmarkColor(color);
              }}
              aria-label={color}
              aria-pressed={bookmarkColorDraft === color}
              title={color}
              className={`flex h-6 w-6 items-center justify-center rounded-full border transition ${
                bookmarkColorDraft === color
                  ? 'border-[var(--text)]'
                  : 'border-transparent opacity-75 hover:opacity-100'
              }`}
            >
              <span
                className="h-3.5 w-3.5 rounded-full"
                style={{ backgroundColor: BOOKMARK_COLOR_HEX[color] }}
              />
            </button>
          ))}
        </div>
        <input
          type="text"
          value={bookmarkNoteDraft}
          maxLength={BOOKMARK_NOTE_MAX}
          onChange={(event) => setBookmarkNoteDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void saveBookmarkPopover();
            }
          }}
          placeholder={t('bookmarks.notePlaceholder')}
          className="theme-field w-full rounded-md px-2 py-1.5 text-xs outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={removeBookmarkPopover}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-rose-400 transition hover:bg-rose-500/10"
          >
            <Trash2 className="h-3 w-3" />
            {t('bookmarks.remove')}
          </button>
          <button
            type="button"
            onClick={() => void saveBookmarkPopover()}
            className="theme-accent-bg inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
          >
            <Check className="h-3 w-3" />
            {t('notes.save')}
          </button>
        </div>
      </div>
    );
  };

  return (
    <JapaneseGlossContext.Provider value={japaneseGloss}>
    <SpeakWordContext.Provider value={onSpeakWord}>
      <main className="flex flex-1 flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
        <header className="relative z-30 flex h-[60px] shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--bg-elevated)] px-3">
          <button
            type="button"
            onClick={onReturnToLibrary}
            className="theme-icon-button shrink-0 whitespace-nowrap text-sm"
            title={t('editor.backToLibrary')}
            aria-label={t('editor.backToLibrary')}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="whitespace-nowrap">{t('editor.backToLibrary')}</span>
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <div className="min-w-0 max-w-full text-center">
              <h2
                className={`${
                  locale !== 'ja' ? 'aozora-title-ruby ' : ''
                }truncate text-sm font-bold text-[var(--text)]`}
              >
                {locale !== 'ja' && lookupTokens(morphemeMap, document.title)
                  ? (
                      applyDictionaryToMorphemes(lookupTokens(morphemeMap, document.title), dictionary) ??
                      lookupTokens(morphemeMap, document.title) ??
                      []
                    ).map((tok, idx) =>
                      tok.isSymbol || !tok.romaji ? (
                        <React.Fragment key={`${idx}-${tok.surface}`}>{tok.surface}</React.Fragment>
                      ) : (
                        <ruby key={`${idx}-${tok.surface}`}>
                          {tok.surface}
                          <rt>{tok.romaji}</rt>
                        </ruby>
                      ),
                    )
                  : document.title}
              </h2>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span className="max-w-[140px] truncate">
                  {displayedAuthor(document.author, t)}
                </span>
                {document.chapters.length > 0 && (
                  <>
                    <span>·</span>
                    <select
                      value={
                        [...document.chapters]
                          .reverse()
                          .find((ch) => ch.startLineIndex <= currentLineForNav)?.index ??
                        document.chapters[0]?.index ??
                        0
                      }
                      onChange={(e) => {
                        const ch = document.chapters.find(
                          (c) => c.index === Number(e.target.value),
                        );
                        if (ch) scrollToLine(ch.startLineIndex);
                      }}
                      aria-label={t('editor.chapter')}
                      title={t('editor.chapter')}
                      className="max-w-[160px] bg-transparent text-[11px] text-[var(--text-secondary)] focus:outline-none"
                    >
                      {document.chapters.map((ch) => (
                        <option
                          key={ch.index}
                          value={ch.index}
                          className="bg-[var(--bg-elevated)] text-[var(--text)]"
                        >
                          {ch.title}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <div ref={displayWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setDisplayOpen((prev) => !prev);
                }}
                aria-expanded={displayOpen}
                aria-label={t('editor.displayTitle')}
                title={t('editor.displayTitle')}
                className={`theme-icon-button h-10 w-10 justify-center !px-0 text-base font-semibold ${
                  displayOpen ? 'theme-accent-bg' : ''
                }`}
              >
                Aa
              </button>
              {displayOpen && (
                <div className="theme-popover absolute right-0 top-full z-50 mt-2 max-h-[78vh] w-[340px] space-y-4 overflow-y-auto p-4 text-xs shadow-2xl">
                  <div className="space-y-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {t('editor.textSection')}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-[11px] text-[var(--text-secondary)]">
                        {t('editor.textSize')}
                      </span>
                      <div className="theme-field inline-flex items-center overflow-hidden rounded-lg">
                        <button
                          type="button"
                          onClick={() => adjustFontScale(-10)}
                          disabled={fontScale <= 80}
                          className="px-2.5 py-1.5 text-sm font-bold transition hover:bg-[var(--hover-bg)] disabled:opacity-35"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onDisplaySettingsChange({ ...displaySettings, fontScale: 100 })
                          }
                          className="min-w-12 px-1.5 py-1.5 text-center font-mono text-[11px] transition hover:bg-[var(--hover-bg)]"
                        >
                          {fontScale}%
                        </button>
                        <button
                          type="button"
                          onClick={() => adjustFontScale(10)}
                          disabled={fontScale >= 250}
                          className="px-2.5 py-1.5 text-sm font-bold transition hover:bg-[var(--hover-bg)] disabled:opacity-35"
                        >
                          ＋
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-[11px] text-[var(--text-secondary)]">
                        {t('editor.fontLabel')}
                      </span>
                      <select
                        value={
                          displaySettings.customBodyFont
                            ? `sys:${displaySettings.customBodyFont}`
                            : `preset:${displaySettings.fontPreset}`
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val.startsWith('sys:')) {
                            onDisplaySettingsChange({
                              ...displaySettings,
                              customBodyFont: val.slice(4),
                            });
                          } else {
                            onDisplaySettingsChange({
                              ...displaySettings,
                              fontPreset: val.slice(7) as FontPresetId,
                              customBodyFont: undefined,
                            });
                          }
                        }}
                        className="theme-field min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[11px]"
                      >
                        <optgroup label="Presets">
                          {FONT_PRESETS.map((f) => (
                            <option key={f.id} value={`preset:${f.id}`}>
                              {f.id === 'serif' && !japaneseBook
                                ? t('editor.font.serifPlain')
                                : t(`editor.font.${f.id}`)}
                            </option>
                          ))}
                        </optgroup>
                        {systemFonts.length > 0 && (
                          <optgroup label={`PC Fonts (${systemFonts.length})`}>
                            {systemFonts.map((fontName) => (
                              <option key={fontName} value={`sys:${fontName}`}>
                                {fontName}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="w-16 shrink-0 text-[11px] text-[var(--text-secondary)]">
                        {t('editor.translationFontLabel')}
                      </span>
                      <select
                        value={displaySettings.translationFont ?? ''}
                        onChange={(e) =>
                          onDisplaySettingsChange({
                            ...displaySettings,
                            translationFont: e.target.value || undefined,
                          })
                        }
                        className="theme-field min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[11px]"
                      >
                        <option value="">{t('editor.sameAsBody')}</option>
                        {systemFonts.map((fontName) => (
                          <option key={fontName} value={fontName}>
                            {fontName}
                          </option>
                        ))}
                      </select>
                    </div>

                    {japaneseBook && (
                      <div className="flex items-center gap-2">
                        <span className="w-16 shrink-0 text-[11px] text-[var(--text-secondary)]">
                          {t('editor.writingDirection')}
                        </span>
                        <div className="theme-seg inline-flex overflow-hidden rounded-lg text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              onDisplaySettingsChange({
                                ...displaySettings,
                                writingMode: 'horizontal',
                              })
                            }
                            className={`px-2.5 py-1.5 font-medium transition ${
                              displaySettings.writingMode !== 'vertical'
                                ? 'theme-seg-active'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {t('editor.writingHorizontal')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onDisplaySettingsChange({
                                ...displaySettings,
                                writingMode: 'vertical',
                              })
                            }
                            className={`px-2.5 py-1.5 font-medium transition ${
                              displaySettings.writingMode === 'vertical'
                                ? 'theme-seg-active'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {t('editor.writingVertical')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {t('editor.themeSection')}
                    </div>
                    <ThemeSwatches
                      value={activeTheme}
                      onChange={(theme) => onDisplaySettingsChange({ ...displaySettings, theme })}
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {t('editor.translationLanguages')}
                    </div>
                    <div className="space-y-1.5">
                      {[...shownLangs, ...availableLangs.filter((lang) => !shownLangs.includes(lang))].map(
                        (lang) => {
                          const checked = shownLangs.includes(lang);
                          const orderIndex = shownLangs.indexOf(lang);
                          return (
                            <div key={lang} className="flex items-center gap-2">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={checked}
                                aria-label={displayLanguageName(lang, locale)}
                                onClick={() =>
                                  updateShownTranslations(toggleShown(shownLangs, lang))
                                }
                                className={`relative h-4 w-7 shrink-0 rounded-full transition ${
                                  checked ? 'bg-[var(--accent-strong)]' : 'bg-[var(--border)]'
                                }`}
                              >
                                <span
                                  className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition ${
                                    checked ? 'left-3.5' : 'left-0.5'
                                  }`}
                                />
                              </button>
                              <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--text)]">
                                {displayLanguageName(lang, locale)}
                              </span>
                              <button
                                type="button"
                                disabled={!checked || orderIndex <= 0}
                                onClick={() =>
                                  updateShownTranslations(moveShown(shownLangs, lang, -1))
                                }
                                aria-label={t('editor.moveLanguageUp', {
                                  lang: displayLanguageName(lang, locale),
                                })}
                                className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-25"
                              >
                                <ChevronUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!checked || orderIndex < 0 || orderIndex >= shownLangs.length - 1}
                                onClick={() =>
                                  updateShownTranslations(moveShown(shownLangs, lang, 1))
                                }
                                aria-label={t('editor.moveLanguageDown', {
                                  lang: displayLanguageName(lang, locale),
                                })}
                                className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-25"
                              >
                                <ChevronDown className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        },
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={onOpenBookSettings}
                      className="text-[11px] text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text)] hover:underline"
                    >
                      {t('editor.addLanguage')}
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {t('editor.readingAids')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {layerToggle(t('editor.layerBody'), displaySettings.showDisplayText, () =>
                        toggleLayer('showDisplayText'),
                      )}
                      {japaneseBook &&
                        layerToggle(t('editor.layerReading'), displaySettings.showReadingText, () =>
                          toggleLayer('showReadingText'),
                        )}
                      {layerToggle(
                        t('editor.layerTranslation'),
                        displaySettings.showTranslation,
                        () => toggleLayer('showTranslation'),
                      )}
                      {japaneseBook &&
                        layerToggle(
                          t('editor.hoverReading'),
                          Boolean(displaySettings.showHoverReading),
                          () =>
                            onDisplaySettingsChange({
                              ...displaySettings,
                              showHoverReading: !displaySettings.showHoverReading,
                            }),
                        )}
                      {layerToggle(
                        t('editor.hoverGloss'),
                        displaySettings.showHoverGloss !== false,
                        () =>
                          onDisplaySettingsChange({
                            ...displaySettings,
                            showHoverGloss: displaySettings.showHoverGloss === false,
                          }),
                      )}
                      {hasPictures &&
                        layerToggle(t('editor.pictures'), showPictures, () =>
                          onDisplaySettingsChange({
                            ...displaySettings,
                            showPictures: !showPictures,
                          }),
                        )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <span className="w-20 shrink-0 text-[11px] text-[var(--text-secondary)]">
                        {t('editor.lineNumbers')}
                      </span>
                      <div className="theme-field inline-flex items-center overflow-hidden rounded-lg text-[11px]">
                        {(['hover', 'always', 'off'] as const).map((mode) => {
                          const active = (displaySettings.lineNumbers ?? 'hover') === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() =>
                                onDisplaySettingsChange({ ...displaySettings, lineNumbers: mode })
                              }
                              aria-pressed={active}
                              className={`px-2 py-1 transition ${
                                active
                                  ? 'theme-accent-bg'
                                  : 'opacity-75 hover:bg-[var(--hover-bg)] hover:opacity-100'
                              }`}
                            >
                              {t(`editor.lineNumbers.${mode}`)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {displaySettings.showHoverGloss !== false &&
                      glossLangs.length > 1 && (
                        <label className="flex items-center gap-2 pt-1 text-[11px]">
                          <span className="w-20 shrink-0 text-[var(--text-secondary)]">
                            {t('editor.hoverGlossLang')}
                          </span>
                          <select
                            value={
                              glossLangs.includes(displaySettings.hoverGlossLang ?? '')
                                ? displaySettings.hoverGlossLang
                                : ''
                            }
                            onChange={(e) =>
                              onDisplaySettingsChange({
                                ...displaySettings,
                                hoverGlossLang: e.target.value,
                              })
                            }
                            className="theme-field min-w-0 flex-1 rounded-lg px-2 py-1"
                          >
                            <option value="">{t('editor.hoverGlossLang.auto')}</option>
                            {glossLangs.map((lang) => (
                              <option key={lang} value={lang}>
                                {displayLanguageName(lang, locale)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                    {japaneseBook && (
                      <div className="space-y-1.5 pt-1">
                        <select
                          value={displaySettings.readingMode}
                          onChange={(e) =>
                            onDisplaySettingsChange({
                              ...displaySettings,
                              readingMode: e.target.value as ReadingDisplayMode,
                              showReadingText: e.target.value !== 'plain',
                            })
                          }
                          className="theme-field w-full rounded-lg px-2 py-1.5 text-[11px]"
                        >
                          {READING_MODES.map((m) => (
                            <option key={m.id} value={m.id}>
                              {t(`editor.readingMode.${m.id}`)}
                            </option>
                          ))}
                        </select>
                        {(effectiveReadingMode === 'romaji-ruby' ||
                          effectiveReadingMode === 'furigana') && (
                          <div className="theme-field inline-flex items-center overflow-hidden rounded-lg text-[11px]">
                            <span className="px-2 text-[10px] text-[var(--text-muted)]">
                              {t('editor.ruby')}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustRubyScale(-0.05)}
                              className="px-2 py-1 transition hover:bg-[var(--hover-bg)]"
                              title="-5%"
                            >
                              −
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onDisplaySettingsChange({ ...displaySettings, rubyScale: 0.78 })
                              }
                              className="min-w-10 px-1 py-1 text-center font-mono text-[10px]"
                            >
                              {Math.round(rubyScale * 100)}%
                            </button>
                            <button
                              type="button"
                              onClick={() => adjustRubyScale(0.05)}
                              className="px-2 py-1 transition hover:bg-[var(--hover-bg)]"
                              title="+5%"
                            >
                              +
                            </button>
                          </div>
                        )}
                        {effectiveReadingMode === 'furigana' && (
                          <select
                            value={furiganaLevel}
                            onChange={(e) =>
                              onDisplaySettingsChange({
                                ...displaySettings,
                                furiganaLevel: e.target.value as FuriganaLevel,
                              })
                            }
                            className="theme-field w-full rounded-lg px-2 py-1.5 text-[11px]"
                          >
                            <option value="all">{t('editor.furiganaAll')}</option>
                            <option value="non-kyoiku">{t('editor.furiganaNonKyoiku')}</option>
                            <option value="non-joyo">{t('editor.furiganaNonJoyo')}</option>
                          </select>
                        )}
                        {analyzingMorphemes && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {t('editor.analyzing')}
                          </span>
                        )}
                      </div>
                    )}

                    {((japaneseBook && difficulty) || vocabLevel) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                        {japaneseBook && difficulty && (
                          <span
                            className="rounded-full border border-[var(--border)] px-2 py-0.5 font-semibold text-[var(--text-secondary)]"
                            title={t('editor.difficultyTitle', { score: difficulty.score })}
                          >
                            {
                              [
                                t('editor.difficulty.easy'),
                                t('editor.difficulty.medium'),
                                t('editor.difficulty.hard'),
                                t('editor.difficulty.veryHard'),
                              ][difficulty.level - 1]
                            }
                          </span>
                        )}
                        {vocabLevel && (
                          <span
                            className="rounded-full border border-[var(--border)] px-2 py-0.5 font-medium text-[var(--text-secondary)]"
                            title={t('editor.vocabLevelTitle')}
                          >
                            {t('editor.vocabLevel', { level: `N${vocabLevel.headline}` })}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setDisplayOpen(false);
                setMenuOpen(false);
                setBookmarksPanelOpen(!bookmarksOpen);
              }}
              aria-pressed={bookmarksOpen}
              aria-label={t('bookmarks.title')}
              title={t('bookmarks.title')}
              className={`theme-icon-button relative h-10 w-10 justify-center !px-0 ${
                bookmarksOpen ? 'theme-accent-bg' : ''
              }`}
            >
              <BookmarkIcon className="h-4 w-4" />
              {docBookmarkCount > 0 && (
                <span
                  className="absolute right-0.5 top-0.5 min-w-3.5 rounded-full bg-[var(--accent-soft)] px-0.5 text-center text-[9px] font-mono leading-4 tabular-nums text-[var(--accent)]"
                  aria-hidden="true"
                >
                  {docBookmarkCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setDisplayOpen(false);
                setMenuOpen(false);
                setNotesPanelOpen(!notesOpen);
              }}
              aria-pressed={notesOpen}
              aria-label={t('notes.title')}
              title={t('notes.title')}
              className={`theme-icon-button relative h-10 w-10 justify-center !px-0 ${
                notesOpen ? 'theme-accent-bg' : ''
              }`}
            >
              <NotebookText className="h-4 w-4" />
              {hasBookNotes && (
                <span
                  className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent-strong)]"
                  aria-hidden="true"
                />
              )}
            </button>

            <div ref={menuWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setDisplayOpen(false);
                  setMenuOpen((prev) => !prev);
                }}
                aria-expanded={menuOpen}
                aria-label={t('editor.bookMenu')}
                title={t('editor.bookMenu')}
                className={`theme-icon-button h-10 w-10 justify-center !px-0 ${
                  menuOpen ? 'theme-accent-bg' : ''
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
              {menuOpen && (
                <div className="theme-popover absolute right-0 top-full z-50 mt-2 w-64 space-y-1 p-2 text-xs shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenBookWizard();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    {t('editor.prepareBook')}
                  </button>
                  <button
                    type="button"
                    disabled={bookJobRunning && !prepareAudio?.running}
                    title={
                      bookJobRunning && !prepareAudio?.running
                        ? t('job.alreadyPreparing')
                        : prepareAudio?.running
                          ? t('editor.cancelPrepareAudio')
                          : t('editor.prepareAudioTip')
                    }
                    onClick={() => {
                      setMenuOpen(false);
                      if (prepareAudio?.running) {
                        onCancelPrepareAudio();
                      } else if (!(bookJobRunning && !prepareAudio?.running)) {
                        void onPrepareAudio();
                      }
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {prepareAudio?.running ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Headphones className="h-3.5 w-3.5" />
                    )}
                    {prepareAudio?.running
                      ? `${t('editor.cancelPrepareAudio')} (${prepareAudio.done}/${prepareAudio.total})`
                      : prepareAudio
                        ? t('editor.audioReady')
                        : t('editor.prepareAudio')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenBookSettings();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {t('editor.bookSettings')}
                  </button>
                  {document.lines.length > 1000 && (
                    <button
                      type="button"
                      disabled={bookJobRunning}
                      title={bookJobRunning ? t('job.alreadyPreparing') : undefined}
                      onClick={() => {
                        setMenuOpen(false);
                        if (!bookJobRunning) onOpenSplitBook();
                      }}
                      className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      {t('editor.splitVolumes')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setDisplayOpen(false);
                      setNotesPanelOpen(true);
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <NotebookText className="h-3.5 w-3.5" />
                    {t('notes.title')}
                    <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                      ⌘I
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onExportPackage();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <Package className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="flex min-w-0 flex-col">
                      <span>{t('editor.sharePackage')}</span>
                      <span className="text-[10px] leading-snug text-[var(--text-muted)]">
                        {t('editor.sharePackageDesc')}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenExportModal();
                    }}
                    className="theme-popover-item flex w-full items-start gap-2 px-2.5 py-2 text-left"
                  >
                    <Download className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="flex min-w-0 flex-col">
                      <span>{t('editor.export')}</span>
                      <span className="text-[10px] leading-snug text-[var(--text-muted)]">
                        {t('editor.exportDesc')}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenVocab();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <BookMarked className="h-3.5 w-3.5" />
                    {t('editor.vocabList')}
                    {vocabCount > 0 && (
                      <span className="ml-auto rounded-full bg-[var(--accent-soft)] px-1.5 text-[10px] font-semibold text-[var(--accent)]">
                        {vocabCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettings('ai');
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    {t('editor.characterVoices')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setFindOpen(true);
                      window.setTimeout(() => {
                        findInputRef.current?.focus();
                        findInputRef.current?.select();
                      }, 10);
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {t('editor.findInBook')}
                    <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">
                      ⌘F
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleCompactMode();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <Minimize2 className="h-3.5 w-3.5" />
                    {t('editor.miniPlayer')}
                  </button>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {t('editor.settings')}
                  </button>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRemoveFromLibrary();
                    }}
                    className="theme-popover-item flex w-full items-center gap-2 px-2.5 py-2 text-left text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('editor.removeFromLibrary')}
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenHelp}
              aria-label={t('help.button')}
              title={t('help.button')}
              className="theme-icon-button h-10 w-10 justify-center !px-0"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="reading-shell">
          <div className="reading-main">
        {furtherPosition && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-xs text-[var(--text-secondary)]">
            <span className="min-w-0 flex-1">
              {furtherPosition.machine
                ? t('editor.furtherPosition', {
                    line: furtherPosition.lastLineIndex + 1,
                    machine: displayMachineName(furtherPosition.machine),
                  })
                : t('editor.wereAtLine', { line: furtherPosition.lastLineIndex + 1 })}
            </span>
            <button
              type="button"
              onClick={() => onGoToFurtherPosition?.()}
              className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent-soft)]"
            >
              {t('editor.goThere')}
            </button>
            <button
              type="button"
              onClick={() => onDismissFurtherPosition?.()}
              aria-label={t('editor.dismiss')}
              title={t('editor.dismiss')}
              className="shrink-0 rounded p-0.5 text-[var(--text-muted)] transition hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {(loadingDoc || (analyzingMorphemes && morphemeProgress) || bookJobRunning) && (
          <div className="shrink-0 space-y-1.5 border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2">
            {loadingDoc && (
              <div className="space-y-1">
                <span className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('source.loading')}
                </span>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover-bg)]">
                  <div className="aozora-indeterminate-bar h-full rounded-full bg-[var(--accent)]" />
                </div>
              </div>
            )}
            {!loadingDoc && analyzingMorphemes && morphemeProgress && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t('editor.analyzing')} ({morphemeProgress.done} / {morphemeProgress.total})
                  </span>
                  <span className="font-mono">
                    {Math.round(
                      (morphemeProgress.done / Math.max(1, morphemeProgress.total)) * 100,
                    )}
                    %
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--hover-bg)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (morphemeProgress.done / Math.max(1, morphemeProgress.total)) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
            {bookJobRunning && (
              <div className="flex items-center gap-2 text-xs">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-rose-500" />
                <span
                  className="min-w-0 flex-1 truncate text-[var(--text-secondary)]"
                  title={bookJobProgress?.details ?? bookJobProgress?.message ?? t('job.preparing')}
                >
                  {bookJobProgress?.message ?? t('job.preparing')}
                </span>
                {typeof bookJobProgress?.percent === 'number' && (
                  <span className="shrink-0 font-mono text-[11px]">
                    {bookJobProgress.percent}%
                  </span>
                )}
                <button
                  type="button"
                  onClick={onStopBookJob}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-rose-500"
                >
                  <Square className="h-3 w-3 fill-current" />
                  {t('editor.stop')}
                </button>
              </div>
            )}
          </div>
        )}

        {findOpen && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-xs">
            <Search className="h-3.5 w-3.5 text-[var(--accent)]" />
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  jumpToFindMatch(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder={t('editor.findPlaceholder')}
              className="theme-field w-64 rounded-md px-2.5 py-1 text-xs"
            />
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {findQuery.trim()
                ? matchedLineIndices.length > 0
                  ? `${findCursor + 1} / ${matchedLineIndices.length}`
                  : '0 / 0'
                : ''}
            </span>
            <button
              type="button"
              disabled={matchedLineIndices.length === 0}
              onClick={() => jumpToFindMatch(-1)}
              className="theme-field rounded-md p-1 disabled:opacity-40"
              title="Shift+Enter"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={matchedLineIndices.length === 0}
              onClick={() => jumpToFindMatch(1)}
              className="theme-field rounded-md p-1 disabled:opacity-40"
              title="Enter"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setFindOpen(false);
                setFindQuery('');
              }}
              className="ml-auto rounded-md p-1 text-[var(--text-muted)] hover:text-[var(--text)]"
              title="Esc"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {document.lines.length > 0 && (playingIndex !== null || bookmarkIndex !== null) && (
          <div className="h-0.5 w-full shrink-0 bg-[var(--hover-bg)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    (((playingIndex ?? bookmarkIndex ?? 0) + 1) / document.lines.length) * 100,
                  ),
                )}%`,
              }}
            />
          </div>
        )}

        {displaySettings.writingMode === 'vertical' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
            <div className="border-b border-[var(--border)] px-6 py-1 text-[11px] text-[var(--text-muted)]">
              {t('editor.verticalHint')}
            </div>
            <div
              ref={setVerticalContainer}
              onWheel={(e) => {
                pauseOnWheel(e);
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && verticalContainerRef.current) {
                  verticalContainerRef.current.scrollLeft -= e.deltaY;
                }
              }}
              className="aozora-vertical-reader flex-1 overflow-x-auto overflow-y-hidden px-12 py-10 text-[var(--text)]"
              style={{ fontFamily: bodyCssFont }}
            >
              <div className="ml-10 border-l border-[var(--border)] pl-8">
                <h1 className="text-2xl font-bold tracking-widest text-[var(--text)]">
                  {document.title}
                </h1>
                <p className="mt-6 text-base text-[var(--text-secondary)]">
                  {displayedAuthor(document.author, t)}
                </p>
              </div>
              <div className="space-x-reverse" style={{ fontSize: `${fontPx.body}px` }}>
                {document.lines.map((line) => {
                  const isPlaying = playingIndex === line.index;
                  const isFindActive = activeFindLineIndex === line.index;
                  const isFindMatched = findOpen && matchedLineSet.has(line.index);
                  const lite = !nearLines.has(line.index) && !isPlaying && !isFindActive;
                  const liteSize = lite ? lineSizesRef.current.get(line.index) : undefined;
                  const tokens = lite
                    ? undefined
                    : applyRubyHintsAndDictionary(
                        lookupTokens(morphemeMap, line.displayText),
                        line.rubyHints,
                        dictionary,
                      );
                  const useFurigana = effectiveReadingMode === 'furigana' && Boolean(tokens);
                  return (
                    <p
                      key={line.id}
                      data-line-index={line.index}
                      data-lite={lite ? 'true' : undefined}
                      style={liteSize ? { width: `${liteSize}px` } : undefined}
                      ref={getVerticalLineRef(line.index)}
                      onClick={() => onStartContinuous(line.index)}
                      className={`cursor-pointer rounded-md px-1.5 py-1 transition ${
                        line.type === 'chapter'
                          ? 'mx-6 font-bold'
                          : line.isParagraphEnd
                            ? 'ml-3'
                            : 'ml-0.5'
                      } ${
                        isPlaying
                          ? 'theme-current-line'
                          : isFindActive
                            ? 'bg-amber-500/30 text-white ring-1 ring-amber-400/70'
                            : isFindMatched
                              ? 'bg-amber-500/15'
                              : 'hover:bg-[var(--hover-bg)]'
                      }`}
                    >
                      {tokens && (useFurigana || displaySettings.showHoverReading) ? (
                        <RubyTokens
                          tokens={tokens}
                          furigana={useFurigana}
                          furiganaLevel={furiganaLevel}
                          hover={Boolean(displaySettings.showHoverReading)}
                          hoverGloss={displaySettings.showHoverGloss !== false}
                        />
                      ) : (
                        line.displayText
                      )}
                      {practicePause && practicePause.lineIndex === line.index && (
                        <span className="ml-2 inline-flex items-center gap-1 font-sans text-[11px] font-semibold text-emerald-600">
                          <span>{t('editor.yourTurn')}</span>
                          {practicePause.total > 1 && (
                            <span className="font-mono tabular-nums">
                              {practicePause.pass}/{practicePause.total}
                            </span>
                          )}
                          <span className="relative inline-block h-1 w-12 overflow-hidden rounded-full bg-emerald-500/20">
                            <span
                              className="practice-pause-fill absolute inset-y-0 left-0 rounded-full bg-emerald-500"
                              style={{ animationDuration: `${practicePause.durationMs}ms` }}
                            />
                          </span>
                        </span>
                      )}
                    </p>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={setHorizontalContainer}
            onWheel={pauseOnWheel}
            className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-8"
          >
            <div
              className="mx-auto max-w-3xl"
              style={
                {
                  fontFamily: bodyCssFont,
                  '--aozora-ruby-scale': String(rubyScale),
                } as React.CSSProperties
              }
            >
              {document.lines.map((line) => {
                const isEditingReading = editingReadingId === line.id;
                const isEditingTranslation = editingTranslationId === line.id;
                const isPlayingLine = playingIndex === line.index;
                const isFindActiveLine = activeFindLineIndex === line.index;

                const lite =
                  !nearLines.has(line.index) &&
                  !isPlayingLine &&
                  !isFindActiveLine &&
                  !isEditingReading &&
                  !isEditingTranslation &&
                  bookmarkPopover?.lineIndex !== line.index &&
                  synthesizingIndex !== line.index;
                return (
                  <React.Fragment key={line.id}>
                    {renderPicturesBefore(line.index)}
                    <ScriptLineCard
                      lite={lite}
                      liteSize={lite ? lineSizesRef.current.get(line.index) : undefined}
                      line={line}
                      dictionary={dictionary}
                      preparedDictionary={preparedDictionary}
                      tokens={lookupTokens(morphemeMap, line.displayText)}
                      characters={characters}
                      characterEntry={characterMap.get(line.character)}
                      displaySettings={displaySettings}
                      effectiveReadingMode={effectiveReadingMode}
                      japaneseBook={japaneseBook}
                      bookLang={bookLang}
                      fontPx={fontPx}
                      translationCssFont={translationCssFont}
                      bookmark={bookmarkByLine.get(line.index) ?? null}
                      isHighlighted={highlightLineIndex === line.index}
                      onBookmarkClick={handleBookmarkClick}
                      bookmarkPopover={
                        bookmarkPopover?.lineIndex === line.index
                          ? renderBookmarkPopover()
                          : null
                      }
                      isPlaying={playingIndex === line.index}
                      practiceMode={practiceMode}
                      practiceRemaining={playingIndex === line.index ? practiceRemaining : null}
                      practicePause={
                        practicePause && practicePause.lineIndex === line.index ? practicePause : null
                      }
                      onPlayLineRepeat={onPlayLineRepeat}
                      isSynthesizing={synthesizingIndex === line.index}
                      isFindActive={activeFindLineIndex === line.index}
                      isFindMatched={findOpen && matchedLineSet.has(line.index)}
                      shownLangs={shownLangs}
                      translatingLangs={translatingLangs}
                      editingTranslationLang={editingTranslationLang}
                      isEditingReading={isEditingReading}
                      readingDraft={isEditingReading ? readingDraft : ''}
                      isEditingTranslation={isEditingTranslation}
                      translationDraft={isEditingTranslation ? translationDraft : ''}
                      registerLineRef={registerLineRef}
                      onStartContinuous={onStartContinuous}
                      onUpdateLineCharacter={onUpdateLineCharacter}
                      onUpdateLineReading={onUpdateLineReading}
                      onStartReadingEdit={startReadingEdit}
                      onChangeReadingDraft={setReadingDraft}
                      onCommitReadingEdit={commitReadingEdit}
                      onCancelReadingEdit={() => setEditingReadingId(null)}
                      onStartTranslationEdit={startTranslationEdit}
                      onChangeTranslationDraft={setTranslationDraft}
                      onCommitTranslationEdit={commitTranslationEdit}
                      onCancelTranslationEdit={() => setEditingTranslationId(null)}
                    />
                  </React.Fragment>
                );
              })}
              {renderPicturesBefore(document.lines.length)}
            </div>
          </div>
        )}

        <footer className="theme-bar flex min-h-[76px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-2 text-xs">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={navigatePrev}
              disabled={currentLineForNav <= 0}
              className="theme-icon-button h-9 w-9 justify-center !px-0 disabled:opacity-35"
              title={t('editor.previousLine')}
              aria-label={t('editor.previousLine')}
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (activePlayback) onTogglePause();
                else onStartContinuous(playingIndex ?? bookmarkIndex ?? 0);
              }}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-strong)] text-[var(--on-accent)] shadow-sm transition hover:opacity-90"
              title={
                isPaused
                  ? t('editor.resume')
                  : activePlayback
                    ? t('editor.pause')
                    : bookmarkIndex !== null && bookmarkIndex > 0
                      ? t('editor.playContinue')
                      : t('editor.playFromStart')
              }
              aria-label={
                isPaused
                  ? t('editor.resume')
                  : activePlayback
                    ? t('editor.pause')
                    : bookmarkIndex !== null && bookmarkIndex > 0
                      ? t('editor.playContinue')
                      : t('editor.playFromStart')
              }
            >
              {activePlayback && !isPaused ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={navigateNext}
              disabled={currentLineForNav >= document.lines.length - 1}
              className="theme-icon-button h-9 w-9 justify-center !px-0 disabled:opacity-35"
              title={t('editor.nextLine')}
              aria-label={t('editor.nextLine')}
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onStop}
              disabled={!activePlayback}
              className="theme-icon-button h-9 justify-center text-rose-500 disabled:opacity-35"
              title={t('editor.stop')}
              aria-label={t('editor.stop')}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          </div>

          <div className="flex items-center gap-1.5" title={t('editor.practiceTip')}>
            <Mic className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span className="hidden text-[11px] font-semibold text-[var(--text-muted)] lg:inline">
              {t('editor.practiceLabel')}
            </span>
            <select
              value={practiceMode}
              onChange={(e) => onPracticeModeChange(e.target.value as PracticeMode)}
              aria-label={t('editor.practiceLabel')}
              className="theme-field rounded-lg px-2 py-1.5 text-[11px] font-semibold"
            >
              <option value="off">{t('editor.practiceOff')}</option>
              <option value="gap1">1×</option>
              <option value="gap2">2×</option>
              <option value="gap3">3×</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5" title={t('editor.speed')}>
            <span className="hidden text-[11px] font-semibold text-[var(--text-muted)] lg:inline">
              {t('editor.speed')}
            </span>
            <select
              value={speedScale}
              onChange={(e) => onSpeedScaleChange(Number(e.target.value))}
              aria-label={t('editor.speed')}
              className="theme-field rounded-lg px-2 py-1.5 text-[11px] font-semibold"
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => (
                <option key={speed} value={speed}>
                  {speed.toFixed(2).replace(/0$/, '')}×
                </option>
              ))}
            </select>
          </div>

          <div
            className="flex items-center gap-1.5"
            title={`${t('editor.volume')} ${Math.round(playbackVolume * 100)}%`}
          >
            {playbackVolume <= 0 ? (
              <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            ) : playbackVolume < 0.5 ? (
              <Volume1 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            )}
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(playbackVolume * 100)}
              onChange={(e) => onPlaybackVolumeChange(Number(e.target.value) / 100)}
              aria-label={t('editor.volume')}
              className="h-1.5 w-20 cursor-pointer accent-[var(--accent)]"
            />
          </div>

          {renderSleepTimerControl()}

          <button
            type="button"
            onClick={onToggleRepeatSingleLine}
            className={`theme-icon-button h-9 justify-center ${
              repeatSingleLine ? 'theme-accent-bg' : ''
            }`}
            title={t('editor.repeatLine')}
            aria-label={t('editor.repeatLine')}
            aria-pressed={repeatSingleLine}
          >
            <Repeat1 className="h-3.5 w-3.5" />
          </button>

          <div className="relative ml-auto flex items-center gap-2">
            <div ref={goToWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setGoToValue(String(Math.min(document.lines.length, currentLineForNav + 1)));
                  setGoToOpen((prev) => !prev);
                }}
                aria-expanded={goToOpen}
                aria-label={t('editor.goToLine')}
                title={t('editor.goToLine')}
                className="theme-field rounded-md px-2 py-1 font-mono text-[11px] tabular-nums transition hover:brightness-110"
              >
                {Math.min(document.lines.length, currentLineForNav + 1)} / {document.lines.length}
              </button>
              {goToOpen && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!goToValue.trim()) return;
                    const parsed = Number(goToValue);
                    if (!Number.isFinite(parsed)) return;
                    const index = Math.max(
                      0,
                      Math.min(document.lines.length - 1, Math.trunc(parsed) - 1),
                    );
                    goToLineIndex(index, true);
                    setGoToOpen(false);
                  }}
                  className="theme-popover absolute bottom-full right-0 z-50 mb-2 w-44 space-y-1.5 p-2 shadow-2xl"
                >
                  <label className="block text-[10px] font-medium text-[var(--text-muted)]">
                    {t('editor.goToLine')}
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      ref={goToInputRef}
                      type="number"
                      min={1}
                      max={document.lines.length}
                      value={goToValue}
                      onChange={(event) => setGoToValue(event.target.value)}
                      placeholder={t('editor.goToLinePlaceholder')}
                      className="theme-field min-w-0 flex-1 rounded-md px-2 py-1 text-xs outline-none"
                    />
                    <button
                      type="submit"
                      aria-label={t('editor.goToLine')}
                      className="theme-accent-bg flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </form>
              )}
            </div>
            <span
              className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]"
              aria-live="polite"
            >
              {savingLibrary || hasUnsavedChanges ? t('editor.saving') : t('editor.saved')}
            </span>
          </div>
        </footer>
          </div>
          {notesOpen && (
            <BookNotesPanel
              key={document.id}
              bookId={document.id}
              title={document.title}
              author={document.author}
              language={bookLang}
              translationLanguages={translationLanguages}
              notes={bookNotes}
              conflictFiles={noteConflictFiles}
              loading={notesLoading}
              onSave={saveBookNote}
              onPendingDraftChange={onPendingNoteDraftChange}
              onClose={() => setNotesPanelOpen(false)}
              onOpenExternalUrl={onOpenExternalUrl}
            />
          )}
          {bookmarksOpen && (
            <BookmarksPanel
              key={document.id}
              document={document}
              bookmarks={bookmarks}
              positions={libraryPositions}
              onClose={() => setBookmarksPanelOpen(false)}
              onGoToLine={(lineIndex) => goToLineIndex(lineIndex, true)}
              onSaveBookmark={onSaveBookmark ?? (async (bookmark) => bookmark)}
              onDeleteBookmark={onDeleteBookmark ?? (() => undefined)}
            />
          )}
        </div>
      </main>
      {pictureViewer &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-6"
            onClick={() => setPictureViewer(null)}
          >
            <button
              type="button"
              aria-label={t('editor.closePicture')}
              title={t('editor.closePicture')}
              onClick={() => setPictureViewer(null)}
              className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={pictureViewer.url}
              alt={pictureViewer.alt}
              title={pictureViewer.alt}
              className="max-h-full max-w-full object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          window.document.body,
        )}
    </SpeakWordContext.Provider>
    </JapaneseGlossContext.Provider>
  );
};

interface BookPictureProps {
  bookId: string;
  picture: BookImage;
  url: string | null | undefined;
  onLoaded: (file: string, url: string | null) => void;
  onOpen: (viewer: { url: string; alt: string }) => void;
}

const BookPicture: React.FC<BookPictureProps> = ({
  bookId,
  picture,
  url,
  onLoaded,
  onOpen,
}) => {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (url !== undefined) return;
    const el = holderRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [url]);

  useEffect(() => {
    if (!visible || url !== undefined || !bookId) return;
    let cancelled = false;
    void window.aozoraApi
      .readBookImage(bookId, picture.file)
      .then((loaded) => {
        if (!cancelled) onLoaded(picture.file, loaded);
      })
      .catch(() => {
        if (!cancelled) onLoaded(picture.file, null);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, url, bookId, picture.file, onLoaded]);

  const alt = picture.alt ?? '';
  if (!url) return <div ref={holderRef} className="py-1" aria-hidden="true" />;
  return (
    <div ref={holderRef} className="flex justify-center py-2">
      <img
        src={url}
        alt={alt}
        title={alt || undefined}
        loading="lazy"
        onClick={() => onOpen({ url, alt })}
        className="max-h-[60vh] max-w-full cursor-zoom-in rounded-lg object-contain shadow-sm"
      />
    </div>
  );
};

interface ScriptLineCardProps {
  /** 画面から遠い行の簡易表示（本文だけ。ルビ・読み・翻訳・操作ボタンは描かない） */
  lite: boolean;
  /** 簡易表示のときの高さ（本格表示だったときに測った値。無ければ自然な高さ） */
  liteSize?: number;
  line: ScriptLine;
  dictionary: DictionaryEntry[];
  preparedDictionary: DictionaryEntry[];
  tokens?: MorphemeToken[];
  characters: CastCharacter[];
  characterEntry?: CastCharacter;
  displaySettings: DisplaySettings;
  effectiveReadingMode: ReadingDisplayMode;
  japaneseBook: boolean;
  bookLang: string;
  fontPx: FontPxSizes;
  translationCssFont: string;
  bookmark?: Bookmark | null;
  isHighlighted?: boolean;
  onBookmarkClick?: (lineIndex: number) => void;
  bookmarkPopover?: React.ReactNode;
  isPlaying: boolean;
  practiceMode: PracticeMode;
  /** 再生中カードだけに渡るリピーティング残り回数（現在の回を含む） */
  practiceRemaining: number | null;
  /** 「あなたの番」の間の表示（再生中カードだけに渡る） */
  practicePause: { lineIndex: number; pass: number; total: number; durationMs: number } | null;
  /** 数字ボタン: その行だけを count 回、間をあけて繰り返し再生する */
  onPlayLineRepeat: (index: number, count: number) => void;
  isSynthesizing: boolean;
  isFindActive: boolean;
  isFindMatched: boolean;
  shownLangs: string[];
  translatingLangs: string[];
  editingTranslationLang: string;
  isEditingReading: boolean;
  readingDraft: string;
  isEditingTranslation: boolean;
  translationDraft: string;
  registerLineRef: (index: number, el: HTMLElement | null) => void;
  onStartContinuous: (index: number) => void;
  onUpdateLineCharacter: (lineId: string, character: string) => void;
  onUpdateLineReading: (lineId: string, customReading: string | undefined) => void;
  onStartReadingEdit: (line: ScriptLine) => void;
  onChangeReadingDraft: (v: string) => void;
  onCommitReadingEdit: (line: ScriptLine) => void;
  onCancelReadingEdit: () => void;
  onStartTranslationEdit: (line: ScriptLine, lang: string) => void;
  onChangeTranslationDraft: (v: string) => void;
  onCommitTranslationEdit: (line: ScriptLine) => void;
  onCancelTranslationEdit: () => void;
}

const ScriptLineCard = React.memo<ScriptLineCardProps>(
  ({
    lite,
    liteSize,
    line,
    dictionary,
    preparedDictionary,
    tokens,
    characters,
    characterEntry,
    displaySettings,
    effectiveReadingMode,
    japaneseBook,
    bookLang,
    fontPx,
    translationCssFont,
    bookmark = null,
    isHighlighted = false,
    onBookmarkClick,
    bookmarkPopover,
    isPlaying,
    practiceMode,
    practiceRemaining,
    practicePause,
    onPlayLineRepeat,
    isSynthesizing,
    isFindActive,
    isFindMatched,
    shownLangs,
    translatingLangs,
    editingTranslationLang,
    isEditingReading,
    readingDraft,
    isEditingTranslation,
    translationDraft,
    registerLineRef,
    onStartContinuous,
    onUpdateLineCharacter,
    onUpdateLineReading,
    onStartReadingEdit,
    onChangeReadingDraft,
    onCommitReadingEdit,
    onCancelReadingEdit,
    onStartTranslationEdit,
    onChangeTranslationDraft,
    onCommitTranslationEdit,
    onCancelTranslationEdit,
  }) => {
    const { locale, t } = useI18n();
    const setCardRef = React.useCallback(
      (el: HTMLDivElement | null) => registerLineRef(line.index, el),
      [registerLineRef, line.index],
    );
    const lineNumbersMode = displaySettings.lineNumbers ?? 'hover';
    const lineNumberClassName =
      lineNumbersMode === 'always'
        ? 'opacity-100'
        : lineNumbersMode === 'off'
          ? 'opacity-0'
          : isPlaying || isHighlighted
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100';
    const bookmarkHex = bookmark ? BOOKMARK_COLOR_HEX[bookmark.color] : null;
    const cardClassName = `aozora-line-row group relative rounded-lg py-2.5 pl-8 pr-3 transition ${
      isPlaying
        ? 'theme-current-line'
        : isFindActive
          ? 'bg-amber-500/25 ring-1 ring-amber-500/50'
          : isFindMatched
            ? 'bg-amber-500/10'
            : isHighlighted
              ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
              : 'hover:bg-[var(--hover-bg)]'
    }${isPlaying && isHighlighted ? ' ring-1 ring-[var(--accent)]' : ''}`;

    if (lite) {
      return (
        <div
          ref={setCardRef}
          data-line-index={line.index}
          data-lite="true"
          className={`${cardClassName} overflow-hidden`}
          style={liteSize ? { height: `${liteSize}px` } : undefined}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-1.5 top-[0.8rem] w-4 text-right font-mono text-[10px] tabular-nums leading-4 text-[var(--text-muted)] select-none ${lineNumberClassName}`}
          >
            {line.index + 1}
          </span>
          {bookmark && bookmarkHex && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-1.5 left-0 top-1.5 w-1 rounded-full"
                style={{ backgroundColor: bookmarkHex }}
              />
              <BookmarkIcon
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-7 h-3 w-3"
                style={{ color: bookmarkHex }}
                fill={bookmarkHex}
              />
            </>
          )}
          <p
            style={{
              fontSize: `${line.type === 'chapter' ? fontPx.chapter : fontPx.body}px`,
            }}
            className={`min-w-0 leading-relaxed text-[var(--text)] ${
              line.type === 'chapter' ? 'font-bold' : ''
            }`}
          >
            {line.displayText}
          </p>
        </div>
      );
    }

    const baseReading = line.customReadingText ?? line.readingText;
    const effectiveReading = applyPreparedDictionaryKeepingRuby(
      baseReading,
      preparedDictionary,
      line.rubyHints,
      line.displayText,
    );
    const effectiveTokens = applyRubyHintsAndDictionary(tokens, line.rubyHints, dictionary);
    const hasReadingDiff = effectiveReading !== line.displayText;

    // With furigana or rōmaji above the words, the line is shown once, not plain and then again.
    const rubyReplacesText =
      japaneseBook &&
      displaySettings.showReadingText &&
      (effectiveReadingMode === 'furigana' || effectiveReadingMode === 'romaji-ruby');

    return (
      <div ref={setCardRef} data-line-index={line.index} className={cardClassName}>
        {bookmark && bookmarkHex && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1.5 left-0 top-1.5 w-1 rounded-full"
            style={{ backgroundColor: bookmarkHex }}
          />
        )}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1.5 top-[0.9rem] w-4 text-right font-mono text-[10px] tabular-nums leading-4 text-[var(--text-muted)] select-none ${lineNumberClassName}`}
        >
          {line.index + 1}
        </span>
        <div className="flex items-start gap-2">
          <div
            className={`flex shrink-0 flex-col items-center gap-1 pt-1 font-sans transition ${
              isPlaying || bookmark
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={() => onStartContinuous(line.index)}
              disabled={isSynthesizing}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                isPlaying
                  ? 'bg-[var(--accent-strong)] text-[var(--on-accent)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-strong)] hover:text-[var(--on-accent)]'
              }`}
              aria-label={t('editor.playFromHere').replace(/\s*▶\s*$/, '')}
            >
              {isSynthesizing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isPlaying ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3 w-3 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={() => onBookmarkClick?.(line.index)}
              aria-label={
                bookmark ? t('bookmarks.removeLine') : t('bookmarks.addLine')
              }
              title={bookmark ? t('bookmarks.removeLine') : t('bookmarks.addLine')}
              className={`flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-[var(--accent-soft)] ${
                bookmark ? 'opacity-100' : 'text-[var(--text-muted)]'
              }`}
            >
              <BookmarkIcon
                className="h-3.5 w-3.5"
                style={bookmarkHex ? { color: bookmarkHex } : undefined}
                fill={bookmarkHex ?? 'none'}
              />
            </button>
            {practiceMode !== 'off' && (() => {
              const settingRepeats =
                practiceMode === 'gap3' ? 3 : practiceMode === 'gap2' ? 2 : practiceMode === 'gap1' ? 1 : 0;
              const shown = isPlaying && practiceRemaining !== null ? practiceRemaining : settingRepeats;
              const playCount = settingRepeats > 0 ? settingRepeats : 1;
              return (
                <button
                  type="button"
                  onClick={() => onPlayLineRepeat(line.index, playCount)}
                  aria-label={t('editor.repeatAfterAria', { shown, count: playCount })}
                  title={t('editor.repeatLineTip', { count: playCount })}
                  className={`flex h-5 w-7 items-center justify-center rounded-md border font-mono text-[11px] font-bold leading-none tabular-nums transition ${
                    isPlaying && practiceRemaining !== null
                      ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-600'
                      : 'border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  {shown}
                </button>
              );
            })()}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-sans">
              {line.type === 'dialogue' && characters.length > 0 ? (
                <select
                  value={line.character}
                  onChange={(e) => onUpdateLineCharacter(line.id, e.target.value)}
                  className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 focus:outline-none"
                  title={t('editor.changeSpeaker')}
                >
                  <option value="セリフ" className="bg-[var(--bg-elevated)] text-[var(--text)]">
                    {t('editor.dialogueUnassigned')}
                  </option>
                  {!characterEntry && line.character !== 'セリフ' && (
                    <option value={line.character} className="bg-[var(--bg-elevated)]">
                      {getLocalizedCharacterName(undefined, line.character, locale)}
                    </option>
                  )}
                  {characters.map((ch) => (
                    <option key={ch.name} value={ch.name} className="bg-[var(--bg-elevated)]">
                      {getLocalizedCharacterName(ch, ch.name, locale)}
                    </option>
                  ))}
                </select>
              ) : line.type === 'chapter' ? (
                <LineTypeBadge
                  type={line.type}
                  character={
                    line.character === 'セリフ'
                      ? t('editor.dialogueLabel')
                      : getLocalizedCharacterName(characterEntry, line.character, locale)
                  }
                />
              ) : null}
              {line.customReadingText && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600">
                  {t('editor.readingEdited')}
                </span>
              )}
            </div>

            {/* 本文 */}
            {displaySettings.showDisplayText && !rubyReplacesText && (
              <p
                style={{
                  fontSize: `${line.type === 'chapter' ? fontPx.chapter : fontPx.body}px`,
                }}
                className={`leading-relaxed text-[var(--text)] ${
                  line.type === 'chapter' ? 'font-bold' : ''
                }`}
              >
                {!japaneseBook && displaySettings.showHoverGloss !== false ? (
                  <EuroHoverText
                    text={line.displayText}
                    lang={bookLang}
                    glossPref={hoverGlossPreference(
                      displaySettings.hoverGlossLang,
                      shownLangs,
                      locale,
                    ).join(',')}
                  />
                ) : displaySettings.showHoverReading && effectiveTokens ? (
                  <RubyTokens
                    tokens={effectiveTokens}
                    furigana={false}
                    hover
                    hoverGloss={displaySettings.showHoverGloss !== false}
                  />
                ) : (
                  line.displayText
                )}
              </p>
            )}

            {practicePause && (
              <div
                className="flex items-center gap-2 pt-0.5 font-sans text-[11px] font-semibold text-emerald-600"
                role="status"
                aria-live="polite"
              >
                <span>{t('editor.yourTurn')}</span>
                {practicePause.total > 1 && (
                  <span className="font-mono tabular-nums">
                    {practicePause.pass}/{practicePause.total}
                  </span>
                )}
                <span className="relative h-1 flex-1 overflow-hidden rounded-full bg-emerald-500/20">
                  <span
                    className="practice-pause-fill absolute inset-y-0 left-0 rounded-full bg-emerald-500"
                    style={{ animationDuration: `${practicePause.durationMs}ms` }}
                  />
                </span>
              </div>
            )}

            {/* 読み */}
            {japaneseBook && displaySettings.showReadingText &&
              (isEditingReading ? (
                <div className="space-y-1.5 pt-1 font-sans">
                  <textarea
                    value={readingDraft}
                    onChange={(e) => onChangeReadingDraft(e.target.value)}
                    rows={2}
                    className="theme-field w-full rounded-lg px-2.5 py-1.5 text-xs"
                    autoFocus
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onCommitReadingEdit(line)}
                      className="rounded-md bg-[var(--accent-strong)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent)] hover:opacity-90"
                    >
                      {t('editor.save')}
                    </button>
                    <button
                      type="button"
                      onClick={onCancelReadingEdit}
                      className="theme-field rounded-md px-2.5 py-1 text-[11px]"
                    >
                      {t('editor.cancel')}
                    </button>
                    {line.customReadingText && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateLineReading(line.id, undefined);
                          onCancelReadingEdit();
                        }}
                        className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t('editor.resetRuby')}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="group/reading flex items-start justify-between gap-2">
                  <div
                    className={`min-w-0 flex-1 ${rubyReplacesText && line.type === 'chapter' ? 'font-bold' : ''}`}
                  >
                    {effectiveReadingMode === 'plain' ? (
                      <p
                        className="leading-relaxed text-[var(--text-secondary)]"
                        style={{ fontSize: `${fontPx.sub}px` }}
                      >
                        <span className="mr-1.5 font-sans text-[10px] font-semibold text-[var(--text-muted)]">
                          {t('editor.readingPrefix')}
                        </span>
                        <span className={hasReadingDiff ? 'text-[var(--accent)]' : undefined}>
                          {effectiveReading}
                        </span>
                      </p>
                    ) : (
                      <MorphemeReadingView
                        hoverGloss={displaySettings.showHoverGloss !== false}
                        furiganaLevel={
                          isFuriganaLevel(displaySettings.furiganaLevel)
                            ? displaySettings.furiganaLevel
                            : 'all'
                        }
                        mode={effectiveReadingMode}
                        tokens={effectiveTokens}
                        fallbackText={rubyReplacesText ? line.displayText : effectiveReading}
                        fontSizePx={line.type === 'chapter' ? fontPx.chapter : fontPx.body}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartReadingEdit(line)}
                    className="shrink-0 rounded p-1 text-[var(--text-muted)] opacity-0 transition hover:text-[var(--text)] group-hover:opacity-100 group-focus-within:opacity-100"
                    title={t('editor.editReadingAudio')}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

            {/* 翻訳 */}
            {displaySettings.showTranslation &&
              shownLangs.map((lang) => {
                const translationText = line.translations?.[lang] ?? '';
                const editingThis = isEditingTranslation && editingTranslationLang === lang;
                const translating = translatingLangs.includes(lang);
                return editingThis ? (
                  <div key={lang} className="space-y-1.5 pt-1 font-sans">
                    <textarea
                      value={translationDraft}
                      onChange={(e) => onChangeTranslationDraft(e.target.value)}
                      rows={2}
                      placeholder={t('editor.translationPlaceholder', {
                        lang: lang.toUpperCase(),
                      })}
                      style={{ fontFamily: translationCssFont, fontSize: `${fontPx.sub}px` }}
                      className="theme-field w-full rounded-lg px-2.5 py-1.5 text-xs"
                      autoFocus
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onCommitTranslationEdit(line)}
                        className="rounded-md bg-[var(--accent-strong)] px-2.5 py-1 text-[11px] font-semibold text-[var(--on-accent)] hover:opacity-90"
                      >
                        {t('editor.save')}
                      </button>
                      <button
                        type="button"
                        onClick={onCancelTranslationEdit}
                        className="theme-field rounded-md px-2.5 py-1 text-[11px]"
                      >
                        {t('editor.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div key={lang} className="space-y-1 pt-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        style={{
                          fontFamily: translationCssFont,
                          fontSize: `${fontPx.sub}px`,
                        }}
                        className={`leading-relaxed ${
                          translationText && line.type === 'chapter' ? 'font-bold' : ''
                        }`}
                      >
                        <span
                          className={`mr-1.5 font-sans text-[9px] font-semibold uppercase text-[var(--text-muted)] transition ${
                            line.type === 'chapter'
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {lang.toUpperCase()}
                        </span>
                        {translationText ? (
                          <span className="aozora-translation-text">{translationText}</span>
                        ) : translating ? (
                          <span className="font-sans italic text-[var(--text-muted)]">
                            {t('editor.translating')}
                          </span>
                        ) : (
                          <span className="font-sans italic text-[var(--text-muted)]">
                            {t('editor.untranslated')}
                          </span>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() => onStartTranslationEdit(line, lang)}
                        className="shrink-0 rounded p-1 text-[var(--text-muted)] opacity-0 transition hover:text-[var(--text)] group-hover:opacity-100 group-focus-within:opacity-100"
                        title={t('editor.editTranslation')}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
        {bookmarkPopover}
      </div>
    );
  },
  (prev, next) =>
    prev.lite === next.lite &&
    prev.bookmark === next.bookmark &&
    prev.isHighlighted === next.isHighlighted &&
    prev.bookmarkPopover === next.bookmarkPopover &&
    prev.liteSize === next.liteSize &&
    prev.line === next.line &&
    prev.dictionary === next.dictionary &&
    prev.preparedDictionary === next.preparedDictionary &&
    prev.tokens === next.tokens &&
    prev.characters === next.characters &&
    prev.characterEntry === next.characterEntry &&
    prev.displaySettings === next.displaySettings &&
    prev.fontPx === next.fontPx &&
    prev.translationCssFont === next.translationCssFont &&
    prev.isPlaying === next.isPlaying &&
    // 数字ボタンの残り回数（カウントダウン）と回数設定の変更も描き直す
    prev.practiceMode === next.practiceMode &&
    prev.practiceRemaining === next.practiceRemaining &&
    prev.practicePause === next.practicePause &&
    prev.onPlayLineRepeat === next.onPlayLineRepeat &&
    prev.isSynthesizing === next.isSynthesizing &&
    prev.isFindActive === next.isFindActive &&
    prev.isFindMatched === next.isFindMatched &&
    prev.shownLangs === next.shownLangs &&
    prev.translatingLangs === next.translatingLangs &&
    prev.editingTranslationLang === next.editingTranslationLang &&
    prev.isEditingReading === next.isEditingReading &&
    prev.readingDraft === next.readingDraft &&
    prev.isEditingTranslation === next.isEditingTranslation &&
    prev.translationDraft === next.translationDraft,
);

const MorphemeReadingView = React.memo<{
  mode: Exclude<ReadingDisplayMode, 'plain'>;
  tokens?: MorphemeToken[];
  fallbackText: string;
  fontSizePx: number;
  furiganaLevel?: FuriganaLevel;
  hoverGloss?: boolean;
}>(({ mode, tokens, fallbackText, fontSizePx, furiganaLevel = 'all', hoverGloss = false }) => {
  const { t } = useI18n();
  if (!tokens && mode !== 'romaji-line') {
    return (
      <p className="leading-relaxed text-[var(--text)]" style={{ fontSize: `${fontSizePx}px` }}>
        {fallbackText}
      </p>
    );
  }
  if (!tokens) {
    return (
      <p className="text-xs italic text-slate-500">
        {t('editor.analyzing')} ({fallbackText.slice(0, 24)}…)
      </p>
    );
  }

  if (mode === 'romaji-line') {
    const romajiSentence = tokens
      .map((t) => t.romaji)
      .join(' ')
      .replace(/\s+([、。！？,.!?」』）)])/g, '$1')
      .replace(/([「『（(])\s+/g, '$1');
    return (
      <p
        className="font-sans leading-relaxed text-indigo-200"
        style={{ fontSize: `${fontSizePx}px` }}
      >
        <span className="mr-1.5 text-[10px] font-semibold text-slate-500">Romaji:</span>
        {romajiSentence}
      </p>
    );
  }

  if (mode === 'furigana') {
    return (
      <p
        className="aozora-ruby-line aozora-ruby-furigana text-slate-200"
        style={{ fontSize: `${fontSizePx}px` }}
      >
        <RubyTokens tokens={tokens} furigana furiganaLevel={furiganaLevel} hover hoverGloss={hoverGloss} />
      </p>
    );
  }

  // romaji-ruby（Fun Japanese 風：各単語の上にヘボン式ローマ字ルビ）
  return (
    <p
      className="aozora-ruby-line aozora-ruby-romaji text-slate-100"
      style={{ fontSize: `${fontSizePx}px` }}
    >
      {tokens.map((t, idx) =>
        t.isSymbol || !t.romaji ? (
          <React.Fragment key={`${idx}-${t.surface}`}>{t.surface}</React.Fragment>
        ) : (
          <ruby key={`${idx}-${t.surface}`}>
            {t.surface}
            <rt>{t.romaji}</rt>
          </ruby>
        ),
      )}
    </p>
  );
});

/** その語に読みがある（漢字を含み、表記と読みが違う）か */
function tokenHasReading(tok: MorphemeToken): boolean {
  return tok.hasKanji && Boolean(tok.hiragana) && tok.hiragana !== tok.surface;
}

/**
 * 形態素ごとに本文を描く。
 * - furigana: ふりがなをつける（furiganaLevel で難しい漢字だけに絞れる）
 * - hover: ふりがなをつけなかった語に、マウスを乗せると読みを出す
 * - hoverGloss: ホバーの吹き出しに学習者辞書の意味（先頭2件まで）と
 *   JLPT レベルも出す（辞書に無い語は読みだけ）
 */
const RubyTokens = React.memo<{
  tokens: MorphemeToken[];
  furigana: boolean;
  furiganaLevel?: FuriganaLevel;
  hover: boolean;
  hoverGloss?: boolean;
}>(({ tokens, furigana, furiganaLevel = 'all', hover, hoverGloss = false }) => {
  const { locale } = useI18n();
  const japaneseGloss = React.useContext(JapaneseGlossContext);
  return (
    <>
      {tokens.map((tok, idx) => {
        const key = `${idx}-${tok.surface}`;
        if (!tokenHasReading(tok)) {
          return <React.Fragment key={key}>{tok.surface}</React.Fragment>;
        }
        const showFurigana = furigana && needsFurigana(tok.surface, furiganaLevel);
        if (hover) {
          const tip = locale === 'ja' || !tok.romaji ? tok.hiragana : `${tok.hiragana} · ${tok.romaji}`;
          let gloss: string | undefined;
          if (hoverGloss) {
            const info = lookupLearnerWordForToken(tok);
            if (info) {
              const meaning = trimGlossSenses(
                learnerGloss(info, japaneseGloss.lang, japaneseGloss.glosses),
              );
              gloss = info.jlpt != null ? `N${info.jlpt} · ${meaning}` : meaning;
            }
          }
          // 抑揚グラフは読みの情報なので、意味表示（hoverGloss）とは独立に出す。
          // 辞書にアクセントが無い語では出さない
          const pitch = lookupLearnerPitchForToken(tok) ?? undefined;
          const dictForm = dictionaryFormLabel(tok) ?? undefined;
          return (
            <HoverWord
              key={key}
              surface={tok.surface}
              reading={tok.hiragana}
              tip={tip}
              gloss={gloss}
              pitch={pitch}
              dictForm={dictForm}
            >
              {showFurigana ? (
                <ruby>
                  {tok.surface}
                  <rt>{tok.hiragana}</rt>
                </ruby>
              ) : undefined}
            </HoverWord>
          );
        }
        if (showFurigana) {
          return (
            <ruby key={key}>
              {tok.surface}
              <rt>{tok.hiragana}</rt>
            </ruby>
          );
        }
        return <React.Fragment key={key}>{tok.surface}</React.Fragment>;
      })}
    </>
  );
});

/**
 * 読みのある語。マウスを乗せると読み（と抑揚グラフ・意味）の吹き出しを出し、
 * 🔊ボタンでその単語だけを読み上げる。吹き出しの大きさと文字は
 * 本文のフォントサイズにemで追従する（index.cssの.aozora-hover-tip）
 */
const HoverWord: React.FC<{
  surface: string;
  reading: string;
  tip: string;
  gloss?: string;
  pitch?: LearnerPitch;
  dictForm?: string | null;
  children?: React.ReactNode;
}> = ({ surface, reading, tip, gloss, pitch, dictForm, children }) => {
  const { locale, t } = useI18n();
  const speakWord = React.useContext(SpeakWordContext);
  const [speaking, setSpeaking] = useState(false);
  // 吹き出しはbody直下にポータルで出し、fixed配置で最前面に置く。
  // カード内absoluteだとスクロール領域の上端でクリップされて
  // ツールバーの下に隠れるため（index.cssの.aozora-hover-tip参照）
  const { wordRef, tipRef, tipPos, openTip, cancelClose, scheduleClose } = useHoverTip();

  const handleSpeak = async (e: React.MouseEvent) => {
    // 行クリック（連続再生の開始）に伝播させない
    e.stopPropagation();
    if (!speakWord || speaking) return;
    setSpeaking(true);
    try {
      // 単語だけでは高低の型が聞き取りにくいので、最小の文にして読む
      await speakWord(`${reading}です。`);
    } finally {
      setSpeaking(false);
    }
  };

  return (
    <span
      ref={wordRef}
      className="aozora-hover-word"
      onMouseEnter={openTip}
      onMouseLeave={scheduleClose}
    >
      {children ?? surface}
      {tipPos &&
        createPortal(
          <span
            ref={tipRef}
            className={`aozora-hover-tip${tipPos.below ? ' aozora-hover-tip-below' : ''}`}
            role="tooltip"
            style={{ left: tipPos.left, top: tipPos.top, fontSize: tipPos.fontPx }}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
          >
            {dictForm && (
              <span className="aozora-hover-tip-dictform">
                {t('editor.dictionaryForm', { form: dictForm })}
              </span>
            )}
            <span className="aozora-hover-tip-main">
              <span className="aozora-hover-tip-reading">{tip}</span>
              {speakWord && (
                <button
                  type="button"
                  className="aozora-hover-tip-speak"
                  onClick={(e) => void handleSpeak(e)}
                  disabled={speaking}
                  title={t('editor.pronounceWord')}
                  aria-label={t('editor.pronounceWord')}
                >
                  🔊
                </button>
              )}
            </span>
            {pitch && (
              <span className="aozora-hover-tip-pitch">
                <PitchAccentView
                  reading={pitch.reading}
                  pitch={pitch.pitch}
                  style={{ fontSize: '0.62em' }}
                />
                <span className="aozora-hover-tip-pitch-label">
                  {pitch.surface !== surface ? `${pitch.surface} · ` : ''}
                  {t('editor.pitchLabel', {
                    pitch: pitch.pitch,
                    pattern: pitchPatternLabel(pitch.reading, pitch.pitch, locale),
                  })}
                </span>
              </span>
            )}
            {gloss && <span className="aozora-hover-tip-gloss">{gloss}</span>}
          </span>,
          document.body,
        )}
    </span>
  );
};

const TogglePill: React.FC<{ label: string; active: boolean; onClick: () => void }> = ({
  label,
  active,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
      active
        ? 'bg-indigo-600/30 text-indigo-200 ring-1 ring-indigo-500/50'
        : 'bg-slate-800/70 text-slate-500 hover:text-slate-300'
    }`}
  >
    {label}
  </button>
);

const LineTypeBadge: React.FC<{ type: ScriptLine['type']; character: string }> = ({
  type,
  character,
}) => {
  const { t } = useI18n();
  if (type === 'chapter') {
    return (
      <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
        {t('editor.badgeChapter')}
      </span>
    );
  }
  if (type === 'dialogue') {
    return (
      <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
        {character}
      </span>
    );
  }
  return (
    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-400">
      {character}
    </span>
  );
};

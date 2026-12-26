import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, X } from 'lucide-react';
import { applyPreparedDictionaryKeepingRuby, prepareDictionary } from '@shared/aozoraParser';
import { isReaderShortcutActive } from '@shared/readerShortcuts';
import { createShortAudioController, type ShortAudioController } from '@shared/shortAudioController';
import type { ImportedDictionaryItem } from '@shared/dictionaryIO';
import { MENU_MESSAGES } from '@shared/locales';
import {
  countLinesAndCharacters,
  isPaidTranslationProvider,
  isPaidTtsEngine,
  providerDisplayName,
} from '@shared/aiProviders';
import { getLocalizedEngineName } from '@shared/ttsEngineLocales';
import {
  DEFAULT_ENGINE_URLS,
  getEnginePreset,
  TTS_ENGINE_PRESETS,
  type TtsEngineId,
} from '@shared/ttsEngines';
import {
  filterVoicesForCast,
  isAutoLanguageFollowEngine,
  resolveVoiceForLanguage,
} from '@shared/ttsVoiceMatcher';
import type {
  AddBookResult,
  AiProviderId,
  AiSettingsPublic,
  AiTaskProgressEvent,
  AozoraDocument,
  AppUpdateInfo,
  BookAudioEstimate,
  BookAudioItem,
  Bookmark,
  CastCharacter,
  DictionaryEntry,
  DisplaySettings,
  LibraryBookSummary,
  LibraryCopyBookAudio,
  ManifestVoice,
  MorphemeToken,
  QwenModelId,
  SaveAiSettingsRequest,
  SavedBookProject,
  PracticeMode,
  ReadingPosition,
  ScriptLine,
  SleepTimerMode,
  SuggestedReadingEntry,
  SynthesizeRequest,
  TtsEngineStatus,
  TtsVoiceOption,
  TtsVoiceSettings,
  VocabEntry,
} from '@shared/types';
import { AozoraBrowserModal } from './components/AozoraBrowserModal';
import { BookSettingsModal } from './components/BookSettingsModal';
import {
  BookWizard,
  WIZARD_SKIP_KEY,
  type BookWizardPlan,
} from './components/BookWizard';
import { ExportModal } from './components/ExportModal';
import { HelpModal } from './components/HelpModal';
import { LibraryHome } from './components/LibraryHome';
import { ScriptEditor, type PrepareAudioState } from './components/ScriptEditor';
import { SharePackageModal } from './components/SharePackageModal';
import { SplitBookModal } from './components/SplitBookModal';
import { SettingsModal, type SettingsSection } from './components/SettingsModal';
import { UnsavedConfirmModal } from './components/UnsavedConfirmModal';
import { VocabModal } from './components/VocabModal';
import { WelcomeWizard } from './components/WelcomeWizard';
import { useI18n, type MessageKey } from './i18n';
import { oneOf, usePersistedState } from './persistedState';
import { isBookJobRunning } from './bookJobState';
import type { FindBookFocusRequest } from './searchFocus';
import { bookLanguage } from '@shared/bookLanguage';
import { availableTranslations, resolveShown, shownForBook } from '@shared/shownTranslations';
import { hasSpeakableText } from '@shared/speakable';
import {
  bookLeaveJobAction,
  isProgressForBook,
  mergePartialTranslations,
  mergePartialTranslationsForBook,
  shouldPublishPrepareAudio,
} from '@shared/translationPartial';
import {
  flushNoteDraft,
  hasUnsavedNoteDraft,
  shouldLeaveReaderAfterSave,
  type PendingNoteDraft,
} from '@shared/noteDraft';
import {
  completeNewBookSplit,
  isBookStateUnchangedDuringSave,
  shouldClearDocumentOnDelete,
} from '@shared/bookState';
import { nextAudioScheduleStep, orderFromStart } from '@shared/preparation';
import { isQwenModelId, QWEN_MODEL_DEFAULT } from '@shared/qwenModels';
import { translationModelForEngine } from './translationEngines';
import { extractSentenceContaining } from '@shared/sentence';
import {
  buildSpeechRequest,
  resolveLineVoiceId,
  speechRequestKey,
  type SpeechRequestContext,
} from './speechRequest';
import {
  nextRepeatStep,
  practiceRepeats,
  repeatPauseMs,
} from '@shared/repeatPractice';
import { normalizeTheme } from './themes';
import { findFurtherPosition } from '@shared/bookmarks';
import { onNextFrameOrTimer } from '@shared/frameOrTimer';
import { bookVoiceChanged, isPlaybackSpeed, voiceSettingsForBook } from '@shared/bookVoice';
import { mergeProjects, sameContent } from '@shared/bookMerge';
import { archiveReplacedTranslations, finishReplaceTranslation } from '@shared/bookVersions';
import { LONG_BOOK_LINES, splitBook } from '@shared/splitBook';
import {
  lookupLearnerReading,
  lookupMeaning,
  lookupMeaningForToken,
} from '@shared/learnerDict';

type NoticePayload =
  | string
  | { key: MessageKey; params?: Record<string, string | number> }
  | null;

interface PreparationJobProgress {
  translated: Record<string, number>;
  audio: number;
  total: number;
}

interface PreparationJob {
  kind: 'prepare';
  langs: string[];
  audio: boolean;
  startedAt: number;
  progress: PreparationJobProgress;
}

// ipcRenderer.invoke の失敗は "Error invoking remote method 'tts:synthesize': Error: ..." と
// 前置きが付くので、バナーには本来のエラーメッセージだけを表示する
function cleanIpcErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

const DISPLAY_SETTINGS_KEY = 'aozora-voice:display-settings';
const FURIGANA_DEFAULT_KEY = 'entrelignes.furigana-default';
const BOOKMARKS_STORAGE_KEY = 'aozora-voice:bookmarks';
const VOICE_SETTINGS_KEY = 'aozora-voice:voice-settings';
const ENGINE_URLS_KEY = 'aozora-voice:engine-urls';
const DICTIONARY_STORAGE_KEY = 'aozora-voice:dictionary';
const BOOK_DICTIONARIES_STORAGE_KEY = 'aozora-voice:book-dictionaries';
const LAST_OPENED_BOOK_KEY = 'aozora-voice:last-opened-book';
const PRACTICE_MODE_KEY = 'aozora-voice:practice-mode';
const VOCAB_STORAGE_KEY = 'aozora-voice:vocab';
const LEGACY_SPEECH_LANG_KEY = 'aozora-voice:speech-lang';
const LEGACY_SPEECH_SOURCE_KEY = 'aozora-voice:speech-source';

function withShownTranslations(settings: DisplaySettings, shown: string[]): DisplaySettings {
  return {
    ...settings,
    shownTranslations: shown,
    translationLang: shown[0] ?? settings.translationLang,
    translationLang2: shown[1] ?? '',
    showTranslation: settings.showTranslation || shown.length > 0,
  };
}

function buildSplitProjects(project: SavedBookProject, parts: number): SavedBookProject[] {
  const savedAt = new Date().toISOString();
  return splitBook(project.document, parts).map((document) => ({
    id: document.id,
    savedAt,
    document,
    characters: project.characters.map((character) => ({ ...character })),
    characterVoiceMap: { ...project.characterVoiceMap },
    dictionary: project.dictionary.map((entry) => ({ ...entry })),
    engine: project.engine,
    voiceId: project.voiceId,
    dialogueVoiceId: project.dialogueVoiceId,
    speedScale: project.speedScale,
  }));
}

/** Languages the reader chose to show, book by book. */
const SHOWN_BY_BOOK_KEY = 'entrelignes:shown-by-book';

function loadShownByBook(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(SHOWN_BY_BOOK_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveShownForBook(bookId: string, shown: string[]): void {
  try {
    localStorage.setItem(
      SHOWN_BY_BOOK_KEY,
      JSON.stringify({ ...loadShownByBook(), [bookId]: shown }),
    );
  } catch {
    // ignore storage failures
  }
}

const WELCOME_DONE_STORAGE_KEY = 'entrelignes.welcome.done';

function loadWelcomeOpen(): boolean {
  try {
    return localStorage.getItem(WELCOME_DONE_STORAGE_KEY) === null;
  } catch {
    return false;
  }
}

function loadVocab(): VocabEntry[] {
  try {
    const raw = localStorage.getItem(VOCAB_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object' && typeof item.id === 'string' && typeof item.surface === 'string',
      )
      .map((item) => ({
        id: str(item.id),
        surface: str(item.surface),
        reading: str(item.reading),
        meaning: str(item.meaning),
        sentence: str(item.sentence),
        sentenceSpeech: str(item.sentenceSpeech),
        ...(typeof item.translation === 'string' && item.translation
          ? { translation: item.translation }
          : {}),
        bookTitle: str(item.bookTitle),
        bookAuthor: str(item.bookAuthor),
        addedAt: str(item.addedAt),
        // 学習者辞書から付けたアクセント型・JLPT レベル（再起動後も残す）
        ...(typeof item.pitch === 'number' && Number.isInteger(item.pitch) && item.pitch >= 0
          ? { pitch: item.pitch }
          : {}),
        ...(typeof item.jlpt === 'number' && item.jlpt >= 1 && item.jlpt <= 5
          ? { jlpt: item.jlpt }
          : {}),
      }));
  } catch {
    return [];
  }
}

/** 選択範囲が本文のどの行にあるか（行の要素に付けた data-line-index から調べる） */
function findSelectedLineIndex(): number | null {
  const node = window.getSelection()?.anchorNode ?? null;
  const el = node ? (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement) : null;
  const holder = el?.closest('[data-line-index]');
  const raw = holder?.getAttribute('data-line-index');
  const index = raw ? Number(raw) : NaN;
  return Number.isInteger(index) ? index : null;
}

function loadPracticeMode(): PracticeMode {
  try {
    const raw = localStorage.getItem(PRACTICE_MODE_KEY);
    return raw === 'gap1' || raw === 'gap2' || raw === 'gap3' ? raw : 'off';
  } catch {
    return 'off';
  }
}

type LastOpenedBook =
  | { kind: 'library'; id: string }
  | { kind: 'url'; url: string }
  | { kind: 'local-file'; path: string }
  | { kind: 'demo' };

function loadLastOpenedBook(): LastOpenedBook | null {
  try {
    const raw = localStorage.getItem(LAST_OPENED_BOOK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastOpenedBook>;
    if (parsed.kind === 'library' && typeof parsed.id === 'string' && parsed.id) {
      return { kind: 'library', id: parsed.id };
    }
    if (parsed.kind === 'url' && typeof parsed.url === 'string' && parsed.url) {
      return { kind: 'url', url: parsed.url };
    }
    if (parsed.kind === 'local-file' && typeof parsed.path === 'string' && parsed.path) {
      return { kind: 'local-file', path: parsed.path };
    }
    if (parsed.kind === 'demo') {
      return { kind: 'demo' };
    }
    return null;
  } catch {
    return null;
  }
}

function saveLastOpenedBook(entry: LastOpenedBook) {
  try {
    localStorage.setItem(LAST_OPENED_BOOK_KEY, JSON.stringify(entry));
  } catch {
    // 無視
  }
}

const VALID_ENGINE_IDS = new Set<string>(TTS_ENGINE_PRESETS.map((p) => p.id));

function loadEngineUrls(): Record<TtsEngineId, string> {
  try {
    const raw = localStorage.getItem(ENGINE_URLS_KEY);
    if (!raw) return { ...DEFAULT_ENGINE_URLS };
    const parsed = JSON.parse(raw) as unknown;
    const merged: Record<TtsEngineId, string> = { ...DEFAULT_ENGINE_URLS };
    if (parsed && typeof parsed === 'object') {
      // 文字列以外（null など）が保存されていた場合は既定のURLを使う
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (VALID_ENGINE_IDS.has(key) && typeof value === 'string') {
          merged[key as TtsEngineId] = value;
        }
      }
    }
    return merged;
  } catch {
    return { ...DEFAULT_ENGINE_URLS };
  }
}

function loadVoiceSettings(): TtsVoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<TtsVoiceSettings>;
    const engine =
      typeof parsed.engine === 'string' && VALID_ENGINE_IDS.has(parsed.engine)
        ? (parsed.engine as TtsEngineId)
        : DEFAULT_VOICE_SETTINGS.engine;
    const merged: TtsVoiceSettings = {
      ...DEFAULT_VOICE_SETTINGS,
      ...parsed,
      engine,
      characterVoiceMap: {},
    };
    // 数値の設定が壊れていた（null など）場合は既定値に戻す。
    // そのままだと画面の表示処理でエラーになり、アプリが真っ白になるため。
    const numericKeys = [
      'speedScale',
      'pitchScale',
      'intonationScale',
      'volumeScale',
      'styleWeight',
      'pauseSentenceMs',
      'pauseParagraphMs',
      'pauseChapterMs',
    ] as const;
    for (const key of numericKeys) {
      const value = merged[key];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        (merged as unknown as Record<string, unknown>)[key] = DEFAULT_VOICE_SETTINGS[key];
      }
    }
    // The speed menu used to change this; recordings are made at normal speed now.
    merged.speedScale = 1;
    if (typeof merged.voiceId !== 'string') merged.voiceId = DEFAULT_VOICE_SETTINGS.voiceId;
    if (!isQwenModelId(merged.qwenModel)) merged.qwenModel = QWEN_MODEL_DEFAULT;
    return merged;
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

function sanitizeDictionaryArray(raw: unknown): DictionaryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is DictionaryEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.surface === 'string' &&
        typeof item.reading === 'string' &&
        (item.romaji === undefined || typeof item.romaji === 'string'),
    )
    .map((item) => ({
      id: item.id,
      surface: item.surface,
      reading: item.reading,
      ...(item.romaji?.trim() ? { romaji: item.romaji.trim() } : {}),
    }));
}

function loadDictionary(): DictionaryEntry[] {
  try {
    const raw = localStorage.getItem(DICTIONARY_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeDictionaryArray(JSON.parse(raw));
  } catch {
    return [];
  }
}

type DocStorageTarget = Pick<AozoraDocument, 'id' | 'sourceUrl' | 'sourceType' | 'title'>;

/**
 * しおり・作品専用辞書を保存するときのキー。
 * 作品IDは読み込むたびに新しく作られるため、ライブラリに保存していない作品（URL・ファイル・サンプル）は
 * IDだけだと次回の起動で見つからない。そこで「読み込み元（URL・ファイルの場所）」のキーにも同じ内容を保存し、
 * 読み込むときは「作品ID → 読み込み元」の順に探す。
 */
function getDocStorageKeys(doc: DocStorageTarget): string[] {
  const sourceKey = doc.sourceUrl
    ? `src:${doc.sourceUrl}`
    : `src:${doc.sourceType}:${doc.title}`;
  return [doc.id, sourceKey];
}

function loadBookDictionaryForDoc(doc: DocStorageTarget): DictionaryEntry[] {
  try {
    const raw = localStorage.getItem(BOOK_DICTIONARIES_STORAGE_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, unknown>;
    for (const key of getDocStorageKeys(doc)) {
      const entries = sanitizeDictionaryArray(map[key]);
      if (entries.length > 0) return entries;
    }
    return [];
  } catch {
    return [];
  }
}

function saveBookDictionaryForDoc(doc: DocStorageTarget, entries: DictionaryEntry[]) {
  try {
    const raw = localStorage.getItem(BOOK_DICTIONARIES_STORAGE_KEY);
    const map = readObjectMap<DictionaryEntry[]>(raw);
    for (const key of getDocStorageKeys(doc)) {
      if (entries.length > 0) {
        map[key] = entries;
      } else {
        delete map[key];
      }
    }
    localStorage.setItem(BOOK_DICTIONARIES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 無視
  }
}

function mergeTwoLayerDictionaries(
  bookDict: DictionaryEntry[],
  globalDict: DictionaryEntry[],
): DictionaryEntry[] {
  if (bookDict.length === 0) return globalDict;
  if (globalDict.length === 0) return bookDict;
  // 作品専用辞書を優先（同じ surface が両方にあれば作品専用のみ残す）
  const bookSurfaces = new Set(bookDict.map((e) => e.surface));
  return [...bookDict, ...globalDict.filter((e) => !bookSurfaces.has(e.surface))];
}

/** 保存されたJSONが壊れていても（null や配列など）、空の入れ物から保存し直せるようにする */
function readObjectMap<T>(raw: string | null): Record<string, T> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, T>;
    }
  } catch {
    // 壊れている場合は作り直す
  }
  return {};
}

function loadBookmarkForDoc(doc: DocStorageTarget): number | null {
  try {
    const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, number>;
    for (const key of getDocStorageKeys(doc)) {
      const val = map[key];
      if (typeof val === 'number' && Number.isInteger(val) && val >= 0) return val;
    }
    return null;
  } catch {
    return null;
  }
}

function saveBookmarkForDoc(doc: DocStorageTarget, lineIndex: number) {
  try {
    const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    const map = readObjectMap<number>(raw);
    for (const key of getDocStorageKeys(doc)) {
      map[key] = lineIndex;
    }
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 無視
  }
}

const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  fontPreset: 'serif',
  fontSize: 'base',
  readingMode: 'furigana',
  writingMode: 'horizontal',
  showDisplayText: true,
  showReadingText: true,
  showTranslation: true,
  translationLang: 'en',
  showPictures: true,
  lineNumbers: 'hover',
  showSamples: true,
  theme: 'night',
};

const DEFAULT_AI_SETTINGS: AiSettingsPublic = {
  llmProvider: 'gemini',
  translationProvider: 'gemini',
  geminiModel: 'gemini-3.8-flash',
  openaiModel: 'gpt-4o-mini',
  openrouterModel: '',
  ollamaCloudModel: 'deepseek-v4.1-flash:1214',
  anthropicModel: '',
  localBaseUrl: 'http://127.0.0.1:11434/v1',
  localModel: '',
  plamoBaseUrl: 'http://127.0.0.1:11434',
  plamoModel: '',
  hasGeminiKey: false,
  hasOpenAiKey: false,
  hasOpenRouterKey: false,
  hasOllamaCloudKey: false,
  hasAnthropicKey: false,
  hasDeepLKey: false,
  hasLocalApiKey: false,
};

function loadDisplaySettings(): DisplaySettings {
  try {
    const raw = localStorage.getItem(DISPLAY_SETTINGS_KEY);
    if (!raw) return DEFAULT_DISPLAY_SETTINGS;
    const parsed = JSON.parse(raw) as unknown;
    const merged: DisplaySettings = { ...DEFAULT_DISPLAY_SETTINGS };
    if (parsed && typeof parsed === 'object') {
      // 既定値と同じ種類（文字・真偽値）の値だけを使う。壊れた値で画面が真っ白になるのを防ぐ
      const target = merged as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        const def = target[key];
        if (def === undefined) {
          if (
            typeof value === 'string' ||
            typeof value === 'boolean' ||
            (typeof value === 'number' && Number.isFinite(value))
          ) {
            target[key] = value;
          } else if (
            key === 'shownTranslations' &&
            Array.isArray(value) &&
            value.every((lang) => typeof lang === 'string')
          ) {
            target[key] = value;
          }
        } else if (typeof value === typeof def) {
          target[key] = value;
        }
      }
    }
    merged.theme = normalizeTheme(merged.theme);
    // Once: furigana used to be off by default, and opening a book without translations could
    // store "show none" for every other book.
    if (localStorage.getItem(FURIGANA_DEFAULT_KEY) !== '1') {
      localStorage.setItem(FURIGANA_DEFAULT_KEY, '1');
      if (merged.readingMode === 'plain') {
        merged.readingMode = 'furigana';
        merged.showReadingText = true;
      }
      if (merged.shownTranslations?.length === 0) delete merged.shownTranslations;
      localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(merged));
    }
    return merged;
  } catch {
    return DEFAULT_DISPLAY_SETTINGS;
  }
}

/** What books carry when nobody chose a voice for them (the first default, needs VOICEVOX). */
const UNCHOSEN_BOOK_VOICE: Pick<TtsVoiceSettings, 'engine' | 'voiceId'> = {
  engine: 'voicevox',
  voiceId: '3',
};

/** Works on a new Mac with nothing installed; the voice then follows the language of the book. */
const DEFAULT_VOICE_SETTINGS: TtsVoiceSettings = {
  engine: 'edge-tts',
  voiceId: 'ja-JP-NanamiNeural',
  dialogueVoiceId: null,
  characterVoiceMap: {},
  speedScale: 1.0,
  pitchScale: 0.0,
  intonationScale: 1.0,
  volumeScale: 1.0,
  styleWeight: 5.0,
  pauseSentenceMs: 350,
  pauseParagraphMs: 750,
  pauseChapterMs: 1600,
  qwenModel: QWEN_MODEL_DEFAULT,
};

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export default function App() {
  const { locale, t } = useI18n();
  const [engineUrls, setEngineUrls] = useState<Record<TtsEngineId, string>>(loadEngineUrls);
  const [voiceSettings, setVoiceSettings] = useState<TtsVoiceSettings>(loadVoiceSettings);
  const [engineStatus, setEngineStatus] = useState<TtsEngineStatus>(() => {
    const initialVoice = loadVoiceSettings();
    const initialUrls = loadEngineUrls();
    return {
      engine: initialVoice.engine,
      connected: false,
      baseUrl: initialUrls[initialVoice.engine] ?? DEFAULT_ENGINE_URLS[initialVoice.engine],
    };
  });
  const [voices, setVoices] = useState<TtsVoiceOption[]>([]);
  const [checkingEngine, setCheckingEngine] = useState(false);
  const [installingAivisModel, setInstallingAivisModel] = useState(false);

  const [document, setDocument] = useState<AozoraDocument | null>(null);
  const [view, setView] = useState<'library' | 'reader'>('library');
  const viewRef = useRef(view);
  viewRef.current = view;
  const [loadingDoc, setLoadingDoc] = useState(false);
  // 読み込みの連番。複数の読み込みが重なった場合、古い方の結果で新しい方を
  // 上書きしない（完了順ではなく開始順で最後のものを採用する）ための印
  const loadSeqRef = useRef(0);
  const [errorMessage, setErrorMessage] = useState<NoticePayload>(null);
  const [infoMessage, setInfoMessage] = useState<NoticePayload>(null);
  const [errorCountdown, setErrorCountdown] = useState<number>(10);
  const [infoCountdown, setInfoCountdown] = useState<number>(10);

  useEffect(() => {
    if (!errorMessage) return;
    setErrorCountdown(10);
    const id = window.setInterval(() => {
      setErrorCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setErrorMessage(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [errorMessage]);

  useEffect(() => {
    if (!infoMessage) return;
    setInfoCountdown(10);
    const id = window.setInterval(() => {
      setInfoCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setInfoMessage(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [infoMessage]);

  const renderNotice = (payload: NoticePayload): string | null => {
    if (!payload) return null;
    if (typeof payload === 'string') return payload;
    return t(payload.key, payload.params);
  };

  const [dictionary, setDictionary] = useState<DictionaryEntry[]>(loadDictionary);
  const [bookDictionary, setBookDictionary] = useState<DictionaryEntry[]>([]);
  const effectiveDictionary = React.useMemo(
    () => mergeTwoLayerDictionaries(bookDictionary, dictionary),
    [bookDictionary, dictionary],
  );
  const [morphemeRevision, setMorphemeRevision] = useState(0);
  const [displaySettings, setDisplaySettings] = useState<DisplaySettings>(loadDisplaySettings);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shareDialog, setShareDialog] = useState<{
    project: SavedBookProject;
    audio: BookAudioItem[];
    voice: ManifestVoice;
    languages: string[];
    bookmarkCount: number;
  } | null>(null);
  const sharingRef = useRef(false);
  const [shareProgress, setShareProgress] = useState<{
    title: string;
    done: number;
    total: number;
  } | null>(null);
  const [shareAudioEstimate, setShareAudioEstimate] = useState<BookAudioEstimate | null>(null);
  const [splitDialog, setSplitDialog] = useState<{
    mode: 'new' | 'library';
    title: string;
    lineCount: number;
  } | null>(null);
  const [splitBusy, setSplitBusy] = useState(false);
  const openBookFileRef = useRef<(filePath: string) => void>(() => {});
  const [browserModalOpen, setBrowserModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [helpInitialTopic, setHelpInitialTopic] = useState<string | null>(null);
  const [findBookRequest, setFindBookRequest] = useState<FindBookFocusRequest | null>(null);
  const findBookNonceRef = useRef(0);
  const [welcomeOpen, setWelcomeOpen] = useState(loadWelcomeOpen);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [bookSettingsOpen, setBookSettingsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [libraryFolder, setLibraryFolder] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_SPEECH_LANG_KEY);
      localStorage.removeItem(LEGACY_SPEECH_SOURCE_KEY);
    } catch {
      // ignore storage failures
    }
  }, []);

  // Phase 3 & 4: AI設定・配役・翻訳
  const [aiSettings, setAiSettings] = useState<AiSettingsPublic>(DEFAULT_AI_SETTINGS);
  const [characters, setCharacters] = useState<CastCharacter[]>([]);
  const [suggestedReadings, setSuggestedReadings] = useState<SuggestedReadingEntry[]>([]);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState<AiTaskProgressEvent | null>(null);

  // マイライブラリ & 未保存変更ガード
  const [libraryBooks, setLibraryBooks] = useState<LibraryBookSummary[]>([]);
  const [libraryShelves, setLibraryShelves] = useState<string[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [hasUnsavedNote, setHasUnsavedNote] = useState(false);
  const pendingNoteDraftRef = useRef<PendingNoteDraft | null>(null);
  const [savingLibrary, setSavingLibrary] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => Promise<void> | void) | null>(null);

  const [prepareAudio, setPrepareAudio] = useState<PrepareAudioState | null>(null);
  const prepareAudioCancelRef = useRef(false);
  const prepareAudioRunningRef = useRef(false);
  const aiRunningRef = useRef(false);
  const [job, setJob] = useState<PreparationJob | null>(null);
  const jobRef = useRef<PreparationJob | null>(null);
  const jobRunningRef = useRef(false);
  const translationActiveRef = useRef(false);
  const jobTranslatedSetsRef = useRef<Map<string, Set<number>>>(new Map());
  const pendingPartialsRef = useRef<Map<string, Record<number, string>>>(new Map());
  const pendingPartialsBookIdRef = useRef<string | null>(null);
  const partialFlushHandleRef = useRef<(() => void) | null>(null);
  const activeBookJobPromiseRef = useRef<Promise<unknown> | null>(null);
  const stoppedByLeaveRef = useRef(false);
  const autosaveRunningRef = useRef(false);
  const autosaveAgainRef = useRef(false);
  const autosavePendingNewLinesRef = useRef(0);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [synthesizingIndex, setSynthesizingIndex] = useState<number | null>(null);
  const [isContinuousPlaying, setIsContinuousPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [repeatSingleLine, setRepeatSingleLine] = usePersistedState(
    'aozora-voice:repeat-single-line',
    false,
  );
  const [bookmarkIndex, setBookmarkIndex] = useState<number | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [libraryPositions, setLibraryPositions] = useState<ReadingPosition[]>([]);
  const [furtherPosition, setFurtherPosition] = useState<ReadingPosition | null>(null);
  const [positionRevision, setPositionRevision] = useState(0);
  const [pendingLineRequest, setPendingLineRequest] = useState<{
    bookId: string;
    lineIndex: number;
    nonce: number;
  } | null>(null);
  const pendingLineNonceRef = useRef(0);
  const readingPositionChangedRef = useRef(false);
  const bookmarksRef = useRef<Bookmark[]>(bookmarks);
  bookmarksRef.current = bookmarks;

  // ミニプレイヤー（コンパクト表示）
  const [compactMode, setCompactMode] = usePersistedState('aozora-voice:compact-mode', false);

  // 再生音量（0〜1）。合成時の volumeScale とは別に、再生中の音声へ即時反映する
  const [playbackVolume, setPlaybackVolume] = usePersistedState(
    'aozora-voice:playback-volume',
    1,
    (value: unknown): value is number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1,
  );

  // 学習者向けの単語帳
  const [vocab, setVocab] = useState<VocabEntry[]>(loadVocab);
  const [vocabModalOpen, setVocabModalOpen] = useState(false);
  const vocabRef = useRef<VocabEntry[]>(vocab);
  vocabRef.current = vocab;
  useEffect(() => {
    try {
      localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(vocab));
    } catch {
      // 無視
    }
  }, [vocab]);

  // リピーティング練習モード（読み上げのあとに、まねして声に出す間をあける）
  const [practiceMode, setPracticeModeState] = useState<PracticeMode>(loadPracticeMode);
  const practiceModeRef = useRef<PracticeMode>(practiceMode);
  practiceModeRef.current = practiceMode;
  // リピーティング練習で再生中の行があと何回読まれるか（現在の回を含む）。
  // 練習オフ・再生中でないときは null で、カード側は設定回数を表示する
  const [practiceRemaining, setPracticeRemaining] = useState<number | null>(null);
  // 「Your turn」の間の表示（行・何回目・合計・バーの長さ）
  const [practicePause, setPracticePause] = useState<{
    lineIndex: number;
    pass: number;
    total: number;
    durationMs: number;
  } | null>(null);
  // 再生中の行が何回目の読み上げか（設定変更時に残り回数を数え直すため）
  const currentPassRef = useRef(1);
  // 数字ボタンでの単発N回再生中なら、その回数（通常再生では 0）
  const currentRepeatCountRef = useRef(0);
  const handlePracticeModeChange = useCallback((mode: PracticeMode) => {
    setPracticeModeState(mode);
    try {
      localStorage.setItem(PRACTICE_MODE_KEY, mode);
    } catch {
      // 無視
    }
    // 再生中に回数を変えたら、残り回数の表示も新しい設定で数え直す。
    // ただし数字ボタンでの単発N回再生中は、押したときの回数のまま数える
    setPracticeRemaining((prev) => {
      if (prev === null || currentRepeatCountRef.current > 0) return prev;
      const repeats = practiceRepeats(mode);
      return repeats === 0 ? null : Math.max(0, repeats - currentPassRef.current + 1);
    });
  }, []);

  const openSettings = useCallback((section: SettingsSection = 'voices') => {
    setSettingsSection(section);
    setSettingsOpen(true);
  }, []);

  useEffect(() => {
    const off = window.aozoraApi?.onOpenSettings?.(() => openSettings());
    return () => {
      off?.();
    };
  }, [openSettings]);

  useEffect(() => {
    void window.aozoraApi
      .getLibraryFolder()
      .then((folder) => setLibraryFolder(folder))
      .catch(() => setLibraryFolder(null));
  }, [settingsOpen, welcomeOpen]);

  // 右クリック「読み辞書に登録」で選んだ語（nonce は同じ語を続けて選んだときも反応させるため）
  const [dictPrefill, setDictPrefill] = useState<{ text: string; reading?: string; nonce: number } | null>(null);
  const dictPrefillNonceRef = useRef(0);
  const dictPrefillSeqRef = useRef(0);
  useEffect(() => {
    if (!dictPrefill) return;
    setSettingsSection('reading');
    setSettingsOpen(true);
  }, [dictPrefill?.nonce]);
  useEffect(() => {
    const off = window.aozoraApi?.onAddToDictionaryRequest?.((text) => {
      const surface = text.trim();
      const requestSeq = ++dictPrefillSeqRef.current;
      void (async () => {
        // 読みも一緒に渡す: 形態素解析 → 学習者辞書 の順に引く（単語帳追加と同じ引き方）
        let reading = '';
        if (surface) {
          try {
            const analyzed = await window.aozoraApi.analyzeMorphemesBatch([surface]);
            const tokens = Object.prototype.hasOwnProperty.call(analyzed, surface)
              ? analyzed[surface]
              : undefined;
            reading = tokens?.map((t) => t.hiragana || t.surface).join('') ?? '';
          } catch {
            // 読みは空のまま（辞書フォームで手で書ける）
          }
          if (!reading || reading === surface) {
            reading = lookupLearnerReading(surface) ?? '';
            if (reading === surface) reading = '';
          }
        }
        // 連続で別の語を選んだ場合は、あとから選んだ語だけを反映する
        // （先に選んだ語の解析が遅れて終わっても上書きしない）
        if (requestSeq !== dictPrefillSeqRef.current) return;
        dictPrefillNonceRef.current += 1;
        setDictPrefill({
          text,
          ...(reading ? { reading } : {}),
          nonce: dictPrefillNonceRef.current,
        });
      })();
    });
    return () => {
      off?.();
    };
  }, []);

  // スリープタイマー（'off' / 'chapter' / 分数）と残り秒数表示
  const [sleepTimerMode, setSleepTimerModeState] = useState<SleepTimerMode>('off');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  // 再生制御用 Ref
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const shortAudioRef = useRef<ShortAudioController | null>(null);
  if (!shortAudioRef.current) {
    shortAudioRef.current = createShortAudioController({
      createUrl: (audioBase64, mimeType) => base64ToBlobUrl(audioBase64, mimeType),
      revokeUrl: (url) => URL.revokeObjectURL(url),
      createAudio: (url) => new Audio(url),
    });
  }
  const playSessionRef = useRef(0);
  const pauseTimerRef = useRef<number | null>(null);
  const pendingNextIndexRef = useRef<number | null>(null);
  const pausedNextIndexRef = useRef<number | null>(null);
  // 再生のために音声合成が進行中かどうかと、合成中に一時停止が押されたかどうか
  const synthesizingForPlaybackRef = useRef(false);
  const pauseDuringSynthesisRef = useRef(false);
  // 「間」の待ち時間のあとに続けて再生するかどうか（1行だけのリピートでは false）
  const pendingContinuousRef = useRef(true);
  const pausedContinuousRef = useRef(true);
  // リピーティング練習で、その行を何回目に読むか（一時停止をはさんでも数え直さない）
  const pendingPassRef = useRef(1);
  const pausedPassRef = useRef(1);
  // 数字ボタンでの単発N回再生（0 なら通常再生）。「間」の待ち・一時停止をはさんでも引き継ぐ
  const pendingRepeatCountRef = useRef(0);
  const pausedRepeatCountRef = useRef(0);
  // 待っているのが「Your turn」の間かどうか（一時停止からの再開で次の手を決める）
  const pendingPracticeRef = useRef(false);
  const pausedPracticeRef = useRef(false);
  // スリープタイマー用 Ref（非同期の再生ループから参照する）
  const sleepDeadlineRef = useRef<number | null>(null);
  const sleepChapterIndexRef = useRef<number | null>(null);
  const sleepFadeFactorRef = useRef(1);
  const playbackVolumeRef = useRef(playbackVolume);
  playbackVolumeRef.current = playbackVolume;
  const sleepTickIntervalRef = useRef<number | null>(null);
  const sleepFadeIntervalRef = useRef<number | null>(null);
  const sleepHadPlaybackRef = useRef(false);
  const sleepDocIdRef = useRef<string | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const inFlightAudioRef = useRef<Map<string, Promise<string>>>(new Map());
  const MAX_AUDIO_CACHE_SIZE = 150;
  const repeatSingleLineRef = useRef(repeatSingleLine);
  const synthesizingIndexRef = useRef<number | null>(synthesizingIndex);
  const playingIndexRef = useRef<number | null>(playingIndex);
  const bookmarkIndexRef = useRef<number | null>(bookmarkIndex);
  const isContinuousPlayingRef = useRef(isContinuousPlaying);

  repeatSingleLineRef.current = repeatSingleLine;
  synthesizingIndexRef.current = synthesizingIndex;
  playingIndexRef.current = playingIndex;
  bookmarkIndexRef.current = bookmarkIndex;
  isContinuousPlayingRef.current = isContinuousPlaying;

  const clearAudioCache = useCallback(() => {
    audioCacheRef.current.forEach((blobUrl) => URL.revokeObjectURL(blobUrl));
    audioCacheRef.current.clear();
    inFlightAudioRef.current.clear();
  }, []);

  // 最新の状態を非同期再生ループから参照するための Ref
  const documentRef = useRef<AozoraDocument | null>(null);
  /** The version of the shared book file that the open book was made from. */
  const bookRevisionRef = useRef<{ id: string; revision?: string } | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = usePersistedState<number>(
    'entrelignes:playback-speed',
    1,
    isPlaybackSpeed,
  );
  const playbackSpeedRef = useRef(playbackSpeed);
  const voiceSettingsRef = useRef<TtsVoiceSettings>(voiceSettings);
  const dictionaryRef = useRef<DictionaryEntry[]>(effectiveDictionary);
  const bookDictionaryRef = useRef<DictionaryEntry[]>(bookDictionary);
  const engineUrlsRef = useRef<Record<TtsEngineId, string>>(engineUrls);
  const translationLangRef = useRef<string>(displaySettings.translationLang);
  const displaySettingsRef = useRef<DisplaySettings>(displaySettings);
  const charactersRef = useRef<CastCharacter[]>(characters);
  const voicesRef = useRef<TtsVoiceOption[]>(voices);
  const localeRef = useRef(locale);
  const aiSettingsRef = useRef<AiSettingsPublic>(aiSettings);

  documentRef.current = document;
  jobRef.current = job;
  voiceSettingsRef.current = voiceSettings;
  dictionaryRef.current = effectiveDictionary;
  bookDictionaryRef.current = bookDictionary;
  engineUrlsRef.current = engineUrls;
  translationLangRef.current = displaySettings.translationLang;
  displaySettingsRef.current = displaySettings;
  charactersRef.current = characters;
  voicesRef.current = voices;
  localeRef.current = locale;
  aiSettingsRef.current = aiSettings;

  const handleDisplaySettingsChange = useCallback((next: DisplaySettings) => {
    const before = displaySettingsRef.current.shownTranslations;
    const bookId = documentRef.current?.id;
    if (bookId && next.shownTranslations && next.shownTranslations.join() !== before?.join()) {
      saveShownForBook(bookId, next.shownTranslations);
    }
    translationLangRef.current = next.translationLang;
    displaySettingsRef.current = next;
    setDisplaySettings(next);
    try {
      localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // 無視
    }
  }, []);

  const updateVoiceSettingsImmediate = useCallback(
    (updater: (prev: TtsVoiceSettings) => TtsVoiceSettings) => {
      const next = updater(voiceSettingsRef.current);
      voiceSettingsRef.current = next;
      setVoiceSettings(next);
    },
    [],
  );

  // メニューバー「表示」の「名作サンプルを表示」チェック状態と同期
  useEffect(() => {
    window.aozoraApi?.setShowSamplesMenu?.(displaySettings.showSamples ?? true);
  }, [displaySettings.showSamples]);

  // テーマを <html data-theme="..."> に適用＆Electronメニューと同期
  useEffect(() => {
    const activeTheme = normalizeTheme(displaySettings.theme);
    window.document.documentElement.dataset.theme = activeTheme;
    window.aozoraApi?.setThemeMenu?.(activeTheme);
  }, [displaySettings.theme]);

  useEffect(() => {
    const offSamples = window.aozoraApi?.onToggleShowSamples?.((show) => {
      setDisplaySettings((prev) => {
        const next = { ...prev, showSamples: show };
        try {
          localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(next));
        } catch {
          // 無視
        }
        return next;
      });
    });
    const offTheme = window.aozoraApi?.onChangeTheme?.((theme) => {
      setDisplaySettings((prev) => {
        const next = { ...prev, theme: normalizeTheme(theme) };
        try {
          localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(next));
        } catch {
          // 無視
        }
        return next;
      });
    });
    const offUpdate = window.aozoraApi?.onUpdateAvailable?.((info) => {
      if (info.hasUpdate) {
        setUpdateInfo(info);
      }
    });
    return () => {
      offSamples?.();
      offTheme?.();
      offUpdate?.();
    };
  }, []);

  const refreshEngineReqIdRef = useRef(0);

  const refreshEngine = useCallback(async (targetEngine?: TtsEngineId, targetUrl?: string) => {
    const reqId = ++refreshEngineReqIdRef.current;
    const engine = targetEngine ?? voiceSettingsRef.current.engine;
    const baseUrl = targetUrl ?? engineUrlsRef.current[engine];
    setCheckingEngine(true);

    try {
      const status = await window.aozoraApi.checkTtsEngine(engine, baseUrl);
      if (reqId !== refreshEngineReqIdRef.current) return;
      setEngineStatus(status);

      if (status.connected) {
        const list = await window.aozoraApi.getTtsVoices(engine, baseUrl);
        if (reqId !== refreshEngineReqIdRef.current) return;
        setVoices(list);

        if (list.length > 0) {
          const ids = new Set(list.map((v) => v.id));
          setVoiceSettings((prev) => {
            if (prev.engine !== engine) return prev;
            const nextVoiceId = ids.has(prev.voiceId) ? prev.voiceId : list[0].id;
            const nextDialogueId =
              prev.dialogueVoiceId && ids.has(prev.dialogueVoiceId) ? prev.dialogueVoiceId : null;
            return {
              ...prev,
              voiceId: nextVoiceId,
              dialogueVoiceId: nextDialogueId,
            };
          });
        }
      } else {
        setVoices([]);
      }
    } catch (err) {
      if (reqId !== refreshEngineReqIdRef.current) return;
      setVoices([]);
      setEngineStatus({
        engine,
        connected: false,
        baseUrl,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (reqId === refreshEngineReqIdRef.current) {
        setCheckingEngine(false);
      }
    }
  }, []);

  const loadVoicesForEngine = useCallback(async (engine: TtsEngineId): Promise<TtsVoiceOption[]> => {
    try {
      const list = await window.aozoraApi.getTtsVoices(engine, engineUrlsRef.current[engine]);
      voicesRef.current = list;
      setVoices(list);
      return list;
    } catch {
      voicesRef.current = [];
      setVoices([]);
      return [];
    }
  }, []);

  const applyBookVoice = useCallback(
    (project: SavedBookProject) => {
      const before = voiceSettingsRef.current.engine;
      updateVoiceSettingsImmediate((prev) =>
        voiceSettingsForBook(
          prev,
          project,
          (engine) => VALID_ENGINE_IDS.has(engine),
          UNCHOSEN_BOOK_VOICE,
        ),
      );
      const engine = voiceSettingsRef.current.engine;
      if (engine !== before) void refreshEngine(engine, engineUrlsRef.current[engine]);
    },
    [refreshEngine, updateVoiceSettingsImmediate],
  );

  const refreshLibrary = useCallback(async () => {
    try {
      const list = await window.aozoraApi.listLibraryBooks();
      setLibraryBooks(list);
      setLibraryShelves(await window.aozoraApi.listLibraryShelves());
    } catch {
      // 無視
    }
  }, []);

  const markWelcomeDone = useCallback(() => {
    try {
      localStorage.setItem(WELCOME_DONE_STORAGE_KEY, '1');
    } catch {
      // 無視
    }
  }, []);

  const closeWelcome = useCallback(() => {
    markWelcomeDone();
    setWelcomeOpen(false);
  }, [markWelcomeDone]);

  const handleWelcomeOpenHelp = useCallback(
    (topicId?: string) => {
      markWelcomeDone();
      setWelcomeOpen(false);
      setHelpInitialTopic(topicId ?? 'getting-started');
      setHelpModalOpen(true);
    },
    [markWelcomeDone],
  );

  const handleWelcomeFindBook = useCallback(() => {
    markWelcomeDone();
    setWelcomeOpen(false);
    setCompactMode(false);
    setView('library');
    findBookNonceRef.current += 1;
    setFindBookRequest({
      target: localeRef.current === 'ja' ? 'aozora' : 'gutenberg',
      nonce: findBookNonceRef.current,
    });
  }, [markWelcomeDone, setCompactMode]);

  const handleOpenHelp = useCallback((topicId?: string) => {
    setHelpInitialTopic(topicId ?? null);
    setHelpModalOpen(true);
  }, []);

  const handleRunWelcomeGuide = useCallback(() => {
    setHelpModalOpen(false);
    setHelpInitialTopic(null);
    setWelcomeOpen(true);
  }, []);

  useEffect(() => {
    const off = window.aozoraApi?.onOpenWelcomeGuide?.(() => handleRunWelcomeGuide());
    return () => {
      off?.();
    };
  }, [handleRunWelcomeGuide]);

  const buildAudioPayloadForProject = useCallback(
    (project: SavedBookProject): { audio: BookAudioItem[]; voice: ManifestVoice } => {
      const settings = voiceSettingsRef.current;
      const ctx: SpeechRequestContext = {
        settings,
        baseUrl: engineUrlsRef.current[settings.engine],
        useTranslation: false,
        translationLang: '',
        bookLanguage: bookLanguage(project.document),
        voices: voicesRef.current,
        dictionary: dictionaryRef.current,
      };
      const audio: BookAudioItem[] = [];
      project.document.lines.forEach((line, lineIndex) => {
        const request = buildSpeechRequest(line, ctx);
        if (request) audio.push({ lineIndex, request });
      });
      const voice: ManifestVoice = {
        engine: settings.engine,
        voiceId: settings.voiceId,
        speedScale: settings.speedScale,
        pitchScale: settings.pitchScale,
        intonationScale: settings.intonationScale,
        volumeScale: settings.volumeScale,
        styleWeight: settings.styleWeight,
      };
      return { audio, voice };
    },
    [],
  );

  const buildCurrentProject = useCallback((): SavedBookProject | null => {
    const doc = documentRef.current;
    if (!doc) return null;
    const settings = voiceSettingsRef.current;
    const project: SavedBookProject = {
      id: doc.id,
      savedAt: new Date().toISOString(),
      document: doc,
      characters: charactersRef.current,
      characterVoiceMap: settings.characterVoiceMap ?? {},
      dictionary: bookDictionaryRef.current,
      engine: settings.engine,
      voiceId: settings.voiceId,
      dialogueVoiceId: settings.dialogueVoiceId,
      speedScale: settings.speedScale,
    };
    if (bookRevisionRef.current?.id === doc.id && bookRevisionRef.current.revision) {
      project.revision = bookRevisionRef.current.revision;
    }
    const readingPosition = bookmarkIndexRef.current ?? playingIndexRef.current;
    if (
      readingPositionChangedRef.current &&
      readingPosition !== null &&
      readingPosition !== undefined
    ) {
      project.lastLineIndex = readingPosition;
    }
    return project;
  }, []);

  /** Takes over what the other Mac changed, without losing what was done here meanwhile. */
  const applyMergedBook = useCallback(
    (sent: SavedBookProject, merged: SavedBookProject): boolean => {
      const current = buildCurrentProject();
      if (!current || current.id !== sent.id) return false;
      const next = mergeProjects(sent, current, merged, 'mine').merged;
      const changed = next.document !== documentRef.current;
      if (changed) {
        documentRef.current = next.document;
        setDocument(next.document);
      }
      if (!sameContent(next.characters, charactersRef.current)) {
        charactersRef.current = next.characters;
        setCharacters(next.characters);
      }
      if (!sameContent(next.dictionary, bookDictionaryRef.current)) {
        bookDictionaryRef.current = next.dictionary;
        setBookDictionary(next.dictionary);
      }
      if (bookVoiceChanged(next, current)) {
        applyBookVoice(next);
      }
      return changed;
    },
    [applyBookVoice, buildCurrentProject],
  );

  /** Saves and refreshes of the open book go one after the other, each from the last version. */
  const bookFileChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const inBookFileOrder = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const result = bookFileChainRef.current.then(task, task);
    bookFileChainRef.current = result.catch(() => undefined);
    return result;
  }, []);

  const handlePendingNoteDraftChange = useCallback((draft: PendingNoteDraft | null) => {
    pendingNoteDraftRef.current = draft;
    setHasUnsavedNote(hasUnsavedNoteDraft(draft));
  }, []);

  const flushPendingNoteDraft = useCallback(async (): Promise<boolean> => {
    const draft = pendingNoteDraftRef.current;
    if (!hasUnsavedNoteDraft(draft)) return true;
    try {
      await flushNoteDraft(draft, (bookId, lang, text) =>
        window.aozoraApi.writeBookNote(bookId, lang, text),
      );
      if (pendingNoteDraftRef.current === draft) {
        pendingNoteDraftRef.current = null;
        setHasUnsavedNote(false);
      }
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : { key: 'notes.saveFailed' });
      return false;
    }
  }, []);

  const saveCurrentToLibrary = useCallback(
    (options?: { silent?: boolean }): Promise<boolean> =>
      inBookFileOrder(async () => {
        flushPendingPartialsRef.current();
        // An autosave must not write a note that is still being edited: Cancel has to undo it.
        const notesOk = options?.silent ? true : await flushPendingNoteDraft();
        const doc = documentRef.current;
        if (!doc) return notesOk;
        setSavingLibrary(true);
        setErrorMessage(null);
        try {
          const settings = voiceSettingsRef.current;
          const project = buildCurrentProject();
          if (!project) return notesOk;
          const { audio, voice } = buildAudioPayloadForProject(project);
          const result = await window.aozoraApi.saveLibraryBook(project, audio, voice);
          saveLastOpenedBook({ kind: 'library', id: result.id });
          // 保存している間に編集が入っていたら、その編集はまだ保存されていないので「未保存」のままにする
          const unchangedDuringSave = isBookStateUnchangedDuringSave(
            {
              document: doc,
              characters: project.characters,
              dictionary: project.dictionary,
              characterVoiceMap: settings.characterVoiceMap,
              engine: settings.engine,
              voiceId: settings.voiceId,
              dialogueVoiceId: settings.dialogueVoiceId,
              speedScale: settings.speedScale,
            },
            {
              document: documentRef.current,
              characters: charactersRef.current,
              dictionary: bookDictionaryRef.current,
              characterVoiceMap: voiceSettingsRef.current.characterVoiceMap,
              engine: voiceSettingsRef.current.engine,
              voiceId: voiceSettingsRef.current.voiceId,
              dialogueVoiceId: voiceSettingsRef.current.dialogueVoiceId,
              speedScale: voiceSettingsRef.current.speedScale,
            },
          );
          if (documentRef.current?.id === project.id) {
            if (result.id !== project.id) {
              const alignedDoc = { ...documentRef.current, id: result.id };
              documentRef.current = alignedDoc;
              setDocument((prev) => (prev && prev.id === project.id ? { ...prev, id: result.id } : prev));
            }
            if (result.merged) {
              const alignedSent =
                result.id !== project.id
                  ? { ...project, id: result.id, document: { ...project.document, id: result.id } }
                  : project;
              applyMergedBook(alignedSent, result.merged);
            }
            bookRevisionRef.current = { id: result.id, revision: result.revision };
          }
          if (unchangedDuringSave) setHasUnsavedChanges(false);
          await refreshLibrary();
          if (!options?.silent) {
            setInfoMessage({ key: 'notice.savedLibrary', params: { title: doc.title } });
          }
          return notesOk;
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : { key: 'notice.saveFailed' });
          return false;
        } finally {
          setSavingLibrary(false);
        }
      }),
    [
      applyMergedBook,
      buildAudioPayloadForProject,
      buildCurrentProject,
      flushPendingNoteDraft,
      inBookFileOrder,
      refreshLibrary,
    ],
  );

  // While a book is open, take over the changes that another Mac makes to it.
  useEffect(() => {
    const id = document?.id;
    if (view !== 'reader' || !id) return;
    let alive = true;
    let checking = false;
    const check = async () => {
      const known = bookRevisionRef.current;
      if (checking || !known?.revision || known.id !== id) return;
      checking = true;
      try {
        if (!(await window.aozoraApi.isLibraryBookChanged(id, known.revision))) return;
        await inBookFileOrder(async () => {
          const project = buildCurrentProject();
          if (!alive || !project?.revision || project.id !== id) return;
          const refresh = await window.aozoraApi.refreshLibraryBook(project);
          if (!refresh || documentRef.current?.id !== id) return;
          const changed = applyMergedBook(project, refresh.merged);
          bookRevisionRef.current = { id, revision: refresh.revision };
          if (refresh.needsSave) setHasUnsavedChanges(true);
          if (changed) setInfoMessage({ key: 'notice.bookRefreshed' });
        });
      } catch {
        // The next check tries again; saving combines the versions anyway.
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 15_000);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [view, document?.id, applyMergedBook, buildCurrentProject, inBookFileOrder]);

  const triggerAutosave = useCallback((): Promise<void> => {
    if (autosaveRunningRef.current) {
      autosaveAgainRef.current = true;
      return Promise.resolve();
    }
    autosaveRunningRef.current = true;
    return (async () => {
      try {
        await saveCurrentToLibrary({ silent: true });
      } finally {
        autosaveRunningRef.current = false;
        if (autosaveAgainRef.current) {
          autosaveAgainRef.current = false;
          void triggerAutosave();
        }
      }
    })();
  }, [saveCurrentToLibrary]);

  // 変更があったら2秒後に自動保存する
  useEffect(() => {
    if (view !== 'reader' || !document || !hasUnsavedChanges) return;
    const timer = window.setTimeout(() => {
      void triggerAutosave();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [view, document, characters, bookDictionary, hasUnsavedChanges, triggerAutosave]);

  // Listening speed: the same recording is played faster or slower (the pitch stays natural),
  // so it works with every voice, at once, and keeps using the prepared audio.
  const handlePlaybackSpeedChange = useCallback(
    (speed: number) => {
      const clamped = Math.min(2, Math.max(0.5, speed));
      playbackSpeedRef.current = clamped;
      setPlaybackSpeed(clamped);
      if (audioRef.current) audioRef.current.playbackRate = clamped;
      shortAudioRef.current?.setPlaybackRate(clamped);
    },
    [setPlaybackSpeed],
  );

  const currentReadingStartIndex = useCallback((): number => {
    const lines = documentRef.current?.lines ?? [];
    if (lines.length === 0) return 0;
    const raw = playingIndexRef.current ?? bookmarkIndexRef.current ?? 0;
    return Math.max(0, Math.min(raw, lines.length - 1));
  }, []);

  const recordReadingPosition = useCallback((index: number) => {
    const doc = documentRef.current;
    if (!doc || doc.lines.length === 0) return;
    const clamped = Math.max(0, Math.min(Math.trunc(index), doc.lines.length - 1));
    bookmarkIndexRef.current = clamped;
    readingPositionChangedRef.current = true;
    setBookmarkIndex(clamped);
    saveBookmarkForDoc(doc, clamped);
    setPositionRevision((prev) => prev + 1);
  }, []);

  // Going back to look at an earlier line must not lose the place: offer the way back.
  const jumpToLine = useCallback(
    (index: number) => {
      const from = bookmarkIndexRef.current;
      recordReadingPosition(index);
      if (from !== null && from > index + 10) {
        setFurtherPosition({
          machine: '',
          lastLineIndex: from,
          updatedAt: new Date().toISOString(),
          isThisMac: true,
        });
      }
    },
    [recordReadingPosition],
  );

  // Someone who reads by scrolling, without sound, must find the place again too.
  const furtherPositionRef = useRef(furtherPosition);
  furtherPositionRef.current = furtherPosition;
  const rememberScrolledLine = useCallback(
    (index: number) => {
      const from = bookmarkIndexRef.current;
      if (from === index) return;
      recordReadingPosition(index);
      const further = furtherPositionRef.current;
      if (further && index >= further.lastLineIndex) {
        setFurtherPosition(null);
      } else if (!further && from !== null && from > index + 30) {
        setFurtherPosition({
          machine: '',
          lastLineIndex: from,
          updatedAt: new Date().toISOString(),
          isThisMac: true,
        });
      }
    },
    [recordReadingPosition],
  );

  const refreshCurrentBookmarks = useCallback(async (): Promise<void> => {
    const docId = documentRef.current?.id;
    if (!docId) {
      setBookmarks([]);
      setLibraryPositions([]);
      return;
    }
    try {
      const [nextBookmarks, positions] = await Promise.all([
        window.aozoraApi.listBookmarks(docId),
        window.aozoraApi.listLibraryPositions(docId),
      ]);
      setBookmarks(nextBookmarks);
      setLibraryPositions(positions);
    } catch {
      // Reading stays available if bookmark refresh fails.
    }
  }, []);

  useEffect(() => {
    setBookmarks([]);
    setLibraryPositions([]);
    void refreshCurrentBookmarks();
  }, [document?.id, refreshCurrentBookmarks]);

  const handleSaveBookmark = useCallback(async (bookmark: Bookmark): Promise<Bookmark> => {
    try {
      const saved = await window.aozoraApi.saveBookmark(bookmark);
      setBookmarks((prev) =>
        [...prev.filter((entry) => entry.id !== saved.id), saved].sort(
          (a, b) => a.lineIndex - b.lineIndex || a.id.localeCompare(b.id),
        ),
      );
      return saved;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      throw err;
    }
  }, []);

  const handleDeleteBookmark = useCallback(async (id: string): Promise<void> => {
    try {
      await window.aozoraApi.deleteBookmark(id);
      setBookmarks((prev) => prev.filter((entry) => entry.id !== id));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const flushPendingPartialsRef = useRef<() => boolean>(() => false);
  const flushPendingPartials = useCallback((): boolean => {
    if (partialFlushHandleRef.current !== null) {
      partialFlushHandleRef.current();
      partialFlushHandleRef.current = null;
    }
    const pending = pendingPartialsRef.current;
    if (pending.size === 0) return false;
    const pendingBookId = pendingPartialsBookIdRef.current;
    const snapshot = Array.from(pending.entries());
    pending.clear();
    pendingPartialsBookIdRef.current = null;
    const base = documentRef.current;
    if (!base || (pendingBookId && !isProgressForBook(pendingBookId, base.id))) return false;

    let merged = base;
    let newCount = 0;
    for (const [lang, partial] of snapshot) {
      let lineSet = jobTranslatedSetsRef.current.get(lang);
      if (!lineSet) {
        lineSet = new Set<number>();
        jobTranslatedSetsRef.current.set(lang, lineSet);
      }
      for (const key of Object.keys(partial)) {
        const idx = Number(key);
        if (!Number.isFinite(idx)) continue;
        if (!lineSet.has(idx)) {
          lineSet.add(idx);
          newCount += 1;
        }
      }
      merged =
        mergePartialTranslationsForBook(merged, pendingBookId ?? undefined, lang, partial) ??
        merged;
    }

    if (merged !== base) {
      documentRef.current = merged;
      setHasUnsavedChanges(true);
      setDocument((prev) => {
        if (!prev || prev.id !== merged.id) return prev;
        let next = prev;
        for (const [lang, partial] of snapshot) {
          next =
            mergePartialTranslationsForBook(next, pendingBookId ?? undefined, lang, partial) ??
            next;
        }
        return next;
      });
    }

    const sets = jobTranslatedSetsRef.current;
    setJob((prev) => {
      if (!prev) return prev;
      const translated = { ...prev.progress.translated };
      for (const lang of prev.langs) {
        const set = sets.get(lang);
        if (set) translated[lang] = set.size;
      }
      return { ...prev, progress: { ...prev.progress, translated } };
    });

    if (newCount > 0) {
      autosavePendingNewLinesRef.current += newCount;
      if (autosavePendingNewLinesRef.current >= 50) {
        autosavePendingNewLinesRef.current = 0;
        void triggerAutosave();
      }
    }
    return merged !== base;
  }, [triggerAutosave]);
  flushPendingPartialsRef.current = flushPendingPartials;

  const queuePartialTranslations = useCallback(
    (bookId: string | undefined, lang: string, partial: Record<number, string>) => {
      const currentId = documentRef.current?.id;
      if (!isProgressForBook(bookId, currentId)) return;
      const pending = pendingPartialsRef.current;
      if (
        pendingPartialsBookIdRef.current !== null &&
        pendingPartialsBookIdRef.current !== currentId
      ) {
        pending.clear();
      }
      pendingPartialsBookIdRef.current = currentId ?? null;
      const previous = pending.get(lang) ?? {};
      pending.set(lang, { ...previous, ...partial });
      if (partialFlushHandleRef.current !== null) return;
      partialFlushHandleRef.current = onNextFrameOrTimer(() => {
        partialFlushHandleRef.current = null;
        flushPendingPartials();
      });
    },
    [flushPendingPartials],
  );

  const markTranslatedLines = useCallback((lang: string, indices: number[]) => {
    if (indices.length === 0) return;
    let set = jobTranslatedSetsRef.current.get(lang);
    if (!set) {
      set = new Set<number>();
      jobTranslatedSetsRef.current.set(lang, set);
    }
    for (const idx of indices) {
      if (Number.isFinite(idx)) set.add(idx);
    }
    const count = set.size;
    setJob((prev) => {
      if (!prev || !prev.langs.includes(lang)) return prev;
      return {
        ...prev,
        progress: {
          ...prev.progress,
          translated: { ...prev.progress.translated, [lang]: count },
        },
      };
    });
  }, []);

  const applyBookChanges = useCallback(
    async (changes: {
      document?: AozoraDocument;
      voiceSettings?: Partial<TtsVoiceSettings>;
    }) => {
      if (changes.voiceSettings?.engine && changes.voiceSettings.engine !== voiceSettingsRef.current.engine) {
        await loadVoicesForEngine(changes.voiceSettings.engine);
      }
      if (changes.document) {
        documentRef.current = changes.document;
        setDocument(changes.document);
      }
      if (changes.voiceSettings) {
        const partial = changes.voiceSettings;
        updateVoiceSettingsImmediate((prev) => ({
          ...prev,
          ...partial,
          ...(partial.engine && partial.engine !== prev.engine
            ? { dialogueVoiceId: null, characterVoiceMap: {} }
            : {}),
        }));
      }
      setHasUnsavedChanges(true);
      await saveCurrentToLibrary();
    },
    [loadVoicesForEngine, saveCurrentToLibrary, updateVoiceSettingsImmediate],
  );

  // 未保存状態をメインプロセスへ同期（ウィンドウ終了時の確認ダイアログ用）
  useEffect(() => {
    window.aozoraApi.setUnsavedState(hasUnsavedChanges || hasUnsavedNote, document?.title);
  }, [hasUnsavedChanges, hasUnsavedNote, document?.title]);

  // Ctrl+S / Cmd+S ショートカットで即保存
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (
          !isReaderShortcutActive({
            view: viewRef.current,
            hasDocument: Boolean(documentRef.current),
            hasModal: Boolean(window.document.querySelector('[data-modal="true"]')),
            allowInModal: true,
          })
        ) {
          return;
        }
        e.preventDefault();
        void saveCurrentToLibrary();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saveCurrentToLibrary]);

  // ウィンドウ終了時の「保存して終了」リクエストを処理
  useEffect(() => {
    const unsub = window.aozoraApi.onRequestSaveBeforeClose(async () => {
      const notesOk = await flushPendingNoteDraft();
      const bookOk = await saveCurrentToLibrary();
      window.aozoraApi.notifySaveBeforeCloseDone(notesOk && bookOk);
    });
    return () => unsub();
  }, [flushPendingNoteDraft, saveCurrentToLibrary]);

  // アプリを閉じるときに再生位置を確実に残す。
  // 一時停止中・合成中・行間の待ち中は、次に読む行が再開位置になる。
  useEffect(() => {
    const onBeforeUnload = () => {
      const noteDraft = pendingNoteDraftRef.current;
      if (hasUnsavedNoteDraft(noteDraft)) {
        void window.aozoraApi
          .writeBookNote(noteDraft.bookId, noteDraft.lang, noteDraft.text)
          .catch(() => undefined);
      }
      const doc = documentRef.current;
      if (!doc) return;
      if (!readingPositionChangedRef.current) return;
      const position =
        pausedNextIndexRef.current ??
        pendingNextIndexRef.current ??
        synthesizingIndexRef.current ??
        bookmarkIndexRef.current ??
        playingIndexRef.current;
      if (position !== null && position >= 0 && position < doc.lines.length) {
        saveBookmarkForDoc(doc, position);
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // ライブラリに保存済みの本は、再生位置をプロジェクトファイル側にも反映する
  // （一覧の進捗表示と、次回開いたときの位置が古くならないように）
  const libraryBooksRef = useRef<LibraryBookSummary[]>(libraryBooks);
  libraryBooksRef.current = libraryBooks;
  useEffect(() => {
    if (!document || bookmarkIndex === null) return;
    if (!readingPositionChangedRef.current) return;
    if (!libraryBooksRef.current.some((b) => b.id === document.id)) return;
    const docId = document.id;
    const position = bookmarkIndex;
    const timer = window.setTimeout(() => {
      if (!readingPositionChangedRef.current) return;
      void window.aozoraApi.updateLibraryBookPosition(docId, position).catch(() => {});
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [document?.id, bookmarkIndex, positionRevision]);

  // 左側パネルの音声設定・接続先URL・読み辞書を自動永続化（作品切替や再起動でも保持）
  useEffect(() => {
    try {
      const { characterVoiceMap: _omit, ...persistable } = voiceSettings;
      localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(persistable));
    } catch {
      // 無視
    }
  }, [voiceSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(ENGINE_URLS_KEY, JSON.stringify(engineUrls));
    } catch {
      // 無視
    }
  }, [engineUrls]);

  useEffect(() => {
    try {
      localStorage.setItem(DICTIONARY_STORAGE_KEY, JSON.stringify(dictionary));
    } catch {
      // 無視
    }
  }, [dictionary]);

  // 作品専用辞書を作品IDごとに localStorage へ自動保存
  useEffect(() => {
    if (!document?.id) return;
    saveBookDictionaryForDoc(
      {
        id: document.id,
        sourceUrl: document.sourceUrl,
        sourceType: document.sourceType,
        title: document.title,
      },
      bookDictionary,
    );
  }, [document?.id, document?.sourceUrl, document?.sourceType, document?.title, bookDictionary]);

  // 作品の言語が変わったときに、Google TTS / Microsoft Edge TTS / Voiceger の話者を自動追従
  const prevAutoLangKeyRef = useRef<string>(`${document?.language ?? ''}`);
  useEffect(() => {
    const nextKey = `${document?.language ?? ''}`;
    const targetLang = bookLanguage(document);
    const keyChanged = prevAutoLangKeyRef.current !== nextKey;
    prevAutoLangKeyRef.current = nextKey;

    if (!keyChanged) {
      return;
    }

    setVoiceSettings((prev) => {
      if (!isAutoLanguageFollowEngine(prev.engine, prev.voiceId, voices)) {
        return prev;
      }
      const nextVoiceId = resolveVoiceForLanguage(prev.engine, prev.voiceId, targetLang, voices);
      const nextDialogueId = prev.dialogueVoiceId
        ? resolveVoiceForLanguage(prev.engine, prev.dialogueVoiceId, targetLang, voices)
        : null;
      if (nextVoiceId === prev.voiceId && nextDialogueId === prev.dialogueVoiceId) {
        return prev;
      }
      return {
        ...prev,
        voiceId: nextVoiceId,
        dialogueVoiceId: nextDialogueId,
      };
    });
  }, [document?.language, voices]);

  // 起動時に初期エンジン接続確認・AI設定ロード・ライブラリ一覧・前回開いていた本の自動復元
  useEffect(() => {
    const initialEngine = voiceSettingsRef.current.engine;
    const initialUrl = engineUrlsRef.current[initialEngine] ?? DEFAULT_ENGINE_URLS[initialEngine];
    void refreshEngine(initialEngine, initialUrl);
    void (async () => {
      const restoreSeq = ++loadSeqRef.current;
      setLoadingDoc(true);
      try {
        const [ai, libs] = await Promise.all([
          window.aozoraApi.getAiSettings(),
          window.aozoraApi.listLibraryBooks(),
        ]);
        setAiSettings(ai);
        setLibraryBooks(libs);
        void window.aozoraApi
          .listLibraryShelves()
          .then(setLibraryShelves)
          .catch(() => undefined);
        // 復元より後にユーザーの読み込みが始まっていたら、そちらに譲る
        if (restoreSeq !== loadSeqRef.current) return;

        const lastBook = loadLastOpenedBook();
        let restored = false;

        if (lastBook?.kind === 'library' && libs.some((b) => b.id === lastBook.id)) {
          try {
            const project = await window.aozoraApi.loadLibraryBook(lastBook.id);
            const positions = await window.aozoraApi
              .listLibraryPositions(lastBook.id)
              .catch(() => [] as ReadingPosition[]);
            if (restoreSeq !== loadSeqRef.current) return;
            bookRevisionRef.current = { id: project.id, revision: project.revision };
            setDocument(project.document);
            // しおりは再生のたびに更新される最新の位置。プロジェクト内の
            // lastLineIndex は保存時点の位置なので、しおりを優先する
            const newestPosition = positions[0];
            const rawBm = newestPosition
              ? newestPosition.lastLineIndex
              : loadBookmarkForDoc(project.document) ??
                (typeof project.lastLineIndex === 'number' ? project.lastLineIndex : null);
            const validBm =
              rawBm !== null && rawBm >= 0 && project.document.lines.length > 0
                ? Math.min(rawBm, project.document.lines.length - 1)
                : null;
            readingPositionChangedRef.current = false;
            bookmarkIndexRef.current = validBm;
            setBookmarkIndex(validBm);
            setLibraryPositions(positions);
            setFurtherPosition(findFurtherPosition(positions));
            setCharacters(project.characters ?? []);
            const localBookDict = loadBookDictionaryForDoc(project.document);
            const savedProjectDict = sanitizeDictionaryArray(project.dictionary);
            setBookDictionary(
              savedProjectDict.length > 0
                ? mergeTwoLayerDictionaries(localBookDict, savedProjectDict)
                : localBookDict,
            );
            applyBookVoice(project);
            restored = true;
          } catch {
            // ライブラリ復元失敗時はフォールバック
          }
        } else if (lastBook?.kind === 'url') {
          try {
            const doc = await window.aozoraApi.loadFromUrl(lastBook.url);
            if (restoreSeq !== loadSeqRef.current) return;
            setDocument(doc);
            setBookDictionary(loadBookDictionaryForDoc(doc));
            const urlBm = loadBookmarkForDoc(doc);
            const validUrlBm = urlBm !== null && urlBm < doc.lines.length ? urlBm : null;
            readingPositionChangedRef.current = false;
            bookmarkIndexRef.current = validUrlBm;
            setBookmarkIndex(validUrlBm);
            setLibraryPositions([]);
            setFurtherPosition(null);
            restored = true;
          } catch {
            // オフライン等でURL復元失敗時はオフラインデモへフォールバック
          }
        } else if (lastBook?.kind === 'local-file') {
          try {
            const doc = await window.aozoraApi.loadLocalFileByPath(lastBook.path);
            if (restoreSeq !== loadSeqRef.current) return;
            setDocument(doc);
            setBookDictionary(loadBookDictionaryForDoc(doc));
            const fileBm = loadBookmarkForDoc(doc);
            const validFileBm = fileBm !== null && fileBm < doc.lines.length ? fileBm : null;
            readingPositionChangedRef.current = false;
            bookmarkIndexRef.current = validFileBm;
            setBookmarkIndex(validFileBm);
            setLibraryPositions([]);
            setFurtherPosition(null);
            restored = true;
          } catch {
            // ファイルが移動・削除されていたらライブラリ画面を表示する
          }
        } else if (lastBook?.kind === 'demo') {
          try {
            const demo = await window.aozoraApi.loadBuiltInDemo();
            if (restoreSeq !== loadSeqRef.current) return;
            setDocument(demo);
            setBookDictionary(loadBookDictionaryForDoc(demo));
            const demoBm = loadBookmarkForDoc(demo);
            const validDemoBm = demoBm !== null && demoBm < demo.lines.length ? demoBm : null;
            readingPositionChangedRef.current = false;
            bookmarkIndexRef.current = validDemoBm;
            setBookmarkIndex(validDemoBm);
            setLibraryPositions([]);
            setFurtherPosition(null);
            restored = true;
          } catch {
            // デモを読み込めなければライブラリ画面を表示する
          }
        }

        setView(restored ? 'reader' : 'library');
        setHasUnsavedChanges(false);
      } catch {
        // 初期化失敗時は空のままにする
      } finally {
        if (restoreSeq === loadSeqRef.current) {
          setLoadingDoc(false);
        }
      }
    })();

    const unsubscribeAi = window.aozoraApi.onAiProgress((ev) => {
      if (!isProgressForBook(ev.bookId, documentRef.current?.id)) return;
      setAiProgress(ev);
      if (ev.partial && ev.lang) {
        queuePartialTranslations(ev.bookId, ev.lang, ev.partial);
      }
    });

    return () => {
      unsubscribeAi();
      if (partialFlushHandleRef.current !== null) {
        partialFlushHandleRef.current();
        partialFlushHandleRef.current = null;
      }
      shortAudioRef.current?.stop();
      audioCacheRef.current.forEach((blobUrl) => URL.revokeObjectURL(blobUrl));
      audioCacheRef.current.clear();
    };
  }, [queuePartialTranslations, refreshEngine]);

  const stopPlayback = useCallback(() => {
    playSessionRef.current += 1;
    shortAudioRef.current?.stop();
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    pendingNextIndexRef.current = null;
    pausedNextIndexRef.current = null;
    pendingRepeatCountRef.current = 0;
    pausedRepeatCountRef.current = 0;
    pendingPracticeRef.current = false;
    pausedPracticeRef.current = false;
    currentRepeatCountRef.current = 0;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    setIsContinuousPlaying(false);
    setIsPaused(false);
    setSynthesizingIndex(null);
    setPlayingIndex(null);
    setPracticeRemaining(null);
    setPracticePause(null);
    currentPassRef.current = 1;
    synthesizingForPlaybackRef.current = false;
    pauseDuringSynthesisRef.current = false;
  }, []);

  // スリープタイマーを解除し、フェード途中なら音量を元に戻す
  const clearSleepTimer = useCallback(() => {
    if (sleepTickIntervalRef.current !== null) {
      window.clearInterval(sleepTickIntervalRef.current);
      sleepTickIntervalRef.current = null;
    }
    if (sleepFadeIntervalRef.current !== null) {
      window.clearInterval(sleepFadeIntervalRef.current);
      sleepFadeIntervalRef.current = null;
    }
    sleepDeadlineRef.current = null;
    sleepChapterIndexRef.current = null;
    sleepFadeFactorRef.current = 1;
    if (audioRef.current) {
      audioRef.current.volume = playbackVolumeRef.current;
    }
    setSleepRemainingSec(null);
    setSleepTimerModeState('off');
  }, []);

  // 指定ミリ秒かけて音量を 0 までフェードさせ、終わったら再生を止める
  const beginSleepFade = useCallback(
    (durationMs: number) => {
      if (sleepFadeIntervalRef.current !== null) return;
      const startedAt = Date.now();
      const fromFactor = sleepFadeFactorRef.current;
      sleepFadeIntervalRef.current = window.setInterval(() => {
        const ratio = Math.min(1, (Date.now() - startedAt) / Math.max(1, durationMs));
        const factor = fromFactor * (1 - ratio);
        sleepFadeFactorRef.current = factor;
        if (audioRef.current) {
          audioRef.current.volume = playbackVolumeRef.current * factor;
        }
        if (ratio >= 1) {
          clearSleepTimer();
          stopPlayback();
        }
      }, 100);
    },
    [clearSleepTimer, stopPlayback],
  );

  const handleSleepTimerChange = useCallback(
    (mode: SleepTimerMode) => {
      clearSleepTimer();
      if (mode === 'off') return;
      setSleepTimerModeState(mode);
      if (typeof mode === 'number') {
        // 分指定: 締切時刻を持ち、残り10秒からフェードアウトを始める
        const deadline = Date.now() + mode * 60_000;
        sleepDeadlineRef.current = deadline;
        setSleepRemainingSec(mode * 60);
        let lastShownSec = mode * 60;
        sleepTickIntervalRef.current = window.setInterval(() => {
          const remainingMs = deadline - Date.now();
          const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
          // 表示が変わるときだけ state を更新する。250ms のたびに更新すると、
          // 残り時間の表示は1秒単位でしか変わらないのに画面全体が再描画され続ける
          if (remainingSec !== lastShownSec) {
            lastShownSec = remainingSec;
            setSleepRemainingSec(remainingSec);
          }
          if (remainingMs <= 0) {
            clearSleepTimer();
            stopPlayback();
          } else if (remainingMs <= 10_000) {
            beginSleepFade(remainingMs);
          }
        }, 250);
      } else {
        // 'chapter': いま再生中（または続きから再生する位置）の章を記録し、
        // 連続再生が次の章の行へ進むタイミングで playLineCore 側が止める
        const doc = documentRef.current;
        const idx = playingIndexRef.current ?? bookmarkIndexRef.current ?? 0;
        sleepChapterIndexRef.current = doc?.lines[idx]?.chapterIndex ?? 0;
      }
    },
    [beginSleepFade, clearSleepTimer, stopPlayback],
  );

  // 再生が完全に終わったら（手動停止・最終行まで再生・作品の切り替えなど）
  // スリープタイマーも一緒に解除する
  useEffect(() => {
    if (isContinuousPlaying || playingIndex !== null) {
      sleepHadPlaybackRef.current = true;
    } else if (sleepHadPlaybackRef.current) {
      sleepHadPlaybackRef.current = false;
      if (sleepTimerMode !== 'off') {
        clearSleepTimer();
      }
    }
  }, [isContinuousPlaying, playingIndex, sleepTimerMode, clearSleepTimer]);

  // アンマウント時にタイマーを残さない
  useEffect(() => {
    return () => {
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
      if (sleepTickIntervalRef.current !== null) {
        window.clearInterval(sleepTickIntervalRef.current);
      }
      if (sleepFadeIntervalRef.current !== null) {
        window.clearInterval(sleepFadeIntervalRef.current);
      }
    };
  }, []);

  // 作品が切り替わったら、前の作品の章を指したままの「章の終わり」タイマーは解除する
  // （章番号は作品ごとに意味が違うため。分数指定のタイマーは作品に依らないので継続する）
  const currentSleepDocId = document?.id ?? null;
  useEffect(() => {
    if (
      sleepDocIdRef.current !== null &&
      currentSleepDocId !== sleepDocIdRef.current &&
      sleepChapterIndexRef.current !== null
    ) {
      clearSleepTimer();
    }
    sleepDocIdRef.current = currentSleepDocId;
  }, [currentSleepDocId, clearSleepTimer]);

  const handleSelectEngine = useCallback(
    (nextEngine: TtsEngineId) => {
      stopPlayback();
      setErrorMessage(null);
      setInfoMessage(null);
      setVoiceSettings((prev) => ({
        ...prev,
        engine: nextEngine,
        voiceId: '',
        dialogueVoiceId: null,
        characterVoiceMap: {},
      }));
      void refreshEngine(nextEngine, engineUrlsRef.current[nextEngine]);
    },
    [refreshEngine, stopPlayback],
  );

  const handleWelcomeApplyVoice = useCallback(
    (nextEngine: TtsEngineId, qwenModel?: QwenModelId) => {
      const current = voiceSettingsRef.current;
      const nextQwenModel = qwenModel ?? current.qwenModel ?? QWEN_MODEL_DEFAULT;
      const changed = current.engine !== nextEngine || current.qwenModel !== nextQwenModel;
      if (changed) {
        stopPlayback();
        setErrorMessage(null);
        setInfoMessage(null);
        updateVoiceSettingsImmediate((prev) => ({
          ...prev,
          engine: nextEngine,
          qwenModel: nextQwenModel,
          ...(nextEngine !== prev.engine
            ? { voiceId: '', dialogueVoiceId: null, characterVoiceMap: {} }
            : {}),
        }));
      }
      void refreshEngine(nextEngine, engineUrlsRef.current[nextEngine]);
    },
    [refreshEngine, stopPlayback, updateVoiceSettingsImmediate],
  );

  const handleEngineUrlChange = useCallback((engine: TtsEngineId, url: string) => {
    setEngineUrls((prev) => ({ ...prev, [engine]: url }));
  }, []);

  const resolveVoiceId = useCallback((line: ScriptLine, settings: TtsVoiceSettings): string => {
    return resolveLineVoiceId(line, settings);
  }, []);

  const getOrSynthesizeAudioUrl = useCallback(
    async (line: ScriptLine): Promise<string | null> => {
      const settings = voiceSettingsRef.current;
      const request = buildSpeechRequest(line, {
        settings,
        baseUrl: engineUrlsRef.current[settings.engine],
        useTranslation: false,
        translationLang: '',
        bookLanguage: bookLanguage(documentRef.current),
        voices: voicesRef.current,
        dictionary: dictionaryRef.current,
      });
      // 記号だけの行（「＊ ＊ ＊」「……」など）は合成せず、無音の行として扱う
      if (!request) return null;

      const cacheKey = speechRequestKey(request);

      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        // 最近使った音声として並びの最後へ移し、古い順の削除で消されにくくする
        audioCacheRef.current.delete(cacheKey);
        audioCacheRef.current.set(cacheKey, cached);
        return cached;
      }

      const inFlight = inFlightAudioRef.current.get(cacheKey);
      if (inFlight) return inFlight;

      const promise = (async () => {
        const res = await window.aozoraApi.synthesizeSpeech(request);

        const blobUrl = base64ToBlobUrl(res.audioBase64, res.mimeType);
        if (audioCacheRef.current.size >= MAX_AUDIO_CACHE_SIZE) {
          const oldestKey = audioCacheRef.current.keys().next().value;
          if (oldestKey !== undefined) {
            const oldestUrl = audioCacheRef.current.get(oldestKey);
            if (oldestUrl) URL.revokeObjectURL(oldestUrl);
            audioCacheRef.current.delete(oldestKey);
          }
        }
        audioCacheRef.current.set(cacheKey, blobUrl);
        return blobUrl;
      })();

      inFlightAudioRef.current.set(cacheKey, promise);
      try {
        return await promise;
      } finally {
        inFlightAudioRef.current.delete(cacheKey);
      }
    },
    [resolveVoiceId],
  );

  const runPrepareAudioCore = useCallback(
    async (opts?: { startIndex?: number }): Promise<void> => {
      if (prepareAudioRunningRef.current) return;
      prepareAudioRunningRef.current = true;
      prepareAudioCancelRef.current = false;

      const settings = voiceSettingsRef.current;
      const baseUrl = engineUrlsRef.current[settings.engine];
      const docIdAtStart = documentRef.current?.id ?? null;
      const makeCtx = (doc: AozoraDocument): SpeechRequestContext => ({
        settings,
        baseUrl,
        useTranslation: false,
        translationLang: '',
        bookLanguage: bookLanguage(doc),
        voices: voicesRef.current,
        dictionary: dictionaryRef.current,
      });

      const orderedPositions = orderFromStart(
        documentRef.current?.lines.length ?? 0,
        opts?.startIndex,
      );
      const pending = orderedPositions.slice();
      const total = pending.length;
      let done = 0;
      let cached = 0;
      let errors = 0;
      let fatalError: string | null = null;
      setPrepareAudio({ running: true, done, total, cached, errors });
      setJob((prev) =>
        prev && prev.audio
          ? { ...prev, progress: { ...prev.progress, audio: done } }
          : prev,
      );
      const publish = (running: boolean) => {
        if (!shouldPublishPrepareAudio(docIdAtStart, documentRef.current?.id)) return;
        setPrepareAudio({ running, done, total, cached, errors });
        setJob((prev) =>
          prev && prev.audio
            ? { ...prev, progress: { ...prev.progress, audio: done } }
            : prev,
        );
      };

      const concurrency =
        settings.engine === 'edge-tts' || settings.engine === 'openai-tts'
          ? 4
          : settings.engine === 'gemini-tts' || settings.engine === 'openrouter-tts'
            ? 2
            : 1;
      const seenKeys = new Set<string>();
      const synthesisPromises = new Map<string, Promise<void>>();

      const worker = async () => {
        for (;;) {
          if (fatalError || prepareAudioCancelRef.current) return;
          const currentDoc = documentRef.current;
          if (!currentDoc || (docIdAtStart && currentDoc.id !== docIdAtStart)) return;
          const step = nextAudioScheduleStep({
            pending,
            lines: currentDoc.lines,
            speechSource: 'original',
            translationLang: '',
            translationRunning: translationActiveRef.current,
          });
          if (step.action === 'wait') {
            await new Promise((resolve) => window.setTimeout(resolve, 150));
            continue;
          }
          if (step.action === 'skip') {
            if (step.positions.length === 0) return;
            for (const position of step.positions) {
              const at = pending.indexOf(position);
              if (at !== -1) pending.splice(at, 1);
              done += 1;
            }
            publish(true);
            continue;
          }

          const position = step.position;
          const at = pending.indexOf(position);
          if (at !== -1) pending.splice(at, 1);
          const line = currentDoc.lines[position];
          if (!line) {
            done += 1;
            publish(true);
            continue;
          }
          const req = buildSpeechRequest(line, makeCtx(currentDoc));
          if (!req) {
            done += 1;
            publish(true);
            continue;
          }
          const key = speechRequestKey(req);
          try {
            const inFlight = synthesisPromises.get(key);
            if (inFlight) {
              await inFlight;
              seenKeys.add(key);
            } else if (seenKeys.has(key)) {
              // already prepared in this run
            } else if (await window.aozoraApi.hasCachedSpeech(req)) {
              cached += 1;
              seenKeys.add(key);
            } else {
              const promise = window.aozoraApi
                .synthesizeSpeech({ ...req, recheck: true })
                .then(() => undefined);
              synthesisPromises.set(key, promise);
              try {
                await promise;
                seenKeys.add(key);
              } finally {
                synthesisPromises.delete(key);
              }
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            if (
              /key was refused|No credit left|limits the speed|API key|APIキー|Choose an OpenRouter model|No Claude model|Gemini TTS|OpenRouter TTS/i.test(
                message,
              )
            ) {
              fatalError = message;
              prepareAudioCancelRef.current = true;
            } else {
              errors += 1;
            }
          }
          done += 1;
          publish(true);
        }
      };

      try {
        await Promise.all(
          Array.from({ length: Math.min(concurrency, Math.max(1, total)) }, worker),
        );
      } finally {
        prepareAudioRunningRef.current = false;
        publish(false);
      }

      if (fatalError && shouldPublishPrepareAudio(docIdAtStart, documentRef.current?.id)) {
        setErrorMessage(fatalError);
      }

      if (!fatalError && done > 0 && shouldPublishPrepareAudio(docIdAtStart, documentRef.current?.id)) {
        const finalDoc = documentRef.current;
        const project = buildCurrentProject();
        if (finalDoc && project && (!docIdAtStart || finalDoc.id === docIdAtStart)) {
          const ctx = makeCtx(finalDoc);
          const audioPayload: BookAudioItem[] = [];
          orderFromStart(finalDoc.lines.length, opts?.startIndex).forEach((position) => {
            const line = finalDoc.lines[position];
            if (!line) return;
            const req = buildSpeechRequest(line, ctx);
            if (req) audioPayload.push({ lineIndex: position, request: req });
          });
          const voice: ManifestVoice = {
            engine: settings.engine,
            voiceId: settings.voiceId,
            speedScale: settings.speedScale,
            pitchScale: settings.pitchScale,
            intonationScale: settings.intonationScale,
            volumeScale: settings.volumeScale,
            styleWeight: settings.styleWeight,
          };
          void window.aozoraApi
            .syncLibraryAudio(project, audioPayload, voice)
            .catch(() => undefined);
        }
      }
    },
    [buildCurrentProject],
  );

  const refuseIfBusy = useCallback((): boolean => {
    if (jobRunningRef.current || prepareAudioRunningRef.current || aiRunningRef.current) {
      setErrorMessage({ key: 'job.alreadyPreparing' });
      return true;
    }
    return false;
  }, []);

  const handlePrepareAudio = useCallback(async () => {
    if (refuseIfBusy()) return;
    const doc = documentRef.current;
    if (!doc) return;
    const startIndex = currentReadingStartIndex();
    jobRunningRef.current = true;
    jobTranslatedSetsRef.current = new Map();
    setJob({
      kind: 'prepare',
      langs: [],
      audio: true,
      startedAt: Date.now(),
      progress: { translated: {}, audio: 0, total: doc.lines.length },
    });
    const task = runPrepareAudioCore({ startIndex });
    activeBookJobPromiseRef.current = task;
    try {
      await task;
    } finally {
      if (activeBookJobPromiseRef.current === task) {
        activeBookJobPromiseRef.current = null;
      }
      jobRunningRef.current = false;
      setJob(null);
    }
  }, [currentReadingStartIndex, refuseIfBusy, runPrepareAudioCore]);

  const handleCancelPrepareAudio = useCallback(() => {
    prepareAudioCancelRef.current = true;
  }, []);

  const playLineCore = useCallback(
    async (
      index: number,
      continuous: boolean,
      sessionId: number,
      pass = 1,
      repeatCount = 0,
    ) => {
      // 数字ボタンでの単発N回再生が、最後の回のあとの「間」まで終わった
      if (repeatCount > 0 && pass > repeatCount) {
        if (sessionId === playSessionRef.current) {
          stopPlayback();
        }
        return;
      }
      const doc = documentRef.current;
      if (!doc || index < 0 || index >= doc.lines.length) {
        if (sessionId === playSessionRef.current) {
          stopPlayback();
        }
        return;
      }

      const line = doc.lines[index];
      // この行を何回読むか。設定は行の先頭で決めるので、再生中に変えても次の文から効く。
      // 章見出しと読み上げるテキストのない行はくり返さず、1回だけ再生する。
      const practiceable = line.type !== 'chapter';
      const effectiveRepeatCount = practiceable
        ? repeatCount > 0
          ? repeatCount
          : continuous
            ? practiceRepeats(practiceModeRef.current)
            : 0
        : 0;

      // スリープタイマー（章の終わり）: 連続再生が次の章の行へ進むなら、鳴らさずに停止する
      if (
        continuous &&
        sleepChapterIndexRef.current !== null &&
        line.chapterIndex > sleepChapterIndexRef.current
      ) {
        clearSleepTimer();
        stopPlayback();
        return;
      }

      setSynthesizingIndex(index);
      synthesizingForPlaybackRef.current = true;
      pauseDuringSynthesisRef.current = false;

      try {
        const audioUrl = await getOrSynthesizeAudioUrl(line);
        if (sessionId !== playSessionRef.current) return;

        synthesizingForPlaybackRef.current = false;
        const pauseRequested = pauseDuringSynthesisRef.current;
        pauseDuringSynthesisRef.current = false;
        setSynthesizingIndex(null);
        setPlayingIndex(index);
        setPracticePause(null);
        currentPassRef.current = pass;
        currentRepeatCountRef.current = effectiveRepeatCount;
        // カードの数字ボタン用に、残り回数（現在の回を含む）を出す
        setPracticeRemaining(
          effectiveRepeatCount > 0 ? Math.max(0, effectiveRepeatCount - pass + 1) : null,
        );
        // 数字ボタンでの単発N回再生は練習用の寄り道なので、しおりは動かさない
        if (repeatCount === 0) {
          recordReadingPosition(index);
        }

        // 記号だけの行：音は鳴らさず、連続再生なら「間」をあけて次の行へ進む
        if (audioUrl === null) {
          setPracticeRemaining(null);
          if (!continuous || repeatSingleLineRef.current) {
            setPlayingIndex(null);
            if (continuous) stopPlayback();
            return;
          }
          const settings = voiceSettingsRef.current;
          const pauseMs =
            line.type === 'chapter'
              ? settings.pauseChapterMs
              : line.isParagraphEnd
                ? settings.pauseParagraphMs
                : settings.pauseSentenceMs;
          if (pauseRequested) {
            pausedNextIndexRef.current = index + 1;
            pausedContinuousRef.current = true;
            pausedPassRef.current = 1;
            pausedRepeatCountRef.current = 0;
            pausedPracticeRef.current = false;
            setIsPaused(true);
            return;
          }
          pendingNextIndexRef.current = index + 1;
          pendingContinuousRef.current = true;
          pendingPassRef.current = 1;
          pendingRepeatCountRef.current = 0;
          pendingPracticeRef.current = false;
          pauseTimerRef.current = window.setTimeout(() => {
            pauseTimerRef.current = null;
            pendingNextIndexRef.current = null;
            if (sessionId !== playSessionRef.current) return;
            void playLineCore(index + 1, true, sessionId);
          }, pauseMs);
          return;
        }

        if (continuous && !repeatSingleLineRef.current) {
          // 次の2行先までバックグラウンド先読みして文間の待ちを最小化
          if (index + 1 < doc.lines.length) {
            void getOrSynthesizeAudioUrl(doc.lines[index + 1]).catch(() => {});
          }
          if (index + 2 < doc.lines.length) {
            void getOrSynthesizeAudioUrl(doc.lines[index + 2]).catch(() => {});
          }
        }

        const audio = new Audio(audioUrl);
        audioRef.current = audio;
        // 再生音量と、スリープタイマーのフェード係数を掛け合わせる
        audio.volume = playbackVolumeRef.current * sleepFadeFactorRef.current;
        audio.defaultPlaybackRate = playbackSpeedRef.current;
        audio.playbackRate = playbackSpeedRef.current;

        audio.onended = () => {
          if (sessionId !== playSessionRef.current) return;
          const hasNext = index + 1 < doc.lines.length;
          // 「リピートアフター」: 読み終えるたびに「あなたの番」の間をあけ、
          // N回くり返してから次の文へ進む（1行ボタンなら最後の間のあとで止まる）
          if (effectiveRepeatCount > 0) {
            const afterLine = nextRepeatStep({
              repeatCount: effectiveRepeatCount,
              pass,
              continuous,
              hasNext,
              practiceable,
              phase: 'after-line',
            });
            if (afterLine === 'pause') {
              const pauseMs = repeatPauseMs(
                audio.duration,
                playbackSpeedRef.current,
              );
              setPracticePause({
                lineIndex: index,
                pass,
                total: effectiveRepeatCount,
                durationMs: pauseMs,
              });
              pendingNextIndexRef.current = index;
              pendingContinuousRef.current = continuous;
              pendingPassRef.current = pass;
              pendingRepeatCountRef.current = effectiveRepeatCount;
              pendingPracticeRef.current = true;
              pauseTimerRef.current = window.setTimeout(() => {
                pauseTimerRef.current = null;
                pendingNextIndexRef.current = null;
                pendingPracticeRef.current = false;
                setPracticePause(null);
                if (sessionId !== playSessionRef.current) return;
                const afterPause = nextRepeatStep({
                  repeatCount: effectiveRepeatCount,
                  pass,
                  continuous,
                  hasNext,
                  practiceable,
                  phase: 'after-pause',
                });
                if (afterPause === 'playAgain') {
                  void playLineCore(index, continuous, sessionId, pass + 1, effectiveRepeatCount);
                } else if (afterPause === 'nextLine') {
                  void playLineCore(index + 1, true, sessionId);
                } else {
                  stopPlayback();
                }
              }, pauseMs);
              return;
            }
          }
          // 1行リピートモード（シャドーイング練習）
          if (repeatSingleLineRef.current) {
            const repeatDelay = Math.max(400, voiceSettingsRef.current.pauseSentenceMs);
            pendingNextIndexRef.current = index;
            pendingContinuousRef.current = continuous;
            pendingPassRef.current = 1;
            pendingRepeatCountRef.current = 0;
            pendingPracticeRef.current = false;
            pauseTimerRef.current = window.setTimeout(() => {
              pauseTimerRef.current = null;
              pendingNextIndexRef.current = null;
              if (sessionId !== playSessionRef.current) return;
              void playLineCore(index, continuous, sessionId);
            }, repeatDelay);
            return;
          }

          if (!continuous) {
            setPlayingIndex(null);
            return;
          }

          const settings = voiceSettingsRef.current;
          const pauseMs =
            line.type === 'chapter'
              ? settings.pauseChapterMs
              : line.isParagraphEnd
                ? settings.pauseParagraphMs
                : settings.pauseSentenceMs;

          pendingNextIndexRef.current = index + 1;
          pendingContinuousRef.current = true;
          pendingPassRef.current = 1;
          pendingRepeatCountRef.current = 0;
          pendingPracticeRef.current = false;
          pauseTimerRef.current = window.setTimeout(() => {
            pauseTimerRef.current = null;
            pendingNextIndexRef.current = null;
            if (sessionId !== playSessionRef.current) return;
            void playLineCore(index + 1, true, sessionId);
          }, pauseMs);
        };

        audio.onerror = () => {
          if (sessionId !== playSessionRef.current) return;
          setErrorMessage({ key: 'notice.audioPlayError' });
          stopPlayback();
        };

        if (pauseRequested) {
          // 合成中に一時停止が押されていたため、再生を始めずに
          // 一時停止状態で待つ（再開は通常の一時停止解除でこの音声から）
          setIsPaused(true);
        } else {
          await audio.play();
        }
      } catch (err) {
        if (sessionId !== playSessionRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        const engineName = getLocalizedEngineName(
          getEnginePreset(voiceSettingsRef.current.engine),
          localeRef.current,
        );
        setErrorMessage({ key: 'notice.ttsError', params: { engine: engineName, error: msg } });
        stopPlayback();
      }
    },
    [clearSleepTimer, getOrSynthesizeAudioUrl, recordReadingPosition, stopPlayback],
  );

  const handlePlaySingleLine = useCallback(
    (index: number) => {
      stopPlayback();
      const sessionId = playSessionRef.current;
      setErrorMessage(null);
      void playLineCore(index, false, sessionId);
    },
    [playLineCore, stopPlayback],
  );

  // カードの数字ボタン: その行だけを数字の回数分、間をあけて繰り返し再生して止まる。
  // 再生中に押した場合は、今の再生を止めてその行・その回数で最初から
  const handlePlayLineRepeat = useCallback(
    (index: number, count: number) => {
      stopPlayback();
      const sessionId = playSessionRef.current;
      setErrorMessage(null);
      void playLineCore(index, false, sessionId, 1, Math.max(1, count));
    },
    [playLineCore, stopPlayback],
  );

  const handleStartContinuous = useCallback(
    (startIndex: number) => {
      stopPlayback();
      const sessionId = playSessionRef.current;
      setErrorMessage(null);
      // 「章の終わりで停止」は、再生を始めた行の章を基準にする
      // （タイマーを設定したあとで別の章から再生しても、いきなり止まらないようにする）
      if (sleepChapterIndexRef.current !== null) {
        sleepChapterIndexRef.current =
          documentRef.current?.lines[startIndex]?.chapterIndex ?? sleepChapterIndexRef.current;
      }
      setIsContinuousPlaying(true);
      setIsPaused(false);
      void playLineCore(startIndex, true, sessionId);
    },
    [playLineCore, stopPlayback],
  );

  const handleTogglePause = useCallback(() => {
    // 無音タイマー（間）待機中に一時停止された場合
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
      pausedNextIndexRef.current = pendingNextIndexRef.current;
      pausedContinuousRef.current = pendingContinuousRef.current;
      pausedPassRef.current = pendingPassRef.current;
      pausedRepeatCountRef.current = pendingRepeatCountRef.current;
      pausedPracticeRef.current = pendingPracticeRef.current;
      pendingNextIndexRef.current = null;
      pendingPracticeRef.current = false;
      setPracticePause(null);
      setIsPaused(true);
      return;
    }

    // 無音待ちで一時停止していた状態からの再開
    if (pausedNextIndexRef.current !== null) {
      const nextIndex = pausedNextIndexRef.current;
      const pausedRepeatCount = pausedRepeatCountRef.current;
      const pausedContinuous = pausedContinuousRef.current;
      const pausedPass = pausedPassRef.current;
      const wasPracticePause = pausedPracticeRef.current;
      pausedNextIndexRef.current = null;
      pausedRepeatCountRef.current = 0;
      pausedPracticeRef.current = false;
      setIsPaused(false);
      if (wasPracticePause) {
        const hasNext =
          Boolean(documentRef.current) &&
          nextIndex + 1 < (documentRef.current?.lines.length ?? 0);
        const step = nextRepeatStep({
          repeatCount: pausedRepeatCount,
          pass: pausedPass,
          continuous: pausedContinuous,
          hasNext,
          practiceable: true,
          phase: 'after-pause',
        });
        if (step === 'playAgain') {
          void playLineCore(
            nextIndex,
            pausedContinuous,
            playSessionRef.current,
            pausedPass + 1,
            pausedRepeatCount,
          );
        } else if (step === 'nextLine') {
          void playLineCore(nextIndex + 1, true, playSessionRef.current);
        } else {
          stopPlayback();
        }
        return;
      }
      void playLineCore(
        nextIndex,
        pausedContinuous,
        playSessionRef.current,
        pausedPass,
        pausedRepeatCount,
      );
      return;
    }

    // 音声合成中（再生開始前）は、合成完了時点で止まるよう要求だけを立てる
    if (synthesizingForPlaybackRef.current) {
      pauseDuringSynthesisRef.current = !pauseDuringSynthesisRef.current;
      setIsPaused(pauseDuringSynthesisRef.current);
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play();
      setIsPaused(false);
    } else {
      audio.pause();
      setIsPaused(true);
    }
  }, [playLineCore, stopPlayback]);

  // 再生・シャドーイング用キーボードショートカット（Space / ↑ / ↓ / R）
  useEffect(() => {
    const onPlaybackKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // 作品一覧・書き出し・ヘルプなどの画面を開いている間は、矢印キーやスペースを再生操作に使わない
      // （一覧のスクロールやボタン操作のつもりが、読み上げが始まってしまうのを防ぐ）
      const doc = documentRef.current;
      if (
        !isReaderShortcutActive({
          view: viewRef.current,
          hasDocument: Boolean(doc && doc.lines.length > 0),
          hasModal: Boolean(window.document.querySelector('[data-modal="true"]')),
        }) ||
        !doc
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (isContinuousPlayingRef.current || playingIndexRef.current !== null) {
          handleTogglePause();
        } else {
          handleStartContinuous(bookmarkIndexRef.current ?? 0);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const cur = playingIndexRef.current ?? bookmarkIndexRef.current ?? 0;
        const prevIdx = Math.max(0, cur - 1);
        if (isContinuousPlayingRef.current) {
          handleStartContinuous(prevIdx);
        } else {
          handlePlaySingleLine(prevIdx);
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const cur = playingIndexRef.current ?? bookmarkIndexRef.current ?? -1;
        const nextIdx = Math.min(doc.lines.length - 1, cur + 1);
        if (isContinuousPlayingRef.current) {
          handleStartContinuous(nextIdx);
        } else {
          handlePlaySingleLine(nextIdx);
        }
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        const cur = playingIndexRef.current ?? bookmarkIndexRef.current ?? 0;
        handlePlaySingleLine(cur);
      }
    };
    window.addEventListener('keydown', onPlaybackKeyDown);
    return () => window.removeEventListener('keydown', onPlaybackKeyDown);
  }, [handlePlaySingleLine, handleStartContinuous, handleTogglePause]);

  // メディアキーは読み上げ中（一時停止中を含む）だけ受け取り、止まっているときは他のアプリに譲る
  const mediaKeysActive =
    view === 'reader' &&
    (isContinuousPlaying || playingIndex !== null || synthesizingIndex !== null);
  useEffect(() => {
    window.aozoraApi?.setMediaKeysActive?.(mediaKeysActive);
  }, [mediaKeysActive]);

  // キーボードのメディアキー（メインプロセスの globalShortcut から転送される）
  useEffect(() => {
    const off = window.aozoraApi?.onMediaKey?.((action) => {
      // モーダル表示中・本棚画面はキーボードショートカットと同じく再生操作に使わない
      // （メディアキーは他アプリ操作中でも届くため、画面の裏で再生が始まるのを防ぐ）
      const doc = documentRef.current;
      if (
        !isReaderShortcutActive({
          view: viewRef.current,
          hasDocument: Boolean(doc && doc.lines.length > 0),
          hasModal: Boolean(window.document.querySelector('[data-modal="true"]')),
        }) ||
        !doc
      ) {
        return;
      }
      if (action === 'play-pause') {
        if (isContinuousPlayingRef.current || playingIndexRef.current !== null) {
          handleTogglePause();
        } else {
          handleStartContinuous(bookmarkIndexRef.current ?? 0);
        }
      } else if (action === 'next') {
        const cur = playingIndexRef.current ?? bookmarkIndexRef.current ?? -1;
        const nextIdx = Math.min(doc.lines.length - 1, cur + 1);
        if (isContinuousPlayingRef.current) {
          handleStartContinuous(nextIdx);
        } else {
          handlePlaySingleLine(nextIdx);
        }
      } else {
        const cur = playingIndexRef.current ?? bookmarkIndexRef.current ?? 0;
        const prevIdx = Math.max(0, cur - 1);
        if (isContinuousPlayingRef.current) {
          handleStartContinuous(prevIdx);
        } else {
          handlePlaySingleLine(prevIdx);
        }
      }
    });
    return () => {
      off?.();
    };
  }, [handlePlaySingleLine, handleStartContinuous, handleTogglePause]);

  // ===== 単語帳（学習者向け） =====

  /** 原文を読み上げるときのテキスト（辞書の読みを反映）。読み上げと同じ作り方にする */
  const buildOriginalSpeechText = useCallback(
    (line: ScriptLine) =>
      applyPreparedDictionaryKeepingRuby(
        line.customReadingText ?? line.readingText,
        prepareDictionary(dictionaryRef.current),
        line.rubyHints,
        line.displayText,
      ),
    [],
  );

  // 本文の右クリック「単語帳に追加」: 選んだ語・読み・その語が出てきた文を保存する
  useEffect(() => {
    const off = window.aozoraApi?.onAddToVocabRequest?.((text) => {
      const surface = text.trim();
      const doc = documentRef.current;
      if (!surface || !doc) return;
      const lineIndex = findSelectedLineIndex();
      const line = lineIndex !== null ? doc.lines[lineIndex] : undefined;
      void (async () => {
        // 読み: 辞書に登録があればそれを、なければ単語分割の結果をつなげる
        let reading = dictionaryRef.current.find((d) => d.surface === surface)?.reading ?? '';
        let analyzedTokens: MorphemeToken[] | undefined;
        if (!reading) {
          try {
            const analyzed = await window.aozoraApi.analyzeMorphemesBatch([surface]);
            analyzedTokens = Object.prototype.hasOwnProperty.call(analyzed, surface)
              ? analyzed[surface]
              : undefined;
            reading = analyzedTokens?.map((t) => t.hiragana || t.surface).join('') ?? '';
          } catch {
            // 読みは空のまま（単語帳で手で書ける）
          }
        }
        // 例文は、行（段落）の中から語を含む1文だけを取り出す。
        // 1文を切り出した場合は、読み上げ用テキストもその文にする（行全体の読みとは対応が取れないため）
        const fullText = line?.displayText ?? '';
        const sentence = extractSentenceContaining(fullText, surface);
        // 学習者辞書にあれば、意味・ピッチアクセント・JLPT レベルも一緒に持たせる
        // 出現形で外れたら、解析トークンの辞書形（走っ→走る）でも引き直す
        let learnerInfo = lookupMeaning(surface, reading || undefined);
        if (!learnerInfo && analyzedTokens) {
          for (const t of analyzedTokens) {
            learnerInfo = lookupMeaningForToken(t);
            if (learnerInfo) break;
          }
        }
        const entry: VocabEntry = {
          id: `vocab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          surface,
          reading: reading === surface ? '' : reading,
          meaning: learnerInfo?.gloss ?? '',
          sentence,
          sentenceSpeech: line ? (sentence === fullText ? buildOriginalSpeechText(line) : sentence) : '',
          // 翻訳は行全体の訳なので、行をまるごと例文にしたときだけ付ける
          ...(sentence === fullText && line?.translations?.[translationLangRef.current]
            ? { translation: line.translations[translationLangRef.current] }
            : {}),
          ...(learnerInfo ? { pitch: learnerInfo.pitch, jlpt: learnerInfo.jlpt } : {}),
          bookTitle: doc.title,
          bookAuthor: doc.author,
          addedAt: new Date().toISOString(),
        };
        // 同じ文の同じ語は二重に入れない
        const added = !vocabRef.current.some(
          (e) => e.surface === entry.surface && e.sentence === entry.sentence,
        );
        if (added) {
          vocabRef.current = [entry, ...vocabRef.current];
          setVocab((prev) => [entry, ...prev]);
        }
        setInfoMessage(
          localeRef.current === 'ja'
            ? added
              ? `単語帳に「${surface}」を追加しました`
              : `「${surface}」はこの文ですでに単語帳にあります`
            : added
              ? `Added "${surface}" to the vocabulary list`
              : `"${surface}" from this sentence is already in the list`,
        );
      })();
    });
    return () => {
      off?.();
    };
  }, [buildOriginalSpeechText]);

  // 単語帳の例文と、本文ホバーの単語読み上げで共通に使う短文再生。
  // 設定中のTTSエンジンとナレーターの声で読み、本文の連続再生とは重ねない
  const speakShortText = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || !hasSpeakableText(text)) return;
      stopPlayback();
      const settings = voiceSettingsRef.current;
      try {
        await shortAudioRef.current?.play({
          synthesize: () =>
            window.aozoraApi.synthesizeSpeech({
              engine: settings.engine,
              baseUrl: engineUrlsRef.current[settings.engine],
              text,
              voiceId: settings.voiceId,
              speedScale: settings.speedScale,
              pitchScale: settings.pitchScale,
              intonationScale: settings.intonationScale,
              volumeScale: settings.volumeScale,
              styleWeight: settings.styleWeight,
            }),
          volume: playbackVolumeRef.current,
          playbackRate: playbackSpeedRef.current,
        });
      } catch (err) {
        setErrorMessage(err instanceof Error ? cleanIpcErrorMessage(err) : { key: 'notice.audioPlayError' });
      }
    },
    [stopPlayback],
  );

  // フロートウィンドウの音量スライダー。再生中の音声にも即時反映する
  const handlePlaybackVolumeChange = useCallback((next: number) => {
    const clamped = Math.min(1, Math.max(0, next));
    playbackVolumeRef.current = clamped;
    setPlaybackVolume(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped * sleepFadeFactorRef.current;
    }
    shortAudioRef.current?.setVolume(clamped);
  }, []);

  const handlePlayVocabSentence = useCallback(
    async (entry: VocabEntry) => {
      await speakShortText(entry.sentenceSpeech || entry.sentence);
    },
    [speakShortText],
  );

  // 本文でホバーした単語の読み上げ（読み仮名＋「です。」でピッチの型も聞き取れる）
  const handleSpeakWord = useCallback(
    async (speechText: string) => {
      await speakShortText(speechText);
    },
    [speakShortText],
  );

  const handleExportVocabAnki = useCallback(
    async (withAudio: boolean): Promise<string | null> => {
      const dir = await window.aozoraApi.selectOutputDirectory();
      if (!dir) return null;
      const settings = voiceSettingsRef.current;
      try {
        const res = await window.aozoraApi.exportVocabAnki({
          entries: vocab,
          outputDir: dir,
          audio: withAudio
            ? {
                engine: settings.engine,
                baseUrl: engineUrlsRef.current[settings.engine],
                voiceId: settings.voiceId,
                speedScale: settings.speedScale,
                pitchScale: settings.pitchScale,
                intonationScale: settings.intonationScale,
                volumeScale: settings.volumeScale,
                styleWeight: settings.styleWeight,
              }
            : null,
        });
        const isJa = localeRef.current === 'ja';
        const failedNote =
          res.audioFailed > 0
            ? isJa
              ? `（音声 ${res.audioFailed}件は作れませんでした）`
              : ` (${res.audioFailed} audio files failed)`
            : '';
        return isJa
          ? `書き出しました: ${res.tsvFile}${withAudio ? ` ・ 音声 ${res.audioCount}件` : ''}${failedNote}`
          : `Exported: ${res.tsvFile}${withAudio ? ` · ${res.audioCount} audio files` : ''}${failedNote}`;
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : { key: 'notice.saveFailed' });
        return null;
      }
    },
    [vocab],
  );

  // Phase 3 & 4 ハンドラ
  const handleSaveAiSettings = async (req: SaveAiSettingsRequest): Promise<boolean> => {
    setErrorMessage(null);
    try {
      const updated = await window.aozoraApi.saveAiSettings(req);
      aiSettingsRef.current = updated;
      setAiSettings(updated);
      setInfoMessage({ key: 'notice.savedAiSettings' });
      const currentEngine = voiceSettingsRef.current.engine;
      if (
        currentEngine === 'openai-tts' ||
        currentEngine === 'gemini-tts' ||
        currentEngine === 'openrouter-tts'
      ) {
        await refreshEngine(currentEngine, engineUrlsRef.current[currentEngine]);
      }
      return true;
    } catch (err) {
      if (err instanceof Error && err.message.includes('KEYCHAIN_UNAVAILABLE')) {
        setErrorMessage({ key: 'notice.keychainUnavailable' });
      } else {
        setErrorMessage(err instanceof Error ? err.message : { key: 'notice.saveFailed' });
      }
      return false;
    }
  };

  const handleRunAutoCast = async () => {
    if (!document) return;
    if (refuseIfBusy()) return;
    const sourceDocId = document.id;
    aiRunningRef.current = true;
    setAiRunning(true);
    setErrorMessage(null);
    setInfoMessage(null);
    setAiProgress({
      task: 'cast',
      current: 0,
      total: document.lines.length,
      message: 'AIによる登場人物の推定を開始しています...',
    });

    try {
      const castTargetLang = locale !== 'ja' ? locale : displaySettings.translationLang;
      const res = await window.aozoraApi.runAutoCast(document, castTargetLang);
      if (documentRef.current?.id !== sourceDocId) {
        return;
      }
      setCharacters(res.characters);
      setDocument((prev) => {
        if (!prev || prev.id !== sourceDocId) return prev;
        return {
          ...prev,
          lines: prev.lines.map((line) => {
            const assigned = res.assignments[line.index];
            return assigned ? { ...line, character: assigned } : line;
          }),
        };
      });
      setHasUnsavedChanges(true);
      setInfoMessage(
        res.cancelled
          ? { key: 'notice.castCancelled' }
          : { key: 'notice.castDone', params: { count: res.characters.length } },
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : { key: 'notice.loadFailed' });
    } finally {
      aiRunningRef.current = false;
      setAiRunning(false);
      setAiProgress(null);
    }
  };

  const handleAssignCharacterVoice = (characterName: string, voiceId: string) => {
    setVoiceSettings((prev) => {
      const nextMap = { ...(prev.characterVoiceMap ?? {}) };
      if (voiceId) {
        nextMap[characterName] = voiceId;
      } else {
        delete nextMap[characterName];
      }
      return { ...prev, characterVoiceMap: nextMap };
    });
    setHasUnsavedChanges(true);
  };

  const handleAutoAssignVoices = () => {
    const activeLang = bookLanguage(document);
    const castVoices = filterVoicesForCast(voiceSettings.engine, voices, activeLang);
    if (castVoices.length === 0 || characters.length === 0) return;
    // ナレーターの声を除外しつつ、なるべく異なる話者名を割り当てる
    const narratorVoiceId = voiceSettings.voiceId;
    const uniqueBySpeaker: TtsVoiceOption[] = [];
    const seenSpeakers = new Set<string>();
    for (const v of castVoices) {
      if (v.id === narratorVoiceId) continue;
      if (!seenSpeakers.has(v.speakerName)) {
        seenSpeakers.add(v.speakerName);
        uniqueBySpeaker.push(v);
      }
    }
    const pool = uniqueBySpeaker.length > 0 ? uniqueBySpeaker : castVoices;

    const nextMap: Record<string, string> = {};
    characters.forEach((ch, idx) => {
      nextMap[ch.name] = pool[idx % pool.length].id;
    });
    setVoiceSettings((prev) => ({ ...prev, characterVoiceMap: nextMap }));
    setHasUnsavedChanges(true);
    setInfoMessage({ key: 'notice.autoAssigned', params: { count: characters.length } });
  };

  const runTranslationJobLanguages = useCallback(
    async (opts: {
      sourceDocId: string;
      langs: string[];
      provider: AiProviderId;
      onlyMissing: boolean;
      startIndex?: number;
      skipAutoArchive?: boolean;
      dropArchiveOnComplete?: { lang: string; versionId: string };
    }): Promise<void> => {
      const {
        sourceDocId,
        langs,
        provider,
        onlyMissing,
        startIndex,
        skipAutoArchive,
        dropArchiveOnComplete,
      } = opts;
      if (langs.length === 0) return;
      translationActiveRef.current = true;
      aiRunningRef.current = true;
      setAiRunning(true);
      setErrorMessage(null);
      setInfoMessage(null);
      const sourceDoc = documentRef.current;
      if (!sourceDoc || sourceDoc.id !== sourceDocId) {
        translationActiveRef.current = false;
        aiRunningRef.current = false;
        setAiRunning(false);
        return;
      }
      // Translating everything again never throws the old text away: it is kept as a version.
      if (!onlyMissing && !skipAutoArchive) {
        const kept = archiveReplacedTranslations(sourceDoc, langs);
        if (kept !== sourceDoc) {
          documentRef.current = kept;
          setDocument(kept);
          setHasUnsavedChanges(true);
        }
      }

      setAiProgress({
        task: 'translate',
        current: 0,
        total: sourceDoc.lines.length,
        message:
          langs.length > 1
            ? `${langs.map((lang) => lang.toUpperCase()).join(' + ')} への一括翻訳を開始しています...`
            : `${langs[0].toUpperCase()} への一括翻訳を開始しています...`,
        lang: langs[0],
      });

      try {
        const model = translationModelForEngine(provider, aiSettingsRef.current);
        const info = {
          engine: provider,
          ...(model ? { model } : {}),
          createdAt: new Date().toISOString(),
        };

        if (langs.length === 1) {
          const targetLang = langs[0];
          const res = await window.aozoraApi.runTranslateDocument({
            document: documentRef.current ?? sourceDoc,
            targetLang,
            onlyMissing,
            startIndex,
          });
          flushPendingPartials();

          const base = documentRef.current;
          if (!base || base.id !== sourceDocId) return;
          const resultMap = res.translations ?? {};
          const hasTranslations =
            res.translatedCount > 0 || Object.keys(resultMap).length > 0;
          const merged = mergePartialTranslations(base, targetLang, resultMap);
          markTranslatedLines(
            targetLang,
            Object.keys(resultMap).map((key) => Number(key)),
          );
          const completed = !res.cancelled && !res.partialError && hasTranslations;
          const nextDocBase: AozoraDocument = {
            ...merged,
            ...(hasTranslations
              ? {
                  activeTranslationInfo: {
                    ...(merged.activeTranslationInfo ?? {}),
                    [targetLang]: info,
                  },
                }
              : {}),
          };
          const nextDoc = dropArchiveOnComplete
            ? finishReplaceTranslation(
                nextDocBase,
                dropArchiveOnComplete.lang,
                dropArchiveOnComplete.versionId,
                completed,
              )
            : nextDocBase;
          documentRef.current = nextDoc;
          setDocument((prev) => {
            if (!prev || prev.id !== sourceDocId) return prev;
            const mergedPrev = mergePartialTranslations(prev, targetLang, resultMap);
            const withInfo = hasTranslations
              ? {
                  ...mergedPrev,
                  activeTranslationInfo: {
                    ...(mergedPrev.activeTranslationInfo ?? {}),
                    [targetLang]: info,
                  },
                }
              : mergedPrev;
            return dropArchiveOnComplete
              ? finishReplaceTranslation(
                  withInfo,
                  dropArchiveOnComplete.lang,
                  dropArchiveOnComplete.versionId,
                  completed,
                )
              : withInfo;
          });

          // 翻訳完了後に3段カードの翻訳表示を自動でONにする。
          // 翻訳中に変えた表示設定（文字の大きさなど）を古い値で上書きしないよう、最新の設定に対して変更する
          setDisplaySettings((prev) => {
            if (prev.showTranslation) return prev;
            const next = { ...prev, showTranslation: true };
            try {
              localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(next));
            } catch {
              // 無視
            }
            return next;
          });

          if (hasTranslations) {
            setHasUnsavedChanges(true);
            await triggerAutosave();
          }
          if (res.partialError) {
            setErrorMessage({
              key: 'notice.translatePartialError',
              params: { count: res.translatedCount, error: res.partialError },
            });
          } else if (!stoppedByLeaveRef.current) {
            setInfoMessage(
              res.cancelled
                ? { key: 'notice.translateCancelled', params: { count: res.translatedCount } }
                : {
                    key: 'notice.translateDone',
                    params: { count: res.translatedCount, lang: targetLang.toUpperCase() },
                  },
            );
          }
          return;
        }

        const res = await window.aozoraApi.runTranslateDocumentMulti({
          document: documentRef.current ?? sourceDoc,
          targetLangs: langs,
          onlyMissing,
          startIndex,
        });
        flushPendingPartials();

        const base = documentRef.current;
        if (!base || base.id !== sourceDocId) return;
        const resultByLang = res.translations ?? {};
        let merged = base;
        let anyTranslations = false;
        const activeInfo = { ...(merged.activeTranslationInfo ?? {}) };
        const newlyActive: string[] = [];
        let countTotal = 0;
        for (const lang of langs) {
          const map = resultByLang[lang] ?? {};
          const count = res.translatedCounts?.[lang] ?? Object.keys(map).length;
          countTotal += count;
          merged = mergePartialTranslations(merged, lang, map);
          markTranslatedLines(
            lang,
            Object.keys(map).map((key) => Number(key)),
          );
          if (count > 0 || Object.keys(map).length > 0) {
            anyTranslations = true;
            activeInfo[lang] = info;
            newlyActive.push(lang);
          }
        }
        const totalTranslated = res.translatedCount ?? countTotal;
        const nextDoc: AozoraDocument = anyTranslations
          ? { ...merged, activeTranslationInfo: activeInfo }
          : merged;
        documentRef.current = nextDoc;
        setDocument((prev) => {
          if (!prev || prev.id !== sourceDocId) return prev;
          let mergedPrev = prev;
          for (const lang of langs) {
            mergedPrev = mergePartialTranslations(mergedPrev, lang, resultByLang[lang] ?? {});
          }
          if (newlyActive.length === 0) return mergedPrev;
          const nextInfo = { ...(mergedPrev.activeTranslationInfo ?? {}) };
          for (const lang of newlyActive) nextInfo[lang] = info;
          return { ...mergedPrev, activeTranslationInfo: nextInfo };
        });

        setDisplaySettings((prev) => {
          if (prev.showTranslation) return prev;
          const next = { ...prev, showTranslation: true };
          try {
            localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(next));
          } catch {
            // 無視
          }
          return next;
        });

        if (anyTranslations) {
          setHasUnsavedChanges(true);
          await triggerAutosave();
        }
        if (res.partialError) {
          setErrorMessage({
            key: 'notice.translatePartialError',
            params: { count: totalTranslated, error: res.partialError },
          });
        } else if (!stoppedByLeaveRef.current) {
          setInfoMessage(
            res.cancelled
              ? { key: 'notice.translateCancelled', params: { count: totalTranslated } }
              : {
                  key: 'notice.translateDone',
                  params: {
                    count: totalTranslated,
                    lang: langs.map((lang) => lang.toUpperCase()).join(' + '),
                  },
                },
          );
        }
      } catch (err) {
        if (documentRef.current?.id === sourceDocId) {
          setErrorMessage(err instanceof Error ? err.message : { key: 'notice.loadFailed' });
        }
      } finally {
        aiRunningRef.current = false;
        setAiRunning(false);
        setAiProgress(null);
        translationActiveRef.current = false;
      }
    },
    [flushPendingPartials, markTranslatedLines, triggerAutosave],
  );

  const handleRunTranslate = async (
    onlyMissing: boolean,
    opts?: {
      targetLang?: string;
      targetLangs?: string[];
      provider?: AiProviderId;
      startIndex?: number;
      skipAutoArchive?: boolean;
      dropArchiveOnComplete?: { lang: string; versionId: string };
    },
  ) => {
    const sourceDoc = documentRef.current;
    if (!sourceDoc) return;
    if (refuseIfBusy()) return;
    const displayAtStart = displaySettingsRef.current;
    const shownAtStart = resolveShown(displayAtStart, availableTranslations(sourceDoc));
    const defaultLangs =
      displayAtStart.showTranslation && shownAtStart.length > 0
        ? shownAtStart
        : [translationLangRef.current];
    const langs = Array.from(
      new Set((opts?.targetLangs ?? (opts?.targetLang ? [opts.targetLang] : defaultLangs)).filter(Boolean)),
    );
    if (langs.length === 0) return;
    const provider = opts?.provider ?? aiSettingsRef.current.translationProvider;
    const startIndex = opts?.startIndex ?? currentReadingStartIndex();
    jobRunningRef.current = true;
    jobTranslatedSetsRef.current = new Map();
    autosavePendingNewLinesRef.current = 0;
    setJob({
      kind: 'prepare',
      langs,
      audio: false,
      startedAt: Date.now(),
      progress: {
        translated: Object.fromEntries(langs.map((lang) => [lang, 0])),
        audio: 0,
        total: sourceDoc.lines.length,
      },
    });
    const task = runTranslationJobLanguages({
      sourceDocId: sourceDoc.id,
      langs,
      provider,
      onlyMissing,
      startIndex,
      skipAutoArchive: opts?.skipAutoArchive,
      dropArchiveOnComplete: opts?.dropArchiveOnComplete,
    });
    activeBookJobPromiseRef.current = task;
    try {
      await task;
    } finally {
      if (activeBookJobPromiseRef.current === task) {
        activeBookJobPromiseRef.current = null;
      }
      jobRunningRef.current = false;
      setJob(null);
    }
  };

  const handleRunSuggestReadings = async () => {
    if (!document) return;
    if (refuseIfBusy()) return;
    const sourceDocId = document.id;
    aiRunningRef.current = true;
    setAiRunning(true);
    setErrorMessage(null);
    setInfoMessage(null);
    setAiProgress({
      task: 'readings',
      current: 0,
      total: document.lines.length,
      message:
        locale === 'ja'
          ? 'AIによる難読語・固有名詞の読みチェックを開始しています...'
          : 'Checking difficult kanji readings with AI...',
    });

    try {
      const res = await window.aozoraApi.runSuggestReadings(document);
      if (documentRef.current?.id !== sourceDocId) return;
      const existingSurfaces = new Set(dictionaryRef.current.map((d) => d.surface));
      const fresh = res.entries.filter((e) => !existingSurfaces.has(e.surface));
      setSuggestedReadings(fresh);
      setInfoMessage(
        res.cancelled
          ? locale === 'ja'
            ? `難読語チェックを中断しました（${fresh.length}語を検出）`
            : `Reading check cancelled (${fresh.length} candidates found)`
          : locale === 'ja'
            ? `難読語チェック完了：${fresh.length}語の辞書候補を検出しました`
            : `Reading check done: found ${fresh.length} dictionary candidates`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : { key: 'notice.loadFailed' });
    } finally {
      aiRunningRef.current = false;
      setAiRunning(false);
      setAiProgress(null);
    }
  };

  const handleCancelAiTask = async () => {
    await window.aozoraApi.cancelAiTask();
  };

  const stopActiveBookJobsBeforeLeave = useCallback(async (): Promise<NoticePayload> => {
    await flushPendingNoteDraft();
    const leavingDoc = documentRef.current;
    const action = bookLeaveJobAction({
      translationActive:
        translationActiveRef.current ||
        aiRunningRef.current ||
        Boolean(jobRef.current && jobRef.current.langs.length > 0),
      audioActive: prepareAudioRunningRef.current || Boolean(jobRef.current?.audio),
    });
    const flushedBefore = flushPendingPartials();
    if (action === 'none') {
      if (flushedBefore && leavingDoc) {
        await saveCurrentToLibrary({ silent: true });
      }
      return null;
    }
    stoppedByLeaveRef.current = true;
    try {
      if (action === 'translation' || action === 'both') {
        await window.aozoraApi.cancelAiTask().catch(() => undefined);
      }
      if (action === 'audio' || action === 'both') {
        prepareAudioCancelRef.current = true;
      }
      const activePromise = activeBookJobPromiseRef.current;
      if (activePromise) {
        await Promise.race([
          activePromise.catch(() => undefined),
          new Promise<void>((resolve) => window.setTimeout(resolve, 2000)),
        ]);
      }
      const flushedAfter = flushPendingPartials();
      if (
        documentRef.current &&
        leavingDoc &&
        documentRef.current.id === leavingDoc.id &&
        (flushedBefore || flushedAfter || action === 'translation' || action === 'both')
      ) {
        await saveCurrentToLibrary({ silent: true });
      }
    } finally {
      stoppedByLeaveRef.current = false;
      pendingPartialsRef.current.clear();
      pendingPartialsBookIdRef.current = null;
      setAiProgress(null);
      setPrepareAudio(null);
    }
    const title = leavingDoc?.title ?? '';
    const key: MessageKey =
      action === 'both'
        ? 'notice.bookJobStoppedOnLeave'
        : action === 'translation'
          ? 'notice.translationStoppedOnLeave'
          : 'notice.audioPrepareStoppedOnLeave';
    return { key, params: { title } };
  }, [flushPendingNoteDraft, flushPendingPartials, saveCurrentToLibrary]);

  const handleStopBookJob = useCallback(() => {
    const activeJob = jobRef.current;
    if (aiRunningRef.current || (activeJob && activeJob.langs.length > 0)) {
      void window.aozoraApi.cancelAiTask();
    }
    if (prepareAudioRunningRef.current || activeJob?.audio) {
      handleCancelPrepareAudio();
    }
  }, [handleCancelPrepareAudio]);

  const handleInstallAivisHubModel = async (input: string): Promise<boolean> => {
    setInstallingAivisModel(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const result = await window.aozoraApi.installAivisHubModel(
        input,
        engineUrlsRef.current.aivisspeech,
      );
      setInfoMessage(result.message);
      await refreshEngine('aivisspeech', engineUrlsRef.current.aivisspeech);
      return true;
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'AivisHubモデルのインストールに失敗しました。',
      );
      return false;
    } finally {
      setInstallingAivisModel(false);
    }
  };

  const handleInstallAivisLocalModel = async () => {
    setInstallingAivisModel(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const result = await window.aozoraApi.installAivisLocalModel(
        engineUrlsRef.current.aivisspeech,
      );
      if (result) {
        setInfoMessage(result.message);
        await refreshEngine('aivisspeech', engineUrlsRef.current.aivisspeech);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'ローカルAIVMモデルのインストールに失敗しました。',
      );
    } finally {
      setInstallingAivisModel(false);
    }
  };

  const openWizardForBook = () => {
    try {
      if (localStorage.getItem(WIZARD_SKIP_KEY) !== '1') {
        setWizardOpen(true);
      }
    } catch {
      setWizardOpen(true);
    }
  };

  const resetForNewDocument = (doc: AozoraDocument, markUnsaved = false) => {
    clearAudioCache();
    pendingPartialsRef.current.clear();
    pendingPartialsBookIdRef.current = null;
    setPrepareAudio(null);
    setAiProgress(null);
    bookRevisionRef.current = null;
    documentRef.current = doc;
    setDocument(doc);
    const loadedBookDict = loadBookDictionaryForDoc(doc);
    bookDictionaryRef.current = loadedBookDict;
    setBookDictionary(loadedBookDict);
    const savedBm = loadBookmarkForDoc(doc);
    const validSavedBm = savedBm !== null && savedBm < doc.lines.length ? savedBm : null;
    readingPositionChangedRef.current = false;
    bookmarkIndexRef.current = validSavedBm;
    setBookmarkIndex(validSavedBm);
    setLibraryPositions([]);
    setFurtherPosition(null);
    charactersRef.current = [];
    setCharacters([]);
    setSuggestedReadings([]);
    setVoiceSettings((prev) => ({ ...prev, characterVoiceMap: {} }));
    const isLong = doc.lines.length > LONG_BOOK_LINES;
    setHasUnsavedChanges(isLong ? false : markUnsaved);
    setView('reader');
    setBookSettingsOpen(false);
    setWizardOpen(false);
    setSplitBusy(false);
    if (isLong) {
      setSplitDialog({ mode: 'new', title: doc.title, lineCount: doc.lines.length });
      return;
    }
    setSplitDialog(null);
    // 新しく読み込んだ本は、まずライブラリへ保存しておく
    void saveCurrentToLibrary({ silent: true });
    openWizardForBook();
  };

  const handleWizardLanguageChange = (lang: string) => {
    const doc = documentRef.current;
    if (!doc) return;
    const next: AozoraDocument = { ...doc, language: lang || undefined };
    documentRef.current = next;
    setDocument(next);
    setHasUnsavedChanges(true);
  };

  const handleWizardStart = async (plan: BookWizardPlan) => {
    if (refuseIfBusy()) return;
    setWizardOpen(false);
    const startDoc = documentRef.current;
    if (!startDoc) return;
    const startIndex = currentReadingStartIndex();
    let jobStarted = false;
    try {
      if ((startDoc.language ?? '') !== plan.language) {
        const nextDoc: AozoraDocument = { ...startDoc, language: plan.language || undefined };
        documentRef.current = nextDoc;
        setDocument(nextDoc);
        setHasUnsavedChanges(true);
      }

      const ok = await saveCurrentToLibrary({ silent: true });
      if (!ok) return;

      const nextDisplay: DisplaySettings =
        plan.translationLangs.length > 0
          ? withShownTranslations(
              displaySettings,
              // Adding a language keeps those already on screen.
              Array.from(
                new Set([
                  ...resolveShown(displaySettings, availableTranslations(startDoc)),
                  ...plan.translationLangs,
                ]),
              ),
            )
          : displaySettings;
      handleDisplaySettingsChange(nextDisplay);

      const willTranslate = plan.translateNow && plan.translationLangs.length > 0;
      const willAudio = plan.audioEnabled && plan.prepareAudioNow;

      if (willTranslate) {
        const savedSettings = await handleSaveAiSettings({
          translationProvider: plan.translationEngine,
        });
        if (!savedSettings) return;
      }

      if (plan.audioEnabled) {
        await loadVoicesForEngine(plan.audioEngine);
        updateVoiceSettingsImmediate((prev) => ({
          ...prev,
          engine: plan.audioEngine,
          voiceId: plan.audioVoiceId || prev.voiceId,
          dialogueVoiceId: null,
          characterVoiceMap: {},
          speedScale: 1,
        }));
      }

      const docNow = documentRef.current;
      if (!docNow || (!willTranslate && !willAudio)) {
        await saveCurrentToLibrary({ silent: true });
        return;
      }

      const langs = willTranslate ? plan.translationLangs : [];
      jobRunningRef.current = true;
      jobStarted = true;
      jobTranslatedSetsRef.current = new Map();
      autosavePendingNewLinesRef.current = 0;
      setJob({
        kind: 'prepare',
        langs,
        audio: willAudio,
        startedAt: Date.now(),
        progress: {
          translated: Object.fromEntries(langs.map((lang) => [lang, 0])),
          audio: 0,
          total: docNow.lines.length,
        },
      });

      const tasks: Array<Promise<unknown>> = [];
      if (willTranslate) {
        tasks.push(
          runTranslationJobLanguages({
            sourceDocId: docNow.id,
            langs: plan.translationLangs,
            provider: plan.translationEngine,
            // Lines that are already translated stay; Book settings is the place to redo them.
            onlyMissing: true,
            startIndex,
          }),
        );
      }
      if (willAudio) {
        tasks.push(runPrepareAudioCore({ startIndex }));
      }
      const combined = Promise.allSettled(tasks);
      activeBookJobPromiseRef.current = combined;
      try {
        await combined;
      } finally {
        if (activeBookJobPromiseRef.current === combined) {
          activeBookJobPromiseRef.current = null;
        }
      }
      if (documentRef.current?.id === docNow.id) {
        await saveCurrentToLibrary({ silent: true });
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : { key: 'notice.loadFailed' });
    } finally {
      if (jobStarted) {
        jobRunningRef.current = false;
        setJob(null);
      }
    }
  };

  const handleSettingsRunTranslate = async (opts: {
    targetLang?: string;
    targetLangs?: string[];
    engine: AiProviderId;
    onlyMissing?: boolean;
    skipAutoArchive?: boolean;
    dropArchiveOnComplete?: { lang: string; versionId: string };
  }) => {
    const saved = await handleSaveAiSettings({ translationProvider: opts.engine });
    if (!saved) return;
    const targetLangs = opts.targetLangs ?? (opts.targetLang ? [opts.targetLang] : []);
    const shownNow = resolveShown(
      displaySettingsRef.current,
      availableTranslations(documentRef.current),
    );
    if (targetLangs.some((lang) => !shownNow.includes(lang))) {
      handleDisplaySettingsChange(
        withShownTranslations(
          displaySettingsRef.current,
          Array.from(new Set([...shownNow, ...targetLangs])),
        ),
      );
    }
    await handleRunTranslate(opts.onlyMissing ?? false, {
      targetLangs,
      provider: opts.engine,
      skipAutoArchive: opts.skipAutoArchive,
      dropArchiveOnComplete: opts.dropArchiveOnComplete,
    });
    await saveCurrentToLibrary({ silent: true });
  };

  const handleSettingsPrepareAudio = async () => {
    await handlePrepareAudio();
  };

  const guardUnsaved = (action: () => Promise<void> | void) => {
    if (hasUnsavedChanges && documentRef.current) {
      setPendingAction(() => action);
      return;
    }
    void action();
  };

  const formatWebError = (err: unknown) => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('GOOGLE_DOC_PRIVATE')) return t('home.googleDocPrivate');
    if (raw.includes('NO_READABLE_TEXT')) return t('home.noReadableText');
    return raw || 'URLの読み込みに失敗しました。';
  };

  const loadWebInput = async (input: string) => {
    const seq = ++loadSeqRef.current;
    stopPlayback();
    setLoadingDoc(true);
    setErrorMessage(null);
    const trimmed = input.trim();
    const singleLine = !/[\r\n]/.test(trimmed);
    const isUrl = singleLine && /^https?:\/\//i.test(trimmed);
    try {
      const doc = isUrl
        ? await window.aozoraApi.loadFromUrl(trimmed)
        : await window.aozoraApi.loadPastedText(trimmed);
      if (seq !== loadSeqRef.current) return;
      const stoppedNotice = await stopActiveBookJobsBeforeLeave();
      if (seq !== loadSeqRef.current) return;
      resetForNewDocument(doc, false);
      if (stoppedNotice) setInfoMessage(stoppedNotice);
      if (isUrl) saveLastOpenedBook({ kind: 'url', url: trimmed });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      const message = formatWebError(err);
      setErrorMessage(message);
      throw new Error(message);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoadingDoc(false);
      }
    }
  };

  const handleLoadUrl = (url: string) => {
    guardUnsaved(() => {
      void loadWebInput(url).catch(() => undefined);
    });
  };

  const handleLoadWebInput = async (input: string) => {
    await loadWebInput(input);
  };

  const handleWelcomeLoadUrl = (url: string) => {
    closeWelcome();
    handleLoadUrl(url);
  };

  const handleLoadLocalFile = () => {
    guardUnsaved(async () => {
      const seq = ++loadSeqRef.current;
      stopPlayback();
      setLoadingDoc(true);
      setErrorMessage(null);
      try {
        const doc = await window.aozoraApi.loadLocalFile();
        if (seq !== loadSeqRef.current) return;
        if (doc) {
          const stoppedNotice = await stopActiveBookJobsBeforeLeave();
          if (seq !== loadSeqRef.current) return;
          resetForNewDocument(doc, false);
          if (stoppedNotice) setInfoMessage(stoppedNotice);
          // 次回起動時に同じファイル・再生位置から開き直せるよう覚えておく
          if (doc.sourceType === 'local-file' && doc.sourceUrl) {
            saveLastOpenedBook({ kind: 'local-file', path: doc.sourceUrl });
          }
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setErrorMessage(err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。');
      } finally {
        if (seq === loadSeqRef.current) {
          setLoadingDoc(false);
        }
      }
    });
  };

  const handleLoadDemo = () => {
    guardUnsaved(async () => {
      const seq = ++loadSeqRef.current;
      stopPlayback();
      setLoadingDoc(true);
      setErrorMessage(null);
      try {
        const doc = await window.aozoraApi.loadBuiltInDemo();
        if (seq !== loadSeqRef.current) return;
        const stoppedNotice = await stopActiveBookJobsBeforeLeave();
        if (seq !== loadSeqRef.current) return;
        resetForNewDocument(doc, false);
        if (stoppedNotice) setInfoMessage(stoppedNotice);
        saveLastOpenedBook({ kind: 'demo' });
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setErrorMessage(err instanceof Error ? err.message : 'デモの読み込みに失敗しました。');
      } finally {
        if (seq === loadSeqRef.current) {
          setLoadingDoc(false);
        }
      }
    });
  };

  const openLibraryBookFromStore = async (
    id: string,
    notice?: NoticePayload,
    openAtLine?: number,
  ): Promise<boolean> => {
    const seq = ++loadSeqRef.current;
    stopPlayback();
    setLoadingDoc(true);
    setErrorMessage(null);
    try {
      const project = await window.aozoraApi.loadLibraryBook(id);
      const positions = await window.aozoraApi
        .listLibraryPositions(id)
        .catch(() => [] as ReadingPosition[]);
      if (seq !== loadSeqRef.current) return false;
      const stoppedNotice =
        documentRef.current && documentRef.current.id !== id
          ? await stopActiveBookJobsBeforeLeave()
          : null;
      if (seq !== loadSeqRef.current) return false;
      clearAudioCache();
      pendingPartialsRef.current.clear();
      pendingPartialsBookIdRef.current = null;
      setPrepareAudio(null);
      setAiProgress(null);
      bookRevisionRef.current = { id: project.id, revision: project.revision };
      documentRef.current = project.document;
      setDocument(project.document);
      const newestPosition = positions[0];
      const lastRead = newestPosition?.lastLineIndex ?? project.lastLineIndex;
      const rawBm =
        typeof openAtLine === 'number'
          ? openAtLine
          : newestPosition
            ? newestPosition.lastLineIndex
            : loadBookmarkForDoc(project.document) ??
              (typeof project.lastLineIndex === 'number' ? project.lastLineIndex : null);
      const validBm =
        rawBm !== null && rawBm >= 0 && project.document.lines.length > 0
          ? Math.min(Math.trunc(rawBm), project.document.lines.length - 1)
          : null;
      readingPositionChangedRef.current = typeof openAtLine === 'number';
      bookmarkIndexRef.current = validBm;
      setBookmarkIndex(validBm);
      setLibraryPositions(positions);
      setFurtherPosition(
        typeof openAtLine === 'number'
          ? typeof lastRead === 'number' && lastRead > openAtLine + 10
            ? {
                machine: '',
                lastLineIndex: lastRead,
                updatedAt: new Date().toISOString(),
                isThisMac: true,
              }
            : null
          : findFurtherPosition(positions),
      );
      if (typeof openAtLine === 'number' && validBm !== null) {
        saveBookmarkForDoc(project.document, validBm);
        setPendingLineRequest({
          bookId: project.id,
          lineIndex: validBm,
          nonce: ++pendingLineNonceRef.current,
        });
      } else {
        setPendingLineRequest(null);
      }
      setCharacters(project.characters ?? []);
      charactersRef.current = project.characters ?? [];
      setSuggestedReadings([]);
      const localBookDict = loadBookDictionaryForDoc(project.document);
      const savedProjectDict = sanitizeDictionaryArray(project.dictionary);
      const mergedDict =
        savedProjectDict.length > 0
          ? mergeTwoLayerDictionaries(localBookDict, savedProjectDict)
          : localBookDict;
      setBookDictionary(mergedDict);
      bookDictionaryRef.current = mergedDict;
      applyBookVoice(project);
      setHasUnsavedChanges(false);
      setView('reader');
      saveLastOpenedBook({ kind: 'library', id: project.id });
      setInfoMessage(
        stoppedNotice ??
          notice ?? {
            key: 'notice.openedLibrary',
            params: { title: project.document.title },
          },
      );
      return true;
    } catch (err) {
      if (seq !== loadSeqRef.current) return false;
      setErrorMessage(err instanceof Error ? err.message : { key: 'notice.loadFailed' });
      return false;
    } finally {
      if (seq === loadSeqRef.current) {
        setLoadingDoc(false);
      }
    }
  };

  const handleOpenLibraryBook = (
    id: string,
    notice?: NoticePayload,
    openAtLine?: number,
  ) => {
    if (id === document?.id && !hasUnsavedChanges) {
      setView('reader');
      if (typeof openAtLine === 'number' && document.lines.length > 0) {
        const clamped = Math.max(0, Math.min(Math.trunc(openAtLine), document.lines.length - 1));
        recordReadingPosition(clamped);
        setPendingLineRequest({
          bookId: document.id,
          lineIndex: clamped,
          nonce: ++pendingLineNonceRef.current,
        });
      }
      return;
    }
    guardUnsaved(async () => {
      await openLibraryBookFromStore(id, notice, openAtLine);
    });
  };

  const handleSplitKeepWhole = () => {
    if (splitBusy) return;
    setSplitDialog(null);
    void (async () => {
      const ok = await saveCurrentToLibrary({ silent: true });
      if (!ok) return;
      openWizardForBook();
    })();
  };

  const handleSplitConfirm = (parts: number) => {
    const dialog = splitDialog;
    if (!dialog || splitBusy) return;
    setSplitBusy(true);
    setErrorMessage(null);
    void (async () => {
      try {
        if (dialog.mode === 'library') {
          const ok = await saveCurrentToLibrary({ silent: true });
          if (!ok) return;
          const project = buildCurrentProject();
          if (!project) return;
          const volumes = buildSplitProjects(project, parts);
          const ids = await window.aozoraApi.saveLibraryParts(project, volumes);
          // Recordings already made here also go to the shared folder, for the other Macs.
          volumes.slice(0, ids.length).forEach((volume, i) => {
            const saved = {
              ...volume,
              id: ids[i],
              document: { ...volume.document, id: ids[i] },
            };
            const { audio, voice } = buildAudioPayloadForProject(saved);
            void window.aozoraApi.syncLibraryAudio(saved, audio, voice).catch(() => {});
          });
          setSplitDialog(null);
          stopPlayback();
          setView('library');
          await refreshLibrary();
          setInfoMessage({ key: 'notice.splitVolumes', params: { count: ids.length } });
        } else {
          const project = buildCurrentProject();
          if (!project) return;
          const ids = await window.aozoraApi.saveLibraryParts(
            project,
            buildSplitProjects(project, parts),
          );
          if (ids.length === 0) return;
          setSplitDialog(null);
          await completeNewBookSplit(ids, {
            refreshLibrary,
            openBook: (id) =>
              openLibraryBookFromStore(id, {
                key: 'notice.splitVolumes',
                params: { count: ids.length },
              }),
            openWizard: openWizardForBook,
          });
        }
      } catch (err) {
        setSplitDialog(null);
        setErrorMessage(cleanIpcErrorMessage(err));
      } finally {
        setSplitBusy(false);
      }
    })();
  };

  const clearOpenDocumentAfterDelete = useCallback(() => {
    stopPlayback();
    if (aiRunningRef.current || translationActiveRef.current) {
      void window.aozoraApi.cancelAiTask().catch(() => undefined);
    }
    if (prepareAudioRunningRef.current) {
      prepareAudioCancelRef.current = true;
    }
    clearAudioCache();
    pendingPartialsRef.current.clear();
    pendingPartialsBookIdRef.current = null;
    pendingNoteDraftRef.current = null;
    setHasUnsavedNote(false);
    bookRevisionRef.current = null;
    documentRef.current = null;
    setDocument(null);
    charactersRef.current = [];
    setCharacters([]);
    bookDictionaryRef.current = [];
    setBookDictionary([]);
    setBookmarks([]);
    setLibraryPositions([]);
    setFurtherPosition(null);
    setPrepareAudio(null);
    setAiProgress(null);
    setHasUnsavedChanges(false);
  }, [clearAudioCache, stopPlayback]);

  const handleMoveToShelf = async (id: string, shelf: string): Promise<void> => {
    await window.aozoraApi.moveLibraryBookToShelf(id, shelf);
    await refreshLibrary();
  };

  const handleDeleteLibraryBook = async (id: string) => {
    const target = libraryBooks.find((b) => b.id === id);
    if (
      !window.confirm(
        t('notice.confirmDeleteLibrary', { title: target?.title ?? 'this book' }),
      )
    ) {
      return;
    }
    try {
      await window.aozoraApi.deleteLibraryBook(id);
      if (shouldClearDocumentOnDelete(documentRef.current?.id, id)) {
        clearOpenDocumentAfterDelete();
      }
      await refreshLibrary();
      setInfoMessage({ key: 'notice.deletedLibrary' });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : { key: 'notice.deleteFailed' });
    }
  };

  const handleBeforeFolderChange = useCallback(async (): Promise<boolean> => {
    if (!documentRef.current) return true;
    stopPlayback();
    const stoppedNotice = await stopActiveBookJobsBeforeLeave();
    const ok = await saveCurrentToLibrary({ silent: true });
    if (!ok) return false;
    bookRevisionRef.current = null;
    if (view === 'reader') setView('library');
    if (stoppedNotice) setInfoMessage(stoppedNotice);
    return true;
  }, [view, stopPlayback, stopActiveBookJobsBeforeLeave, saveCurrentToLibrary]);

  const handleReturnToLibrary = useCallback(() => {
    stopPlayback();
    void (async () => {
      // The book stays loaded, so a running preparation goes on; only opening another book stops it.
      const notesOk = await flushPendingNoteDraft();
      const flushed = flushPendingPartials();
      const bookOk =
        documentRef.current && (hasUnsavedChanges || flushed)
          ? await saveCurrentToLibrary({ silent: true })
          : true;
      if (!shouldLeaveReaderAfterSave(notesOk, bookOk)) return;
      setView('library');
      await refreshLibrary();
    })();
  }, [
    stopPlayback,
    flushPendingNoteDraft,
    flushPendingPartials,
    hasUnsavedChanges,
    saveCurrentToLibrary,
    refreshLibrary,
  ]);

  const handleRemoveCurrentFromLibrary = useCallback(() => {
    const doc = documentRef.current;
    if (!doc) return;
    if (!window.confirm(t('notice.confirmDeleteLibrary', { title: doc.title }))) return;
    stopPlayback();
    void (async () => {
      try {
        await window.aozoraApi.deleteLibraryBook(doc.id);
        clearOpenDocumentAfterDelete();
        await refreshLibrary();
        setView('library');
        setInfoMessage({ key: 'notice.deletedLibrary' });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : { key: 'notice.deleteFailed' });
      }
    })();
  }, [clearOpenDocumentAfterDelete, stopPlayback, refreshLibrary, t]);

  // Opening a book whose translations are in other languages than the ones shown: show the book's own.
  useEffect(() => {
    if (!document) return;
    const available = availableTranslations(document);
    // A book without translations says nothing about what to show in the others.
    if (available.length === 0) return;
    const current = displaySettingsRef.current;
    const ownChoice = loadShownByBook()[document.id];
    const nextShown = shownForBook(
      Array.isArray(ownChoice) ? ownChoice : undefined,
      current.shownTranslations ?? [current.translationLang, current.translationLang2 ?? ''],
      available,
    );
    const same =
      Array.isArray(current.shownTranslations) &&
      current.shownTranslations.length === nextShown.length &&
      current.shownTranslations.every((lang, index) => lang === nextShown[index]) &&
      current.translationLang === (nextShown[0] ?? current.translationLang) &&
      (current.translationLang2 ?? '') === (nextShown[1] ?? '');
    if (same) return;
    setDisplaySettings((prev) => {
      const updated = {
        ...withShownTranslations(prev, nextShown),
        // Hidden in the previous book does not mean hidden in this one.
        showTranslation:
          nextShown.length > 0 &&
          (prev.showTranslation || prev.shownTranslations?.length === 0),
      };
      displaySettingsRef.current = updated;
      translationLangRef.current = updated.translationLang;
      try {
        localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage failures
      }
      return updated;
    });
    // Only when another book opens, not while its translations are being made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document?.id]);

  const handleCopyBooksToFolder = useCallback(async (target: string) => {
    const globalSettings = voiceSettingsRef.current;
    const audioByBook: Record<string, LibraryCopyBookAudio> = {};
    for (const book of libraryBooksRef.current) {
      try {
        const project = await window.aozoraApi.loadLibraryBook(book.id);
        const bookSettings: TtsVoiceSettings = {
          ...globalSettings,
          engine: project.engine,
          voiceId: project.voiceId,
          dialogueVoiceId: project.dialogueVoiceId ?? null,
          characterVoiceMap: project.characterVoiceMap ?? {},
        };
        const ctx: SpeechRequestContext = {
          settings: bookSettings,
          baseUrl: engineUrlsRef.current[project.engine],
          useTranslation: false,
          translationLang: translationLangRef.current,
          bookLanguage: bookLanguage(project.document),
          voices: voicesRef.current,
          dictionary: project.dictionary ?? [],
        };
        const audio: BookAudioItem[] = [];
        project.document.lines.forEach((line, lineIndex) => {
          const request = buildSpeechRequest(line, ctx);
          if (request) audio.push({ lineIndex, request });
        });
        audioByBook[project.id] = {
          audio,
          voice: {
            engine: project.engine,
            voiceId: project.voiceId,
            speedScale: bookSettings.speedScale,
            pitchScale: bookSettings.pitchScale,
            intonationScale: bookSettings.intonationScale,
            volumeScale: bookSettings.volumeScale,
            styleWeight: bookSettings.styleWeight,
          },
        };
      } catch {
        // 読み込めない本は音声なしでコピーされる
      }
    }
    return window.aozoraApi.copyBooksToFolder(target, audioByBook);
  }, []);

  const handleExportPackage = useCallback(async () => {
    // One file at a time; the bar at the top shows how far it is.
    if (sharingRef.current) return;
    try {
      if (hasUnsavedChanges) {
        const ok = await saveCurrentToLibrary();
        if (!ok) return;
      }
      const project = buildCurrentProject();
      if (!project) return;
      const settings = voiceSettingsRef.current;
      const ctx: SpeechRequestContext = {
        settings,
        baseUrl: engineUrlsRef.current[settings.engine],
        useTranslation: false,
        translationLang: translationLangRef.current,
        bookLanguage: bookLanguage(project.document),
        voices: voicesRef.current,
        dictionary: dictionaryRef.current,
      };
      const audio: Array<{ lineIndex: number; request: SynthesizeRequest }> = [];
      project.document.lines.forEach((line, lineIndex) => {
        const request = buildSpeechRequest(line, ctx);
        if (request) audio.push({ lineIndex, request });
      });
      const voice: ManifestVoice = {
        engine: settings.engine,
        voiceId: settings.voiceId,
        speedScale: settings.speedScale,
        pitchScale: settings.pitchScale,
        intonationScale: settings.intonationScale,
        volumeScale: settings.volumeScale,
        styleWeight: settings.styleWeight,
      };
      setShareAudioEstimate(null);
      setShareDialog({
        project,
        audio,
        voice,
        languages: availableTranslations(project.document),
        bookmarkCount: bookmarksRef.current.filter((bookmark) => !bookmark.deleted).length,
      });
      void window.aozoraApi
        .estimateBookPackageAudio(audio, project.id)
        .then(setShareAudioEstimate)
        .catch(() => setShareAudioEstimate({ bytes: 0, files: 0 }));
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  }, [buildCurrentProject, hasUnsavedChanges, locale, saveCurrentToLibrary]);

  const handleConfirmSharePackage = useCallback(
    async (opts: {
      languages: string[];
      includeAudio: boolean;
      includeNotes: boolean;
      includeBookmarks: boolean;
    }) => {
      const dialog = shareDialog;
      if (!dialog) return;
      setShareDialog(null);
      if (sharingRef.current) return;
      sharingRef.current = true;
      const title = dialog.project.document.title;
      setInfoMessage(null);
      const stopListening = window.aozoraApi.onPackageProgress((progress) =>
        setShareProgress({ title, ...progress }),
      );
      try {
        const result = await window.aozoraApi.exportBookPackage({
          project: dialog.project,
          audio: dialog.audio,
          voice: dialog.voice,
          languages: opts.languages,
          includeAudio: opts.includeAudio,
          includeNotes: opts.includeNotes,
          includeBookmarks: opts.includeBookmarks,
        });
        if (!result) return;
        const parts = result.outPath.split('/');
        setInfoMessage({
          key: result.missingAudio > 0 ? 'share.savedMissing' : 'share.saved',
          params: {
            file: parts[parts.length - 1],
            folder: parts[parts.length - 2] ?? '',
            size: Math.max(1, Math.round(result.bytes / 1e6)),
            missing: result.missingAudio,
          },
        });
      } catch (err) {
        setErrorMessage(cleanIpcErrorMessage(err));
      } finally {
        stopListening();
        sharingRef.current = false;
        setShareProgress(null);
      }
    },
    [shareDialog],
  );

  const handleImportPackage = useCallback(async () => {
    try {
      const result = await window.aozoraApi.importBookPackage();
      if (!result) return;
      await refreshLibrary();
      const notice =
        locale === 'ja'
          ? `「${result.title}」をインポートしました（音声 ${result.audioFiles} 件）${
              result.renamed ? ' ※同じIDの本があったため別名で保存しました' : ''
            }`
          : `Imported "${result.title}" (${result.audioFiles} audio files)${
              result.renamed ? ' — saved under a new ID because a book with the same ID existed' : ''
            }`;
      handleOpenLibraryBook(result.id, notice);
      setInfoMessage(notice);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  }, [locale, refreshLibrary]);

  const applyAddBookResult = async (result: AddBookResult | null) => {
    if (!result) return;
    if (result.kind === 'existing') {
      handleOpenLibraryBook(result.id);
      return;
    }
    if (result.kind === 'package') {
      const imported = result.result;
      await refreshLibrary();
      const notice =
        locale === 'ja'
          ? `「${imported.title}」をインポートしました（音声 ${imported.audioFiles} 件）${
              imported.renamed ? ' ※同じIDの本があったため別名で保存しました' : ''
            }`
          : `Imported "${imported.title}" (${imported.audioFiles} audio files)${
              imported.renamed ? ' — saved under a new ID because a book with the same ID existed' : ''
            }`;
      handleOpenLibraryBook(imported.id, notice);
      setInfoMessage(notice);
      return;
    }
    const doc = result.document;
    guardUnsaved(async () => {
      stopPlayback();
      const stoppedNotice = await stopActiveBookJobsBeforeLeave();
      resetForNewDocument(doc, false);
      if (stoppedNotice) setInfoMessage(stoppedNotice);
      if (doc.sourceType === 'local-file' && doc.sourceUrl) {
        saveLastOpenedBook({ kind: 'local-file', path: doc.sourceUrl });
      }
    });
  };

  const handleAddBook = async () => {
    try {
      setErrorMessage(null);
      setLoadingDoc(true);
      const result = await window.aozoraApi.addBook();
      await applyAddBookResult(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。');
    } finally {
      setLoadingDoc(false);
    }
  };

  const handleOpenDroppedFile = async (filePath: string) => {
    try {
      setErrorMessage(null);
      setLoadingDoc(true);
      const result = await window.aozoraApi.addBookByPath(filePath);
      await applyAddBookResult(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'ファイルの読み込みに失敗しました。');
    } finally {
      setLoadingDoc(false);
    }
  };

  openBookFileRef.current = (filePath: string) => {
    void handleOpenDroppedFile(filePath);
  };

  useEffect(() => {
    const off = window.aozoraApi?.onOpenBookFile?.((filePath) => {
      openBookFileRef.current(filePath);
    });
    window.aozoraApi?.notifyRendererReady?.();
    return () => {
      off?.();
    };
  }, []);

  const handleUpdateLineReading = (lineId: string, customReading: string | undefined) => {
    setDocument((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        lines: prev.lines.map((line) =>
          line.id === lineId ? { ...line, customReadingText: customReading } : line,
        ),
      };
    });
    setHasUnsavedChanges(true);
  };

  const handleUpdateLineTranslation = (lineId: string, lang: string, text: string) => {
    setDocument((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        lines: prev.lines.map((line) => {
          if (line.id !== lineId) return line;
          const nextTranslations = { ...(line.translations ?? {}) };
          if (text) {
            nextTranslations[lang] = text;
          } else {
            delete nextTranslations[lang];
          }
          return { ...line, translations: nextTranslations };
        }),
      };
    });
    setHasUnsavedChanges(true);
  };

  const handleUpdateLineCharacter = (lineId: string, character: string) => {
    setDocument((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        lines: prev.lines.map((line) => (line.id === lineId ? { ...line, character } : line)),
      };
    });
    setHasUnsavedChanges(true);
  };

  const handleAddDictionary = (
    surface: string,
    reading: string,
    romaji?: string,
    scope: 'book' | 'global' = 'book',
  ) => {
    const trimmedRomaji = romaji?.trim();
    const targetSetter = scope === 'book' && documentRef.current ? setBookDictionary : setDictionary;
    targetSetter((prev) => {
      const next = prev.filter((item) => item.surface !== surface);
      next.push({
        id: `dict-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        surface,
        reading,
        ...(trimmedRomaji ? { romaji: trimmedRomaji } : {}),
      });
      return next;
    });
    if (scope === 'book') {
      setHasUnsavedChanges(true);
    }
  };

  const handleRemoveDictionary = (id: string, scope: 'book' | 'global' = 'book') => {
    const targetSetter = scope === 'book' ? setBookDictionary : setDictionary;
    targetSetter((prev) => prev.filter((item) => item.id !== id));
    if (scope === 'book') {
      setHasUnsavedChanges(true);
    }
  };

  const handleImportDictionary = (
    items: ImportedDictionaryItem[],
    scope: 'book' | 'global' = 'book',
  ) => {
    if (items.length === 0) return;
    const useBook = scope === 'book' && Boolean(documentRef.current);
    const targetSetter = useBook ? setBookDictionary : setDictionary;
    // 件数は今の辞書をもとに先に数える（React の更新処理の中で数えると、回数が不確かになるため）
    const existingSurfaces = new Set((useBook ? bookDictionary : dictionary).map((e) => e.surface));
    let added = 0;
    let updated = 0;
    for (const item of items) {
      if (existingSurfaces.has(item.surface)) {
        updated++;
      } else {
        existingSurfaces.add(item.surface);
        added++;
      }
    }
    targetSetter((prev) => {
      const next = [...prev];
      const bySurface = new Map<string, number>();
      next.forEach((e, idx) => bySurface.set(e.surface, idx));

      for (const item of items) {
        const existingIdx = bySurface.get(item.surface);
        if (existingIdx !== undefined) {
          const existing = next[existingIdx];
          next[existingIdx] = {
            ...existing,
            // 取り込み行に無い項目で既存の値を消さない（読み空＝ローマ字のみの
            // 行で、登録済みの読みが空文字に上書きされてしまうのを防ぐ）
            reading: item.reading ? item.reading : existing.reading,
            ...(item.romaji ? { romaji: item.romaji } : {}),
          };
        } else {
          bySurface.set(item.surface, next.length);
          next.push({
            id: `dict-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            surface: item.surface,
            reading: item.reading,
            ...(item.romaji ? { romaji: item.romaji } : {}),
          });
        }
      }
      return next;
    });
    if (useBook) {
      setHasUnsavedChanges(true);
    }
    const scopeLabel = useBook
      ? locale === 'ja'
        ? 'この作品専用辞書'
        : 'book dictionary'
      : locale === 'ja'
        ? '全作品共通辞書'
        : 'global dictionary';
    setInfoMessage(
      locale === 'ja'
        ? `${scopeLabel}へ取り込みました（新規 ${added}件 / 更新 ${updated}件）`
        : `Imported into ${scopeLabel} (${added} added, ${updated} updated)`,
    );
  };

  const bookJobRunning =
    job !== null || isBookJobRunning(aiRunning, Boolean(prepareAudio?.running));
  const bookJobProgress = (() => {
    if (job) {
      const formatNumber = (value: number) => new Intl.NumberFormat(locale).format(value);
      const parts: string[] = [];
      const details: string[] = [];
      for (const lang of job.langs) {
        const line = `${lang.toUpperCase()} ${formatNumber(
          job.progress.translated[lang] ?? 0,
        )}/${formatNumber(job.progress.total)}`;
        parts.push(line);
        details.push(line);
      }
      if (job.audio) {
        const audioLine = `${t('job.audioShort')} ${formatNumber(
          job.progress.audio,
        )}/${formatNumber(job.progress.total)}`;
        parts.push(audioLine);
        details.push(audioLine);
      }
      let message: string;
      if (job.langs.length > 2) {
        const translatedDone = job.langs.reduce(
          (sum, lang) => sum + (job.progress.translated[lang] ?? 0),
          0,
        );
        message = t('job.preparingLanguages', {
          count: job.langs.length,
          done: formatNumber(translatedDone),
          total: formatNumber(job.progress.total * job.langs.length),
        });
        if (job.audio) {
          message += ` · ${t('job.audioShort')} ${formatNumber(
            job.progress.audio,
          )}/${formatNumber(job.progress.total)}`;
        }
      } else {
        message =
          parts.length > 0
            ? `${t('job.preparingShort')} ${parts.join(' · ')}`
            : t('job.preparingShort');
      }
      const components = job.langs.length + (job.audio ? 1 : 0);
      const done =
        job.langs.reduce((sum, lang) => sum + (job.progress.translated[lang] ?? 0), 0) +
        (job.audio ? job.progress.audio : 0);
      const percent =
        components > 0 && job.progress.total > 0
          ? Math.min(100, Math.round((done / (job.progress.total * components)) * 100))
          : null;
      return { message, percent, details: details.join(' · ') };
    }
    if (aiRunning) {
      return {
        message: aiProgress?.message ?? t('job.preparing'),
        percent:
          aiProgress && aiProgress.total > 0
            ? Math.round((aiProgress.current / aiProgress.total) * 100)
            : null,
      };
    }
    if (prepareAudio?.running) {
      return {
        message: `${t('job.preparing')} (${prepareAudio.done}/${prepareAudio.total})`,
        percent:
          prepareAudio.total > 0
            ? Math.round((prepareAudio.done / prepareAudio.total) * 100)
            : null,
      };
    }
    return null;
  })();
  const translatingLangs = aiRunning && job && job.langs.length > 0 ? job.langs : [];
  const billingCounts = document
    ? countLinesAndCharacters(
        document.lines.map((line) => line.displayText.trim()).filter(Boolean),
      )
    : { lines: 0, characters: 0 };
  const billingNotice = (provider: AiProviderId | TtsEngineId): string =>
    t('billing.notice', {
      lines: String(billingCounts.lines),
      characters: String(billingCounts.characters),
      provider: providerDisplayName(provider),
    });
  const prepareAudioNotice =
    document && isPaidTtsEngine(voiceSettings.engine)
      ? billingNotice(voiceSettings.engine)
      : undefined;
  const translationBillingNotice =
    document && isPaidTranslationProvider(aiSettings.translationProvider)
      ? billingNotice(aiSettings.translationProvider)
      : undefined;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {errorMessage && (
        <div className="flex items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-950/70 px-4 py-2 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{renderNotice(errorMessage)}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[11px] tabular-nums text-rose-300/80">
              {errorCountdown}s
            </span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="rounded p-0.5 text-rose-300 hover:bg-rose-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {updateInfo && (
        <div className="flex items-center justify-between gap-3 border-b border-indigo-500/40 bg-indigo-950/80 px-4 py-2 text-xs text-indigo-100">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 shrink-0 text-indigo-400" />
            <span>
              {(MENU_MESSAGES[locale] ?? MENU_MESSAGES.ja).updateAvailableMsg
                .replace('{latest}', updateInfo.latestVersion)
                .replace('{current}', updateInfo.currentVersion)}
            </span>
            <button
              type="button"
              onClick={() => void window.aozoraApi.openExternalUrl(updateInfo.releaseUrl)}
              className="ml-2 rounded-md bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white transition hover:bg-indigo-500"
            >
              {(MENU_MESSAGES[locale] ?? MENU_MESSAGES.ja).updateOpenDownload}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setUpdateInfo(null)}
            className="rounded p-0.5 text-indigo-300 hover:bg-indigo-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {shareProgress && (
        <div
          role="status"
          className="relative flex items-center gap-2 border-b border-indigo-500/30 bg-indigo-950/70 px-4 py-2 text-xs text-indigo-100"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-300" />
          <span>
            {shareProgress.done < shareProgress.total
              ? t('share.preparing', {
                  title: shareProgress.title,
                  done: shareProgress.done,
                  total: shareProgress.total,
                })
              : t('share.writing', { title: shareProgress.title })}
          </span>
          <span
            className="absolute bottom-0 left-0 h-0.5 bg-indigo-400"
            style={{ width: `${(100 * shareProgress.done) / Math.max(1, shareProgress.total)}%` }}
          />
        </div>
      )}
      {infoMessage && (
        <div className="flex items-center justify-between gap-3 border-b border-emerald-500/30 bg-emerald-950/70 px-4 py-2 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{renderNotice(infoMessage)}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono text-[11px] tabular-nums text-emerald-300/80">
              {infoCountdown}s
            </span>
            <button
              type="button"
              onClick={() => setInfoMessage(null)}
              className="rounded p-0.5 text-emerald-300 hover:bg-emerald-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {view === 'library' || !document ? (
          <LibraryHome
            locale={locale}
            libraryBooks={libraryBooks}
            libraryShelves={libraryShelves}
            onMoveToShelf={handleMoveToShelf}
            onRefreshLibrary={refreshLibrary}
            libraryFolder={libraryFolder}
            loadingDoc={loadingDoc}
            showSamples={displaySettings.showSamples ?? true}
            findBookRequest={findBookRequest}
            onFindBookRequestHandled={() => setFindBookRequest(null)}
            onOpenLibraryBook={(id, lineIndex) =>
              handleOpenLibraryBook(id, undefined, lineIndex)
            }
            onDeleteLibraryBook={(id) => void handleDeleteLibraryBook(id)}
            onLoadUrl={handleLoadUrl}
            onLoadWebInput={handleLoadWebInput}
            onLoadDemo={handleLoadDemo}
            onAddBook={() => void handleAddBook()}
            onOpenDroppedFile={(filePath) => void handleOpenDroppedFile(filePath)}
            onOpenAozoraBrowser={() => setBrowserModalOpen(true)}
            onOpenSettings={() => openSettings()}
            onOpenLibrarySettings={() => openSettings('library')}
            onOpenHelp={() => handleOpenHelp()}
          />
        ) : (
          <ScriptEditor
          document={document}
          dictionary={effectiveDictionary}
          displaySettings={displaySettings}
          onDisplaySettingsChange={handleDisplaySettingsChange}
          bookmarks={bookmarks}
          libraryPositions={libraryPositions}
          furtherPosition={furtherPosition}
          onDismissFurtherPosition={() => setFurtherPosition(null)}
          onGoToFurtherPosition={() => {
            if (!furtherPosition || document.lines.length === 0) return;
            const lineIndex = Math.max(
              0,
              Math.min(furtherPosition.lastLineIndex, document.lines.length - 1),
            );
            recordReadingPosition(lineIndex);
            setPendingLineRequest({
              bookId: document.id,
              lineIndex,
              nonce: ++pendingLineNonceRef.current,
            });
            setFurtherPosition(null);
          }}
          onSaveBookmark={handleSaveBookmark}
          onDeleteBookmark={(id) => void handleDeleteBookmark(id)}
          onGoToLine={jumpToLine}
          onScrolledToLine={rememberScrolledLine}
          onRefreshBookmarks={() => void refreshCurrentBookmarks()}
          lineRequest={pendingLineRequest}
          characters={characters}
          playingIndex={playingIndex}
          bookmarkIndex={bookmarkIndex}
          synthesizingIndex={synthesizingIndex}
          isContinuousPlaying={isContinuousPlaying}
          isPaused={isPaused}
          repeatSingleLine={repeatSingleLine}
          onToggleRepeatSingleLine={() => setRepeatSingleLine((prev) => !prev)}
          onPlaySingleLine={handlePlaySingleLine}
          onPlayLineRepeat={handlePlayLineRepeat}
          onStartContinuous={handleStartContinuous}
          onTogglePause={handleTogglePause}
          onStop={stopPlayback}
          playbackVolume={playbackVolume}
          onPlaybackVolumeChange={handlePlaybackVolumeChange}
          practiceMode={practiceMode}
          onPracticeModeChange={handlePracticeModeChange}
          practiceRemaining={practiceRemaining}
          practicePause={practicePause}
          sleepTimerMode={sleepTimerMode}
          sleepRemainingSec={sleepRemainingSec}
          onSleepTimerChange={handleSleepTimerChange}
          compactMode={compactMode}
          onToggleCompactMode={() => setCompactMode((prev) => !prev)}
          onUpdateLineReading={handleUpdateLineReading}
          onUpdateLineTranslation={handleUpdateLineTranslation}
          onUpdateLineCharacter={handleUpdateLineCharacter}
          onOpenExportModal={() => setExportModalOpen(true)}
          prepareAudio={prepareAudio}
          prepareAudioNotice={prepareAudioNotice}
          bookJobRunning={bookJobRunning}
          bookJobProgress={bookJobProgress}
          translatingLangs={translatingLangs}
          onStopBookJob={handleStopBookJob}
          onPrepareAudio={handlePrepareAudio}
          onCancelPrepareAudio={handleCancelPrepareAudio}
          onOpenBookWizard={() => setWizardOpen(true)}
          onOpenBookSettings={() => setBookSettingsOpen(true)}
          onOpenSplitBook={() =>
            setSplitDialog({
              mode: 'library',
              title: document.title,
              lineCount: document.lines.length,
            })
          }
          onExportPackage={() => void handleExportPackage()}
          onRemoveFromLibrary={handleRemoveCurrentFromLibrary}
          hasUnsavedChanges={hasUnsavedChanges}
          savingLibrary={savingLibrary}
          speedScale={playbackSpeed}
          onSpeedScaleChange={handlePlaybackSpeedChange}
          loadingDoc={loadingDoc}
          morphemeRevision={morphemeRevision}
          onOpenHelp={handleOpenHelp}
          onOpenSettings={(section) => openSettings(section ?? 'voices')}
          onReturnToLibrary={handleReturnToLibrary}
          vocabCount={vocab.length}
          onOpenVocab={() => setVocabModalOpen(true)}
          onOpenExternalUrl={(url) => void window.aozoraApi.openExternalUrl(url)}
          onSpeakWord={handleSpeakWord}
          onPendingNoteDraftChange={handlePendingNoteDraftChange}
          onFlushPendingNoteDraft={flushPendingNoteDraft}
        />
        )}
      </div>

      <AozoraBrowserModal
        open={browserModalOpen}
        onClose={() => setBrowserModalOpen(false)}
        onSelectUrl={handleLoadUrl}
        loadingDoc={loadingDoc}
      />

      <VocabModal
        open={vocabModalOpen}
        onClose={() => setVocabModalOpen(false)}
        entries={vocab}
        onUpdateEntry={(id, patch) =>
          setVocab((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)))
        }
        onRemoveEntry={(id) => setVocab((prev) => prev.filter((e) => e.id !== id))}
        onClearAll={() => setVocab([])}
        onPlaySentence={handlePlayVocabSentence}
        onExportAnki={handleExportVocabAnki}
      />

      <HelpModal
        open={helpModalOpen}
        onClose={() => {
          setHelpModalOpen(false);
          setHelpInitialTopic(null);
        }}
        onOpenExternalUrl={(url) => void window.aozoraApi.openExternalUrl(url)}
        onOpenSettings={() => openSettings('library')}
        onRunWelcomeGuide={handleRunWelcomeGuide}
        initialTopic={helpInitialTopic}
      />

      <SettingsModal
        open={settingsOpen}
        initialSection={settingsSection}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsSection(null);
        }}
        displaySettings={displaySettings}
        onThemeChange={(theme) => handleDisplaySettingsChange({ ...displaySettings, theme })}
        libraryBooks={libraryBooks}
        onCopyBooksToFolder={handleCopyBooksToFolder}
        onLibraryChanged={refreshLibrary}
        onBeforeFolderChange={handleBeforeFolderChange}
        onFolderApplied={(folder) => {
          setLibraryFolder(folder);
          bookRevisionRef.current = null;
        }}
        onRunWelcomeGuide={() => {
          setSettingsOpen(false);
          setSettingsSection(null);
          handleRunWelcomeGuide();
        }}
        onOpenHelp={(topicId) => {
          setSettingsOpen(false);
          setSettingsSection(null);
          handleOpenHelp(topicId);
        }}
        dictPrefill={dictPrefill}
        onDictPrefillConsumed={() => setDictPrefill(null)}
        engineUrls={engineUrls}
        onEngineUrlChange={handleEngineUrlChange}
        engineStatus={engineStatus}
        voices={voices}
        onRefreshEngine={() => void refreshEngine()}
        checkingEngine={checkingEngine}
        voiceSettings={voiceSettings}
        onVoiceSettingsChange={setVoiceSettings}
        onSelectEngine={handleSelectEngine}
        dictionary={dictionary}
        bookDictionary={bookDictionary}
        onAddDictionary={handleAddDictionary}
        onRemoveDictionary={handleRemoveDictionary}
        onImportDictionary={handleImportDictionary}
        onInstallAivisHubModel={handleInstallAivisHubModel}
        onInstallAivisLocalModel={handleInstallAivisLocalModel}
        installingAivisModel={installingAivisModel}
        onOpenExternalUrl={(url) => void window.aozoraApi.openExternalUrl(url)}
        aiSettings={aiSettings}
        onSaveAiSettings={handleSaveAiSettings}
        characters={characters}
        onAssignCharacterVoice={handleAssignCharacterVoice}
        onAutoAssignVoices={handleAutoAssignVoices}
        onRunAutoCast={handleRunAutoCast}
        translationLang={displaySettings.translationLang}
        onTranslationLangChange={(lang) =>
          handleDisplaySettingsChange({ ...displaySettings, translationLang: lang })
        }
        onRunTranslate={handleRunTranslate}
        translationBillingNotice={translationBillingNotice}
        suggestedReadings={suggestedReadings}
        onRunSuggestReadings={handleRunSuggestReadings}
        onDismissSuggestedReading={(surface) =>
          setSuggestedReadings((prev) => prev.filter((item) => item.surface !== surface))
        }
        onClearSuggestedReadings={() => setSuggestedReadings([])}
        aiRunning={aiRunning}
        aiProgress={aiProgress}
        bookJobRunning={bookJobRunning}
        onCancelAiTask={handleCancelAiTask}
        hasDocument={document !== null}
        currentDocumentTitle={document?.title}
        bookLanguage={bookLanguage(document)}
        onMorphemeEngineChanged={() => setMorphemeRevision((v) => v + 1)}
      />

      <WelcomeWizard
        open={welcomeOpen}
        onClose={closeWelcome}
        onOpenHelp={handleWelcomeOpenHelp}
        onFindBook={handleWelcomeFindBook}
        onLoadUrl={handleWelcomeLoadUrl}
        libraryBooks={libraryBooks}
        onCopyBooksToFolder={handleCopyBooksToFolder}
        onLibraryChanged={refreshLibrary}
        onBeforeFolderChange={handleBeforeFolderChange}
        onFolderApplied={(folder) => {
          setLibraryFolder(folder);
          bookRevisionRef.current = null;
        }}
        aiSettings={aiSettings}
        onSaveAiSettings={handleSaveAiSettings}
        onApplyVoice={handleWelcomeApplyVoice}
        onImportBookPackage={handleImportPackage}
        currentVoiceEngine={voiceSettings.engine}
        currentQwenModel={voiceSettings.qwenModel}
      />

      <UnsavedConfirmModal
        open={pendingAction !== null}
        documentTitle={document?.title ?? '現在の作品'}
        saving={savingLibrary}
        onSaveAndContinue={() => {
          void (async () => {
            const action = pendingAction;
            const ok = await saveCurrentToLibrary();
            if (ok) {
              setPendingAction(null);
              if (action) await action();
            }
          })();
        }}
        onDiscardAndContinue={() => {
          const action = pendingAction;
          setPendingAction(null);
          setHasUnsavedChanges(false);
          if (action) void action();
        }}
        onCancel={() => setPendingAction(null)}
      />

      {document && (
        <ExportModal
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          document={document}
          voiceSettings={voiceSettings}
          engineBaseUrl={engineUrls[voiceSettings.engine]}
          voices={voices}
          dictionary={effectiveDictionary}
          translationLang={displaySettings.translationLang}
          displaySettings={displaySettings}
          libraryBooks={libraryBooks}
          globalDictionary={dictionary}
        />
      )}

      <SharePackageModal
        open={shareDialog !== null}
        title={shareDialog?.project.document.title ?? ''}
        languages={shareDialog?.languages ?? []}
        audioEstimate={shareAudioEstimate}
        bookmarkCount={shareDialog?.bookmarkCount ?? 0}
        onClose={() => setShareDialog(null)}
        onConfirm={(opts) => void handleConfirmSharePackage(opts)}
      />

      <SplitBookModal
        open={splitDialog !== null}
        mode={splitDialog?.mode ?? 'library'}
        title={splitDialog?.title ?? ''}
        lineCount={splitDialog?.lineCount ?? 0}
        busy={splitBusy}
        onClose={() => {
          if (splitDialog?.mode === 'new') {
            handleSplitKeepWhole();
          } else {
            setSplitDialog(null);
          }
        }}
        onSplit={handleSplitConfirm}
      />

      <BookWizard
        open={wizardOpen}
        libraryFolder={libraryFolder}
        doc={document}
        aiSettings={aiSettings}
        voiceSettings={voiceSettings}
        engineUrls={engineUrls}
        bookJobRunning={bookJobRunning}
        onLanguageChange={handleWizardLanguageChange}
        onClose={() => setWizardOpen(false)}
        onStart={handleWizardStart}
      />

      <BookSettingsModal
        open={bookSettingsOpen}
        doc={document}
        aiSettings={aiSettings}
        voiceSettings={voiceSettings}
        engineUrls={engineUrls}
        voices={voices}
        dictionary={effectiveDictionary}
        prepareAudio={prepareAudio}
        bookJobRunning={bookJobRunning}
        onClose={() => setBookSettingsOpen(false)}
        onChange={applyBookChanges}
        onRunTranslate={handleSettingsRunTranslate}
        onPrepareAudioNow={handleSettingsPrepareAudio}
      />
    </div>
  );
}

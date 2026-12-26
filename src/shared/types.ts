import type { TtsEngineId } from './ttsEngines';
import type { Bookmark, ReadingPosition } from './bookmarks';

export type { TtsEngineId, Bookmark, ReadingPosition };

export type LineNumbersMode = 'hover' | 'always' | 'off';

export type ScriptLineType = 'chapter' | 'narration' | 'dialogue';

export interface RubyHint {
  surface: string;
  reading: string;
}

export interface BookImage {
  /** Image file name in the book image store: <sha256 first 24>.<jpg|png|gif|webp> */
  file: string;
  /** Index of the line this picture appears before (lines.length = after the last line). */
  beforeLine: number;
  alt?: string;
  width?: number;
  height?: number;
}

export interface ScriptLine {
  id: string;
  index: number;
  type: ScriptLineType;
  chapterIndex: number;
  /** 話者キャラクター名（Phase 3のAI配役で登場人物名が入る） */
  character: string;
  /** 画面表示・字幕（.srt）用の綺麗なテキスト */
  displayText: string;
  /** ルビ展開済みの音声合成用テキスト */
  readingText: string;
  /** 青空文庫の原文ルビ（形態素ルビ表示へ自動優先反映） */
  rubyHints?: RubyHint[];
  /** ユーザーが手動修正した読み上げテキスト */
  customReadingText?: string;
  /** 言語コードごとの翻訳文（例: { en: "...", zh: "..." }） */
  translations?: Record<string, string>;
  /** 行単位で声を変えたい場合のオーバーライド（統一voiceId） */
  voiceIdOverride?: string;
  /** この行が段落の最後かどうか */
  isParagraphEnd: boolean;
}

export type FontPresetId = 'sans' | 'serif' | 'ud' | 'mono';
export type FontSizeId = 'sm' | 'base' | 'lg' | 'xl';
export type ReadingDisplayMode = 'plain' | 'furigana' | 'romaji-ruby' | 'romaji-line';
export type WritingMode = 'horizontal' | 'vertical';
export type ThemeId = 'night' | 'paper' | 'sepia';
export type SpeechSource = 'original' | 'translation' | 'translation2';

export interface MorphemeToken {
  surface: string;
  hiragana: string;
  romaji: string;
  pos: string;
  hasKanji: boolean;
  isSymbol: boolean;
  /** 辞書形（活用語の見出し形）。surface と同一の場合は付かない */
  baseForm?: string;
  /** 辞書形の読み（ひらがな）。UniDic 系エンジンなど、取得できる場合のみ付く */
  baseReading?: string;
}

export interface DisplaySettings {
  fontPreset: FontPresetId;
  /** PCインストール済みフォントを本文に使う場合のファミリー名（空なら fontPreset を使用） */
  customBodyFont?: string;
  /** 翻訳文専用のフォントファミリー名（空なら本文と同じフォントを使用） */
  translationFont?: string;
  fontSize: FontSizeId;
  /** 本文フォントサイズ倍率（%：80〜250、10刻み、既定100） */
  fontScale?: number;
  /** カード内の読みルビ（<rt>）だけの相対サイズ倍率（例: 0.78 = 78%） */
  rubyScale?: number;
  readingMode: ReadingDisplayMode;
  writingMode: WritingMode;
  showDisplayText: boolean;
  showReadingText: boolean;
  showTranslation: boolean;
  translationLang: string;
  /** Second translation language shown under the first ('' or absent = none) */
  translationLang2?: string;
  /** Ordered translation languages shown in the reader. Absent = derive from translationLang/2. */
  shownTranslations?: string[];
  showSamples?: boolean;
  theme?: ThemeId;
  sidebarCollapsed?: boolean;
  /** ふりがな表示でルビをつける漢字の範囲（'all' / 'non-kyoiku' / 'non-joyo'。既定 'all'） */
  furiganaLevel?: string;
  /** 本文の語にマウスを乗せたときに読みを表示する */
  showHoverReading?: boolean;
  /** Show pictures embedded in the book (default on). */
  showPictures?: boolean;
  /** Line number visibility in the horizontal reader (default 'hover'). */
  lineNumbers?: LineNumbersMode;
  /** ホバー読みの吹き出しに学習者辞書の意味も表示する（未設定なら表示する） */
  showHoverGloss?: boolean;
  /** Language of the word meanings in books that are not Japanese ('' or absent = as the translation). */
  hoverGlossLang?: string;
  displayToolbarCollapsed?: boolean;
  /** フローティング操作ウィンドウの位置（px。未設定なら右下に表示） */
  floatingControlsX?: number;
  floatingControlsY?: number;
}

export interface ChapterInfo {
  index: number;
  title: string;
  startLineIndex: number;
}

export interface TranslationVersion {
  id: string;
  label: string;
  createdAt: string;
  engine: string;
  model?: string;
  texts: Record<number, string>;
}

export interface ActiveTranslationInfo {
  engine: string;
  model?: string;
  createdAt: string;
}

export interface AudioVersion {
  id: string;
  label: string;
  createdAt: string;
  engine: TtsEngineId;
  voiceId: string;
  speed: number;
}

export interface AozoraDocument {
  id: string;
  title: string;
  titleRomaji?: string;
  author: string;
  authorRomaji?: string;
  sourceUrl?: string;
  sourceType: 'aozora-url' | 'local-file' | 'sample';
  /** BCP-47 primary language of the book text ('ja', 'en', 'fr', 'de', 'es', ...). Absent = 'ja'. */
  language?: string;
  /** 青空文庫の底本・入力者・校正者などの奥付情報（取り扱い規準のクレジット保持用） */
  colophon?: string;
  /** Archived (inactive) translation versions, keyed by language. The active one stays in line.translations. */
  translationVersions?: Record<string, TranslationVersion[]>;
  /** Describes the currently active translation version for each language. */
  activeTranslationInfo?: Record<string, ActiveTranslationInfo>;
  /** Previous narrator settings the user chose to keep. */
  audioVersions?: AudioVersion[];
  lines: ScriptLine[];
  chapters: ChapterInfo[];
  /** Pictures embedded in the book, in reading order. Absent for books without pictures. */
  images?: BookImage[];
}

export interface DictionaryEntry {
  id: string;
  surface: string;
  reading: string;
  /** 任意のローマ字上書き（空欄なら reading からヘボン式へ自動変換） */
  romaji?: string;
}

/** 全TTSエンジン共通の話者・スタイル選択肢 */
export interface TtsVoiceOption {
  /** エンジン固有の識別子をエンコードした一意キー */
  id: string;
  speakerName: string;
  styleName: string;
  label: string;
}

export interface TtsEngineStatus {
  engine: TtsEngineId;
  connected: boolean;
  version?: string;
  baseUrl: string;
  error?: string;
}

export type QwenModelId =
  | 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit'
  | 'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit';

export interface TtsVoiceSettings {
  engine: TtsEngineId;
  voiceId: string;
  dialogueVoiceId?: string | null;
  /** 登場人物ごとの声割り当てマップ (characterName -> voiceId) */
  characterVoiceMap?: Record<string, string>;
  speedScale: number;
  pitchScale: number;
  intonationScale: number;
  volumeScale: number;
  /** Style-Bert-VITS2 用の感情スタイル強度 */
  styleWeight: number;
  pauseSentenceMs: number;
  pauseParagraphMs: number;
  pauseChapterMs: number;
  /** Qwen3-TTS (local) のモデルサイズ */
  qwenModel?: QwenModelId;
}

export interface MachineInfo {
  arch: string;
  chip: string;
  totalMemGB: number;
  freeDiskGB: number;
  macosVersion: string;
}

export type RecommendedVoice = 'online' | 'qwen-small' | 'qwen';
export type RecommendedTranslation = 'online' | 'plamo-2b' | 'plamo-8b' | 'plamo-31b';

export interface SetupRecommendation {
  voice: RecommendedVoice;
  translation: RecommendedTranslation;
  notes: string[];
}

export interface LocalToolsStatus {
  ollama: { installed: boolean; running: boolean; version?: string };
  plamoModels: string[];
  uv: boolean;
  mlxAudio: boolean;
  qwenModelCached: boolean;
  qwenModelsCached: QwenModelId[];
}

export type PlamoSize = '2b' | '8b' | '31b';

export interface LocalToolProgressEvent {
  step: string;
  percent?: number;
  message: string;
  logPath?: string;
}

export interface LocalToolInstallResult {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  logPath?: string;
}

export type AiProviderId =
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'ollama-cloud'
  | 'anthropic'
  | 'deepl'
  | 'local'
  | 'plamo';
export type LlmProviderId =
  | 'gemini'
  | 'openai'
  | 'openrouter'
  | 'ollama-cloud'
  | 'anthropic'
  | 'local';

export interface AiSettingsPublic {
  llmProvider: LlmProviderId;
  translationProvider: AiProviderId;
  geminiModel: string;
  openaiModel: string;
  openrouterModel: string;
  ollamaCloudModel: string;
  anthropicModel: string;
  localBaseUrl: string;
  localModel: string;
  plamoBaseUrl: string;
  plamoModel: string;
  hasGeminiKey: boolean;
  hasOpenAiKey: boolean;
  hasOpenRouterKey: boolean;
  hasOllamaCloudKey: boolean;
  hasAnthropicKey: boolean;
  hasDeepLKey: boolean;
  hasLocalApiKey: boolean;
}

export interface SaveAiSettingsRequest {
  llmProvider?: LlmProviderId;
  translationProvider?: AiProviderId;
  geminiModel?: string;
  openaiModel?: string;
  openrouterModel?: string;
  ollamaCloudModel?: string;
  anthropicModel?: string;
  localBaseUrl?: string;
  localModel?: string;
  plamoBaseUrl?: string;
  plamoModel?: string;
  /** 空文字なら削除、undefinedなら変更なし */
  geminiApiKey?: string;
  openaiApiKey?: string;
  openrouterApiKey?: string;
  ollamaCloudApiKey?: string;
  anthropicApiKey?: string;
  deeplApiKey?: string;
  localApiKey?: string;
}

export interface AiKeyTestResult {
  ok: boolean;
  reason?: string;
}

export interface AiModelListResult {
  ok: boolean;
  models: string[];
  reason?: string;
}

export interface LocalAiCheckResult {
  connected: boolean;
  baseUrl: string;
  models: string[];
  error?: string;
}

export interface PlamoModelsResult {
  connected: boolean;
  models: string[];
  error?: string;
}

export interface CastCharacter {
  name: string;
  gender: 'male' | 'female' | 'unknown';
  description?: string;
  lineCount: number;
  /** 言語別の翻訳済み役名（例: { en: "Melos", fr: "Mélos" }） */
  localizedNames?: Record<string, string>;
  /** フォールバック用のローマ字名 */
  romajiName?: string;
}

export interface AutoCastResult {
  characters: CastCharacter[];
  assignments: Record<number, string>;
  cancelled?: boolean;
}

export interface TranslateDocumentRequest {
  document: AozoraDocument;
  targetLang: string;
  onlyMissing?: boolean;
  /** Line index to start from: lines from there to the end come first, then the lines before it. */
  startIndex?: number;
}

export interface TranslateDocumentResult {
  translations: Record<number, string>;
  targetLang: string;
  translatedCount: number;
  cancelled?: boolean;
  /** 途中でエラーが発生した場合でも、それまでの翻訳結果を保持しつつエラー詳細を返す */
  partialError?: string;
}

export interface TranslateDocumentMultiRequest {
  document: AozoraDocument;
  targetLangs: string[];
  onlyMissing?: boolean;
  /** Line index to start from: lines from there to the end come first, then the lines before it. */
  startIndex?: number;
}

export interface TranslateDocumentMultiResult {
  /** Translated texts keyed by language, then by line index */
  translations: Record<string, Record<number, string>>;
  targetLangs: string[];
  translatedCounts: Record<string, number>;
  translatedCount: number;
  cancelled?: boolean;
  partialError?: string;
}

export interface SuggestedReadingEntry {
  surface: string;
  reading: string;
  romaji?: string;
  reason?: string;
}

export interface SuggestReadingsResult {
  entries: SuggestedReadingEntry[];
  cancelled?: boolean;
}

export interface AiTaskProgressEvent {
  task: 'cast' | 'translate' | 'readings';
  /** Document ID this event belongs to, so the renderer ignores stale events after switching books. */
  bookId?: string;
  current: number;
  total: number;
  message: string;
  /** Newly translated lines emitted while the translation is still running (line index -> text). */
  partial?: Record<number, string>;
  /** Target language of `partial`. */
  lang?: string;
}

export interface SynthesizeRequest {
  engine: TtsEngineId;
  baseUrl?: string;
  /** BCP-47 primary subtag of the text being spoken (e.g. 'ja', 'fr') */
  language?: string;
  text: string;
  voiceId: string;
  speedScale: number;
  pitchScale: number;
  intonationScale: number;
  volumeScale: number;
  styleWeight?: number;
  qwenModel?: QwenModelId;
  /** "Prepare audio": make an existing recording again when it is far too long for its text. */
  recheck?: boolean;
}

export interface SynthesizeResponse {
  /** Base64エンコードされたWAV音声データ */
  audioBase64: string;
  mimeType: 'audio/wav';
}

/** 学習者向けの単語帳の1項目 */
export interface VocabEntry {
  id: string;
  /** 語（本文で選んだ表記） */
  surface: string;
  /** 読み（ひらがな） */
  reading: string;
  /** 意味・メモ（学習者が自分で書く） */
  meaning: string;
  /** その語が出てきた文 */
  sentence: string;
  /** その文の読み上げ用テキスト（辞書の読みを反映済み） */
  sentenceSpeech: string;
  /** その文の翻訳（あれば） */
  translation?: string;
  bookTitle: string;
  bookAuthor: string;
  addedAt: string;
  /** 学習者辞書から引いたピッチアクセント型（0=平板, 1=頭高, n=その拍の直後で下降）。不明なら null/未設定 */
  pitch?: number | null;
  /** 学習者辞書から引いた JLPT レベル（1=N1 … 5=N5）。不明なら null/未設定 */
  jlpt?: number | null;
}

export interface VocabAnkiExportRequest {
  entries: VocabEntry[];
  outputDir: string;
  /** 例文の読み上げ音声も書き出すときの合成設定（null なら音声なし） */
  audio: Omit<SynthesizeRequest, 'text'> | null;
}

export interface VocabAnkiExportResult {
  tsvFile: string;
  mediaDir: string | null;
  audioCount: number;
  audioFailed: number;
}

export interface AivisModelInstallResult {
  success: boolean;
  message: string;
  source: string;
}

export interface AozoraSampleItem {
  id: string;
  title: string;
  author: string;
  url: string;
  description: string;
}

export interface AozoraCatalogItem {
  workId: string;
  title: string;
  titleReading: string;
  /** 原題（外国人作家など）または作品名読みからのヘボン式ローマ字 */
  titleRomaji?: string;
  subtitle?: string;
  author: string;
  authorReading: string;
  /** 青空文庫公式CSVの姓ローマ字・名ローマ字（外国人作家の原語スペル含む） */
  authorRomaji?: string;
  orthography: string;
  copyrighted: boolean;
  cardUrl: string;
  xhtmlUrl?: string;
  textZipUrl?: string;
}

export interface AozoraCatalogStatus {
  loaded: boolean;
  totalWorks: number;
  updatedAt?: string;
}

export interface GutenbergBook {
  id: number;
  title: string;
  authors: string[];
  languages: string[];
  downloadCount: number;
  epubUrl: string | null;
}

export interface GutenbergSearchQuery {
  query: string;
  languages?: string[];
  page?: number;
  next?: string;
}

export interface GutenbergSearchResult {
  count: number;
  next: string | null;
  books: GutenbergBook[];
  source: 'gutendex' | 'catalog';
}

export interface AozoraSearchQuery {
  keyword: string;
  onlyPublicDomain?: boolean;
  onlyModernKana?: boolean;
  limit?: number;
}

export interface AozoraSearchResult {
  items: AozoraCatalogItem[];
  totalMatched: number;
  catalogTotal: number;
}

export interface AozoraAuthorSummary {
  author: string;
  authorReading: string;
  authorRomaji?: string;
  workCount: number;
}

export interface AozoraBrowseAuthorsQuery {
  initial: string;
  keyword?: string;
  onlyPublicDomain?: boolean;
  onlyModernKana?: boolean;
}

export interface AozoraWorksByAuthorQuery {
  author: string;
  onlyPublicDomain?: boolean;
  onlyModernKana?: boolean;
  /** 語彙レベルの見出し（JLPT の N 番号）で絞り込む。未指定なら絞り込まない */
  level?: number;
}

export interface AozoraBrowseWorksQuery {
  initial: string;
  keyword?: string;
  onlyPublicDomain?: boolean;
  onlyModernKana?: boolean;
  offset?: number;
  limit?: number;
  /** 語彙レベルの見出し（JLPT の N 番号）で絞り込む。未指定なら絞り込まない */
  level?: number;
}

export interface AozoraBrowseWorksResult {
  items: AozoraCatalogItem[];
  total: number;
}

export interface BulkDownloadProgress {
  /** 取得フェーズ: まずミラーから取得し（mirror）、失敗した作品だけ本家から補完する（fallback） */
  phase: 'mirror' | 'fallback';
  /** 実行状態 */
  status: 'downloading' | 'done' | 'cancelled' | 'error';
  /** 処理済み件数（downloaded + fallbackDownloaded + skipped + failed） */
  done: number;
  /** ミラーからダウンロードした件数 */
  downloaded: number;
  /** 本家フォールバックでダウンロードした件数 */
  fallbackDownloaded: number;
  skipped: number;
  failed: number;
  /** 全対象件数（フェーズを通して不変） */
  total: number;
  currentTitle?: string;
}

export interface BulkDownloadSummary {
  total: number;
  /** ミラーからダウンロードした件数 */
  downloaded: number;
  /** 本家フォールバックでダウンロードした件数 */
  fallbackDownloaded: number;
  skipped: number;
  failed: number;
  cancelled: boolean;
}

export interface BulkCacheInfo {
  /** キャッシュ済みの作品ID一覧 */
  cachedWorkIds: string[];
  totalBytes: number;
  downloading: boolean;
}

export interface BulkCacheClearResult {
  removedFiles: number;
  freedBytes: number;
}

/** 作品ごとの語彙レベル判定結果（userData/work-levels.json に workId をキーに保存される） */
export interface WorkLevelInfo {
  /** 見出しレベル（JLPT の N 番号: 5=N5 が最もやさしい … 1=N1） */
  headline: number;
  /** レベル別シェア（index = JLPT番号 - 1。分母は JLPT タグ付き語数） */
  shares: number[];
  /** 辞書ヒットに対する JLPT タグ付きの割合（0-1） */
  taggedShare: number;
  /** 走査したトークン総数（記号を除く） */
  tokenCount: number;
  /** 判定に使った行数（トークンがあった行の数） */
  sampledLines: number;
  /** 判定日時（ISO文字列） */
  computedAt: string;
  /** sample = 先頭サンプルからの推定 / full = 全文解析による確定値 */
  source: 'sample' | 'full';
}

// ============================================================
// Phase 2: オーディオブック＆字幕（.srt）書き出し型定義
// ============================================================

/** mp3 / m4b は章情報あり。flac / wav は章情報を埋め込めないため、代わりに .cue ファイルを出力する */
export type AudiobookFormat = 'mp3' | 'm4b' | 'flac' | 'wav';
export type SubtitleMode = 'original' | 'translation' | 'bilingual';

export interface AudioCacheStats {
  fileCount: number;
  totalBytes: number;
}

export interface AudioCacheClearResult {
  removedFiles: number;
  freedBytes: number;
}

export interface ExportAudiobookRequest {
  document: AozoraDocument;
  voiceSettings: TtsVoiceSettings;
  engineBaseUrl?: string;
  voiceLabels: Record<string, string>;
  dictionary: DictionaryEntry[];
  outputDir: string;
  format: AudiobookFormat;
  /** 書き出す章の index（省略時は全章）。導入部分は chapterIndex 0 */
  chapterIndices?: number[];
  splitByChapter: boolean;
  normalizeLoudness: boolean;
  /** 読み上げに使用するテキスト: 'original' (日本語) または 'translation' (多言語) */
  speechSource?: 'original' | 'translation';
  exportSrt: boolean;
  srtIncludeSpeaker: boolean;
  srtMaxCharsPerLine: number;
  srtMode: SubtitleMode;
  translationLang: string;
  exportCredits: boolean;
  /** .srt に <font face="..."> タグで本文・翻訳フォントを埋め込む */
  srtApplyFont?: boolean;
  bodyFontFamily?: string;
  translationFontFamily?: string;
}

export interface ExportProgressEvent {
  phase: 'synthesizing' | 'merging' | 'subtitles' | 'done' | 'cancelled' | 'error';
  current: number;
  total: number;
  cachedHits: number;
  message: string;
}

export interface ExportAudiobookResult {
  success: boolean;
  cancelled?: boolean;
  outputDir: string;
  audioFiles: string[];
  srtFile?: string;
  creditsFile?: string;
  totalDurationMs: number;
  cachedHits: number;
  error?: string;
}

export type BookExportFormat = 'html' | 'md' | 'txt';
export type BookExportContentMode = 'translation' | 'bilingual' | 'original';
export type BookExportRubyMode = 'none' | 'furigana' | 'romaji';

export interface ExportBookRequest {
  document: AozoraDocument;
  outputDir: string;
  format: BookExportFormat;
  contentMode: BookExportContentMode;
  translationLang: string;
  includeColophon: boolean;
  /** HTML出力時の日本語原文ルビ（なし / ふりがな / ローマ字） */
  rubyMode?: BookExportRubyMode;
  bodyFontFamily?: string;
  translationFontFamily?: string;
  /** HTMLルビ出力に反映するユーザー読み辞書 */
  dictionary?: DictionaryEntry[];
}

export interface ExportBookResult {
  success: boolean;
  outputDir: string;
  bookFile: string;
  translatedLines: number;
  totalLines: number;
}

// ============================================================
// マイライブラリ（保存済みプロジェクト）型定義
// ============================================================

export interface SavedBookProject {
  id: string;
  savedAt: string;
  document: AozoraDocument;
  characters: CastCharacter[];
  characterVoiceMap: Record<string, string>;
  dictionary: DictionaryEntry[];
  engine: TtsEngineId;
  voiceId: string;
  dialogueVoiceId?: string | null;
  /** Speed the recordings were made at (1 = normal). Listening speed is a separate setting. */
  speedScale?: number;
  /** しおり（前回再生していた行インデックス） */
  lastLineIndex?: number;
  /** Which version of the shared file this is; on saving, the version it was made from. */
  revision?: string;
  /** Earlier versions this one comes from, oldest first. Used to combine the work of two Macs. */
  history?: string[];
}

export interface SavedBookResult extends LibraryBookSummary {
  revision?: string;
  /** Present when the other Mac had changed the book: both versions combined. */
  merged?: SavedBookProject;
}

export interface BookRefresh {
  revision: string;
  merged: SavedBookProject;
  /** The combined version holds something that is not in the shared file yet. */
  needsSave: boolean;
}

export interface LibraryBookSummary {
  id: string;
  title: string;
  titleRomaji?: string;
  author: string;
  authorRomaji?: string;
  lineCount: number;
  chapterCount: number;
  characterCount: number;
  language: string;
  translatedLangs: string[];
  savedAt: string;
  lastLineIndex?: number;
  /** Subfolder of the library folder the book is sorted in: "Kids/Read". */
  shelf?: string;
}

export interface ManifestVoice {
  engine: TtsEngineId;
  voiceId: string;
  speedScale: number;
  pitchScale: number;
  intonationScale: number;
  volumeScale: number;
  styleWeight: number;
}

export interface BookAudioItem {
  lineIndex: number;
  request: SynthesizeRequest;
}

export interface BookPackageExportRequest {
  project: SavedBookProject;
  audio: BookAudioItem[];
  voice: ManifestVoice;
  /** Translation languages to include in the exported copy; omitted = all. */
  languages?: string[];
  includeAudio?: boolean;
  includeNotes?: boolean;
  includeBookmarks?: boolean;
}

export interface BookAudioEstimate {
  bytes: number;
  files: number;
}

export interface LibraryCopyBookAudio {
  audio: BookAudioItem[];
  voice?: ManifestVoice;
}

export interface LibraryCopyResult {
  copied: number;
  skipped: number;
}

export interface BookPackageExportResult {
  outPath: string;
  audioFiles: number;
  missingAudio: number;
  bytes: number;
}

export interface BookPackageImportResult {
  id: string;
  title: string;
  audioFiles: number;
  renamed: boolean;
}

export type AddBookResult =
  | { kind: 'document'; document: AozoraDocument }
  | { kind: 'package'; result: BookPackageImportResult }
  /** The book was already in the library and the reader chose to open that one. */
  | { kind: 'existing'; id: string; title: string };

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  publishedAt?: string;
}

/**
 * リピーティング練習モード
 * - off: 通常の連続再生
 * - gap1 / gap2 / gap3: 1行読むごとに、その行と同じ長さの「声に出す間」をあける。
 *   数字はその行を何回読むか
 */
export type PracticeMode = 'off' | 'gap1' | 'gap2' | 'gap3';

/** メインプロセスの globalShortcut から届くメディアキー操作 */
export type MediaKeyAction = 'play-pause' | 'next' | 'previous';

/** スリープタイマー設定: 'off'（無効） / 'chapter'（章の終わりで停止） / 数値（分後に停止） */
export type SleepTimerMode = 'off' | 'chapter' | number;

export type MorphemeEnginePreference =
  | 'sudachi'
  | 'vibrato'
  | 'lindera'
  | 'ginza'
  | 'kuromoji';

/**
 * 形態素解析エンジンのユーザー設定。
 * 'auto' は利用可能な中で最も精度の高いエンジンを自動選択（推奨）。
 * エンジン名を指定するとそのエンジンを手動でピン留めする（従来の保存値はこちら）。
 */
export type MorphemeEngineSetting = MorphemeEnginePreference | 'auto';

export interface MorphemeEngineStatusItem {
  id: MorphemeEnginePreference;
  available: boolean;
  running: boolean;
  hasBinary: boolean;
  hasDictionary: boolean;
  canDownload: boolean;
  dictionaryLabel?: string;
  detailNote?: string;
}

export interface MorphemeEnginesStatus {
  preferredEngine: MorphemeEngineSetting;
  activeEngine: MorphemeEnginePreference;
  engines: Record<MorphemeEnginePreference, MorphemeEngineStatusItem>;
}

export interface MorphemeDownloadProgress {
  engine: MorphemeEnginePreference;
  phase: 'downloading' | 'extracting' | 'installing' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface SudachiStatus {
  available: boolean;
  running: boolean;
  hasBinary: boolean;
  hasDictionary: boolean;
  dictionaryEdition?: 'full' | 'core' | 'custom';
  binaryPath?: string;
  dictionaryPath?: string;
  activeEngine: MorphemeEnginePreference;
  preferredEngine?: MorphemeEngineSetting;
}

export interface SudachiDownloadProgress {
  phase: 'downloading' | 'extracting' | 'done' | 'error';
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

export interface WordDictionaryInfo {
  src: string;
  gloss: string;
}

export interface WordLookupResult {
  query: string;
  lemma: string;
  viaForm?: string;
  gloss: string;
  rows: Array<[string, string]>;
  alsoLemmas?: string[];
  /** Other words with this same spelling: "trompe" is a noun and a form of "tromper". */
  also?: Array<{ lemma: string; gloss: string; rows: Array<[string, string]> }>;
}

export interface AozoraApi {
  loadFromUrl: (url: string) => Promise<AozoraDocument>;
  loadPastedText: (text: string) => Promise<AozoraDocument>;
  readBookImage: (bookId: string, file: string) => Promise<string | null>;
  loadLocalFile: () => Promise<AozoraDocument | null>;
  /** 前回開いていたローカルファイルをパス指定で開き直す（起動時の復元用） */
  loadLocalFileByPath: (filePath: string) => Promise<AozoraDocument>;
  loadBuiltInDemo: () => Promise<AozoraDocument>;
  getAozoraCatalogStatus: () => Promise<AozoraCatalogStatus>;
  syncAozoraCatalog: (forceRefresh?: boolean) => Promise<AozoraCatalogStatus>;
  searchAozoraCatalog: (query: AozoraSearchQuery) => Promise<AozoraSearchResult>;
  browseAozoraAuthors: (query: AozoraBrowseAuthorsQuery) => Promise<AozoraAuthorSummary[]>;
  getAozoraWorksByAuthor: (query: AozoraWorksByAuthorQuery) => Promise<AozoraCatalogItem[]>;
  browseAozoraWorks: (query: AozoraBrowseWorksQuery) => Promise<AozoraBrowseWorksResult>;
  startBulkDownload: () => Promise<BulkDownloadSummary>;
  cancelBulkDownload: () => Promise<void>;
  onBulkDownloadProgress: (listener: (progress: BulkDownloadProgress) => void) => () => void;
  getBulkCacheInfo: () => Promise<BulkCacheInfo>;
  clearBulkCache: () => Promise<BulkCacheClearResult>;
  /** 保存済みの語彙レベル判定結果を全件返す */
  getWorkLevels: () => Promise<Record<string, WorkLevelInfo>>;
  /** 語彙レベル判定結果をマージ保存する */
  saveWorkLevels: (entries: Record<string, WorkLevelInfo>) => Promise<void>;
  /** 作品IDからカタログ項目を引く（カタログの並び順を維持） */
  getCatalogItemsByIds: (ids: string[]) => Promise<AozoraCatalogItem[]>;
  /** 作品の sourceUrl とカタログURLの完全一致で workId を引く（一致しなければ null） */
  findCatalogWorkIdByUrl: (url: string) => Promise<string | null>;
  searchGutenberg: (opts: GutenbergSearchQuery) => Promise<GutenbergSearchResult>;
  checkTtsEngine: (engine: TtsEngineId, baseUrl?: string) => Promise<TtsEngineStatus>;
  getTtsVoices: (engine: TtsEngineId, baseUrl?: string) => Promise<TtsVoiceOption[]>;
  synthesizeSpeech: (req: SynthesizeRequest) => Promise<SynthesizeResponse>;
  hasCachedSpeech: (req: SynthesizeRequest) => Promise<boolean>;
  /** Deletes `<key>.wav` files in the audio cache; missing files are ignored. Returns the removed count. */
  deleteSpeechCacheKeys: (keys: string[]) => Promise<number>;
  installAivisHubModel: (input: string, baseUrl?: string) => Promise<AivisModelInstallResult>;
  installAivisLocalModel: (baseUrl?: string) => Promise<AivisModelInstallResult | null>;
  getAiSettings: () => Promise<AiSettingsPublic>;
  saveAiSettings: (req: SaveAiSettingsRequest) => Promise<AiSettingsPublic>;
  testAiKey: (provider: AiProviderId, key?: string) => Promise<AiKeyTestResult>;
  listAiModels: (provider: AiProviderId, key?: string) => Promise<AiModelListResult>;
  checkLocalAi: (baseUrl?: string, apiKeyOverride?: string) => Promise<LocalAiCheckResult>;
  listPlamoModels: (baseUrl?: string) => Promise<PlamoModelsResult>;
  runAutoCast: (doc: AozoraDocument, targetLang?: string) => Promise<AutoCastResult>;
  runSuggestReadings: (doc: AozoraDocument) => Promise<SuggestReadingsResult>;
  runTranslateDocument: (req: TranslateDocumentRequest) => Promise<TranslateDocumentResult>;
  runTranslateDocumentMulti: (
    req: TranslateDocumentMultiRequest,
  ) => Promise<TranslateDocumentMultiResult>;
  cancelAiTask: () => Promise<void>;
  onAiProgress: (listener: (event: AiTaskProgressEvent) => void) => () => void;
  selectOutputDirectory: () => Promise<string | null>;
  exportAudiobook: (req: ExportAudiobookRequest) => Promise<ExportAudiobookResult>;
  exportBook: (req: ExportBookRequest) => Promise<ExportBookResult>;
  cancelExportAudiobook: () => Promise<void>;
  onExportProgress: (listener: (event: ExportProgressEvent) => void) => () => void;
  getAudioCacheStats: () => Promise<AudioCacheStats>;
  clearAudioCache: () => Promise<AudioCacheClearResult>;
  openFolderInExplorer: (folderPath: string) => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  listLibraryBooks: () => Promise<LibraryBookSummary[]>;
  saveLibraryBook: (
    project: SavedBookProject,
    audio?: BookAudioItem[],
    voice?: ManifestVoice,
  ) => Promise<SavedBookResult>;
  /** Saves the volumes of a split book and returns their final ids. */
  saveLibraryParts: (
    project: SavedBookProject,
    parts: SavedBookProject[],
  ) => Promise<string[]>;
  /** Quick check: did another Mac change the open book since this revision? */
  isLibraryBookChanged: (id: string, revision: string) => Promise<boolean>;
  /** Changes made to the open book by another Mac, combined with this one; null = none. */
  refreshLibraryBook: (project: SavedBookProject) => Promise<BookRefresh | null>;
  loadLibraryBook: (id: string) => Promise<SavedBookProject>;
  /** Subfolders of the library folder (none when books are kept inside the app). */
  listLibraryShelves: () => Promise<string[]>;
  /** Moves a book into a shelf, made when it does not exist; '' = no shelf. Returns its name. */
  moveLibraryBookToShelf: (id: string, shelf: string) => Promise<string>;
  deleteLibraryBook: (id: string) => Promise<void>;
  /** 保存済みの本の再生位置だけを更新する（閉じても続きから読めるように） */
  updateLibraryBookPosition: (id: string, lastLineIndex: number) => Promise<void>;
  listLibraryPositions: (id: string) => Promise<ReadingPosition[]>;
  listBookmarks: (bookId?: string) => Promise<Bookmark[]>;
  saveBookmark: (bookmark: Bookmark) => Promise<Bookmark>;
  deleteBookmark: (id: string) => Promise<void>;
  /** 音声準備完了後などに、準備済み音声をライブラリの本フォルダへ MP3 書き出しする */
  syncLibraryAudio: (
    project: SavedBookProject,
    audio: BookAudioItem[],
    voice?: ManifestVoice,
  ) => Promise<void>;
  getLibraryFolder: () => Promise<string | null>;
  chooseLibraryFolder: () => Promise<string | null>;
  setLibraryFolder: (folderPath: string | null) => Promise<void>;
  revealLibraryFolder: () => Promise<void>;
  getMachineInfo: () => Promise<MachineInfo>;
  getLocalToolsStatus: () => Promise<LocalToolsStatus>;
  installOllamaApp: () => Promise<LocalToolInstallResult>;
  installPlamoModel: (size: PlamoSize) => Promise<LocalToolInstallResult>;
  installLocalVoice: (qwenModel?: QwenModelId) => Promise<LocalToolInstallResult>;
  cancelLocalToolInstall: () => Promise<void>;
  onLocalToolProgress: (listener: (progress: LocalToolProgressEvent) => void) => () => void;
  openLocalToolLog: (logPath: string) => Promise<void>;
  copyBooksToFolder: (
    target: string,
    audioByBook?: Record<string, LibraryCopyBookAudio>,
  ) => Promise<LibraryCopyResult>;
  exportBookPackage: (req: BookPackageExportRequest) => Promise<BookPackageExportResult | null>;
  onPackageProgress: (
    listener: (progress: { done: number; total: number }) => void,
  ) => () => void;
  importBookPackage: () => Promise<BookPackageImportResult | null>;
  addBook: () => Promise<AddBookResult | null>;
  addBookByPath: (filePath: string) => Promise<AddBookResult | null>;
  estimateBookPackageAudio: (audio: BookAudioItem[], bookId?: string) => Promise<BookAudioEstimate>;
  getPathForFile: (file: File) => string;
  onOpenBookFile: (listener: (filePath: string) => void) => () => void;
  notifyRendererReady: () => void;
  readBookNotes: (bookId: string) => Promise<Record<string, string>>;
  listBookNoteConflicts: (bookId: string) => Promise<string[]>;
  writeBookNote: (bookId: string, lang: string, text: string) => Promise<void>;
  analyzeMorphemesBatch: (texts: string[]) => Promise<Record<string, MorphemeToken[]>>;
  getCachedMorphemes: (
    texts: string[],
  ) => Promise<{ cached: Record<string, MorphemeToken[]>; missing: string[] }>;
  setUnsavedState: (hasUnsaved: boolean, title?: string) => void;
  onRequestSaveBeforeClose: (listener: () => Promise<void> | void) => () => void;
  notifySaveBeforeCloseDone: (success: boolean) => void;
  setUiLocale: (locale: import('./locales').UiLocale) => void;
  setShowSamplesMenu: (show: boolean) => void;
  onToggleShowSamples: (listener: (show: boolean) => void) => () => void;
  setThemeMenu: (theme: ThemeId) => void;
  onChangeTheme: (listener: (theme: ThemeId) => void) => () => void;
  onUpdateAvailable: (listener: (info: AppUpdateInfo) => void) => () => void;
  onMediaKey: (listener: (action: MediaKeyAction) => void) => () => void;
  /** 本文の右クリック「読み辞書に登録」で選んだ語を受け取る */
  onAddToDictionaryRequest: (listener: (text: string) => void) => () => void;
  onOpenSettings: (listener: () => void) => () => void;
  onOpenWelcomeGuide: (listener: () => void) => () => void;
  /** 語句を調べる検索先メニュー（右クリックと同じもの）をマウス位置に出す */
  showSearchMenu: (text: string) => void;
  /** 単語帳を Anki 用の TSV（と例文の音声）に書き出す */
  exportVocabAnki: (req: VocabAnkiExportRequest) => Promise<VocabAnkiExportResult>;
  /** 本文の右クリック「単語帳に追加」で選んだ語を受け取る */
  onAddToVocabRequest: (listener: (text: string) => void) => () => void;
  /** 読み上げ中だけメディアキーを使う（それ以外は他のアプリに譲る） */
  setMediaKeysActive: (active: boolean) => void;
  listSystemFonts: () => Promise<string[]>;
  getMorphemeEnginesStatus: () => Promise<MorphemeEnginesStatus>;
  setMorphemeEngine: (engine: MorphemeEngineSetting) => Promise<MorphemeEnginesStatus>;
  installMorphemeEngine: (engine: MorphemeEnginePreference) => Promise<MorphemeEnginesStatus>;
  cancelMorphemeInstall: () => Promise<void>;
  onMorphemeDownloadProgress: (cb: (progress: MorphemeDownloadProgress) => void) => () => void;
  lookupWord: (
    src: string,
    word: string,
    glossPref?: string[],
  ) => Promise<WordLookupResult | null>;
  loadWordGlosses: (src: string, gloss: string) => Promise<Record<string, string>>;
  listWordDictionaries: () => Promise<WordDictionaryInfo[]>;
}

declare global {
  interface Window {
    aozoraApi: AozoraApi;
  }
}

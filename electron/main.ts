import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  screen,
  session,
  shell,
  type MenuItemConstructorOptions,
  type WebContents,
} from 'electron';
import { parseAozoraPlainText } from '../src/shared/aozoraParser';
import { isUiLocale, MENU_MESSAGES, type UiLocale } from '../src/shared/locales';
import { isQwenModelId, QWEN_MODEL_DEFAULT } from '../src/shared/qwenModels';
import { BUILTIN_DEMO_TEXT } from '../src/shared/samples';
import type {
  AddBookResult,
  AiProviderId,
  AozoraBrowseAuthorsQuery,
  AozoraBrowseWorksQuery,
  AozoraDocument,
  AozoraSearchQuery,
  AozoraWorksByAuthorQuery,
  BookAudioItem,
  BookPackageExportRequest,
  ExportAudiobookRequest,
  ExportBookRequest,
  GutenbergSearchQuery,
  MediaKeyAction,
  MorphemeEnginePreference,
  MorphemeEngineSetting,
  PlamoSize,
  SaveAiSettingsRequest,
  VocabAnkiExportRequest,
  WorkLevelInfo,
  SavedBookProject,
  SynthesizeRequest,
  ThemeId,
  TranslateDocumentMultiRequest,
  TranslateDocumentRequest,
  TtsEngineId,
} from '../src/shared/types';
import {
  cancelActiveAiTask,
  checkLocalAiServer,
  resolveLocalCheckApiKey,
  runAutoCast,
  runSuggestReadings,
  runTranslateDocument,
  runTranslateDocumentMulti,
} from './services/aiService';
import {
  browseAozoraAuthors,
  browseAozoraWorks,
  findCatalogWorkIdByUrl,
  getAozoraWorksByAuthor,
  getCatalogItemsByIds,
  getCatalogStatus,
  loadCatalogItems,
  searchAozoraCatalog,
  syncAozoraCatalog,
} from './services/aozoraCatalogService';
import { loadAozoraFromUrl, loadLocalAozoraFile, setBulkCacheDir } from './services/aozoraLoader';
import { parsePastedText } from './services/webPageLoader';
import {
  bookImagesDirFor,
  copyBookImages,
  deleteStoredBookImages,
  folderBookImagesDir,
  isValidBookImageFile,
  readBookImageDataUrl,
  setBookImageUserDataDir,
} from './services/bookImageStore';
import { searchGutenberg, setGutenbergCatalogDir } from './services/gutenbergService';
import {
  cancelBulkDownload,
  clearBulkCache,
  getBulkCacheInfo,
  startBulkDownload,
} from './services/bulkDownloadService';
import { loadWorkLevels, saveWorkLevels } from './services/workLevelsStore';
import { cancelCurrentExport, exportAudiobook } from './services/audiobookExporter';
import { exportVocabForAnki } from './services/vocabExporter';
import {
  clearAudioCache,
  deleteSpeechCacheKeys,
  getAudioCacheStats,
} from './services/audioCacheService';
import { exportBookFile } from './services/bookExporter';
import {
  estimatePackageAudioSize,
  readPackageIdentity,
  exportBookPackage,
  importBookPackage,
} from './services/bookPackageService';
import { ADD_BOOK_EXTENSIONS, classifyBookFile } from './services/bookFileClassifier';
import { migrateLegacyUserData } from './services/legacyMigration';
import { listSystemFonts } from './services/fontService';
import {
  deleteLibraryBook,
  listLibraryBooks,
  loadLibraryBook,
  saveLibraryBook,
  updateLibraryBookPosition,
} from './services/libraryService';
import {
  normalizeBookmarkForMachine,
  type Bookmark,
  type ReadingPosition,
} from '../src/shared/bookmarks';
import {
  copyBookmarksBetweenRoots,
  deleteBookmark as deleteBookmarkInStore,
  listBookmarks,
  saveBookmark as saveBookmarkInStore,
  saveImportedBookmarks,
} from './services/bookmarkStore';
import { getMachineName } from './services/machineName';
import type { AskConflict } from './services/bookHistory';
import { loadAppSettings, setLibraryFolder as saveLibraryFolderSetting } from './services/appSettings';
import {
  copyBooksToFolder,
  deleteBookFromFolder,
  exportAudioForBookInFolder,
  findBookFolder,
  importAudioFromBookFolder,
  listBooksInFolder,
  listPositionsInFolder,
  loadBookFromFolder,
  isBookChangedInFolder,
  refreshBookFromFolder,
  saveBookToFolder,
  updatePositionInFolder,
  type CopyBooksAudioByBook,
} from './services/bookFolderStore';
import {
  copyMissingNotes,
  deleteInternalNotes,
  getFolderBookNotesDir,
  getInternalNotesDir,
  listNoteConflictFiles,
  readNotes,
  writeNote,
} from './services/bookNotesService';
import {
  cancelExtraMorphemeInstall,
  getExtraMorphemeEngineStatuses,
  initExtraMorphemeEngines,
  installExtraMorphemeEngine,
  shutdownExtraMorphemeEngines,
  warmupExtraMorphemeEngine,
} from './services/extraMorphemeEngines';
import {
  analyzeMorphemesBatch,
  getCachedMorphemes,
  clearMorphemeCache,
  flushMorphemeAnalysisStatsLog,
  flushMorphemeCacheSync,
  getMorphemeEngineSetting,
  initMorphemeCachePersistence,
  resolveMorphemeEngineOrder,
  setMorphemeEngineSetting,
} from './services/morphemeService';
import {
  cancelSudachiDownload,
  downloadSudachiFullDictionary,
  getSudachiStatus,
  initSudachiPaths,
  shutdownSudachi,
  warmupSudachi,
} from './services/sudachiService';
import {
  getPublicAiSettings,
  getResolvedAiSecrets,
  saveAiSettings,
} from './services/settingsStore';
import { clearAiModelCache, listAiModels, testAiKey } from './services/aiKeysService';
import {
  checkTtsEngine,
  getTtsVoices,
  installAivisHubModelByInput,
  installAivisLocalModelFile,
  setQwenWorkDir,
  synthesizeSpeech,
} from './services/ttsService';
import { stopQwenServer } from './services/qwenLocalService';
import { getMachineInfo } from './services/machineInfo';
import {
  cancelLocalToolInstall,
  getLocalToolsStatus,
  installLocalVoice,
  installOllama,
  installPlamoModel,
} from './services/localToolsInstaller';
import { listPlamoModels } from './services/plamoService';
import { hasUsableSpeech, synthesizeWithDiskCache } from './services/speechCache';
import { checkForAppUpdate } from './services/updateService';
import {
  applyRendererCspHeader,
  buildRendererCsp,
  buildWindowWebPreferences,
  isAllowedAppUrl,
  isSafeFolderToOpen,
} from './services/windowSecurity';
import { listDictionaries, loadGlosses, lookupWord, setDictionaryDirs } from './services/wordDictService';

const isDev = !app.isPackaged;
const MIN_ZOOM_PERCENT = 50;
const MAX_ZOOM_PERCENT = 200;
const ZOOM_STEP_PERCENT = 10;
const ZOOM_PRESETS = Array.from(
  { length: (MAX_ZOOM_PERCENT - MIN_ZOOM_PERCENT) / ZOOM_STEP_PERCENT + 1 },
  (_, i) => MIN_ZOOM_PERCENT + i * ZOOM_STEP_PERCENT,
);

// 起動直後に落ちる等の切り分け用に、終了経路を userData/app-diagnostic.log へ記録する
function diagLog(message: string) {
  try {
    const logPath = path.join(app.getPath('userData'), 'app-diagnostic.log');
    try {
      if (fs.statSync(logPath).size > 1024 * 1024) fs.truncateSync(logPath, 0);
    } catch {
      // ファイルがなければそのまま追記で作る
    }
    fs.appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`, 'utf8');
  } catch {
    // ログ書き込み失敗でアプリを落とさない
  }
}

// 旧アプリ名（aozora-voice-multilingual）の userData を一度だけ引き継ぐ。
// 起動直後の設定読み込みやウィンドウ生成より前に実行する。
try {
  const legacyMigration = migrateLegacyUserData(
    app.getPath('userData'),
    path.join(app.getPath('appData'), 'aozora-voice-multilingual'),
  );
  if (legacyMigration.migrated) {
    diagLog(
      `migrated legacy user data: ${legacyMigration.copied.join(', ') || '(no entries)'}`,
    );
  }
} catch (err) {
  diagLog(
    `legacy user data migration failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
  );
}

process.on('uncaughtException', (error) => {
  diagLog(`uncaughtException: ${error?.stack ?? String(error)}`);
  app.exit(1);
});
process.on('unhandledRejection', (reason) => {
  diagLog(`unhandledRejection: ${reason instanceof Error ? reason.stack : String(reason)}`);
});
// dev 起動時の Ctrl+C（concurrently -k の kill 含む）や SIGTERM では
// before-quit を通らずに終わるため、解析キャッシュを書き出してから終了する。
// ハンドラを付けると既定の終了が止まるので、flush 後に明示的に exit する。
let signalShutdownStarted = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (signalShutdownStarted) return;
    signalShutdownStarted = true;
    diagLog(`${signal} received, flushing morpheme cache and exiting`);
    flushMorphemeAnalysisStatsLog();
    flushMorphemeCacheSync();
    app.exit(0);
  });
}
app.on('child-process-gone', (_event, details) => {
  diagLog(`child-process-gone: ${JSON.stringify(details)}`);
});

let mainWindow: BrowserWindow | null = null;
let hasUnsavedChanges = false;
let unsavedDocTitle = '';
let isForceClosing = false;
let saveBeforeClosePending = false;
let currentZoomPercent = 100;
let currentLocale: UiLocale = 'ja';
let showSamples = true;
let currentTheme: ThemeId = 'night';
let rendererReady = false;
const pendingOpenBookFiles: string[] = [];

function deliverOpenBookFile(filePath: string) {
  if (
    rendererReady &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !mainWindow.webContents.isLoading()
  ) {
    mainWindow.webContents.send('app:openBookFile', filePath);
  } else {
    pendingOpenBookFiles.push(filePath);
  }
}

function flushPendingOpenBookFiles() {
  if (!rendererReady || !mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) {
    return;
  }
  for (const filePath of pendingOpenBookFiles.splice(0)) {
    mainWindow.webContents.send('app:openBookFile', filePath);
  }
}

function isThemeId(value: unknown): value is ThemeId {
  return value === 'night' || value === 'paper' || value === 'sepia';
}

interface SavedWindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

interface UiPrefs {
  zoomPercent?: number;
  windowBounds?: SavedWindowBounds;
  morphemeEngine?: MorphemeEngineSetting;
}

function getUiPrefsPath(): string {
  return path.join(app.getPath('userData'), 'ui-prefs.json');
}

function loadUiPrefs(): UiPrefs {
  try {
    const raw = fs.readFileSync(getUiPrefsPath(), 'utf8');
    return (JSON.parse(raw) as UiPrefs) ?? {};
  } catch {
    return {};
  }
}

function saveUiPrefs(patch: Partial<UiPrefs>) {
  try {
    const current = loadUiPrefs();
    const next: UiPrefs = { ...current, ...patch };
    const target = getUiPrefsPath();
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  } catch {
    // 保存失敗は無視
  }
}

function loadSavedZoomPercent(): number {
  const parsed = loadUiPrefs();
  if (typeof parsed.zoomPercent === 'number' && Number.isFinite(parsed.zoomPercent)) {
    const snapped = Math.round(parsed.zoomPercent / ZOOM_STEP_PERCENT) * ZOOM_STEP_PERCENT;
    return Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, snapped));
  }
  return 100;
}

function saveZoomPercent(zoomPercent: number) {
  saveUiPrefs({ zoomPercent });
}

function resolveInitialWindowBounds(): SavedWindowBounds {
  const saved = loadUiPrefs().windowBounds;
  // 壊れた prefs で巨大なウィンドウにならないよう、最大のディスプレイ作業領域を上限にする
  const maxWorkWidth = Math.max(1024, ...screen.getAllDisplays().map((d) => d.workArea.width));
  const maxWorkHeight = Math.max(680, ...screen.getAllDisplays().map((d) => d.workArea.height));
  const width =
    typeof saved?.width === 'number' && Number.isFinite(saved.width)
      ? Math.min(maxWorkWidth, Math.max(1024, Math.round(saved.width)))
      : 1380;
  const height =
    typeof saved?.height === 'number' && Number.isFinite(saved.height)
      ? Math.min(maxWorkHeight, Math.max(680, Math.round(saved.height)))
      : 880;
  const isMaximized = Boolean(saved?.isMaximized);

  if (
    typeof saved?.x === 'number' &&
    typeof saved?.y === 'number' &&
    Number.isFinite(saved.x) &&
    Number.isFinite(saved.y)
  ) {
    // 接続中のいずれかのディスプレイの作業領域内にウィンドウ上部が収まるか確認
    const visible = screen.getAllDisplays().some((d) => {
      const wa = d.workArea;
      const right = saved.x! + width;
      const top = saved.y!;
      return right > wa.x + 80 && saved.x! < wa.x + wa.width - 80 && top >= wa.y - 20 && top < wa.y + wa.height - 60;
    });
    if (visible) {
      return { x: Math.round(saved.x), y: Math.round(saved.y), width, height, isMaximized };
    }
  }

  return { width, height, isMaximized };
}

function applyZoomPercent(nextPercent: number) {
  const snapped = Math.round(nextPercent / ZOOM_STEP_PERCENT) * ZOOM_STEP_PERCENT;
  currentZoomPercent = Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, snapped));
  saveZoomPercent(currentZoomPercent);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(currentZoomPercent / 100);
  }
  setupApplicationMenu();
}

/**
 * 語句を辞書サイトで調べるメニュー項目（本文の右クリックと、辞書タブの検索ボタンで共用）。
 * searchText は改行・連続空白をまとめ、長さを制限してから渡す。
 */
/**
 * コトバンクの検索結果を直接開く。
 * kotobank.jp/search?q=... をそのまま開くと、語句が検索ボックスに入っただけの
 * 「検索ボタンを押してください」画面で止まる。同サイトの検索フォームは隠し
 * フィールド st（サーバー発行トークン）を、公開 JS（search_form.js）内の定数
 * キーで SHA-256 変換してから送信する仕組みなので、検索ページの HTML から
 * トークンを取り、同じ変換をかけた URL を開くと結果が直接表示される。
 * 実サイトで確認済み。トークンが取れない場合は変換なしの URL を開く。
 */
const KOTOBANK_FORM_TOKEN_KEY = 'f2355b741de44098aef69e4f3c6638d5';

async function openKotobankSearch(searchUrl: string): Promise<void> {
  try {
    const res = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const html = await res.text();
      const st =
        /name="st"[^>]*value="([^"]+)"/.exec(html)?.[1] ??
        /value="([^"]+)"[^>]*name="st"/.exec(html)?.[1] ??
        '';
      const sep = st.indexOf('.');
      if (sep > 0) {
        const digest = createHash('sha256')
          .update(`${KOTOBANK_FORM_TOKEN_KEY}.${st.slice(sep + 1)}`)
          .digest('hex')
          .slice(0, 32);
        await shell.openExternal(`${searchUrl}&st=${st.slice(0, sep + 1)}${digest}`);
        return;
      }
    }
  } catch {
    // トークン取得に失敗した場合は変換なしの URL を開く
  }
  await shell.openExternal(searchUrl).catch(() => undefined);
}

/**
 * 漢字辞典オンライン（kanji.jitenon.jp）の検索結果 URL を組み立てる。
 * 同サイトの検索フォームは入力を include/page_send.php へ POST し、応答された
 * /cat/search?getdata=... へ遷移する。getdata は各文字のコードポイントを
 * 16 進で表して '_' でつないだもの（空白・ASCII 文字は混在時は省かれ、
 * ASCII のみの入力では全体が -...- で囲まれる）。実サイトの応答で確認済み。
 */
function buildJitenonSearchUrl(searchText: string): string {
  const tokens: string[] = [];
  for (const ch of searchText) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) continue;
    tokens.push(cp.toString(16));
  }
  const getdata = tokens.length > 0 ? tokens.join('_') : `-${searchText.trim()}-`;
  // ASCII のみの入力では元の文字列がそのまま入るため、& や + がクエリを壊さないようエンコードする
  // （16進トークンと '_'・'-' はエンコードで変化しないので日本語の入力では従来と同一になる）
  return `https://kanji.jitenon.jp/cat/search?getdata=${encodeURIComponent(getdata)}&search=contain&how=${encodeURIComponent('すべて')}`;
}

function buildDictionarySearchMenuItems(searchText: string): MenuItemConstructorOptions[] {
  const m = MENU_MESSAGES[currentLocale] ?? MENU_MESSAGES.ja;
  const q = encodeURIComponent(searchText);
  const isJa = currentLocale === 'ja';
  const openSearch = (url: string) => {
    void shell.openExternal(url).catch(() => undefined);
  };
  return [
    {
      label: m.searchOn.replace('{site}', isJa ? 'コトバンク' : 'Kotobank'),
      click: () => {
        void openKotobankSearch(`https://kotobank.jp/search?q=${q}`);
      },
    },
    {
      label: m.searchOn.replace('{site}', 'Weblio'),
      click: () => openSearch(`https://www.weblio.jp/content/${q}`),
    },
    {
      label: m.searchOn.replace('{site}', isJa ? '漢字ペディア' : 'Kanjipedia'),
      click: () => openSearch(`https://www.kanjipedia.jp/search?k=${q}&kt=1&sk=leftHand`),
    },
    {
      // 漢字辞典オンラインはサイト内検索の結果 URL を直接開く
      label: m.searchOn.replace('{site}', isJa ? '漢字辞典オンライン' : 'Kanji Jiten Online'),
      click: () => openSearch(buildJitenonSearchUrl(searchText)),
    },
    {
      label: m.searchOn.replace('{site}', 'Wikipedia'),
      click: () => openSearch(`https://ja.wikipedia.org/w/index.php?search=${q}`),
    },
    {
      label: m.searchOn.replace('{site}', isJa ? 'OJAD（アクセント）' : 'OJAD (accent)'),
      click: () => openSearch(`https://www.gavo.t.u-tokyo.ac.jp/ojad/search/index/word:${q}`),
    },
    {
      label: m.searchOn.replace('{site}', 'Jisho.org'),
      click: () => openSearch(`https://jisho.org/search/${q}`),
    },
    {
      label: m.searchReadingGoogle,
      click: () =>
        openSearch(
          `https://www.google.com/search?q=${encodeURIComponent(`${searchText} 読み`)}`,
        ),
    },
  ];
}

function normalizeSearchText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 100);
}

function createWindow() {
  // 新しいウィンドウは新しいセッション: 前のウィンドウの終了まわりの状態を引き継がない
  // （macOS ではウィンドウを作り直すため、isForceClosing が残ると未保存ガードが無効化されたままになる）
  rendererReady = false;
  isForceClosing = false;
  saveBeforeClosePending = false;
  hasUnsavedChanges = false;
  unsavedDocTitle = '';
  // 前のウィンドウで読み上げ中のまま閉じた場合に、メディアキーを持ったままにしない
  unregisterMediaKeys();
  const iconPath = path.join(__dirname, '../build/icon.png');
  const initialBounds = resolveInitialWindowBounds();
  mainWindow = new BrowserWindow({
    width: initialBounds.width,
    height: initialBounds.height,
    ...(typeof initialBounds.x === 'number' && typeof initialBounds.y === 'number'
      ? { x: initialBounds.x, y: initialBounds.y }
      : {}),
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#020617',
    title: 'Entrelignes — read and listen between the lines',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: buildWindowWebPreferences(path.join(__dirname, 'preload.js')),
  });

  if (initialBounds.isMaximized) {
    mainWindow.maximize();
  }

  let boundsSaveTimer: NodeJS.Timeout | null = null;
  const persistWindowBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
    const isMaximized = mainWindow.isMaximized();
    const b = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    saveUiPrefs({
      windowBounds: {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        isMaximized,
      },
    });
  };
  const schedulePersistBounds = () => {
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      boundsSaveTimer = null;
      persistWindowBounds();
    }, 300);
  };

  mainWindow.on('resize', schedulePersistBounds);
  mainWindow.on('move', schedulePersistBounds);
  mainWindow.on('maximize', persistWindowBounds);
  mainWindow.on('unmaximize', persistWindowBounds);
  mainWindow.on('close', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    persistWindowBounds();
    // 形態素解析の内容も閉じる前に書き出す（次回起動で再解析しないため）
    flushMorphemeAnalysisStatsLog();
    flushMorphemeCacheSync();
  });

  // ファイルをウィンドウに落としたときなどに、アプリの画面がそのファイルに置き換わって
  // 作業中の内容が消えないよう、アプリ以外のページへの移動を止める
  const indexHtmlPath = path.join(__dirname, '../dist/index.html');
  const isAppUrl = (url: string) =>
    isAllowedAppUrl(url, {
      isDev,
      devOrigin: 'http://localhost:5173',
      indexHtmlPath,
    });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-start-loading', () => {
    rendererReady = false;
  });

  if (isDev) {
    void mainWindow.loadURL('http://localhost:5173');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // リロード時も現在の拡大倍率を維持＆起動時バックグラウンドで最新リリースを確認
  let checkedUpdateOnStartup = false;
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow?.webContents.setZoomFactor(currentZoomPercent / 100);
    if (!checkedUpdateOnStartup) {
      checkedUpdateOnStartup = true;
      setTimeout(() => {
        void checkForAppUpdate(app.getVersion())
          .then((info) => {
            if (info.hasUpdate && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('app:updateAvailable', info);
            }
          })
          .catch(() => {
            // オフラインや一時エラーは静かに無視
          });
      }, 3000);
    }
  });

  // キーボードショートカットによる 10% 刻み拡大・縮小（50%〜200%、日本語キーボードの + / ; にも対応）
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) {
      return;
    }
    if (
      input.key === '+' ||
      input.key === '=' ||
      input.code === 'NumpadAdd' ||
      (input.code === 'Semicolon' && input.shift)
    ) {
      event.preventDefault();
      applyZoomPercent(currentZoomPercent + ZOOM_STEP_PERCENT);
    } else if (input.key === '-' || input.code === 'NumpadSubtract') {
      event.preventDefault();
      applyZoomPercent(currentZoomPercent - ZOOM_STEP_PERCENT);
    } else if (input.key === '0' || input.code === 'Numpad0') {
      event.preventDefault();
      applyZoomPercent(100);
    }
  });

  // 入力欄・テキスト選択時の右クリックコンテキストメニュー
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const m = MENU_MESSAGES[currentLocale] ?? MENU_MESSAGES.ja;
    const template: MenuItemConstructorOptions[] = [];

    if (params.isEditable) {
      template.push(
        { label: m.undo, role: 'undo', enabled: params.editFlags.canUndo },
        { label: m.redo, role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { label: m.cut, role: 'cut', enabled: params.editFlags.canCut },
        { label: m.copy, role: 'copy', enabled: params.editFlags.canCopy },
        { label: m.paste, role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: m.selectAll, role: 'selectAll', enabled: params.editFlags.canSelectAll },
      );
    } else if (params.selectionText.trim().length > 0) {
      template.push({ label: m.copy, role: 'copy', enabled: params.editFlags.canCopy });
    }

    // 本文の語を選んだときは、辞書サイトで意味・読みを調べられるようにする
    // （改行や連続する空白は1つにまとめ、長すぎる選択は先頭だけを使う）
    const searchText = normalizeSearchText(params.selectionText);
    if (!params.isEditable && searchText.length > 0) {
      template.push(
        { type: 'separator' },
        {
          // 選んだ語を左パネルの読み辞書の入力欄に入れる（読みを入れて登録するだけにする）
          label: m.addToDictionary,
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('app:addToDictionary', searchText.slice(0, 50));
            }
          },
        },
        {
          // 学習者向けの単語帳へ、語とその語が出てきた文を保存する
          label: m.addToVocab,
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('app:addToVocab', searchText.slice(0, 50));
            }
          },
        },
        { type: 'separator' },
        ...buildDictionarySearchMenuItems(searchText),
      );
    }

    if (template.length > 0 && mainWindow) {
      const menu = Menu.buildFromTemplate(template);
      menu.popup({ window: mainWindow });
    }
  });

  mainWindow.on('close', (e) => {
    if (isForceClosing || !hasUnsavedChanges || !mainWindow) {
      return;
    }
    e.preventDefault();
    if (saveBeforeClosePending) {
      // レンダラの保存応答待ちの間は、確認ダイアログを重ねて出さない
      return;
    }
    const win = mainWindow;
    const m = MENU_MESSAGES[currentLocale] ?? MENU_MESSAGES.ja;
    const titleLabel = unsavedDocTitle ? `「${unsavedDocTitle}」` : m.unsavedCurrentWork;

    void dialog
      .showMessageBox(win, {
        type: 'warning',
        title: m.unsavedTitle,
        message: m.unsavedMessage.replace('{title}', titleLabel),
        buttons: [m.unsavedSaveQuit, m.unsavedDiscardQuit, m.unsavedCancel],
        defaultId: 0,
        cancelId: 2,
      })
      .then((res) => {
        if (res.response === 0) {
          saveBeforeClosePending = true;
          win.webContents.send('app:requestSaveBeforeClose');
          // レンダラから完了通知が来ないまま固まらないよう、一定時間で
          // 「保存して終了」を取り消して確認ダイアログに戻れるようにする
          setTimeout(() => {
            if (saveBeforeClosePending && !win.isDestroyed() && !isForceClosing) {
              saveBeforeClosePending = false;
              win.close();
            }
          }, 15000);
        } else if (res.response === 1) {
          isForceClosing = true;
          win.close();
        }
      });
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    diagLog(`render-process-gone: ${JSON.stringify(details)}`);
  });
  mainWindow.on('close', () => {
    diagLog('mainWindow close event');
  });
  mainWindow.on('closed', () => {
    diagLog('mainWindow closed');
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  // 進捗通知は送信先が破棄済みだと例外になり得るので、生存を確認してから送る
  const sendProgress = (sender: WebContents, channel: string, payload: unknown) => {
    if (!sender.isDestroyed()) {
      sender.send(channel, payload);
    }
  };
  const getUserData = () => app.getPath('userData');
  const getCatalogCacheDir = () => path.join(getUserData(), 'catalog');
  const getBulkCacheDir = () => path.join(getUserData(), 'aozora-cache');
  // 作品を開くとき、一括ダウンロード済みファイルはキャッシュから読むようローダーへ伝える
  setBulkCacheDir(getBulkCacheDir());
  setBookImageUserDataDir(getUserData());

  const getTtsAuth = async () => {
    const secrets = await getResolvedAiSecrets(getUserData());
    return {
      openaiApiKey: secrets.openaiApiKey,
      geminiApiKey: secrets.geminiApiKey,
      openrouterApiKey: secrets.openrouterApiKey,
    };
  };

  const savedKeyForProvider = (
    secrets: Awaited<ReturnType<typeof getResolvedAiSecrets>>,
    provider: AiProviderId,
  ): string | undefined => {
    switch (provider) {
      case 'gemini':
        return secrets.geminiApiKey;
      case 'openai':
        return secrets.openaiApiKey;
      case 'openrouter':
        return secrets.openrouterApiKey;
      case 'ollama-cloud':
        return secrets.ollamaCloudApiKey;
      case 'anthropic':
        return secrets.anthropicApiKey;
      case 'deepl':
        return secrets.deeplApiKey;
      case 'local':
        return secrets.localApiKey;
      case 'plamo':
        return undefined;
      default: {
        const exhaustive: never = provider;
        return exhaustive;
      }
    }
  };

  ipcMain.handle('aozora:loadUrl', async (_event, url: string) => {
    try {
      return await loadAozoraFromUrl(url);
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code === 'GOOGLE_DOC_PRIVATE' || code === 'NO_READABLE_TEXT') {
        throw new Error(code);
      }
      throw err;
    }
  });

  ipcMain.handle('aozora:loadPastedText', async (_event, text: string) => {
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('テキストが入力されていません。');
    }
    return parsePastedText(text);
  });

  ipcMain.handle('bookImages:read', async (_event, bookId: string, file: string) => {
    if (typeof bookId !== 'string' || !bookId || !isValidBookImageFile(file)) return null;
    const dirs: string[] = [];
    const folder = await getLibraryFolder();
    if (folder) {
      const bookFolder = await findBookFolder(folder, bookId);
      if (bookFolder) dirs.push(folderBookImagesDir(bookFolder));
    }
    dirs.push(bookImagesDirFor(getUserData(), bookId));
    return readBookImageDataUrl(dirs, file);
  });

  ipcMain.handle('gutenberg:search', async (_event, opts: GutenbergSearchQuery) => {
    return searchGutenberg(opts);
  });

  ipcMain.handle('aozora:loadLocalFile', async () => {
    const result = await dialog.showOpenDialog({
      title: '青空文庫テキスト / HTML / ZIP / EPUB を選択',
      properties: ['openFile'],
      filters: [
        {
          name: 'テキスト・青空文庫ファイル・EPUB',
          extensions: ['txt', 'html', 'htm', 'xhtml', 'zip', 'epub'],
        },
        { name: 'すべてのファイル', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return loadLocalAozoraFile(result.filePaths[0]);
  });

  // 前回開いていたローカルファイルの復元用。対応拡張子の通常ファイルだけを開く
  ipcMain.handle('aozora:loadLocalFileByPath', async (_event, filePath: string) => {
    const ext = typeof filePath === 'string' ? path.extname(filePath).toLowerCase() : '';
    if (!['.txt', '.html', '.htm', '.xhtml', '.zip', '.epub'].includes(ext)) {
      throw new Error('対応していないファイル形式です。');
    }
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      throw new Error('ファイルが見つかりません。');
    }
    return loadLocalAozoraFile(filePath);
  });

  ipcMain.handle('aozora:loadDemo', async () => {
    return parseAozoraPlainText(BUILTIN_DEMO_TEXT, { sourceType: 'sample' });
  });

  ipcMain.handle('aozora:catalogStatus', async () => {
    return getCatalogStatus(getCatalogCacheDir());
  });

  ipcMain.handle('aozora:syncCatalog', async (_event, forceRefresh?: boolean) => {
    return syncAozoraCatalog(getCatalogCacheDir(), Boolean(forceRefresh));
  });

  ipcMain.handle('aozora:searchCatalog', async (_event, query: AozoraSearchQuery) => {
    return searchAozoraCatalog(getCatalogCacheDir(), query);
  });

  ipcMain.handle('aozora:browseAuthors', async (_event, query: AozoraBrowseAuthorsQuery) => {
    return browseAozoraAuthors(getCatalogCacheDir(), query);
  });

  ipcMain.handle('aozora:worksByAuthor', async (_event, query: AozoraWorksByAuthorQuery) => {
    const levels = query.level != null ? await loadWorkLevels(getUserData()) : undefined;
    return getAozoraWorksByAuthor(getCatalogCacheDir(), query, levels);
  });

  ipcMain.handle('aozora:browseWorks', async (_event, query: AozoraBrowseWorksQuery) => {
    const levels = query.level != null ? await loadWorkLevels(getUserData()) : undefined;
    return browseAozoraWorks(getCatalogCacheDir(), query, levels);
  });

  ipcMain.handle('aozora:startBulkDownload', async (event) => {
    const items = await loadCatalogItems(getCatalogCacheDir());
    return startBulkDownload(items, getBulkCacheDir(), {
      onProgress: (progress) => sendProgress(event.sender, 'aozora:bulkProgress', progress),
    });
  });

  ipcMain.handle('aozora:cancelBulkDownload', async () => {
    cancelBulkDownload();
  });

  ipcMain.handle('aozora:bulkCacheInfo', async () => {
    const items = await loadCatalogItems(getCatalogCacheDir());
    return getBulkCacheInfo(getBulkCacheDir(), items);
  });

  ipcMain.handle('aozora:clearBulkCache', async () => {
    return clearBulkCache(getBulkCacheDir());
  });

  ipcMain.handle('aozora:workLevels', async () => {
    return loadWorkLevels(getUserData());
  });

  ipcMain.handle(
    'aozora:saveWorkLevels',
    async (_event, entries: Record<string, WorkLevelInfo>) => {
      await saveWorkLevels(getUserData(), entries);
    },
  );

  ipcMain.handle('aozora:catalogItemsByIds', async (_event, ids: string[]) => {
    return getCatalogItemsByIds(getCatalogCacheDir(), ids);
  });

  ipcMain.handle('aozora:findWorkIdByUrl', async (_event, url: string) => {
    return findCatalogWorkIdByUrl(getCatalogCacheDir(), url);
  });

  ipcMain.handle('tts:check', async (_event, engine: TtsEngineId, baseUrl?: string) => {
    return checkTtsEngine(engine, baseUrl, await getTtsAuth());
  });

  ipcMain.handle('tts:voices', async (_event, engine: TtsEngineId, baseUrl?: string) => {
    return getTtsVoices(engine, baseUrl, await getTtsAuth());
  });

  ipcMain.handle('tts:synthesize', async (_event, req: SynthesizeRequest) => {
    const auth = await getTtsAuth();
    return synthesizeWithDiskCache(req, path.join(getUserData(), 'audio-cache'), (r) =>
      synthesizeSpeech(r, auth),
    );
  });

  ipcMain.handle('speechCache:has', async (_event, req: SynthesizeRequest) => {
    return hasUsableSpeech(req, path.join(getUserData(), 'audio-cache'));
  });

  ipcMain.handle('speechCache:deleteKeys', async (_event, keys: string[]) => {
    if (!Array.isArray(keys)) return 0;
    const valid = keys.filter((key): key is string => typeof key === 'string');
    return deleteSpeechCacheKeys(path.join(getUserData(), 'audio-cache'), valid);
  });

  ipcMain.handle('vocab:exportAnki', async (_event, req: VocabAnkiExportRequest) => {
    return exportVocabForAnki(req, await getTtsAuth());
  });

  ipcMain.handle('aivis:installHubModel', async (_event, input: string, baseUrl?: string) => {
    return installAivisHubModelByInput(input, baseUrl);
  });

  ipcMain.handle('aivis:installLocalModel', async (_event, baseUrl?: string) => {
    const result = await dialog.showOpenDialog({
      title: 'AivisSpeech モデルファイル (.aivmx / .aivm) を選択',
      properties: ['openFile'],
      filters: [
        { name: 'AIVM音声モデル', extensions: ['aivmx', 'aivm'] },
        { name: 'すべてのファイル', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return installAivisLocalModelFile(result.filePaths[0], baseUrl);
  });

  // Phase 3 & 4: AI設定・自動キャスティング・高精度翻訳
  ipcMain.handle('ai:getSettings', async () => {
    return getPublicAiSettings(getUserData());
  });

  ipcMain.handle('ai:saveSettings', async (_event, req: SaveAiSettingsRequest) => {
    const result = await saveAiSettings(getUserData(), req);
    clearAiModelCache();
    return result;
  });

  ipcMain.handle(
    'aiKeys:test',
    async (_event, provider: AiProviderId, key?: string) => {
      const secrets = await getResolvedAiSecrets(getUserData());
      const targetKey = key !== undefined ? key : savedKeyForProvider(secrets, provider);
      return testAiKey(provider, targetKey);
    },
  );

  ipcMain.handle('aiKeys:listModels', async (_event, provider: AiProviderId) => {
    const secrets = await getResolvedAiSecrets(getUserData());
    return listAiModels(provider, savedKeyForProvider(secrets, provider));
  });

  ipcMain.handle(
    'ai:checkLocal',
    async (_event, baseUrl?: string, apiKeyOverride?: string) => {
      const secrets = await getResolvedAiSecrets(getUserData());
      const targetUrl = baseUrl?.trim() || secrets.localBaseUrl;
      const key = resolveLocalCheckApiKey(
        targetUrl,
        secrets.localBaseUrl,
        secrets.localApiKey,
        apiKeyOverride,
      );
      return checkLocalAiServer(targetUrl, key);
    },
  );

  ipcMain.handle('ai:listPlamoModels', async (_event, baseUrl?: string) => {
    const secrets = await getResolvedAiSecrets(getUserData());
    const targetUrl = baseUrl?.trim() || secrets.plamoBaseUrl;
    return listPlamoModels(targetUrl);
  });

  ipcMain.handle('ai:autoCast', async (event, doc: AozoraDocument, targetLang?: string) => {
    const secrets = await getResolvedAiSecrets(getUserData());
    return runAutoCast(
      doc,
      secrets,
      (progress) => {
        sendProgress(event.sender, 'ai:progress', progress);
      },
      targetLang,
    );
  });

  ipcMain.handle('ai:translate', async (event, req: TranslateDocumentRequest) => {
    const secrets = await getResolvedAiSecrets(getUserData());
    return runTranslateDocument(req, secrets, (progress) => {
      sendProgress(event.sender, 'ai:progress', progress);
    });
  });

  ipcMain.handle('ai:translateMulti', async (event, req: TranslateDocumentMultiRequest) => {
    const secrets = await getResolvedAiSecrets(getUserData());
    return runTranslateDocumentMulti(req, secrets, (progress) => {
      sendProgress(event.sender, 'ai:progress', progress);
    });
  });

  ipcMain.handle('ai:suggestReadings', async (event, doc: AozoraDocument) => {
    const secrets = await getResolvedAiSecrets(getUserData());
    return runSuggestReadings(doc, secrets, (progress) => {
      sendProgress(event.sender, 'ai:progress', progress);
    });
  });

  ipcMain.handle('ai:cancel', async () => {
    cancelActiveAiTask();
  });

  // Phase 2: オーディオブック＆字幕書き出し
  ipcMain.handle('export:selectDir', async () => {
    const result = await dialog.showOpenDialog({
      title: 'オーディオブックの書き出し先フォルダを選択',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('export:start', async (event, req: ExportAudiobookRequest) => {
    const audioCacheDir = path.join(getUserData(), 'audio-cache');
    return exportAudiobook(
      req,
      audioCacheDir,
      (progress) => {
        sendProgress(event.sender, 'export:progress', progress);
      },
      await getTtsAuth(),
    );
  });

  ipcMain.handle('export:cancel', async () => {
    cancelCurrentExport();
  });

  ipcMain.handle('audioCache:stats', async () => {
    return getAudioCacheStats(path.join(getUserData(), 'audio-cache'));
  });

  ipcMain.handle('audioCache:clear', async () => {
    return clearAudioCache(path.join(getUserData(), 'audio-cache'));
  });

  ipcMain.handle('export:book', async (_event, req: ExportBookRequest) => {
    return exportBookFile(req);
  });

  ipcMain.handle('app:openFolder', async (_event, folderPath: string) => {
    // フォルダ以外（実行ファイルや macOS の .app バンドル等）を開いてしまわないよう確認する
    if (!(await isSafeFolderToOpen(folderPath))) return;
    await shell.openPath(folderPath);
  });

  ipcMain.handle('app:openExternal', async (_event, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('app:checkUpdates', async () => {
    return checkForAppUpdate(app.getVersion());
  });

  ipcMain.handle('app:listSystemFonts', async () => {
    return listSystemFonts();
  });

  // マイライブラリ（保存・一覧・読込・削除）
  const getLibraryDir = () => path.join(getUserData(), 'library');
  const getAudioCacheDir = () => path.join(getUserData(), 'audio-cache');
  const getLibraryFolder = async () => (await loadAppSettings(getUserData())).libraryFolder;

  const resolveBookNotesTarget = async (
    bookId: string,
  ): Promise<{ dir: string; trashRoot: string; bookLabel: string }> => {
    const folder = await getLibraryFolder();
    if (folder) {
      const bookFolder = await findBookFolder(folder, bookId);
      if (bookFolder) {
        return {
          dir: getFolderBookNotesDir(bookFolder),
          trashRoot: folder,
          bookLabel: path.basename(bookFolder),
        };
      }
    }
    const dir = getInternalNotesDir(getUserData(), bookId);
    return {
      dir,
      trashRoot: path.join(getUserData(), 'library-notes'),
      bookLabel: path.basename(dir),
    };
  };

  const resolveBookNotesDir = async (bookId: string): Promise<string> =>
    (await resolveBookNotesTarget(bookId)).dir;

  const lastReadNoteContent = new Map<string, string>();
  const readNoteDirs = new Set<string>();

  ipcMain.handle('bookNotes:read', async (_event, bookId: string) => {
    if (typeof bookId !== 'string' || !bookId) return {};
    try {
      const dir = await resolveBookNotesDir(bookId);
      const notes = await readNotes(dir);
      const prefix = `${dir}\0`;
      for (const key of Array.from(lastReadNoteContent.keys())) {
        if (key.startsWith(prefix)) lastReadNoteContent.delete(key);
      }
      for (const [lang, content] of Object.entries(notes)) {
        lastReadNoteContent.set(`${prefix}${lang}`, content);
      }
      readNoteDirs.add(dir);
      return notes;
    } catch {
      return {};
    }
  });

  ipcMain.handle('bookNotes:listConflicts', async (_event, bookId: string) => {
    if (typeof bookId !== 'string' || !bookId) return [];
    try {
      return await listNoteConflictFiles(await resolveBookNotesDir(bookId));
    } catch {
      return [];
    }
  });

  ipcMain.handle('bookNotes:write', async (_event, bookId: string, lang: string, text: string) => {
    if (typeof bookId !== 'string' || !bookId) return;
    if (typeof lang !== 'string' || typeof text !== 'string') return;
    const { dir, trashRoot, bookLabel } = await resolveBookNotesTarget(bookId);
    const cacheKey = `${dir}\0${lang}`;
    const expectedContent = readNoteDirs.has(dir)
      ? (lastReadNoteContent.get(cacheKey) ?? '')
      : undefined;
    await writeNote(dir, lang, text, { expectedContent, trashRoot, bookLabel });
    readNoteDirs.add(dir);
    if (text === '') {
      lastReadNoteContent.delete(cacheKey);
    } else {
      lastReadNoteContent.set(cacheKey, text);
    }
  });

  // Both Macs changed the same lines: the only case in which the reader has to choose.
  const askWhichVersion: AskConflict = async (conflicts, project) => {
    const count = conflicts.lines.length;
    const text = {
      ja: [
        '「{title}」は2台の Mac で同時に変更されました。',
        count > 0
          ? '{count} 行が両方で別々に変更されています。それ以外の変更はすべて統合しました。どちらを残しますか？'
          : '声や辞書などの設定が両方で変更されています。それ以外の変更はすべて統合しました。どちらを残しますか？',
        'もう一方はライブラリフォルダの .trash に保存されます。',
        'この Mac の版',
        'もう一方の Mac の版',
      ],
      fr: [
        '« {title} » a été modifié sur deux Mac en même temps.',
        count > 0
          ? '{count} ligne(s) ont été modifiées différemment des deux côtés. Tout le reste a été réuni. Quelle version de ces lignes garder ?'
          : 'Un réglage du livre (voix, dictionnaire…) a été modifié différemment des deux côtés. Tout le reste a été réuni. Lequel garder ?',
        'L’autre version est conservée dans le dossier .trash de la bibliothèque.',
        'Celle de ce Mac',
        'Celle de l’autre Mac',
      ],
    }[currentLocale as 'ja' | 'fr'] ?? [
      '“{title}” was changed on two Macs at the same time.',
      count > 0
        ? '{count} line(s) were changed differently on both. Everything else has been combined. Which version of these lines do you want to keep?'
        : 'A setting of the book (voice, dictionary…) was changed differently on both. Everything else has been combined. Which one do you want to keep?',
      'The other version is kept in the .trash folder of the library.',
      'This Mac’s',
      'The other Mac’s',
    ];
    const options = {
      type: 'question' as const,
      message: text[0].replace('{title}', project.document.title),
      detail: `${text[1].replace('{count}', String(count))}\n\n${text[2]}`,
      buttons: [text[3], text[4]],
      defaultId: 0,
      cancelId: 0,
      // Nobody there (book prepared overnight): go on with this Mac's; the other is kept aside.
      signal: AbortSignal.timeout(5 * 60_000),
    };
    const answer = mainWindow
      ? await dialog.showMessageBox(mainWindow, options)
      : await dialog.showMessageBox(options);
    diagLog(
      `book changed on two Macs: ${count} lines, ${conflicts.other.join('+') || 'no setting'}, kept ${answer.response === 1 ? 'the other' : 'this Mac'}`,
    );
    return answer.response === 1 ? 'theirs' : 'mine';
  };

  let lastAudioRefresh = 0;
  const importSharedAudio = (folder: string, id: string) => {
    void importAudioFromBookFolder(folder, id, {
      cacheDir: getAudioCacheDir(),
      onProgress: (progress) => {
        if (progress.done === progress.total || progress.done % 50 === 0) {
          diagLog(`library audio import ${progress.done}/${progress.total}`);
        }
      },
    }).catch((err) => {
      diagLog(`library audio import failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  const libraryRouter = {
    list: async () => {
      const folder = await getLibraryFolder();
      return folder
        ? listBooksInFolder(folder, getCatalogCacheDir())
        : listLibraryBooks(getLibraryDir(), getCatalogCacheDir());
    },
    save: async (
      project: SavedBookProject,
      audio?: unknown,
      voice?: unknown,
    ) => {
      const folder = await getLibraryFolder();
      const audioItems = Array.isArray(audio)
        ? (audio as import('../src/shared/types').BookAudioItem[])
        : undefined;
      const manifestVoice = voice as import('../src/shared/types').ManifestVoice | undefined;
      if (folder) {
        const summary = await saveBookToFolder(folder, project, {
          catalogCacheDir: getCatalogCacheDir(),
          voice: manifestVoice,
          appVersion: app.getVersion(),
          userDataDir: getUserData(),
          ask: askWhichVersion,
        });
        try {
          const bookFolder = await findBookFolder(folder, project.id);
          if (bookFolder) {
            await copyMissingNotes(
              getInternalNotesDir(getUserData(), project.id),
              getFolderBookNotesDir(bookFolder),
            );
          }
        } catch {
          // Notes stay where they are if they cannot be copied.
        }
        if (audioItems && audioItems.length > 0) {
          void exportAudioForBookInFolder(folder, project.id, {
            audio: audioItems,
            voice: manifestVoice,
            cacheDir: getAudioCacheDir(),
            appVersion: app.getVersion(),
          }).catch((err) => {
            diagLog(`library audio export failed: ${err instanceof Error ? err.message : String(err)}`);
          });
        }
        return summary;
      }
      return saveLibraryBook(getLibraryDir(), project, getCatalogCacheDir());
    },
    load: async (id: string) => {
      const folder = await getLibraryFolder();
      if (folder) {
        const project = await loadBookFromFolder(folder, id, {
          userDataDir: getUserData(),
          ask: askWhichVersion,
        });
        lastAudioRefresh = Date.now();
        importSharedAudio(folder, id);
        return project;
      }
      return loadLibraryBook(getLibraryDir(), id);
    },
    delete: async (id: string) => {
      const folder = await getLibraryFolder();
      if (folder) {
        await deleteBookFromFolder(folder, id);
      } else {
        await deleteLibraryBook(getLibraryDir(), id);
        await deleteStoredBookImages(getUserData(), id);
        try {
          await deleteInternalNotes(getUserData(), id);
        } catch (err) {
          diagLog(`internal notes trash failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    },
    updatePosition: async (id: string, lastLineIndex: number) => {
      const folder = await getLibraryFolder();
      if (folder) {
        await updatePositionInFolder(folder, id, lastLineIndex);
      } else {
        await updateLibraryBookPosition(getLibraryDir(), id, lastLineIndex);
      }
    },
    positions: async (id: string): Promise<ReadingPosition[]> => {
      const folder = await getLibraryFolder();
      if (folder) return listPositionsInFolder(folder, id);
      const project = await loadLibraryBook(getLibraryDir(), id);
      if (
        Number.isInteger(project.lastLineIndex) &&
        (project.lastLineIndex as number) >= 0
      ) {
        return [
          {
            machine: getMachineName(),
            lastLineIndex: project.lastLineIndex as number,
            updatedAt: project.savedAt,
            isThisMac: true,
          },
        ];
      }
      return [];
    },
  };

  const persistImportedBookmarks = async (bookmarks: Bookmark[]): Promise<void> => {
    if (!Array.isArray(bookmarks) || bookmarks.length === 0) return;
    await saveImportedBookmarks(
      {
        libraryFolder: await getLibraryFolder(),
        userDataDir: getUserData(),
      },
      bookmarks,
    );
  };

  ipcMain.handle('library:list', async () => {
    return libraryRouter.list();
  });

  ipcMain.handle(
    'library:save',
    async (_event, project: SavedBookProject, audio?: unknown, voice?: unknown) => {
      return libraryRouter.save(project, audio, voice);
    },
  );

  ipcMain.handle(
    'library:saveParts',
    async (_event, project: SavedBookProject, parts: SavedBookProject[]) => {
      if (!project || typeof project !== 'object' || !Array.isArray(parts) || parts.length === 0) {
        return [];
      }
      const existingIds = new Set((await libraryRouter.list()).map((book) => book.id));
      let suffix = 0;
      if (parts.some((part) => existingIds.has(part.id))) {
        suffix = 2;
        while (parts.some((part) => existingIds.has(`${part.id}-${suffix}`))) {
          suffix += 1;
        }
      }
      const finalParts = parts.map((part) => {
        if (!suffix) return part;
        const id = `${part.id}-${suffix}`;
        return { ...part, id, document: { ...part.document, id } };
      });

      const originalId = project.id || project.document?.id;
      const imageSources: string[] = [];
      imageSources.push(bookImagesDirFor(getUserData(), originalId));
      const folder = await getLibraryFolder();
      if (folder) {
        const bookFolder = await findBookFolder(folder, originalId);
        if (bookFolder) imageSources.push(folderBookImagesDir(bookFolder));
      }
      let notes: Record<string, string> = {};
      try {
        notes = await readNotes(await resolveBookNotesDir(originalId));
      } catch {
        notes = {};
      }

      const savedIds: string[] = [];
      for (let i = 0; i < finalParts.length; i += 1) {
        const part = finalParts[i];
        const files = (part.document?.images ?? []).map((image) => image.file);
        if (files.length > 0) {
          const targetDir = bookImagesDirFor(getUserData(), part.id);
          for (const sourceDir of imageSources) {
            await copyBookImages(sourceDir, targetDir, files);
          }
        }
        await libraryRouter.save(part);
        if (i === 0 && Object.keys(notes).length > 0) {
          const notesDir = await resolveBookNotesDir(part.id);
          for (const [lang, text] of Object.entries(notes)) {
            await writeNote(notesDir, lang, text);
          }
        }
        savedIds.push(part.id);
      }
      return savedIds;
    },
  );

  ipcMain.handle('library:isChanged', async (_event, id: unknown, revision: unknown) => {
    const folder = await getLibraryFolder();
    if (!folder || typeof id !== 'string' || typeof revision !== 'string') return false;
    // Recordings made by the other Mac while the book is open here.
    if (Date.now() - lastAudioRefresh > 3 * 60_000) {
      lastAudioRefresh = Date.now();
      importSharedAudio(folder, id);
    }
    return isBookChangedInFolder(folder, id, revision, getUserData());
  });

  ipcMain.handle('library:refresh', async (_event, project: SavedBookProject) => {
    const folder = await getLibraryFolder();
    if (!folder || !project?.id || !project.document) return null;
    return refreshBookFromFolder(folder, project, {
      userDataDir: getUserData(),
      ask: askWhichVersion,
    });
  });

  ipcMain.handle('library:load', async (_event, id: string) => {
    return libraryRouter.load(id);
  });

  ipcMain.handle('library:delete', async (_event, id: string) => {
    await libraryRouter.delete(id);
  });

  // 再生位置だけの更新（アプリを閉じても続きから読めるよう、再生に合わせて呼ばれる）
  ipcMain.handle(
    'library:updatePosition',
    async (_event, id: string, lastLineIndex: number) => {
      if (typeof id !== 'string' || !id) return;
      await libraryRouter.updatePosition(id, lastLineIndex);
    },
  );

  ipcMain.handle('library:positions', async (_event, id: string) => {
    if (typeof id !== 'string' || !id) return [];
    try {
      return await libraryRouter.positions(id);
    } catch {
      return [];
    }
  });

  ipcMain.handle('bookmarks:list', async (_event, bookId?: unknown) => {
    if (bookId !== undefined && typeof bookId !== 'string') return [];
    try {
      return await listBookmarks({
        libraryFolder: await getLibraryFolder(),
        userDataDir: getUserData(),
        ...(typeof bookId === 'string' && bookId ? { bookId } : {}),
      });
    } catch {
      return [];
    }
  });

  ipcMain.handle('bookmarks:save', async (_event, bookmark: unknown) => {
    const machine = getMachineName();
    const normalized = normalizeBookmarkForMachine(bookmark, machine);
    if (!normalized) throw new Error('Invalid bookmark.');
    return saveBookmarkInStore(
      {
        libraryFolder: await getLibraryFolder(),
        userDataDir: getUserData(),
        machine,
      },
      normalized,
    );
  });

  ipcMain.handle('bookmarks:delete', async (_event, id: unknown) => {
    if (typeof id !== 'string' || !id) return;
    const machine = getMachineName();
    try {
      await deleteBookmarkInStore(
        {
          libraryFolder: await getLibraryFolder(),
          userDataDir: getUserData(),
          machine,
        },
        id,
      );
    } catch (err) {
      diagLog(`bookmarks delete failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  // 音声準備の完了後、準備済み音声を選んだフォルダの本フォルダへ MP3 で書き出す
  ipcMain.handle('library:syncAudio', async (_event, project, audio, voice) => {
    const folder = await getLibraryFolder();
    if (!folder || !project || typeof project !== 'object' || !Array.isArray(audio)) return;
    const projectTyped = project as SavedBookProject;
    if (typeof projectTyped.id !== 'string' || !projectTyped.id) return;
    const manifestVoice = voice as import('../src/shared/types').ManifestVoice | undefined;
    void exportAudioForBookInFolder(folder, projectTyped.id, {
      audio: audio as import('../src/shared/types').BookAudioItem[],
      voice: manifestVoice,
      cacheDir: getAudioCacheDir(),
      appVersion: app.getVersion(),
    }).catch((err) => {
      diagLog(`library audio sync failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  });

  ipcMain.handle('library:copyBooksToFolder', async (_event, target: string, audioByBook) => {
    if (typeof target !== 'string' || !target.trim()) {
      return { copied: 0, skipped: 0 };
    }
    const currentFolder = await getLibraryFolder();
    return copyBooksToFolder(target, {
      sourceFolderRoot: currentFolder,
      sourceLibraryDir: getLibraryDir(),
      cacheDir: getAudioCacheDir(),
      appVersion: app.getVersion(),
      catalogCacheDir: getCatalogCacheDir(),
      userDataDir: getUserData(),
      audioByBook:
        audioByBook && typeof audioByBook === 'object'
          ? (audioByBook as Record<string, CopyBooksAudioByBook>)
          : undefined,
    });
  });

  // ライブラリ保存先フォルダの設定
  ipcMain.handle('settings:getLibraryFolder', async () => {
    return getLibraryFolder();
  });

  ipcMain.handle('settings:chooseLibraryFolder', async () => {
    const result = await dialog.showOpenDialog({
      title: 'ライブラリの保存先フォルダを選択',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('settings:setLibraryFolder', async (_event, folderPath: string | null) => {
    if (folderPath !== null && typeof folderPath !== 'string') return;
    const previous = await getLibraryFolder();
    const next = folderPath === null || !folderPath.trim() ? null : folderPath.trim();
    if (next) {
      await fs.promises.mkdir(next, { recursive: true });
    }
    const sourceRoot = previous ?? getUserData();
    const targetRoot = next ?? getUserData();
    try {
      await copyBookmarksBetweenRoots(sourceRoot, targetRoot);
    } catch (err) {
      diagLog(
        `bookmark copy failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    await saveLibraryFolderSetting(getUserData(), next);
  });

  ipcMain.handle('settings:revealLibraryFolder', async () => {
    const folder = await getLibraryFolder();
    const target = folder ?? getLibraryDir();
    await fs.promises.mkdir(target, { recursive: true });
    await shell.openPath(target);
  });

  ipcMain.handle('localTools:machineInfo', async () => {
    return getMachineInfo();
  });

  ipcMain.handle('localTools:status', async () => {
    return getLocalToolsStatus();
  });

  ipcMain.handle('localTools:installOllama', async (event) => {
    return installOllama({
      openExternal: async (url) => {
        if (/^https:\/\//i.test(url)) {
          await shell.openExternal(url);
        }
      },
      onProgress: (progress) => sendProgress(event.sender, 'localTools:progress', progress),
    });
  });

  ipcMain.handle('localTools:installPlamo', async (event, size: PlamoSize) => {
    const validSize: PlamoSize = size === '2b' || size === '8b' || size === '31b' ? size : '8b';
    return installPlamoModel(validSize, {
      logDir: path.join(getUserData(), 'install-logs'),
      onProgress: (progress) => sendProgress(event.sender, 'localTools:progress', progress),
    });
  });

  ipcMain.handle('localTools:installLocalVoice', async (event, qwenModel: unknown) => {
    return installLocalVoice({
      qwenModel: isQwenModelId(qwenModel) ? qwenModel : QWEN_MODEL_DEFAULT,
      logDir: path.join(getUserData(), 'install-logs'),
      workDir: path.join(getUserData(), 'mlx-audio-server'),
      onProgress: (progress) => sendProgress(event.sender, 'localTools:progress', progress),
    });
  });

  ipcMain.handle('localTools:cancel', async () => {
    cancelLocalToolInstall();
  });

  ipcMain.handle('localTools:openLog', async (_event, logPath: string) => {
    if (typeof logPath !== 'string' || !logPath.trim()) return;
    const logsDir = path.resolve(getUserData(), 'install-logs');
    const resolved = path.resolve(logPath);
    if (!resolved.startsWith(`${logsDir}${path.sep}`)) return;
    await shell.openPath(resolved);
  });

  const addBookFromPath = async (filePath: string): Promise<AddBookResult | null> => {
    const kind = await classifyBookFile(filePath);
    if (kind === 'package') {
      const books = await libraryRouter.list();
      const identity = readPackageIdentity(filePath);
      if (identity && books.some((book) => book.id === identity.id)) {
        const text = {
          ja: ['この本はすでにライブラリにあります。', 'ライブラリの本を開く', '別の本として追加', 'キャンセル'],
          fr: ['Ce livre est déjà dans votre bibliothèque.', 'Ouvrir le mien', 'Ajouter comme copie séparée', 'Annuler'],
        }[currentLocale as 'ja' | 'fr'] ?? [
          'This book is already in your library.',
          'Open mine',
          'Add as a separate copy',
          'Cancel',
        ];
        const options = {
          type: 'question' as const,
          message: text[0],
          detail: identity.title,
          buttons: text.slice(1),
          defaultId: 0,
          cancelId: 2,
        };
        const answer = mainWindow
          ? await dialog.showMessageBox(mainWindow, options)
          : await dialog.showMessageBox(options);
        if (answer.response === 2) return null;
        if (answer.response === 0) return { kind: 'existing', id: identity.id, title: identity.title };
      }
      const result = await importBookPackage({
        filePath,
        libraryDir: getLibraryDir(),
        cacheDir: path.join(getUserData(), 'audio-cache'),
        existingIds: books.map((book) => book.id),
        save: (project) => libraryRouter.save(project),
        notesDirFor: (id) => resolveBookNotesDir(id),
        saveBookmarks: persistImportedBookmarks,
        imagesDirFor: (id) => bookImagesDirFor(getUserData(), id),
      });
      return { kind: 'package', result };
    }
    const document = await loadLocalAozoraFile(filePath);
    return { kind: 'document', document };
  };

  ipcMain.handle('book:add', async () => {
    const result = await dialog.showOpenDialog({
      title: { ja: '本を追加', fr: 'Ajouter un livre' }[currentLocale as 'ja' | 'fr'] ?? 'Add a book',
      properties: ['openFile'],
      filters: [
        {
          name:
            { ja: 'テキスト・EPUB・共有パッケージ', fr: 'Texte, EPUB, .elbook' }[currentLocale as 'ja' | 'fr'] ??
            'Text, EPUB, .elbook',
          extensions: [...ADD_BOOK_EXTENSIONS],
        },
        { name: 'すべてのファイル', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return addBookFromPath(result.filePaths[0]);
  });

  ipcMain.handle('book:addByPath', async (_event, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      throw new Error('ファイルパスが指定されていません。');
    }
    return addBookFromPath(filePath);
  });

  ipcMain.handle('package:estimateAudio', async (_event, audio: unknown, bookId?: unknown) => {
    if (!Array.isArray(audio)) return { bytes: 0, files: 0 };
    const notesDir =
      typeof bookId === 'string' && bookId ? await resolveBookNotesDir(bookId) : undefined;
    return estimatePackageAudioSize({
      cacheDir: path.join(getUserData(), 'audio-cache'),
      ...(notesDir ? { bookAudioDir: path.join(path.dirname(notesDir), 'audio') } : {}),
      audio: audio as BookAudioItem[],
    });
  });

  ipcMain.handle('package:export', async (event, req: BookPackageExportRequest) => {
    const rawTitle = req?.project?.document?.title ?? 'book';
    const safeTitle =
      rawTitle
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .replace(/[. ]+$/g, '')
        .trim()
        .slice(0, 120) || 'book';
    const result = await dialog.showSaveDialog({
      title: '共有パッケージを書き出す',
      defaultPath: `${safeTitle}.elbook`,
      filters: [{ name: 'Entrelignes book', extensions: ['elbook'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const notesDir = req?.project?.id
      ? await resolveBookNotesDir(req.project.id)
      : undefined;
    const bookFolderRoot = await getLibraryFolder();
    let bookAudioDir: string | undefined;
    const imageDirs: string[] = [];
    if (bookFolderRoot && req?.project?.id) {
      const bookFolder = await findBookFolder(bookFolderRoot, req.project.id);
      if (bookFolder) {
        imageDirs.push(folderBookImagesDir(bookFolder));
        bookAudioDir = path.join(bookFolder, 'audio');
      }
    }
    if (req?.project?.id) {
      imageDirs.push(bookImagesDirFor(getUserData(), req.project.id));
    }
    const bookmarks =
      req.includeBookmarks && req.project?.id
        ? await listBookmarks({
            libraryFolder: bookFolderRoot,
            userDataDir: getUserData(),
            bookId: req.project.id,
          })
        : [];
    let lastSent = 0;
    const exported = await exportBookPackage({
      project: req.project,
      audio: req.includeAudio === false ? [] : req.audio,
      voice: req.voice,
      cacheDir: path.join(getUserData(), 'audio-cache'),
      outPath: result.filePath,
      appVersion: app.getVersion(),
      imageDirs,
      ...(bookAudioDir ? { bookAudioDir } : {}),
      onProgress: (progress) => {
        const now = Date.now();
        if (progress.done < progress.total && now - lastSent < 200) return;
        lastSent = now;
        if (!event.sender.isDestroyed()) event.sender.send('package:progress', progress);
      },
      ...(req.languages ? { languages: req.languages } : {}),
      ...(req.includeNotes !== undefined ? { includeNotes: req.includeNotes } : {}),
      ...(notesDir ? { notesDir } : {}),
      ...(req.includeBookmarks ? { includeBookmarks: true, bookmarks } : {}),
    });
    shell.showItemInFolder(exported.outPath);
    return exported;
  });

  ipcMain.handle('package:import', async () => {
    const result = await dialog.showOpenDialog({
      title: '共有パッケージを開く',
      properties: ['openFile'],
      filters: [{ name: 'Entrelignes book', extensions: ['elbook', 'avbook'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const books = await libraryRouter.list();
    return importBookPackage({
      filePath: result.filePaths[0],
      libraryDir: getLibraryDir(),
      cacheDir: path.join(getUserData(), 'audio-cache'),
      existingIds: books.map((book) => book.id),
      save: (project) => libraryRouter.save(project),
      notesDirFor: (id) => resolveBookNotesDir(id),
      saveBookmarks: persistImportedBookmarks,
      imagesDirFor: (id) => bookImagesDirFor(getUserData(), id),
    });
  });

  ipcMain.handle('dict:lookup', async (_event, src: string, word: string, glossPref: unknown) => {
    if (typeof src !== 'string' || typeof word !== 'string') return null;
    const pref = Array.isArray(glossPref)
      ? glossPref.filter((lang): lang is string => typeof lang === 'string').slice(0, 20)
      : undefined;
    return lookupWord(src, word, pref);
  });

  ipcMain.handle('dict:glosses', async (_event, src: unknown, gloss: unknown) => {
    if (typeof src !== 'string' || typeof gloss !== 'string') return {};
    return loadGlosses(src, gloss);
  });

  ipcMain.handle('dict:list', async () => {
    return listDictionaries();
  });

  ipcMain.handle('morpheme:analyzeBatch', async (_event, texts: string[]) => {
    return analyzeMorphemesBatch(texts);
  });
  // キャッシュ済み分だけを返す（解析しない）。未解析分はレンダラーが進捗付きで解析する
  ipcMain.handle('morpheme:getCached', async (_event, texts: string[]) => {
    return getCachedMorphemes(texts);
  });

  const VALID_MORPHEME_ENGINE_SETTINGS = new Set<MorphemeEngineSetting>([
    'auto',
    'sudachi',
    'vibrato',
    'lindera',
    'ginza',
    'kuromoji',
  ]);

  const buildAllMorphemeEnginesStatus = () => {
    const sudachi = getSudachiStatus();
    const extras = getExtraMorphemeEngineStatuses();
    const preferred = getMorphemeEngineSetting();
    const engines = {
      sudachi: {
        id: 'sudachi' as const,
        available: sudachi.available,
        running: sudachi.running,
        hasBinary: sudachi.hasBinary,
        hasDictionary: sudachi.hasDictionary,
        canDownload: !sudachi.hasDictionary,
        dictionaryLabel: `SudachiDict ${sudachi.dictionaryEdition ?? 'full'}`,
        detailNote:
          sudachi.hasDictionary && !sudachi.hasBinary
            ? '辞書は導入済みですが sudachi バイナリが見つかりません（リリース版には自動同梱）。'
            : undefined,
      },
      vibrato: extras.vibrato,
      lindera: extras.lindera,
      ginza: extras.ginza,
      kuromoji: {
        id: 'kuromoji' as const,
        available: true,
        running: true,
        hasBinary: true,
        hasDictionary: true,
        canDownload: false,
        dictionaryLabel: 'IPADic (Built-in)',
      },
    };
    // 'auto' のときは試行順の先頭にある利用可能なエンジン、手動指定のときは
    // 指定エンジン（未導入なら kuromoji）が「使用中」になる
    const activeEngine: MorphemeEnginePreference =
      resolveMorphemeEngineOrder(preferred, (engine) => engines[engine].available).find(
        (engine) => engines[engine].available,
      ) ?? 'kuromoji';
    return {
      preferredEngine: preferred,
      activeEngine,
      engines,
    };
  };

  const buildMorphemeStatus = () => {
    const base = getSudachiStatus();
    const all = buildAllMorphemeEnginesStatus();
    return {
      ...base,
      preferredEngine: all.preferredEngine,
      activeEngine: all.activeEngine,
    };
  };

  ipcMain.handle('sudachi:status', async () => {
    return buildMorphemeStatus();
  });

  ipcMain.handle('morpheme:status', async () => {
    return buildAllMorphemeEnginesStatus();
  });

  ipcMain.handle('morpheme:setEngine', async (_event, engine: MorphemeEngineSetting) => {
    const next: MorphemeEngineSetting = VALID_MORPHEME_ENGINE_SETTINGS.has(engine)
      ? engine
      : 'auto';
    setMorphemeEngineSetting(next);
    saveUiPrefs({ morphemeEngine: next });
    if (next === 'sudachi' || next === 'auto') {
      void warmupSudachi();
    }
    return buildAllMorphemeEnginesStatus();
  });

  ipcMain.handle('morpheme:install', async (event, engine: MorphemeEnginePreference) => {
    if (engine === 'sudachi') {
      await downloadSudachiFullDictionary(getUserData(), (progress) => {
        sendProgress(event.sender, 'morpheme:progress', {
          engine: 'sudachi',
          phase: progress.phase,
          percent: progress.percent,
          message: progress.message,
        });
      });
      clearMorphemeCache();
      return buildAllMorphemeEnginesStatus();
    }
    if (engine === 'vibrato' || engine === 'lindera' || engine === 'ginza') {
      await installExtraMorphemeEngine(engine, (progress) => {
        sendProgress(event.sender, 'morpheme:progress', progress);
      });
      clearMorphemeCache();
      return buildAllMorphemeEnginesStatus();
    }
    return buildAllMorphemeEnginesStatus();
  });

  ipcMain.handle('morpheme:cancelInstall', async () => {
    cancelSudachiDownload();
    cancelExtraMorphemeInstall();
  });

  ipcMain.handle('sudachi:downloadFull', async (event) => {
    await downloadSudachiFullDictionary(getUserData(), (progress) => {
      sendProgress(event.sender, 'sudachi:progress', progress);
    });
    clearMorphemeCache();
    return buildMorphemeStatus();
  });

  ipcMain.handle('sudachi:cancelDownload', async () => {
    cancelSudachiDownload();
  });

  ipcMain.on('app:rendererReady', () => {
    rendererReady = true;
    flushPendingOpenBookFiles();
  });

  ipcMain.on('app:unsavedState', (_event, payload: { hasUnsaved: boolean; title?: string }) => {
    hasUnsavedChanges = Boolean(payload?.hasUnsaved);
    unsavedDocTitle = payload?.title ?? '';
  });

  // 辞書タブの検索ボタン: 右クリックと同じ検索先をマウス位置にメニューで出す
  ipcMain.on('app:showSearchMenu', (event, text: unknown) => {
    if (typeof text !== 'string') return;
    const searchText = normalizeSearchText(text);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!searchText || !win) return;
    Menu.buildFromTemplate(buildDictionarySearchMenuItems(searchText)).popup({ window: win });
  });

  ipcMain.on('app:setMediaKeysActive', (_event, active: unknown) => {
    if (active === true) {
      registerMediaKeys();
    } else {
      unregisterMediaKeys();
    }
  });

  ipcMain.on('app:saveBeforeCloseDone', (_event, success: boolean) => {
    saveBeforeClosePending = false;
    if (success && mainWindow) {
      isForceClosing = true;
      mainWindow.close();
    }
  });

  ipcMain.on('app:setUiLocale', (_event, nextLocale: unknown) => {
    if (isUiLocale(nextLocale) && nextLocale !== currentLocale) {
      currentLocale = nextLocale;
      setupApplicationMenu();
    }
  });

  ipcMain.on('app:setShowSamples', (_event, show: unknown) => {
    const next = Boolean(show);
    if (next !== showSamples) {
      showSamples = next;
      setupApplicationMenu();
    }
  });

  ipcMain.on('app:setTheme', (_event, theme: unknown) => {
    if (isThemeId(theme) && theme !== currentTheme) {
      currentTheme = theme;
      setupApplicationMenu();
    }
  });
}

function setupApplicationMenu() {
  const isMac = process.platform === 'darwin';
  const m = MENU_MESSAGES[currentLocale] ?? MENU_MESSAGES.ja;
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              {
                label: m.settings,
                accelerator: 'CommandOrControl+,',
                click: () => {
                  mainWindow?.webContents.send('app:openSettings');
                },
              },
              {
                label: m.welcomeGuide,
                click: () => {
                  mainWindow?.webContents.send('app:openWelcomeGuide');
                },
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: m.file,
      submenu: isMac
        ? [{ label: m.closeWindow, role: 'close' }]
        : [
            {
              label: m.settings,
              accelerator: 'CommandOrControl+,',
              click: () => {
                mainWindow?.webContents.send('app:openSettings');
              },
            },
            {
              label: m.welcomeGuide,
              click: () => {
                mainWindow?.webContents.send('app:openWelcomeGuide');
              },
            },
            { type: 'separator' },
            { label: m.quit, role: 'quit' },
          ],
    },
    {
      label: m.edit,
      submenu: [
        { label: m.undo, role: 'undo' },
        { label: m.redo, role: 'redo' },
        { type: 'separator' },
        { label: m.cut, role: 'cut' },
        { label: m.copy, role: 'copy' },
        { label: m.paste, role: 'paste' },
        { type: 'separator' },
        { label: m.selectAll, role: 'selectAll' },
      ],
    },
    {
      label: m.view,
      submenu: [
        { label: m.reload, role: 'reload' },
        ...(isDev ? [{ label: m.devTools, role: 'toggleDevTools' as const }] : []),
        { type: 'separator' },
        {
          label: m.zoomIn,
          accelerator: 'CommandOrControl+Plus',
          registerAccelerator: false,
          enabled: currentZoomPercent < MAX_ZOOM_PERCENT,
          click: () => applyZoomPercent(currentZoomPercent + ZOOM_STEP_PERCENT),
        },
        {
          label: m.zoomOut,
          accelerator: 'CommandOrControl+-',
          registerAccelerator: false,
          enabled: currentZoomPercent > MIN_ZOOM_PERCENT,
          click: () => applyZoomPercent(currentZoomPercent - ZOOM_STEP_PERCENT),
        },
        {
          label: m.actualSize,
          accelerator: 'CommandOrControl+0',
          registerAccelerator: false,
          enabled: currentZoomPercent !== 100,
          click: () => applyZoomPercent(100),
        },
        {
          label: m.zoomLevel.replace('{pct}', String(currentZoomPercent)),
          submenu: ZOOM_PRESETS.map((pct) => ({
            label: `${pct}%${pct === 100 ? m.zoomDefaultSuffix : ''}`,
            type: 'radio' as const,
            checked: currentZoomPercent === pct,
            click: () => applyZoomPercent(pct),
          })),
        },
        { type: 'separator' },
        {
          label: m.showSamples,
          type: 'checkbox',
          checked: showSamples,
          click: (menuItem) => {
            showSamples = menuItem.checked;
            mainWindow?.webContents.send('app:toggleShowSamples', showSamples);
          },
        },
        {
          label: m.theme,
          submenu: [
            {
              label: m.themeDefault,
              type: 'radio',
              checked: currentTheme === 'night',
              click: () => {
                currentTheme = 'night';
                mainWindow?.webContents.send('app:changeTheme', 'night');
                setupApplicationMenu();
              },
            },
            {
              label: m.themeBlack,
              type: 'radio',
              checked: currentTheme === 'paper',
              click: () => {
                currentTheme = 'paper';
                mainWindow?.webContents.send('app:changeTheme', 'paper');
                setupApplicationMenu();
              },
            },
            {
              label: m.themePink,
              type: 'radio',
              checked: currentTheme === 'sepia',
              click: () => {
                currentTheme = 'sepia';
                mainWindow?.webContents.send('app:changeTheme', 'sepia');
                setupApplicationMenu();
              },
            },
          ],
        },
        { type: 'separator' },
        { label: m.fullscreen, role: 'togglefullscreen' },
      ],
    },
    {
      label: m.window,
      submenu: [
        { label: m.minimize, role: 'minimize' },
        { label: m.close, role: 'close' },
      ],
    },
    {
      label: m.help,
      submenu: [
        {
          label: m.aboutAozora,
          click: () => {
            void shell.openExternal('https://www.aozora.gr.jp/');
          },
        },
        {
          label: m.donateAozora,
          click: () => {
            void shell.openExternal('https://honnomirai.net/');
          },
        },
        { type: 'separator' },
        {
          label: m.aozoraGuidelines,
          click: () => {
            void shell.openExternal('https://www.aozora.gr.jp/guide/kijyunn.html');
          },
        },
        { type: 'separator' },
        {
          label: m.licences,
          click: () => {
            void shell.openPath(
              app.isPackaged
                ? path.join(process.resourcesPath, 'THIRD-PARTY-NOTICES.txt')
                : path.join(app.getAppPath(), 'dist-electron', 'THIRD-PARTY-NOTICES.txt'),
            );
          },
        },
        {
          label: m.checkUpdates,
          click: () => {
            void (async () => {
              const win = mainWindow;
              const loc = MENU_MESSAGES[currentLocale] ?? MENU_MESSAGES.ja;
              // ウィンドウが無い状態（macOS で全て閉じた後など）でも落ちないよう、
              // 親ウィンドウなしのダイアログにフォールバックする
              const parent = win ?? BrowserWindow.getFocusedWindow() ?? undefined;
              const showBox = (options: Electron.MessageBoxOptions) =>
                parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
              try {
                const info = await checkForAppUpdate(app.getVersion());
                if (info.hasUpdate) {
                  const res = await showBox({
                    type: 'info',
                    title: loc.updateAvailableTitle,
                    message: loc.updateAvailableMsg
                      .replace('{latest}', info.latestVersion)
                      .replace('{current}', info.currentVersion),
                    buttons: [loc.updateOpenDownload, loc.updateLater],
                    defaultId: 0,
                    cancelId: 1,
                  });
                  if (res.response === 0 && /^https?:\/\//i.test(info.releaseUrl)) {
                    await shell.openExternal(info.releaseUrl);
                  }
                } else {
                  await showBox({
                    type: 'info',
                    title: loc.updateUpToDateTitle,
                    message: loc.updateUpToDateMsg.replace('{current}', info.currentVersion),
                    buttons: ['OK'],
                  });
                }
              } catch {
                await showBox({
                  type: 'warning',
                  title: loc.checkUpdates,
                  message: loc.updateCheckFailed,
                  buttons: ['OK'],
                }).catch(() => undefined);
              }
            })();
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/**
 * OS のメディアキー（再生/一時停止・次へ・前へ）を横取りして renderer へ転送する。
 * 他アプリが使用中などで登録に失敗しても、アプリ自体は通常通り動くよう失敗は無視する。
 * メディアキーはOS全体で1つのアプリにしか届かないため、読み上げ中（一時停止中を含む）だけ登録し、
 * それ以外のときは音楽アプリなど他のアプリがメディアキーを使えるように手放す。
 */
let mediaKeysRegistered = false;
const MEDIA_KEY_ACCELERATORS = ['MediaPlayPause', 'MediaNextTrack', 'MediaPreviousTrack'];

function unregisterMediaKeys() {
  if (!mediaKeysRegistered) return;
  mediaKeysRegistered = false;
  for (const accelerator of MEDIA_KEY_ACCELERATORS) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      // 無視
    }
  }
}

function registerMediaKeys() {
  if (mediaKeysRegistered) return;
  mediaKeysRegistered = true;
  const send = (action: MediaKeyAction) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:mediaKey', action);
    }
  };
  const bindings: Array<[string, MediaKeyAction]> = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'previous'],
  ];
  for (const [accelerator, action] of bindings) {
    try {
      globalShortcut.register(accelerator, () => send(action));
    } catch {
      // 登録失敗は無視（そのキーだけ使えない）
    }
  }
}

// 二重起動を防ぐ: 複数インスタンスが同じ userData（設定・ライブラリ・キャッシュ）を
// 同時に読み書きすると互いの変更を消し合うため、2つ目は既存ウィンドウを前面に出して終わる
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}
app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (typeof filePath === 'string' && filePath) {
    deliverOpenBookFile(filePath);
  }
});

app.whenReady().then(() => {
  diagLog(`whenReady packaged=${app.isPackaged} version=${app.getVersion()}`);
  // 2つ目の起動では、終了処理中にウィンドウや常駐プロセスを作らない
  if (!gotSingleInstanceLock) return;
  const userDataDir = app.getPath('userData');
  const resourcesDir = app.isPackaged ? process.resourcesPath : undefined;
  setQwenWorkDir(path.join(userDataDir, 'mlx-audio-server'));
  setGutenbergCatalogDir(path.join(userDataDir, 'gutenberg-catalog'));
  initSudachiPaths(userDataDir, resourcesDir);
  initExtraMorphemeEngines(userDataDir, resourcesDir);
  setDictionaryDirs([
    path.join(process.resourcesPath, 'dictionaries'),
    path.join(app.getAppPath(), 'resources', 'dictionaries'),
  ]);
  const savedPrefs = loadUiPrefs();
  if (
    savedPrefs.morphemeEngine === 'auto' ||
    savedPrefs.morphemeEngine === 'sudachi' ||
    savedPrefs.morphemeEngine === 'vibrato' ||
    savedPrefs.morphemeEngine === 'lindera' ||
    savedPrefs.morphemeEngine === 'ginza' ||
    savedPrefs.morphemeEngine === 'kuromoji'
  ) {
    setMorphemeEngineSetting(savedPrefs.morphemeEngine);
  }
  // 保存済みの形態素解析キャッシュを読み込み、以降の解析結果も保存する
  initMorphemeCachePersistence(userDataDir, (message) => diagLog(message));
  currentZoomPercent = loadSavedZoomPercent();
  setupApplicationMenu();
  const rendererCsp = buildRendererCsp({ isDev, devOrigin: 'http://localhost:5173' });
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: applyRendererCspHeader(details.responseHeaders, rendererCsp),
    });
  });
  registerIpcHandlers();
  createWindow();

  // ウィンドウ表示直後にバックグラウンドで常駐形態素解析プロセス＆辞書をウォームアップ
  const initialMorpheme = getMorphemeEngineSetting();
  if (initialMorpheme === 'sudachi' || initialMorpheme === 'auto') {
    setTimeout(() => {
      void warmupSudachi();
    }, 800);
  } else if (initialMorpheme === 'vibrato' || initialMorpheme === 'lindera') {
    setTimeout(() => {
      void warmupExtraMorphemeEngine(initialMorpheme);
    }, 800);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  diagLog('before-quit');
  // 形態素解析の内容を終了前に確実に書き出す
  flushMorphemeAnalysisStatsLog();
  flushMorphemeCacheSync();
  globalShortcut.unregisterAll();
  // 書き出し・AI処理・ダウンロードの途中で終了しても、裏で処理が残り続けないよう止める
  cancelCurrentExport();
  cancelActiveAiTask();
  cancelSudachiDownload();
  cancelExtraMorphemeInstall();
  cancelLocalToolInstall();
  shutdownSudachi();
  shutdownExtraMorphemeEngines();
});

app.on('will-quit', () => {
  stopQwenServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AiProviderId,
  AiTaskProgressEvent,
  AozoraApi,
  AozoraBrowseAuthorsQuery,
  AozoraBrowseWorksQuery,
  AozoraDocument,
  AozoraSearchQuery,
  BulkDownloadProgress,
  AozoraWorksByAuthorQuery,
  BookPackageExportRequest,
  ExportAudiobookRequest,
  ExportBookRequest,
  ExportProgressEvent,
  GutenbergSearchQuery,
  PlamoSize,
  QwenModelId,
  SaveAiSettingsRequest,
  SavedBookProject,
  SynthesizeRequest,
  TranslateDocumentMultiRequest,
  TranslateDocumentRequest,
  TtsEngineId,
  WorkLevelInfo,
} from '../src/shared/types';

const api: AozoraApi = {
  loadFromUrl: (url: string) => ipcRenderer.invoke('aozora:loadUrl', url),
  loadPastedText: (text: string) => ipcRenderer.invoke('aozora:loadPastedText', text),
  readBookImage: (bookId: string, file: string) =>
    ipcRenderer.invoke('bookImages:read', bookId, file),
  loadLocalFile: () => ipcRenderer.invoke('aozora:loadLocalFile'),
  loadLocalFileByPath: (filePath: string) => ipcRenderer.invoke('aozora:loadLocalFileByPath', filePath),
  loadBuiltInDemo: () => ipcRenderer.invoke('aozora:loadDemo'),
  getAozoraCatalogStatus: () => ipcRenderer.invoke('aozora:catalogStatus'),
  syncAozoraCatalog: (forceRefresh?: boolean) =>
    ipcRenderer.invoke('aozora:syncCatalog', forceRefresh),
  searchAozoraCatalog: (query: AozoraSearchQuery) =>
    ipcRenderer.invoke('aozora:searchCatalog', query),
  browseAozoraAuthors: (query: AozoraBrowseAuthorsQuery) =>
    ipcRenderer.invoke('aozora:browseAuthors', query),
  getAozoraWorksByAuthor: (query: AozoraWorksByAuthorQuery) =>
    ipcRenderer.invoke('aozora:worksByAuthor', query),
  browseAozoraWorks: (query: AozoraBrowseWorksQuery) =>
    ipcRenderer.invoke('aozora:browseWorks', query),
  startBulkDownload: () => ipcRenderer.invoke('aozora:startBulkDownload'),
  cancelBulkDownload: () => ipcRenderer.invoke('aozora:cancelBulkDownload'),
  onBulkDownloadProgress: (listener: (progress: BulkDownloadProgress) => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, data: BulkDownloadProgress) => {
      listener(data);
    };
    ipcRenderer.on('aozora:bulkProgress', handler);
    return () => {
      ipcRenderer.removeListener('aozora:bulkProgress', handler);
    };
  },
  getBulkCacheInfo: () => ipcRenderer.invoke('aozora:bulkCacheInfo'),
  clearBulkCache: () => ipcRenderer.invoke('aozora:clearBulkCache'),
  getWorkLevels: () => ipcRenderer.invoke('aozora:workLevels'),
  saveWorkLevels: (entries: Record<string, WorkLevelInfo>) =>
    ipcRenderer.invoke('aozora:saveWorkLevels', entries),
  getCatalogItemsByIds: (ids: string[]) =>
    ipcRenderer.invoke('aozora:catalogItemsByIds', ids),
  findCatalogWorkIdByUrl: (url: string) => ipcRenderer.invoke('aozora:findWorkIdByUrl', url),
  searchGutenberg: (opts: GutenbergSearchQuery) =>
    ipcRenderer.invoke('gutenberg:search', opts),
  checkTtsEngine: (engine: TtsEngineId, baseUrl?: string) =>
    ipcRenderer.invoke('tts:check', engine, baseUrl),
  getTtsVoices: (engine: TtsEngineId, baseUrl?: string) =>
    ipcRenderer.invoke('tts:voices', engine, baseUrl),
  synthesizeSpeech: (req: SynthesizeRequest) => ipcRenderer.invoke('tts:synthesize', req),
  hasCachedSpeech: (req: SynthesizeRequest) => ipcRenderer.invoke('speechCache:has', req),
  deleteSpeechCacheKeys: (keys: string[]) =>
    ipcRenderer.invoke('speechCache:deleteKeys', keys),
  installAivisHubModel: (input: string, baseUrl?: string) =>
    ipcRenderer.invoke('aivis:installHubModel', input, baseUrl),
  installAivisLocalModel: (baseUrl?: string) =>
    ipcRenderer.invoke('aivis:installLocalModel', baseUrl),
  getAiSettings: () => ipcRenderer.invoke('ai:getSettings'),
  saveAiSettings: (req: SaveAiSettingsRequest) => ipcRenderer.invoke('ai:saveSettings', req),
  testAiKey: (provider: AiProviderId, key?: string) =>
    ipcRenderer.invoke('aiKeys:test', provider, key),
  listAiModels: (provider: AiProviderId, key?: string) =>
    ipcRenderer.invoke('aiKeys:listModels', provider, key),
  checkLocalAi: (baseUrl?: string, apiKeyOverride?: string) =>
    ipcRenderer.invoke('ai:checkLocal', baseUrl, apiKeyOverride),
  listPlamoModels: (baseUrl?: string) =>
    ipcRenderer.invoke('ai:listPlamoModels', baseUrl),
  runAutoCast: (doc: AozoraDocument, targetLang?: string) =>
    ipcRenderer.invoke('ai:autoCast', doc, targetLang),
  runSuggestReadings: (doc: AozoraDocument) => ipcRenderer.invoke('ai:suggestReadings', doc),
  runTranslateDocument: (req: TranslateDocumentRequest) => ipcRenderer.invoke('ai:translate', req),
  runTranslateDocumentMulti: (req: TranslateDocumentMultiRequest) =>
    ipcRenderer.invoke('ai:translateMulti', req),
  cancelAiTask: () => ipcRenderer.invoke('ai:cancel'),
  onAiProgress: (listener: (event: AiTaskProgressEvent) => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, data: AiTaskProgressEvent) => {
      listener(data);
    };
    ipcRenderer.on('ai:progress', handler);
    return () => {
      ipcRenderer.removeListener('ai:progress', handler);
    };
  },
  selectOutputDirectory: () => ipcRenderer.invoke('export:selectDir'),
  exportAudiobook: (req: ExportAudiobookRequest) => ipcRenderer.invoke('export:start', req),
  exportBook: (req: ExportBookRequest) => ipcRenderer.invoke('export:book', req),
  cancelExportAudiobook: () => ipcRenderer.invoke('export:cancel'),
  getAudioCacheStats: () => ipcRenderer.invoke('audioCache:stats'),
  clearAudioCache: () => ipcRenderer.invoke('audioCache:clear'),
  onExportProgress: (listener: (event: ExportProgressEvent) => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, data: ExportProgressEvent) => {
      listener(data);
    };
    ipcRenderer.on('export:progress', handler);
    return () => {
      ipcRenderer.removeListener('export:progress', handler);
    };
  },
  openFolderInExplorer: (folderPath: string) => ipcRenderer.invoke('app:openFolder', folderPath),
  openExternalUrl: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  listLibraryBooks: () => ipcRenderer.invoke('library:list'),
  saveLibraryBook: (
    project: SavedBookProject,
    audio?: import('../src/shared/types').BookAudioItem[],
    voice?: import('../src/shared/types').ManifestVoice,
  ) => ipcRenderer.invoke('library:save', project, audio, voice),
  saveLibraryParts: (project: SavedBookProject, parts: SavedBookProject[]) =>
    ipcRenderer.invoke('library:saveParts', project, parts),
  isLibraryBookChanged: (id: string, revision: string) =>
    ipcRenderer.invoke('library:isChanged', id, revision),
  refreshLibraryBook: (project: SavedBookProject) =>
    ipcRenderer.invoke('library:refresh', project),
  loadLibraryBook: (id: string) => ipcRenderer.invoke('library:load', id),
  deleteLibraryBook: (id: string) => ipcRenderer.invoke('library:delete', id),
  updateLibraryBookPosition: (id: string, lastLineIndex: number) =>
    ipcRenderer.invoke('library:updatePosition', id, lastLineIndex),
  listLibraryPositions: (id: string) => ipcRenderer.invoke('library:positions', id),
  listBookmarks: (bookId?: string) => ipcRenderer.invoke('bookmarks:list', bookId),
  saveBookmark: (bookmark: import('../src/shared/types').Bookmark) =>
    ipcRenderer.invoke('bookmarks:save', bookmark),
  deleteBookmark: (id: string) => ipcRenderer.invoke('bookmarks:delete', id),
  syncLibraryAudio: (
    project: SavedBookProject,
    audio: import('../src/shared/types').BookAudioItem[],
    voice?: import('../src/shared/types').ManifestVoice,
  ) => ipcRenderer.invoke('library:syncAudio', project, audio, voice),
  getLibraryFolder: () => ipcRenderer.invoke('settings:getLibraryFolder'),
  chooseLibraryFolder: () => ipcRenderer.invoke('settings:chooseLibraryFolder'),
  setLibraryFolder: (folderPath: string | null) =>
    ipcRenderer.invoke('settings:setLibraryFolder', folderPath),
  revealLibraryFolder: () => ipcRenderer.invoke('settings:revealLibraryFolder'),
  getMachineInfo: () => ipcRenderer.invoke('localTools:machineInfo'),
  getLocalToolsStatus: () => ipcRenderer.invoke('localTools:status'),
  installOllamaApp: () => ipcRenderer.invoke('localTools:installOllama'),
  installPlamoModel: (size: PlamoSize) => ipcRenderer.invoke('localTools:installPlamo', size),
  installLocalVoice: (qwenModel?: QwenModelId) =>
    ipcRenderer.invoke('localTools:installLocalVoice', qwenModel),
  cancelLocalToolInstall: () => ipcRenderer.invoke('localTools:cancel'),
  onLocalToolProgress: (listener) => {
    const handler = (
      _ipcEvent: Electron.IpcRendererEvent,
      progress: import('../src/shared/types').LocalToolProgressEvent,
    ) => {
      listener(progress);
    };
    ipcRenderer.on('localTools:progress', handler);
    return () => {
      ipcRenderer.removeListener('localTools:progress', handler);
    };
  },
  openLocalToolLog: (logPath: string) => ipcRenderer.invoke('localTools:openLog', logPath),
  copyBooksToFolder: (
    target: string,
    audioByBook?: Record<string, import('../src/shared/types').LibraryCopyBookAudio>,
  ) => ipcRenderer.invoke('library:copyBooksToFolder', target, audioByBook),
  exportBookPackage: (req: BookPackageExportRequest) =>
    ipcRenderer.invoke('package:export', req),
  onPackageProgress: (listener: (progress: { done: number; total: number }) => void) => {
    const handler = (
      _ipcEvent: Electron.IpcRendererEvent,
      progress: { done: number; total: number },
    ) => listener(progress);
    ipcRenderer.on('package:progress', handler);
    return () => {
      ipcRenderer.removeListener('package:progress', handler);
    };
  },
  importBookPackage: () => ipcRenderer.invoke('package:import'),
  addBook: () => ipcRenderer.invoke('book:add'),
  addBookByPath: (filePath: string) => ipcRenderer.invoke('book:addByPath', filePath),
  estimateBookPackageAudio: (audio, bookId) =>
    ipcRenderer.invoke('package:estimateAudio', audio, bookId),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  onOpenBookFile: (listener: (filePath: string) => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, filePath: unknown) => {
      if (typeof filePath === 'string' && filePath) listener(filePath);
    };
    ipcRenderer.on('app:openBookFile', handler);
    return () => {
      ipcRenderer.removeListener('app:openBookFile', handler);
    };
  },
  notifyRendererReady: () => ipcRenderer.send('app:rendererReady'),
  readBookNotes: (bookId: string) => ipcRenderer.invoke('bookNotes:read', bookId),
  listBookNoteConflicts: (bookId: string) => ipcRenderer.invoke('bookNotes:listConflicts', bookId),
  writeBookNote: (bookId: string, lang: string, text: string) =>
    ipcRenderer.invoke('bookNotes:write', bookId, lang, text),
  analyzeMorphemesBatch: (texts: string[]) => ipcRenderer.invoke('morpheme:analyzeBatch', texts),
  getCachedMorphemes: (texts: string[]) => ipcRenderer.invoke('morpheme:getCached', texts),
  setUnsavedState: (hasUnsaved: boolean, title?: string) =>
    ipcRenderer.send('app:unsavedState', { hasUnsaved, title }),
  onRequestSaveBeforeClose: (listener: () => Promise<void> | void) => {
    const handler = () => {
      // 保存処理が例外で終わっても main が待ちぼうけにならないよう、失敗を必ず通知する
      Promise.resolve()
        .then(() => listener())
        .catch(() => {
          ipcRenderer.send('app:saveBeforeCloseDone', false);
        });
    };
    ipcRenderer.on('app:requestSaveBeforeClose', handler);
    return () => {
      ipcRenderer.removeListener('app:requestSaveBeforeClose', handler);
    };
  },
  notifySaveBeforeCloseDone: (success: boolean) =>
    ipcRenderer.send('app:saveBeforeCloseDone', success),
  setUiLocale: (locale) => ipcRenderer.send('app:setUiLocale', locale),
  setShowSamplesMenu: (show: boolean) => ipcRenderer.send('app:setShowSamples', show),
  onToggleShowSamples: (listener: (show: boolean) => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, show: boolean) => {
      listener(Boolean(show));
    };
    ipcRenderer.on('app:toggleShowSamples', handler);
    return () => {
      ipcRenderer.removeListener('app:toggleShowSamples', handler);
    };
  },
  setThemeMenu: (theme) => ipcRenderer.send('app:setTheme', theme),
  onChangeTheme: (listener) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, theme: 'night' | 'paper' | 'sepia') => {
      listener(theme);
    };
    ipcRenderer.on('app:changeTheme', handler);
    return () => {
      ipcRenderer.removeListener('app:changeTheme', handler);
    };
  },
  checkForUpdates: () => ipcRenderer.invoke('app:checkUpdates'),
  onUpdateAvailable: (listener) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, info: import('../src/shared/types').AppUpdateInfo) => {
      listener(info);
    };
    ipcRenderer.on('app:updateAvailable', handler);
    return () => {
      ipcRenderer.removeListener('app:updateAvailable', handler);
    };
  },
  setMediaKeysActive: (active: boolean) => ipcRenderer.send('app:setMediaKeysActive', active),
  showSearchMenu: (text: string) => ipcRenderer.send('app:showSearchMenu', text),
  exportVocabAnki: (req) => ipcRenderer.invoke('vocab:exportAnki', req),
  onAddToVocabRequest: (listener) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, text: unknown) => {
      if (typeof text === 'string' && text.trim()) listener(text);
    };
    ipcRenderer.on('app:addToVocab', handler);
    return () => {
      ipcRenderer.removeListener('app:addToVocab', handler);
    };
  },
  onAddToDictionaryRequest: (listener) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, text: unknown) => {
      if (typeof text === 'string' && text.trim()) listener(text);
    };
    ipcRenderer.on('app:addToDictionary', handler);
    return () => {
      ipcRenderer.removeListener('app:addToDictionary', handler);
    };
  },
  onOpenSettings: (listener) => {
    const handler = () => {
      listener();
    };
    ipcRenderer.on('app:openSettings', handler);
    return () => {
      ipcRenderer.removeListener('app:openSettings', handler);
    };
  },
  onOpenWelcomeGuide: (listener) => {
    const handler = () => {
      listener();
    };
    ipcRenderer.on('app:openWelcomeGuide', handler);
    return () => {
      ipcRenderer.removeListener('app:openWelcomeGuide', handler);
    };
  },
  onMediaKey: (listener) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, action: import('../src/shared/types').MediaKeyAction) => {
      listener(action);
    };
    ipcRenderer.on('app:mediaKey', handler);
    return () => {
      ipcRenderer.removeListener('app:mediaKey', handler);
    };
  },
  listSystemFonts: () => ipcRenderer.invoke('app:listSystemFonts'),
  getSudachiStatus: () => ipcRenderer.invoke('sudachi:status'),
  getMorphemeEnginesStatus: () => ipcRenderer.invoke('morpheme:status'),
  setMorphemeEngine: (engine) => ipcRenderer.invoke('morpheme:setEngine', engine),
  installMorphemeEngine: (engine) => ipcRenderer.invoke('morpheme:install', engine),
  cancelMorphemeInstall: () => ipcRenderer.invoke('morpheme:cancelInstall'),
  onMorphemeDownloadProgress: (listener) => {
    const handler = (
      _ipcEvent: Electron.IpcRendererEvent,
      progress: import('../src/shared/types').MorphemeDownloadProgress,
    ) => {
      listener(progress);
    };
    ipcRenderer.on('morpheme:progress', handler);
    return () => {
      ipcRenderer.removeListener('morpheme:progress', handler);
    };
  },
  downloadSudachiFullDict: () => ipcRenderer.invoke('sudachi:downloadFull'),
  cancelSudachiDownload: () => ipcRenderer.invoke('sudachi:cancelDownload'),
  lookupWord: (src: string, word: string, glossPref?: string[]) =>
    ipcRenderer.invoke('dict:lookup', src, word, glossPref),
  loadWordGlosses: (src: string, gloss: string) => ipcRenderer.invoke('dict:glosses', src, gloss),
  listWordDictionaries: () => ipcRenderer.invoke('dict:list'),
  onSudachiProgress: (listener) => {
    const handler = (
      _ipcEvent: Electron.IpcRendererEvent,
      progress: import('../src/shared/types').SudachiDownloadProgress,
    ) => {
      listener(progress);
    };
    ipcRenderer.on('sudachi:progress', handler);
    return () => {
      ipcRenderer.removeListener('sudachi:progress', handler);
    };
  },
};

contextBridge.exposeInMainWorld('aozoraApi', api);

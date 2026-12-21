import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderOpen,
  Globe,
  Loader2,
  Settings,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DisplaySettings,
  LibraryBookSummary,
  LocalToolProgressEvent,
  LocalToolsStatus,
  PlamoSize,
  ThemeId,
} from '@shared/types';
import { QWEN_MODEL_DEFAULT } from '@shared/qwenModels';
import { UI_LOCALES, useI18n } from '../i18n';
import { useLibraryStorage } from '../useLibraryStorage';
import {
  SettingsPanels,
  type SettingsPanelKey,
  type SettingsPanelsProps,
} from './Sidebar';

export type SettingsSection =
  | 'voices'
  | 'ai'
  | 'reading'
  | 'library'
  | 'appearance'
  | 'localTools';

export interface SettingsModalProps extends Omit<SettingsPanelsProps, 'panel'> {
  open: boolean;
  initialSection?: SettingsSection | null;
  onClose: () => void;
  displaySettings: DisplaySettings;
  onThemeChange: (theme: ThemeId) => void;
  libraryBooks: LibraryBookSummary[];
  onCopyBooksToFolder: (target: string) => Promise<{ copied: number; skipped: number }>;
  onLibraryChanged: () => Promise<void> | void;
  onFolderApplied?: (folder: string | null) => void;
  onRunWelcomeGuide: () => void;
  onOpenHelp: (topicId?: string) => void;
}

const THEMES: Array<{ id: ThemeId; labelKey: 'settings.themeDefault' | 'settings.themeBlack' | 'settings.themePink'; dotClass: string }> = [
  { id: 'default', labelKey: 'settings.themeDefault', dotClass: 'bg-[#312e81] ring-indigo-300' },
  { id: 'black', labelKey: 'settings.themeBlack', dotClass: 'bg-black ring-zinc-400' },
  { id: 'pink', labelKey: 'settings.themePink', dotClass: 'bg-pink-500 ring-pink-200' },
];

const LocalToolsPanel: React.FC<{
  onRunWelcomeGuide: () => void;
  onOpenHelp: (topicId?: string) => void;
}> = ({ onRunWelcomeGuide, onOpenHelp }) => {
  const { t } = useI18n();
  const [status, setStatus] = useState<LocalToolsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [installing, setInstalling] = useState<'ollama' | 'plamo' | 'voice' | null>(null);
  const [progress, setProgress] = useState<LocalToolProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [plamoSize, setPlamoSize] = useState<PlamoSize>('2b');

  const refresh = useCallback(async (): Promise<LocalToolsStatus | null> => {
    setLoading(true);
    try {
      const next = await window.aozoraApi.getLocalToolsStatus();
      setStatus(next);
      return next;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = window.aozoraApi.onLocalToolProgress?.((event) => {
      setProgress(event);
    });
    return () => {
      off?.();
    };
  }, [refresh]);

  const runInstall = async (target: 'ollama' | 'plamo' | 'voice') => {
    if (installing) return;
    setInstalling(target);
    setError(null);
    setProgress(null);
    try {
      const result =
        target === 'ollama'
          ? await window.aozoraApi.installOllamaApp()
          : target === 'plamo'
            ? await window.aozoraApi.installPlamoModel(plamoSize)
            : await window.aozoraApi.installLocalVoice(QWEN_MODEL_DEFAULT);
      if (!result.ok && !result.cancelled) {
        const detail = result.error ?? 'Unknown error';
        setError(t('welcome.installFailed', { error: detail }));
      }
      await refresh();
    } catch (err) {
      setError(
        t('welcome.installFailed', {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setInstalling(null);
      setProgress(null);
    }
  };

  const rows: Array<{ key: string; label: string; ok: boolean; detail: string }> = [
    {
      key: 'ollama',
      label: t('settings.statusOllama'),
      ok: Boolean(status?.ollama.installed),
      detail: !status
        ? ''
        : status.ollama.installed
          ? status.ollama.running
            ? t('settings.running')
            : t('settings.stopped')
          : t('settings.notInstalled'),
    },
    {
      key: 'plamo',
      label: t('settings.statusPlamo'),
      ok: Boolean(status?.plamoModels.length),
      detail: status?.plamoModels.length
        ? status.plamoModels.join(', ')
        : t('settings.notInstalled'),
    },
    {
      key: 'uv',
      label: t('settings.statusUv'),
      ok: Boolean(status?.uv),
      detail: status?.uv ? t('settings.installed') : t('settings.notInstalled'),
    },
    {
      key: 'mlx',
      label: t('settings.statusMlx'),
      ok: Boolean(status?.mlxAudio),
      detail: status?.mlxAudio ? t('settings.installed') : t('settings.notInstalled'),
    },
    {
      key: 'qwen',
      label: t('settings.statusQwen'),
      ok: Boolean(status?.qwenModelCached),
      detail: status?.qwenModelCached ? t('settings.installed') : t('settings.notInstalled'),
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-slate-400">{t('settings.localToolsDesc')}</p>

      <div className="space-y-1.5">
        {rows.map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2">
              {loading && !status ? (
                <Loader2 className="h-4 w-4 animate-spin text-slate-500" />
              ) : row.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <X className="h-4 w-4 shrink-0 text-rose-400" />
              )}
              <span className="text-xs font-semibold text-slate-200">{row.label}</span>
            </div>
            <span className="truncate text-[11px] text-slate-400">{row.detail || '…'}</span>
          </div>
        ))}
      </div>

      {installing && (
        <div className="space-y-1 rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3 text-xs text-indigo-200">
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{progress?.message ?? t('welcome.downloading')}</span>
            {typeof progress?.percent === 'number' && <span>{progress.percent}%</span>}
          </div>
        </div>
      )}
      {error && <p className="text-xs leading-relaxed text-rose-300">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={installing !== null}
          onClick={() => void refresh()}
          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
        >
          {t('welcome.checkAgain')}
        </button>
        {status && !status.ollama.installed && (
          <button
            type="button"
            disabled={installing !== null}
            onClick={() => void runInstall('ollama')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {installing === 'ollama' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('settings.installOllama')}
          </button>
        )}
        {status && status.plamoModels.length === 0 && (
          <>
            <select
              value={plamoSize}
              onChange={(e) => setPlamoSize(e.target.value as PlamoSize)}
              disabled={installing !== null}
              aria-label={t('settings.plamoSize')}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            >
              <option value="2b">2B</option>
              <option value="8b">8B</option>
              <option value="31b">31B</option>
            </select>
            <button
              type="button"
              disabled={installing !== null}
              onClick={() => void runInstall('plamo')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {installing === 'plamo' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('settings.installPlamo')}
            </button>
          </>
        )}
        {status && (!status.uv || !status.mlxAudio || !status.qwenModelCached) && (
          <button
            type="button"
            disabled={installing !== null}
            onClick={() => void runInstall('voice')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {installing === 'voice' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('settings.installVoice')}
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenHelp('local-tools')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
        >
          <Download className="h-3.5 w-3.5" />
          {t('welcome.openLocalToolsHelp')}
        </button>
      </div>

      <div className="border-t border-slate-800 pt-4">
        <button
          type="button"
          onClick={onRunWelcomeGuide}
          className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25"
        >
          {t('help.runWelcome')}
        </button>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = (props) => {
  const {
    open,
    initialSection,
    onClose,
    displaySettings,
    onThemeChange,
    libraryBooks,
    onCopyBooksToFolder,
    onLibraryChanged,
    onFolderApplied,
    onRunWelcomeGuide,
    onOpenHelp,
  } = props;
  const { locale, setLocale, t } = useI18n();
  const [section, setSection] = useState<SettingsSection>('voices');

  useEffect(() => {
    if (!open) return;
    setSection(initialSection ?? 'voices');
  }, [open, initialSection]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const storage = useLibraryStorage({
    libraryBooks,
    onCopyBooksToFolder,
    onLibraryChanged,
    active: open && section === 'library',
    onFolderApplied,
  });

  if (!open) return null;

  const navItems: Array<{
    id: SettingsSection;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'voices', label: t('settings.voices'), icon: <Volume2 className="h-4 w-4" /> },
    { id: 'ai', label: t('settings.ai'), icon: <Sparkles className="h-4 w-4" /> },
    { id: 'reading', label: t('settings.reading'), icon: <Sliders className="h-4 w-4" /> },
    { id: 'library', label: t('settings.library'), icon: <FolderOpen className="h-4 w-4" /> },
    { id: 'appearance', label: t('settings.appearance'), icon: <Globe className="h-4 w-4" /> },
    { id: 'localTools', label: t('settings.localTools'), icon: <Download className="h-4 w-4" /> },
  ];

  const panelSection: SettingsPanelKey | null =
    section === 'voices' || section === 'ai' || section === 'reading' ? section : null;

  const theme = displaySettings.theme ?? 'default';

  return (
    <div
      data-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400">
              <Settings className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-slate-100">{t('settings.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('export.close')}
            title={t('export.close')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <nav className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-slate-800 p-2 sm:w-56">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  section === item.id
                    ? 'bg-indigo-600/25 text-indigo-200'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </nav>

          <div className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-6">
            <h3 className="mb-4 text-base font-semibold text-slate-100">
              {navItems.find((item) => item.id === section)?.label}
            </h3>
            {panelSection && (
              <SettingsPanels
                {...props}
                panel={panelSection}
              />
            )}

            {section === 'library' && (
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <FolderOpen className="h-4 w-4 text-indigo-400" />
                  <span>{t('libraryStorage.title')}</span>
                </div>
                <p className="break-all leading-relaxed text-slate-300">
                  {t('libraryStorage.current', {
                    path: storage.libraryFolder ?? t('libraryStorage.internal'),
                  })}
                </p>
                {storage.pendingCopyFolder ? (
                  <div className="space-y-2 rounded-lg border border-indigo-500/40 bg-indigo-950/30 p-3">
                    <p className="leading-relaxed text-slate-200">
                      {t('libraryStorage.copyConfirm', { count: libraryBooks.length })}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void storage.copyAndSetFolder(storage.pendingCopyFolder as string)}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
                      >
                        {t('libraryStorage.copy')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void storage.applyFolder(storage.pendingCopyFolder as string)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {t('libraryStorage.dontCopy')}
                      </button>
                    </div>
                  </div>
                ) : storage.confirmInternal ? (
                  <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-950/20 p-3">
                    <p className="leading-relaxed text-slate-200">
                      {t('libraryStorage.useInternalConfirm')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void storage.applyFolder(null)}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500"
                      >
                        {t('libraryStorage.confirm')}
                      </button>
                      <button
                        type="button"
                        onClick={() => storage.setConfirmInternal(false)}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {t('libraryStorage.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void storage.chooseFolder()}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
                    >
                      {t('home.change')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void window.aozoraApi.revealLibraryFolder()}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                    >
                      {t('libraryStorage.showInFinder')}
                    </button>
                    <button
                      type="button"
                      disabled={storage.libraryFolder === null}
                      onClick={() => {
                        storage.setCopyNotice(null);
                        storage.setConfirmInternal(true);
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t('libraryStorage.useInternal')}
                    </button>
                  </div>
                )}
                {storage.copyNotice && (
                  <p className="leading-relaxed text-slate-400">{storage.copyNotice}</p>
                )}
                <p className="leading-relaxed text-slate-400">{t('libraryStorage.tip')}</p>
              </div>
            )}

            {section === 'appearance' && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-300">
                    {t('settings.language')}
                  </label>
                  <select
                    value={locale}
                    onChange={(e) => setLocale(e.target.value as typeof locale)}
                    className="w-full max-w-xs rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {UI_LOCALES.map((loc) => (
                      <option key={loc.code} value={loc.code}>
                        {loc.nativeLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-300">{t('settings.theme')}</div>
                  <div className="flex flex-wrap gap-2">
                    {THEMES.map((item) => {
                      const selected = theme === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onThemeChange(item.id)}
                          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                            selected
                              ? 'border-indigo-500 bg-indigo-500/15 text-indigo-100'
                              : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-500 hover:text-slate-100'
                          }`}
                        >
                          <span
                            className={`h-5 w-5 rounded-full ring-2 ring-offset-2 ring-offset-slate-900 ${item.dotClass}`}
                          />
                          {t(item.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {section === 'localTools' && (
              <LocalToolsPanel onRunWelcomeGuide={onRunWelcomeGuide} onOpenHelp={onOpenHelp} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

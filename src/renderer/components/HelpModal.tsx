import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  FolderOpen,
  Heart,
  HelpCircle,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { LibraryBookSummary } from '@shared/types';
import { useI18n } from '../i18n';
import { getHelpTopics, searchHelpTopics, type HelpSection } from '../help/helpContent';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  onOpenExternalUrl: (url: string) => void;
  libraryBooks: LibraryBookSummary[];
  onLibraryChanged: () => Promise<void> | void;
  onCopyBooksToFolder: (target: string) => Promise<{ copied: number; skipped: number }>;
  onRunWelcomeGuide: () => void;
  initialTopic?: string | null;
}

function renderTextWithLinks(
  text: string,
  onOpenExternalUrl: (url: string) => void,
): React.ReactNode {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return parts.map((part, index) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <button
          key={index}
          type="button"
          onClick={() => onOpenExternalUrl(part)}
          className="break-all text-indigo-300 underline-offset-2 hover:underline"
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

const HelpSectionView: React.FC<{
  section: HelpSection;
  onOpenExternalUrl: (url: string) => void;
}> = ({ section, onOpenExternalUrl }) => (
  <div className="space-y-2">
    {section.heading && (
      <h4 className="text-[13px] font-semibold text-slate-100">{section.heading}</h4>
    )}
    {section.paragraphs.map((paragraph, index) => (
      <p key={index} className="leading-relaxed text-slate-300">
        {renderTextWithLinks(paragraph, onOpenExternalUrl)}
      </p>
    ))}
    {section.steps && section.steps.length > 0 && (
      <ol className="list-decimal space-y-1.5 pl-5 leading-relaxed text-slate-300">
        {section.steps.map((step, index) => (
          <li key={index}>{renderTextWithLinks(step, onOpenExternalUrl)}</li>
        ))}
      </ol>
    )}
    {section.code && section.code.length > 0 && (
      <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-indigo-200">
        <code>{section.code.join('\n')}</code>
      </pre>
    )}
  </div>
);

export const HelpModal: React.FC<HelpModalProps> = ({
  open,
  onClose,
  onOpenExternalUrl,
  libraryBooks,
  onLibraryChanged,
  onCopyBooksToFolder,
  onRunWelcomeGuide,
  initialTopic,
}) => {
  const { t, locale } = useI18n();
  const topics = useMemo(() => getHelpTopics(locale), [locale]);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('getting-started');
  const [libraryFolder, setLibraryFolder] = useState<string | null>(null);
  const [pendingCopyFolder, setPendingCopyFolder] = useState<string | null>(null);
  const [confirmInternal, setConfirmInternal] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedId(
      initialTopic && topics.some((topic) => topic.id === initialTopic)
        ? initialTopic
        : topics[0]?.id ?? 'getting-started',
    );
    setPendingCopyFolder(null);
    setConfirmInternal(false);
    setCopyNotice(null);
    void window.aozoraApi
      .getLibraryFolder()
      .then((folder) => setLibraryFolder(folder))
      .catch(() => setLibraryFolder(null));
    // initialTopic is only read when the modal opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const filteredTopics = searchHelpTopics(topics, query);
  const selectedTopic =
    filteredTopics.find((topic) => topic.id === selectedId) ?? filteredTopics[0] ?? null;

  const applyFolder = async (folder: string | null) => {
    await window.aozoraApi.setLibraryFolder(folder);
    setLibraryFolder(folder);
    setPendingCopyFolder(null);
    setConfirmInternal(false);
    await onLibraryChanged();
  };

  const handleChooseFolder = async () => {
    const chosen = await window.aozoraApi.chooseLibraryFolder();
    if (!chosen) return;
    setCopyNotice(null);
    if (libraryBooks.length > 0) {
      setPendingCopyFolder(chosen);
    } else {
      await applyFolder(chosen);
    }
  };

  const handleCopyAndSetFolder = async (folder: string) => {
    try {
      const result = await onCopyBooksToFolder(folder);
      await applyFolder(folder);
      setCopyNotice(t('libraryStorage.copied', { copied: result.copied, skipped: result.skipped }));
    } catch (err) {
      setCopyNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const supportCard = (
    <div className="space-y-2.5 rounded-xl border border-rose-500/35 bg-rose-950/20 p-4">
      <div className="flex items-center gap-2 font-bold text-rose-200">
        <Heart className="h-4 w-4 fill-rose-400 text-rose-400" />
        <span>{t('help.donateTitle')}</span>
      </div>
      <p className="leading-relaxed text-slate-300">{t('help.donateDesc')}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={() => onOpenExternalUrl('https://honnomirai.net/')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 font-semibold text-white shadow-sm transition hover:bg-rose-500"
        >
          <Heart className="h-3.5 w-3.5" />
          {t('help.donateButton')}
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onOpenExternalUrl('https://www.aozora.gr.jp/')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-medium text-slate-200 transition hover:bg-slate-700"
        >
          <BookOpen className="h-3.5 w-3.5 text-indigo-400" />
          {t('help.aozoraSiteButton')}
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
    </div>
  );

  const libraryStorageCard = (
    <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="flex items-center gap-1.5 font-semibold text-slate-200">
        <FolderOpen className="h-3.5 w-3.5 text-indigo-400" />
        <span>{t('libraryStorage.title')}</span>
      </div>
      <p className="break-all leading-relaxed text-slate-300">
        {t('libraryStorage.current', {
          path: libraryFolder ?? t('libraryStorage.internal'),
        })}
      </p>
      {pendingCopyFolder ? (
        <div className="space-y-2 rounded-lg border border-indigo-500/40 bg-indigo-950/30 p-3">
          <p className="leading-relaxed text-slate-200">
            {t('libraryStorage.copyConfirm', { count: libraryBooks.length })}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyAndSetFolder(pendingCopyFolder)}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
            >
              {t('libraryStorage.copy')}
            </button>
            <button
              type="button"
              onClick={() => void applyFolder(pendingCopyFolder)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
            >
              {t('libraryStorage.dontCopy')}
            </button>
          </div>
        </div>
      ) : confirmInternal ? (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-950/20 p-3">
          <p className="leading-relaxed text-slate-200">{t('libraryStorage.useInternalConfirm')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void applyFolder(null)}
              className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500"
            >
              {t('libraryStorage.confirm')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmInternal(false)}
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
            onClick={() => void handleChooseFolder()}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-500"
          >
            {t('libraryStorage.chooseFolder')}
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
            disabled={libraryFolder === null}
            onClick={() => {
              setCopyNotice(null);
              setConfirmInternal(true);
            }}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t('libraryStorage.useInternal')}
          </button>
        </div>
      )}
      {copyNotice && <p className="leading-relaxed text-slate-400">{copyNotice}</p>}
      <p className="leading-relaxed text-slate-400">{t('libraryStorage.tip')}</p>
    </div>
  );

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400">
              <HelpCircle className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-100">{t('help.title')}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="flex w-56 shrink-0 flex-col border-r border-slate-800">
            <div className="border-b border-slate-800 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('help.searchPlaceholder')}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {filteredTopics.length === 0 && (
                <p className="px-2 py-3 text-xs leading-relaxed text-slate-400">
                  {t('help.noResults')}
                </p>
              )}
              {filteredTopics.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setSelectedId(topic.id)}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                    selectedTopic?.id === topic.id
                      ? 'bg-indigo-600/25 font-semibold text-indigo-200'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                  }`}
                >
                  {topic.title}
                </button>
              ))}
            </nav>
          </div>

          <div className="min-w-0 flex-1 overflow-y-auto px-5 py-4 text-xs">
            {selectedTopic ? (
              <div className="space-y-5">
                <h2 className="text-base font-bold text-slate-100">{selectedTopic.title}</h2>
                {selectedTopic.id === 'credits' && supportCard}
                {selectedTopic.sections.map((section, index) => (
                  <HelpSectionView
                    key={index}
                    section={section}
                    onOpenExternalUrl={onOpenExternalUrl}
                  />
                ))}
                {selectedTopic.id === 'library' && libraryStorageCard}
              </div>
            ) : (
              <p className="text-slate-400">{t('help.noResults')}</p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onRunWelcomeGuide}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/25"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('help.runWelcome')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {t('export.close')}
          </button>
        </div>
      </div>
    </div>
  );
};

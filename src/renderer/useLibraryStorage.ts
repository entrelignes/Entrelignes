import { useEffect, useState } from 'react';
import type { LibraryBookSummary } from '@shared/types';
import { useI18n } from './i18n';

interface UseLibraryStorageOptions {
  libraryBooks: LibraryBookSummary[];
  onCopyBooksToFolder: (target: string) => Promise<{ copied: number; skipped: number }>;
  onLibraryChanged: () => Promise<void> | void;
  active: boolean;
  onBeforeFolderChange?: () => Promise<boolean | void>;
  onFolderApplied?: (folder: string | null) => void;
}

export function useLibraryStorage({
  libraryBooks,
  onCopyBooksToFolder,
  onLibraryChanged,
  active,
  onBeforeFolderChange,
  onFolderApplied,
}: UseLibraryStorageOptions) {
  const { t } = useI18n();
  const [libraryFolder, setLibraryFolder] = useState<string | null>(null);
  const [pendingCopyFolder, setPendingCopyFolder] = useState<string | null>(null);
  const [confirmInternal, setConfirmInternal] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    setPendingCopyFolder(null);
    setConfirmInternal(false);
    setCopyNotice(null);
    void window.aozoraApi
      .getLibraryFolder()
      .then((folder) => setLibraryFolder(folder))
      .catch(() => setLibraryFolder(null));
  }, [active]);

  const applyFolder = async (folder: string | null, opts?: { skipBeforeCheck?: boolean }) => {
    if (!opts?.skipBeforeCheck && onBeforeFolderChange) {
      const ok = await onBeforeFolderChange();
      if (ok === false) return;
    }
    await window.aozoraApi.setLibraryFolder(folder);
    setLibraryFolder(folder);
    setPendingCopyFolder(null);
    setConfirmInternal(false);
    onFolderApplied?.(folder);
    await onLibraryChanged();
  };

  const chooseFolder = async () => {
    const chosen = await window.aozoraApi.chooseLibraryFolder();
    if (!chosen) return;
    setCopyNotice(null);
    if (libraryBooks.length > 0) {
      setPendingCopyFolder(chosen);
    } else {
      await applyFolder(chosen);
    }
  };

  const copyAndSetFolder = async (folder: string) => {
    try {
      if (onBeforeFolderChange) {
        const ok = await onBeforeFolderChange();
        if (ok === false) return;
      }
      const result = await onCopyBooksToFolder(folder);
      await applyFolder(folder, { skipBeforeCheck: true });
      setCopyNotice(t('libraryStorage.copied', { copied: result.copied, skipped: result.skipped }));
    } catch (err) {
      setCopyNotice(err instanceof Error ? err.message : String(err));
    }
  };

  return {
    libraryFolder,
    pendingCopyFolder,
    confirmInternal,
    setConfirmInternal,
    copyNotice,
    setCopyNotice,
    applyFolder,
    chooseFolder,
    copyAndSetFolder,
  };
}

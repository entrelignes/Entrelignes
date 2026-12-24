export function shouldClearDocumentOnDelete(
  currentDocId: string | null | undefined,
  deletedId: string,
): boolean {
  return Boolean(currentDocId && currentDocId === deletedId);
}

export async function completeNewBookSplit(
  ids: readonly string[],
  actions: {
    refreshLibrary: () => Promise<void>;
    openBook: (id: string) => Promise<boolean>;
    openWizard: () => void;
  },
): Promise<boolean> {
  if (ids.length === 0) return false;
  await actions.refreshLibrary();
  const opened = await actions.openBook(ids[0]);
  if (opened) actions.openWizard();
  return opened;
}

export interface PendingNoteDraft {
  bookId: string;
  lang: string;
  text: string;
  savedText: string;
}

export function hasUnsavedNoteDraft(
  draft: PendingNoteDraft | null | undefined,
): draft is PendingNoteDraft {
  return Boolean(draft && draft.bookId && draft.lang && draft.text !== draft.savedText);
}

export async function flushNoteDraft(
  draft: PendingNoteDraft | null | undefined,
  write: (bookId: string, lang: string, text: string) => Promise<void>,
): Promise<boolean> {
  if (!hasUnsavedNoteDraft(draft)) return true;
  await write(draft.bookId, draft.lang, draft.text);
  return true;
}

export function shouldLeaveReaderAfterSave(notesOk: boolean, bookOk: boolean): boolean {
  return notesOk && bookOk;
}

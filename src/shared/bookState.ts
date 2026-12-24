export function shouldClearDocumentOnDelete(
  currentDocId: string | null | undefined,
  deletedId: string,
): boolean {
  return Boolean(currentDocId && currentDocId === deletedId);
}

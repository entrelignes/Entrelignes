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

export interface SaveStateSnapshot {
  document: unknown;
  characters: unknown;
  dictionary: unknown;
  characterVoiceMap: unknown;
  engine: unknown;
  voiceId: unknown;
  dialogueVoiceId: unknown;
  speedScale: unknown;
}

export function isBookStateUnchangedDuringSave(
  before: SaveStateSnapshot,
  after: SaveStateSnapshot,
): boolean {
  return (
    before.document === after.document &&
    before.characters === after.characters &&
    before.dictionary === after.dictionary &&
    before.characterVoiceMap === after.characterVoiceMap &&
    before.engine === after.engine &&
    before.voiceId === after.voiceId &&
    (before.dialogueVoiceId ?? null) === (after.dialogueVoiceId ?? null) &&
    (before.speedScale ?? 1) === (after.speedScale ?? 1)
  );
}

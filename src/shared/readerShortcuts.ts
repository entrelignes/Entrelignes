export interface ReaderShortcutContext {
  view: 'library' | 'reader';
  hasDocument: boolean;
  hasModal: boolean;
  allowInModal?: boolean;
}

export function isReaderShortcutActive(ctx: ReaderShortcutContext): boolean {
  if (ctx.view !== 'reader') return false;
  if (!ctx.hasDocument) return false;
  if (!ctx.allowInModal && ctx.hasModal) return false;
  return true;
}

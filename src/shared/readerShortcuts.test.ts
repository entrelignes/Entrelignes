import { describe, expect, it } from 'vitest';
import { isReaderShortcutActive } from './readerShortcuts';

describe('isReaderShortcutActive', () => {
  it('returns true only when in reader view with an open document and no modal', () => {
    expect(isReaderShortcutActive({ view: 'reader', hasDocument: true, hasModal: false })).toBe(true);
  });

  it('returns false on library home even when a document is still loaded in memory', () => {
    expect(isReaderShortcutActive({ view: 'library', hasDocument: true, hasModal: false })).toBe(false);
  });

  it('returns false when a modal is open', () => {
    expect(isReaderShortcutActive({ view: 'reader', hasDocument: true, hasModal: true })).toBe(false);
  });

  it('returns false when no document is loaded', () => {
    expect(isReaderShortcutActive({ view: 'reader', hasDocument: false, hasModal: false })).toBe(false);
  });

  it('allows Cmd+S in reader view when ignoreModal is true', () => {
    expect(
      isReaderShortcutActive({
        view: 'reader',
        hasDocument: true,
        hasModal: true,
        allowInModal: true,
      }),
    ).toBe(true);
    expect(
      isReaderShortcutActive({
        view: 'library',
        hasDocument: true,
        hasModal: false,
        allowInModal: true,
      }),
    ).toBe(false);
  });
});

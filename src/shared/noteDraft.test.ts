import { describe, expect, it, vi } from 'vitest';
import {
  flushNoteDraft,
  hasUnsavedNoteDraft,
  shouldLeaveReaderAfterSave,
} from './noteDraft';

describe('noteDraft', () => {
  it('detects unsaved note edits only when text differs from savedText', () => {
    expect(hasUnsavedNoteDraft(null)).toBe(false);
    expect(
      hasUnsavedNoteDraft({ bookId: 'b1', lang: 'en', text: 'hello', savedText: 'hello' }),
    ).toBe(false);
    expect(
      hasUnsavedNoteDraft({ bookId: 'b1', lang: 'en', text: 'hello!', savedText: 'hello' }),
    ).toBe(true);
  });

  it('flushes dirty note drafts and skips clean ones', async () => {
    const write = vi.fn(async () => undefined);
    expect(
      await flushNoteDraft(
        { bookId: 'b1', lang: 'en', text: 'same', savedText: 'same' },
        write,
      ),
    ).toBe(true);
    expect(write).not.toHaveBeenCalled();

    expect(
      await flushNoteDraft(
        { bookId: 'b1', lang: 'en', text: 'edited', savedText: 'same' },
        write,
      ),
    ).toBe(true);
    expect(write).toHaveBeenCalledWith('b1', 'en', 'edited');
  });

  it('refuses to leave reader when saving book or notes failed', () => {
    expect(shouldLeaveReaderAfterSave(true, true)).toBe(true);
    expect(shouldLeaveReaderAfterSave(false, true)).toBe(false);
    expect(shouldLeaveReaderAfterSave(true, false)).toBe(false);
  });
});

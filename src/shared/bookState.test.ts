import { describe, expect, it } from 'vitest';
import {
  completeNewBookSplit,
  isBookStateUnchangedDuringSave,
  shouldClearDocumentOnDelete,
} from './bookState';

describe('shouldClearDocumentOnDelete', () => {
  it('clears the active document when the deleted book matches the open book', () => {
    expect(shouldClearDocumentOnDelete('book-a', 'book-a')).toBe(true);
    expect(shouldClearDocumentOnDelete('book-a', 'book-b')).toBe(false);
    expect(shouldClearDocumentOnDelete(null, 'book-a')).toBe(false);
    expect(shouldClearDocumentOnDelete(undefined, 'book-a')).toBe(false);
  });
});

describe('completeNewBookSplit', () => {
  it('refreshes the library before opening Part 1 so position saves recognize it', async () => {
    const order: string[] = [];
    await completeNewBookSplit(['part-1', 'part-2'], {
      refreshLibrary: async () => {
        order.push('refresh');
      },
      openBook: async (id) => {
        order.push(`open:${id}`);
        return true;
      },
      openWizard: () => {
        order.push('wizard');
      },
    });
    expect(order).toEqual(['refresh', 'open:part-1', 'wizard']);
  });

  it('does nothing when no parts were saved', async () => {
    const order: string[] = [];
    await completeNewBookSplit([], {
      refreshLibrary: async () => {
        order.push('refresh');
      },
      openBook: async () => {
        order.push('open');
        return true;
      },
      openWizard: () => {
        order.push('wizard');
      },
    });
    expect(order).toEqual([]);
  });
});

describe('isBookStateUnchangedDuringSave', () => {
  it('returns false if narrator voice, engine, dialogue voice, or speed changed mid-save', () => {
    const doc = { id: 'b1' };
    const characters: unknown[] = [];
    const dictionary: unknown[] = [];
    const characterVoiceMap = {};
    const snapshot = {
      document: doc,
      characters,
      dictionary,
      characterVoiceMap,
      engine: 'qwen-local',
      voiceId: 'qwen::ryan',
      dialogueVoiceId: null,
      speedScale: 1,
    };
    expect(isBookStateUnchangedDuringSave(snapshot, { ...snapshot })).toBe(true);
    expect(isBookStateUnchangedDuringSave(snapshot, { ...snapshot, voiceId: 'qwen::serena' })).toBe(
      false,
    );
    expect(isBookStateUnchangedDuringSave(snapshot, { ...snapshot, engine: 'edge-tts' })).toBe(
      false,
    );
    expect(
      isBookStateUnchangedDuringSave(snapshot, { ...snapshot, dialogueVoiceId: 'qwen::aiden' }),
    ).toBe(false);
    expect(isBookStateUnchangedDuringSave(snapshot, { ...snapshot, speedScale: 1.25 })).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import type { ScriptLine } from './types';
import { nextAudioScheduleStep, orderFromStart } from './preparation';

function line(index: number, translations?: Record<string, string>): ScriptLine {
  return {
    id: `l${index}`,
    index,
    type: 'narration',
    chapterIndex: 0,
    character: '',
    displayText: `line ${index}`,
    readingText: `line ${index}`,
    translations,
    isParagraphEnd: true,
  };
}

describe('orderFromStart', () => {
  it('returns lines from start to the end first, then the lines before it', () => {
    expect(orderFromStart(5, 2)).toEqual([2, 3, 4, 0, 1]);
    expect(orderFromStart(5, 0)).toEqual([0, 1, 2, 3, 4]);
    expect(orderFromStart(5, 4)).toEqual([4, 0, 1, 2, 3]);
  });

  it('falls back to natural order for invalid or out-of-range starts', () => {
    expect(orderFromStart(3, undefined)).toEqual([0, 1, 2]);
    expect(orderFromStart(3, -5)).toEqual([0, 1, 2]);
    expect(orderFromStart(3, 99)).toEqual([0, 1, 2]);
    expect(orderFromStart(0, 2)).toEqual([]);
  });
});

describe('nextAudioScheduleStep', () => {
  it('takes lines always when the original text is spoken', () => {
    const lines = [line(0), line(1)];
    expect(
      nextAudioScheduleStep({
        pending: [0, 1],
        lines,
        speechSource: 'original',
        translationLang: 'fr',
        translationRunning: false,
      }),
    ).toEqual({ action: 'process', position: 0 });
  });

  it('skips missing translations and waits while translation is still running', () => {
    const lines = [line(0), line(1, { fr: 'bonjour' })];
    expect(
      nextAudioScheduleStep({
        pending: [0, 1],
        lines,
        speechSource: 'translation',
        translationLang: 'fr',
        translationRunning: true,
      }),
    ).toEqual({ action: 'process', position: 1 });

    expect(
      nextAudioScheduleStep({
        pending: [0],
        lines,
        speechSource: 'translation',
        translationLang: 'fr',
        translationRunning: true,
      }),
    ).toEqual({ action: 'wait' });
  });

  it('drops lines that are still untranslated once translation has finished', () => {
    const lines = [line(0), line(1, { fr: 'bonjour' })];
    expect(
      nextAudioScheduleStep({
        pending: [0],
        lines,
        speechSource: 'translation',
        translationLang: 'fr',
        translationRunning: false,
      }),
    ).toEqual({ action: 'skip', positions: [0] });
  });
});

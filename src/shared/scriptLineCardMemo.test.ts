import { describe, expect, it } from 'vitest';
import { areScriptLineCardPropsEqual, type ScriptLineCardMemoProps } from './scriptLineCardMemo';

function makeBaseProps(): ScriptLineCardMemoProps {
  const onBookmarkClick = () => {};
  const onPlayLineRepeat = () => {};
  return {
    lite: false,
    bookmark: null,
    isHighlighted: false,
    bookmarkPopover: null,
    liteSize: undefined,
    line: { id: 'l1' },
    dictionary: [],
    preparedDictionary: null,
    tokens: undefined,
    characters: [],
    characterEntry: undefined,
    displaySettings: {},
    effectiveReadingMode: 'furigana',
    japaneseBook: true,
    bookLang: 'ja',
    fontPx: { body: 18 },
    translationCssFont: 'sans-serif',
    isPlaying: false,
    practiceMode: 'off',
    practiceRemaining: null,
    practicePause: null,
    onPlayLineRepeat,
    onBookmarkClick,
    isSynthesizing: false,
    isFindActive: false,
    isFindMatched: false,
    shownLangs: [],
    translatingLangs: [],
    editingTranslationLang: '',
    isEditingReading: false,
    readingDraft: '',
    isEditingTranslation: false,
    translationDraft: '',
  };
}

describe('areScriptLineCardPropsEqual', () => {
  it('returns true when all compared props are identical', () => {
    const props = makeBaseProps();
    expect(areScriptLineCardPropsEqual(props, { ...props })).toBe(true);
  });

  it('re-renders when japaneseBook changes', () => {
    const prev = makeBaseProps();
    const next = { ...prev, japaneseBook: false };
    expect(areScriptLineCardPropsEqual(prev, next)).toBe(false);
  });

  it('re-renders when bookLang changes', () => {
    const prev = makeBaseProps();
    const next = { ...prev, bookLang: 'fr' };
    expect(areScriptLineCardPropsEqual(prev, next)).toBe(false);
  });

  it('re-renders when effectiveReadingMode changes', () => {
    const prev = makeBaseProps();
    const next = { ...prev, effectiveReadingMode: 'plain' };
    expect(areScriptLineCardPropsEqual(prev, next)).toBe(false);
  });

  it('re-renders when onBookmarkClick changes', () => {
    const prev = makeBaseProps();
    const next = { ...prev, onBookmarkClick: () => {} };
    expect(areScriptLineCardPropsEqual(prev, next)).toBe(false);
  });
});

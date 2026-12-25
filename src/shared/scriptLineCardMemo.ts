export interface ScriptLineCardMemoProps {
  lite?: boolean;
  bookmark?: unknown;
  isHighlighted?: boolean;
  bookmarkPopover?: unknown;
  liteSize?: number;
  line: unknown;
  dictionary: unknown;
  preparedDictionary: unknown;
  tokens?: unknown;
  characters: unknown;
  characterEntry?: unknown;
  displaySettings: unknown;
  effectiveReadingMode: unknown;
  japaneseBook: boolean;
  bookLang: string;
  fontPx: unknown;
  translationCssFont: string;
  isPlaying: boolean;
  practiceMode: unknown;
  practiceRemaining: number | null;
  practicePause: unknown;
  onPlayLineRepeat: unknown;
  onBookmarkClick?: unknown;
  isSynthesizing: boolean;
  isFindActive: boolean;
  isFindMatched: boolean;
  shownLangs: unknown;
  translatingLangs: unknown;
  editingTranslationLang: string;
  isEditingReading: boolean;
  readingDraft: string;
  isEditingTranslation: boolean;
  translationDraft: string;
}

export function areScriptLineCardPropsEqual(
  prev: ScriptLineCardMemoProps,
  next: ScriptLineCardMemoProps,
): boolean {
  return (
    prev.lite === next.lite &&
    prev.bookmark === next.bookmark &&
    prev.isHighlighted === next.isHighlighted &&
    prev.bookmarkPopover === next.bookmarkPopover &&
    prev.liteSize === next.liteSize &&
    prev.line === next.line &&
    prev.dictionary === next.dictionary &&
    prev.preparedDictionary === next.preparedDictionary &&
    prev.tokens === next.tokens &&
    prev.characters === next.characters &&
    prev.characterEntry === next.characterEntry &&
    prev.displaySettings === next.displaySettings &&
    prev.effectiveReadingMode === next.effectiveReadingMode &&
    prev.japaneseBook === next.japaneseBook &&
    prev.bookLang === next.bookLang &&
    prev.fontPx === next.fontPx &&
    prev.translationCssFont === next.translationCssFont &&
    prev.isPlaying === next.isPlaying &&
    prev.practiceMode === next.practiceMode &&
    prev.practiceRemaining === next.practiceRemaining &&
    prev.practicePause === next.practicePause &&
    prev.onPlayLineRepeat === next.onPlayLineRepeat &&
    prev.onBookmarkClick === next.onBookmarkClick &&
    prev.isSynthesizing === next.isSynthesizing &&
    prev.isFindActive === next.isFindActive &&
    prev.isFindMatched === next.isFindMatched &&
    prev.shownLangs === next.shownLangs &&
    prev.translatingLangs === next.translatingLangs &&
    prev.editingTranslationLang === next.editingTranslationLang &&
    prev.isEditingReading === next.isEditingReading &&
    prev.readingDraft === next.readingDraft &&
    prev.isEditingTranslation === next.isEditingTranslation &&
    prev.translationDraft === next.translationDraft
  );
}

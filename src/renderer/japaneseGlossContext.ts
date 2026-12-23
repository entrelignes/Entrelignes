import { createContext } from 'react';

/** Language of the word meanings in Japanese books, with its dictionary once loaded. */
export const JapaneseGlossContext = createContext<{
  lang: string;
  glosses: Record<string, string> | null;
}>({ lang: 'en', glosses: null });

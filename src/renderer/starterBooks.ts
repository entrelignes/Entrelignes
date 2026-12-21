import type { AozoraCatalogItem } from '@shared/types';

export interface StarterBook {
  id: string;
  kind: 'gutenberg' | 'aozora';
  language: string;
  languageLabel: string;
  title: string;
  author: string;
  gutenbergId?: number;
  aozoraKeyword?: string;
}

export const STARTER_BOOKS: StarterBook[] = [
  {
    id: 'happy-prince',
    kind: 'gutenberg',
    language: 'en',
    languageLabel: 'English',
    title: 'The Happy Prince',
    author: 'Oscar Wilde',
    gutenbergId: 902,
  },
  {
    id: 'perrault-contes',
    kind: 'gutenberg',
    language: 'fr',
    languageLabel: 'Français',
    title: 'Histoires ou contes du temps passé',
    author: 'Charles Perrault',
    gutenbergId: 20972,
  },
  {
    id: 'grimm-1',
    kind: 'gutenberg',
    language: 'de',
    languageLabel: 'Deutsch',
    title: 'Märchen der Gebrüder Grimm 1',
    author: 'Brüder Grimm',
    gutenbergId: 20050,
  },
  {
    id: 'platero',
    kind: 'gutenberg',
    language: 'es',
    languageLabel: 'Español',
    title: 'Platero y yo',
    author: 'Juan Ramón Jiménez',
    gutenbergId: 9980,
  },
  {
    id: 'chumon-no-oi-ryoriten',
    kind: 'aozora',
    language: 'ja',
    languageLabel: '日本語',
    title: '『注文の多い料理店』',
    author: '宮沢賢治',
    aozoraKeyword: '注文の多い料理店',
  },
];

export function gutenbergStarterUrl(id: number): string {
  return `https://www.gutenberg.org/ebooks/${id}.epub3.images`;
}

function normalizeStarterText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function orderStarterBooks(locale: string): StarterBook[] {
  const uiLanguage = locale.split('-')[0]?.toLowerCase() ?? 'en';
  return [
    ...STARTER_BOOKS.filter((book) => book.language === uiLanguage),
    ...STARTER_BOOKS.filter((book) => book.language !== uiLanguage),
  ];
}

export function findAozoraStarterItem(
  items: AozoraCatalogItem[],
  title: string,
  author: string,
): AozoraCatalogItem | null {
  const wantedTitle = normalizeStarterText(title);
  const wantedAuthor = normalizeStarterText(author);
  return (
    items.find(
      (item) =>
        normalizeStarterText(item.title).includes(wantedTitle) &&
        normalizeStarterText(item.author).includes(wantedAuthor),
    ) ?? null
  );
}

export function aozoraStarterUrl(item: AozoraCatalogItem): string {
  return item.xhtmlUrl || item.textZipUrl || item.cardUrl;
}

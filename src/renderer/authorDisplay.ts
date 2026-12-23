export const UNKNOWN_AUTHOR = '著者不明';

type TranslateUnknownAuthor = (key: 'home.unknownAuthor') => string;

export function isUnknownAuthor(author: string | null | undefined): boolean {
  const value = (author ?? '').trim();
  return value === '' || value === UNKNOWN_AUTHOR;
}

export function displayedAuthor(
  author: string | null | undefined,
  t: TranslateUnknownAuthor,
): string {
  return isUnknownAuthor(author) ? t('home.unknownAuthor') : (author as string);
}

export function editableAuthor(author: string | null | undefined): string {
  return isUnknownAuthor(author) ? '' : (author as string);
}

export function storedAuthor(input: string): string {
  const value = input.trim();
  return value === '' ? UNKNOWN_AUTHOR : value;
}

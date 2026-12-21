import { describe, expect, it } from 'vitest';
import {
  aozoraStarterUrl,
  findAozoraStarterItem,
  gutenbergStarterUrl,
  orderStarterBooks,
  STARTER_BOOKS,
} from './starterBooks';

describe('starterBooks', () => {
  it('puts the current UI language first and falls back to English first for other languages', () => {
    expect(orderStarterBooks('fr-FR')[0]?.language).toBe('fr');
    expect(orderStarterBooks('ja')[0]?.language).toBe('ja');
    expect(orderStarterBooks('en')[0]?.language).toBe('en');
    expect(orderStarterBooks('en-US')).toHaveLength(STARTER_BOOKS.length);
    expect(orderStarterBooks('zh')[0]?.language).toBe('en');
  });

  it('builds the Gutenberg EPUB3 image URL', () => {
    expect(gutenbergStarterUrl(902)).toBe('https://www.gutenberg.org/ebooks/902.epub3.images');
  });

  it('finds the Aozora starter book by normalized title and author', () => {
    const item = findAozoraStarterItem(
      [
        {
          workId: 'other',
          title: '注文の多い料理店',
          titleReading: '',
          author: '別の作者',
          authorReading: '',
          orthography: '新字新仮名',
          copyrighted: false,
          cardUrl: 'https://example.test/other',
        },
        {
          workId: 'target',
          title: '注文の多い料理店',
          titleReading: '',
          author: '宮沢賢治',
          authorReading: '',
          orthography: '新字新仮名',
          copyrighted: false,
          cardUrl: 'https://example.test/card',
          xhtmlUrl: 'https://example.test/xhtml',
        },
      ],
      '『注文の多い料理店』',
      '宮沢賢治',
    );
    expect(item?.workId).toBe('target');
    expect(aozoraStarterUrl(item!)).toBe('https://example.test/xhtml');
  });
});

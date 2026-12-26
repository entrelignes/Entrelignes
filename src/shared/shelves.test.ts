import { describe, expect, it } from 'vitest';
import { friendlyFolder, shelfTabs } from './shelves';

describe('shelfTabs', () => {
  it('shows nothing when no subfolder exists', () => {
    expect(shelfTabs([{}, {}], [])).toEqual([]);
  });
  it('lists all, each shelf (empty ones too) and the books on no shelf', () => {
    expect(shelfTabs([{ shelf: 'Read' }, {}, { shelf: 'Kids/Read' }], ['Kids', 'Kids/Read', 'New', 'Read'])).toEqual([
      { shelf: null, count: 3 },
      { shelf: 'Kids/Read', count: 1 },
      { shelf: 'New', count: 0 },
      { shelf: 'Read', count: 1 },
      { shelf: '', count: 1 },
    ]);
  });
});

describe('friendlyFolder', () => {
  it('names iCloud Drive and the home folder', () => {
    expect(friendlyFolder('/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Books')).toBe('iCloud Drive/Books');
    expect(friendlyFolder('/Users/me/Documents/Books')).toBe('~/Documents/Books');
    expect(friendlyFolder('/Volumes/Disk/Books')).toBe('/Volumes/Disk/Books');
  });
});

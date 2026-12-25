import { describe, expect, it } from 'vitest';
import { firstVisibleLine } from './visibleLine';

const at = (starts: number[], scrolled: number) => (i: number) => starts[i] - scrolled;

describe('firstVisibleLine', () => {
  const even = Array.from({ length: 1000 }, (_, i) => i * 100);

  it('finds the first line that begins on the screen', () => {
    expect(firstVisibleLine(1000, at(even, 0), 0, 800)).toBe(0);
    expect(firstVisibleLine(1000, at(even, 45_030), 0, 800)).toBe(451);
    expect(firstVisibleLine(1000, at(even, 45_000), 0, 800)).toBe(450);
  });

  it('keeps a long paragraph that fills the screen', () => {
    const starts = [0, 100, 3000];
    expect(firstVisibleLine(3, at(starts, 1000), 0, 800)).toBe(1);
  });

  it('gives the last line when scrolled past every beginning', () => {
    expect(firstVisibleLine(3, at([0, 100, 200], 900), 0, 800)).toBe(2);
  });

  it('gives nothing for an empty book, a closed view or a missing line', () => {
    expect(firstVisibleLine(0, () => 0, 0, 800)).toBeNull();
    expect(firstVisibleLine(3, () => 0, 0, 0)).toBeNull();
    expect(firstVisibleLine(3, () => null, 0, 800)).toBeNull();
  });
});

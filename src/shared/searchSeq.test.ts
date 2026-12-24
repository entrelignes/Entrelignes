import { describe, expect, it } from 'vitest';
import { createSearchSequence } from './searchSeq';

describe('createSearchSequence', () => {
  it('invalidates an in-flight load-more call when a new search starts', () => {
    const seq = createSearchSequence();
    const firstSearch = seq.startNew();
    expect(seq.isCurrent(firstSearch)).toBe(true);

    // Load-more captures the active search sequence
    const loadMoreToken = seq.current();
    expect(seq.isCurrent(loadMoreToken)).toBe(true);

    // A new search starts before load-more resolves
    const secondSearch = seq.startNew();
    expect(seq.isCurrent(loadMoreToken)).toBe(false);
    expect(seq.isCurrent(firstSearch)).toBe(false);
    expect(seq.isCurrent(secondSearch)).toBe(true);
  });

  it('invalidates in-flight calls when reset/cleared', () => {
    const seq = createSearchSequence();
    const token = seq.startNew();
    seq.invalidate();
    expect(seq.isCurrent(token)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { isBookJobRunning } from './bookJobState';

describe('isBookJobRunning', () => {
  it('is false only when neither AI nor audio preparation is running', () => {
    expect(isBookJobRunning(false, false)).toBe(false);
    expect(isBookJobRunning(true, false)).toBe(true);
    expect(isBookJobRunning(false, true)).toBe(true);
    expect(isBookJobRunning(true, true)).toBe(true);
  });
});

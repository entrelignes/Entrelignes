import { describe, expect, it } from 'vitest';
import { shouldClearDocumentOnDelete } from './bookState';

describe('shouldClearDocumentOnDelete', () => {
  it('clears the active document when the deleted book matches the open book', () => {
    expect(shouldClearDocumentOnDelete('book-a', 'book-a')).toBe(true);
    expect(shouldClearDocumentOnDelete('book-a', 'book-b')).toBe(false);
    expect(shouldClearDocumentOnDelete(null, 'book-a')).toBe(false);
    expect(shouldClearDocumentOnDelete(undefined, 'book-a')).toBe(false);
  });
});

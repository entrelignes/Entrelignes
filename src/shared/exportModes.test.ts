import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lookupOwnRecord, resolveBookContentMode, resolveSrtMode } from './exportModes';

describe('exportModes (#47)', () => {
  it('falls back to original book content mode and srt mode when no translations exist', () => {
    expect(resolveBookContentMode('bilingual', [])).toBe('original');
    expect(resolveBookContentMode('translation', [])).toBe('original');
    expect(resolveBookContentMode('original', [])).toBe('original');
    expect(resolveBookContentMode('bilingual', ['en'])).toBe('bilingual');
    expect(resolveBookContentMode('translation', ['fr'])).toBe('translation');

    expect(resolveSrtMode('bilingual', [])).toBe('original');
    expect(resolveSrtMode('translation', [])).toBe('original');
    expect(resolveSrtMode('original', [])).toBe('original');
    expect(resolveSrtMode('bilingual', ['en'])).toBe('bilingual');
    expect(resolveSrtMode('translation', ['en'])).toBe('translation');
  });

  it('ignores Object.prototype keys in lookupOwnRecord', () => {
    const analyzed: Record<string, string[]> = { 走れ: ['はしれ'] };
    expect(lookupOwnRecord(analyzed, '走れ')).toEqual(['はしれ']);
    expect(lookupOwnRecord(analyzed, 'toString')).toBeUndefined();
    expect(lookupOwnRecord(analyzed, 'constructor')).toBeUndefined();
    expect(lookupOwnRecord(analyzed, '__proto__')).toBeUndefined();
  });

  it('catches errors in BookmarksPanel.saveEdit', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../renderer/components/BookmarksPanel.tsx'),
      'utf8',
    );
    const start = src.indexOf('const saveEdit = async');
    expect(start).toBeGreaterThan(-1);
    const end = src.indexOf('return (', start);
    const body = src.slice(start, end);
    expect(body).toContain('catch');
  });
});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SavedBookProject } from '../../src/shared/types';
import {
  deleteLibraryBook,
  listLibraryBooks,
  loadLibraryBook,
  sanitizeId,
  saveLibraryBook,
  updateLibraryBookPosition,
} from './libraryService';

describe('libraryService', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('マイライブラリへの保存・一覧取得・読込・削除が一通り動作する', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-lib-test-'));
    tempDirs.push(dir);

    const project: SavedBookProject = {
      id: 'book-melos',
      savedAt: new Date().toISOString(),
      document: {
        id: 'book-melos',
        title: '走れメロス',
        author: '太宰 治',
        sourceType: 'sample',
        chapters: [{ index: 1, title: '一', startLineIndex: 0 }],
        lines: [
          {
            id: 'line-0',
            index: 0,
            type: 'dialogue',
            chapterIndex: 1,
            character: 'メロス',
            displayText: '「呆れた王だ。」',
            readingText: '「あきれた王だ。」',
            translations: { en: 'What an absurd king.' },
            isParagraphEnd: true,
          },
        ],
      },
      characters: [{ name: 'メロス', gender: 'male', lineCount: 1 }],
      characterVoiceMap: { メロス: '3' },
      dictionary: [{ id: 'd1', surface: '王', reading: 'おう' }],
      engine: 'voicevox',
      voiceId: '3',
      dialogueVoiceId: null,
    };

    const summary = await saveLibraryBook(dir, project);
    expect(summary.title).toBe('走れメロス');
    expect(summary.translatedLangs).toEqual(['en']);
    expect(summary.characterCount).toBe(1);

    const list = await listLibraryBooks(dir);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('book-melos');

    const loaded = await loadLibraryBook(dir, 'book-melos');
    expect(loaded.characterVoiceMap).toEqual({ メロス: '3' });
    expect(loaded.dictionary).toHaveLength(1);

    await deleteLibraryBook(dir, 'book-melos');
    expect(await listLibraryBooks(dir)).toHaveLength(0);
  });

  it('再生位置だけを更新でき、本の中身は壊れない', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-lib-test-'));
    tempDirs.push(dir);
    const project: SavedBookProject = {
      id: 'book-pos',
      savedAt: new Date().toISOString(),
      document: {
        id: 'book-pos',
        title: '走れメロス',
        author: '太宰 治',
        sourceType: 'sample',
        chapters: [],
        lines: [],
      },
      characters: [],
      characterVoiceMap: {},
      dictionary: [],
      engine: 'voicevox',
      voiceId: '3',
      lastLineIndex: 3,
    };
    await saveLibraryBook(dir, project);
    await updateLibraryBookPosition(dir, 'book-pos', 42);
    const loaded = await loadLibraryBook(dir, 'book-pos');
    expect(loaded.lastLineIndex).toBe(42);
    expect(loaded.document.title).toBe('走れメロス');
    // 読まずに保存しても位置は消えない
    const { lastLineIndex: _ignored, ...withoutPosition } = project;
    await saveLibraryBook(dir, withoutPosition);
    expect((await loadLibraryBook(dir, 'book-pos')).lastLineIndex).toBe(42);
    // 無い本・不正な位置では何も起きない
    await updateLibraryBookPosition(dir, 'no-such-book', 1);
    await updateLibraryBookPosition(dir, 'book-pos', -1);
    expect((await loadLibraryBook(dir, 'book-pos')).lastLineIndex).toBe(42);
  });

  it('aligns document.id with sanitized project.id on save and on loading legacy books', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-lib-id-'));
    tempDirs.push(dir);
    const project: SavedBookProject = {
      id: 'my.book',
      savedAt: new Date().toISOString(),
      document: {
        id: 'my.book',
        title: 'Dot Book',
        author: 'Author',
        sourceType: 'sample',
        chapters: [],
        lines: [],
      },
      characters: [],
      characterVoiceMap: {},
      dictionary: [],
      engine: 'voicevox',
      voiceId: '3',
    };
    const summary = await saveLibraryBook(dir, project);
    const safeId = sanitizeId('my.book');
    expect(summary.id).toBe(safeId);
    const loaded = await loadLibraryBook(dir, safeId);
    expect(loaded.id).toBe(safeId);
    expect(loaded.document.id).toBe(safeId);

    // Legacy file already on disk where project.id was sanitized but document.id was not.
    const legacy = { ...loaded, document: { ...loaded.document, id: 'my.book' } };
    await fs.writeFile(path.join(dir, `${safeId}.json`), JSON.stringify(legacy, null, 2), 'utf-8');
    const reopened = await loadLibraryBook(dir, safeId);
    expect(reopened.id).toBe(safeId);
    expect(reopened.document.id).toBe(safeId);
  });
});

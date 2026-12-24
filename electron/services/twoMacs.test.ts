import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SavedBookProject } from '../../src/shared/types';
import {
  isBookChangedInFolder,
  loadBookFromFolder,
  refreshBookFromFolder,
  saveBookToFolder,
} from './bookFolderStore';

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});
const temp = async (name: string) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `two-macs-${name}-`));
  dirs.push(dir);
  return dir;
};

const makeBook = (): SavedBookProject =>
  ({
    id: 'book',
    savedAt: '2026-01-01T00:00:00.000Z',
    document: {
      id: 'book',
      title: 'Livre',
      author: 'A',
      sourceType: 'sample',
      language: 'fr',
      chapters: [],
      lines: [0, 1, 2].map((i) => ({
        id: `l${i}`,
        index: i,
        type: 'narration',
        chapterIndex: 0,
        character: '',
        displayText: `ligne ${i}`,
        readingText: `ligne ${i}`,
        isParagraphEnd: true,
      })),
    },
    characters: [],
    characterVoiceMap: {},
    dictionary: [],
    engine: 'qwen-local',
    voiceId: 'qwen::ryan',
  }) as unknown as SavedBookProject;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const translate = (book: SavedBookProject, lang: string, texts: Record<number, string>) => {
  const next = clone(book);
  for (const [i, text] of Object.entries(texts)) {
    const line = next.document.lines[Number(i)];
    line.translations = { ...(line.translations ?? {}), [lang]: text };
  }
  return next;
};
const texts = (book: SavedBookProject, lang: string) =>
  book.document.lines.map((line) => line.translations?.[lang] ?? null);

async function setup() {
  const [library, laptop, studio] = [await temp('lib'), await temp('laptop'), await temp('studio')];
  await saveBookToFolder(library, makeBook(), { userDataDir: laptop });
  const open = (mac: string, ask?: never) => loadBookFromFolder(library, 'book', { userDataDir: mac, ask });
  const file = path.join(
    library,
    (await fs.readdir(library)).find((name) => name.startsWith('Livre'))!,
    'book.json',
  );
  return { library, laptop, studio, open, file };
}

describe('one book, two Macs', () => {
  it('a stale open book no longer erases the translation made on the other Mac', async () => {
    const { library, laptop, studio, open } = await setup();
    const onStudio = await open(studio);
    const onLaptop = await open(laptop);
    await saveBookToFolder(library, translate(onLaptop, 'ja', { 0: 'あ', 1: 'い', 2: 'う' }), {
      userDataDir: laptop,
    });
    // The Studio still has the old text and changes the voice, then saves.
    const ask = vi.fn();
    const saved = await saveBookToFolder(
      library,
      { ...onStudio, voiceId: 'qwen::serena' },
      { userDataDir: studio, ask },
    );
    expect(ask).not.toHaveBeenCalled();
    expect(texts(saved.merged!, 'ja')).toEqual(['あ', 'い', 'う']);
    const final = await open(laptop);
    expect(texts(final, 'ja')).toEqual(['あ', 'い', 'う']);
    expect(final.voiceId).toBe('qwen::serena');
  });

  it('combines two languages translated at the same time', async () => {
    const { library, laptop, studio, open } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    await saveBookToFolder(library, translate(a, 'en', { 0: 'one', 1: 'two' }), { userDataDir: laptop });
    await saveBookToFolder(library, translate(b, 'ja', { 1: 'に', 2: 'さん' }), { userDataDir: studio });
    const final = await open(laptop);
    expect(texts(final, 'en')).toEqual(['one', 'two', null]);
    expect(texts(final, 'ja')).toEqual([null, 'に', 'さん']);
  });

  it('asks only when the same line was changed differently, and keeps the other version', async () => {
    const { library, laptop, studio, open } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    await saveBookToFolder(library, translate(a, 'en', { 0: 'A', 1: 'same' }), { userDataDir: laptop });
    const ask = vi.fn(async () => 'theirs' as const);
    const saved = await saveBookToFolder(library, translate(b, 'en', { 0: 'B', 1: 'same', 2: 'new' }), {
      userDataDir: studio,
      ask,
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect((ask.mock.calls as unknown[][])[0][0]).toMatchObject({ lines: [0], other: [] });
    expect(texts(saved.merged!, 'en')).toEqual(['A', 'same', 'new']);
    const aside = await fs.readdir(path.join(library, '.trash', 'changed-on-two-macs'));
    expect(aside).toHaveLength(1);
  });

  it('successive saves of one Mac are never a conflict', async () => {
    const { library, laptop, open } = await setup();
    const ask = vi.fn();
    let book = await open(laptop);
    for (const text of ['x', 'y', 'z']) {
      const saved = await saveBookToFolder(library, translate(book, 'en', { 0: text }), {
        userDataDir: laptop,
        ask,
      });
      expect(saved.merged).toBeUndefined();
      book = { ...translate(book, 'en', { 0: text }), revision: saved.revision };
    }
    expect(ask).not.toHaveBeenCalled();
    expect(texts(await open(laptop), 'en')[0]).toBe('z');
  });

  it('shows the other Mac’s changes in the open book, without writing', async () => {
    const { library, laptop, studio, open, file } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    expect(await isBookChangedInFolder(library, 'book', b.revision!, studio)).toBe(false);
    await saveBookToFolder(library, translate(a, 'en', { 0: 'one' }), { userDataDir: laptop });
    expect(await isBookChangedInFolder(library, 'book', b.revision!, studio)).toBe(true);
    const before = await fs.readFile(file, 'utf-8');
    const refresh = await refreshBookFromFolder(library, b, { userDataDir: studio });
    expect(texts(refresh!.merged, 'en')[0]).toBe('one');
    expect(refresh!.needsSave).toBe(false);
    expect(await fs.readFile(file, 'utf-8')).toBe(before);
    const again = { ...refresh!.merged, revision: refresh!.revision };
    expect(await refreshBookFromFolder(library, again, { userDataDir: studio })).toBeNull();
  });

  it('recovers work that iCloud replaced with the other Mac’s file', async () => {
    const { library, laptop, studio, open, file } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    const start = await fs.readFile(file, 'utf-8');
    await saveBookToFolder(library, translate(a, 'en', { 0: 'laptop' }), { userDataDir: laptop });
    // The Studio had not received it yet: it saves over the old file, and its file wins.
    await fs.writeFile(file, start);
    await saveBookToFolder(library, translate(b, 'ja', { 1: 'studio' }), { userDataDir: studio });
    const final = await open(laptop);
    expect(texts(final, 'en')[0]).toBe('laptop');
    expect(texts(final, 'ja')[1]).toBe('studio');
    const onStudio = await open(studio);
    expect(texts(onStudio, 'en')[0]).toBe('laptop');
  });

  it('merges the second file that iCloud leaves beside book.json', async () => {
    const { library, laptop, studio, open, file } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    const start = await fs.readFile(file, 'utf-8');
    await saveBookToFolder(library, translate(a, 'en', { 0: 'laptop' }), { userDataDir: laptop });
    const fromLaptop = await fs.readFile(file, 'utf-8');
    await fs.writeFile(file, start);
    await saveBookToFolder(library, translate(b, 'ja', { 1: 'studio' }), { userDataDir: studio });
    const second = path.join(path.dirname(file), 'book 2.json');
    await fs.writeFile(second, fromLaptop);
    const onStudio = await open(studio);
    expect(texts(onStudio, 'en')[0]).toBe('laptop');
    expect(texts(onStudio, 'ja')[1]).toBe('studio');
    await expect(fs.stat(second)).rejects.toThrow();
  });

  it('respects an older version put back on purpose', async () => {
    const { library, laptop, open, file } = await setup();
    const a = await open(laptop);
    const backup = await fs.readFile(file, 'utf-8');
    await saveBookToFolder(library, translate(a, 'en', { 0: 'oops' }), { userDataDir: laptop });
    await fs.writeFile(file, backup);
    expect(texts(await open(laptop), 'en')[0]).toBeNull();
  });

  it('accepts a file written by the older version of the app', async () => {
    const { library, laptop, open, file } = await setup();
    const a = await open(laptop);
    const { revision: _r, history: _h, ...old } = translate(a, 'fr', { 2: 'vieux' });
    await fs.writeFile(file, JSON.stringify(old, null, 2));
    const saved = await saveBookToFolder(library, translate(a, 'en', { 0: 'new' }), {
      userDataDir: laptop,
    });
    expect(texts(saved.merged!, 'fr')[2]).toBe('vieux');
    expect(texts(saved.merged!, 'en')[0]).toBe('new');
  });

  it('merges instead of overwriting when a save arrives without a revision', async () => {
    const { library, laptop, studio, open } = await setup();
    const onLaptop = await open(laptop);
    await saveBookToFolder(library, translate(onLaptop, 'ja', { 0: 'あ' }), {
      userDataDir: laptop,
    });

    const withoutRev = translate(makeBook(), 'en', { 1: 'one' });
    delete withoutRev.revision;
    const ask = vi.fn();
    const saved = await saveBookToFolder(library, withoutRev, {
      userDataDir: studio,
      ask,
    });
    expect(ask).not.toHaveBeenCalled();
    expect(texts(saved.merged!, 'ja')).toEqual(['あ', null, null]);
    expect(texts(saved.merged!, 'en')).toEqual([null, 'one', null]);
  });

  it('asks instead of overwriting when a save without a revision conflicts with book.json', async () => {
    const { library, laptop, studio, open } = await setup();
    const onLaptop = await open(laptop);
    await saveBookToFolder(library, translate(onLaptop, 'en', { 0: 'from-laptop' }), {
      userDataDir: laptop,
    });

    const withoutRev = translate(makeBook(), 'en', { 0: 'from-studio' });
    delete withoutRev.revision;
    const ask = vi.fn(async () => 'theirs' as const);
    const saved = await saveBookToFolder(library, withoutRev, {
      userDataDir: studio,
      ask,
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(texts(saved.merged!, 'en')[0]).toBe('from-laptop');
    const aside = await fs.readdir(path.join(library, '.trash', 'changed-on-two-macs'));
    expect(aside).toHaveLength(1);
  });

  it('merges a conflict copy (book 2.json) even when no common ancestor copy exists', async () => {
    const { library, laptop, studio, open, file } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    const start = await fs.readFile(file, 'utf-8');
    await saveBookToFolder(library, translate(a, 'en', { 0: 'from-laptop' }), {
      userDataDir: laptop,
    });
    const fromLaptop = await fs.readFile(file, 'utf-8');
    await fs.writeFile(file, start);
    await saveBookToFolder(library, translate(b, 'ja', { 1: 'from-studio' }), {
      userDataDir: studio,
    });
    // Simulate a third Mac (or pruned local history) that has no cached common ancestor.
    const freshMac = await temp('fresh');
    const second = path.join(path.dirname(file), 'book 2.json');
    await fs.writeFile(second, fromLaptop);

    const opened = await open(freshMac);
    expect(texts(opened, 'en')[0]).toBe('from-laptop');
    expect(texts(opened, 'ja')[1]).toBe('from-studio');
    await expect(fs.stat(second)).rejects.toThrow();
  });

  it('gives each conflict copy moved to .trash/changed-on-two-macs a unique name', async () => {
    const { library, laptop, studio, open, file } = await setup();
    const a = await open(laptop);
    const b = await open(studio);
    const start = await fs.readFile(file, 'utf-8');
    await saveBookToFolder(library, translate(a, 'en', { 0: 'v1' }), { userDataDir: laptop });
    const firstConflict = await fs.readFile(file, 'utf-8');
    await fs.writeFile(file, start);
    await saveBookToFolder(library, translate(b, 'ja', { 1: 's1' }), { userDataDir: studio });
    const second = path.join(path.dirname(file), 'book 2.json');
    await fs.writeFile(second, firstConflict);
    await open(studio);

    // Second conflict copy with the same filename ("book 2.json") later.
    await fs.writeFile(second, firstConflict);
    await open(studio);

    const aside = await fs.readdir(path.join(library, '.trash', 'changed-on-two-macs'));
    expect(aside).toHaveLength(2);
  });
});

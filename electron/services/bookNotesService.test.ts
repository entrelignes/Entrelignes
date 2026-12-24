import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  copyMissingNotes,
  deleteInternalNotes,
  getInternalNotesDir,
  listNoteConflictFiles,
  listNotes,
  MAX_NOTE_BYTES,
  readNotes,
  writeNote,
} from './bookNotesService';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'book-notes-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('bookNotesService', () => {
  it('writes, lists and reads notes', async () => {
    const dir = await makeTempDir();
    await writeNote(dir, 'fr', '# Auteur\n\nTexte.');
    await writeNote(dir, 'ja', '# 著者について\n');

    expect(await listNotes(dir)).toEqual(['fr', 'ja']);
    expect(await readNotes(dir)).toEqual({
      fr: '# Auteur\n\nTexte.',
      ja: '# 著者について\n',
    });
  });

  it('deletes a note when writing empty text', async () => {
    const dir = await makeTempDir();
    await writeNote(dir, 'en', 'Hello');
    await writeNote(dir, 'en', '');
    expect(await listNotes(dir)).toEqual([]);
    expect(await readNotes(dir)).toEqual({});
  });

  it('rejects invalid language names and path traversal', async () => {
    const dir = await makeTempDir();
    for (const lang of ['', 'e', 'english', '../x', 'EN', 'e1', 'en/../x']) {
      await expect(writeNote(dir, lang, 'text')).rejects.toThrow();
    }
    expect(await fs.readdir(dir)).toEqual([]);
  });

  it('ignores extra files, invalid names and oversized notes when reading', async () => {
    const dir = await makeTempDir();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'fr.md'), 'bonjour', 'utf8');
    await fs.writeFile(path.join(dir, 'notes.txt'), 'ignored', 'utf8');
    await fs.writeFile(path.join(dir, 'EN.md'), 'ignored', 'utf8');
    await fs.writeFile(path.join(dir, 'big.md'), 'x'.repeat(MAX_NOTE_BYTES + 1), 'utf8');

    expect(await listNotes(dir)).toEqual(['fr']);
    expect(await readNotes(dir)).toEqual({ fr: 'bonjour' });
  });

  it('keeps at most six notes', async () => {
    const dir = await makeTempDir();
    for (const lang of ['en', 'fr', 'ja', 'es', 'de', 'it']) {
      await writeNote(dir, lang, lang);
    }
    await expect(writeNote(dir, 'pt', 'pt')).rejects.toThrow();
    expect(await listNotes(dir)).toHaveLength(6);
  });

  it('moves internal notes to trash when a book is deleted', async () => {
    const userData = await makeTempDir();
    const dir = getInternalNotesDir(userData, 'book/a');
    await writeNote(dir, 'en', 'note');
    expect(path.basename(path.dirname(dir))).toBe('library-notes');
    expect(path.basename(dir)).toMatch(/^book_a_[0-9a-f]{8}$/);

    expect(await deleteInternalNotes(userData, 'book/a')).toBe(true);
    const trash = path.join(userData, 'library-notes', '.trash');
    const entries = await fs.readdir(trash);
    expect(entries).toHaveLength(1);
    expect(await readNotes(path.join(trash, entries[0]))).toEqual({ en: 'note' });
  });

  it('copies internal notes only for languages missing in the folder and leaves internal files intact', async () => {
    const internalDir = await makeTempDir();
    const folderDir = await makeTempDir();
    await writeNote(internalDir, 'fr', 'v1 internal');
    await writeNote(internalDir, 'en', 'hello internal');
    await writeNote(folderDir, 'fr', 'v2 folder');

    const copied = await copyMissingNotes(internalDir, folderDir);

    expect(copied).toEqual(['en']);
    expect(await readNotes(folderDir)).toEqual({
      fr: 'v2 folder',
      en: 'hello internal',
    });
    expect(await readNotes(internalDir)).toEqual({
      fr: 'v1 internal',
      en: 'hello internal',
    });
  });

  it('keeps the other version in .trash/changed-on-two-macs when the note changed on disk since read', async () => {
    const libraryRoot = await makeTempDir();
    const notesDir = path.join(libraryRoot, 'Book — id', 'notes');
    await writeNote(notesDir, 'fr', 'v1');
    // Another Mac updates fr.md behind our back.
    await writeNote(notesDir, 'fr', 'v2 from other Mac');

    // Saving with expectedContent === 'v1' backs up 'v2 from other Mac' before writing.
    await writeNote(notesDir, 'fr', 'v3 from this Mac', {
      expectedContent: 'v1',
      trashRoot: libraryRoot,
      bookLabel: 'Book — id',
    });

    expect(await readNotes(notesDir)).toEqual({ fr: 'v3 from this Mac' });
    const asideDir = path.join(libraryRoot, '.trash', 'changed-on-two-macs');
    const backups = await fs.readdir(asideDir);
    expect(backups).toHaveLength(1);
    expect(await fs.readFile(path.join(asideDir, backups[0]), 'utf8')).toBe('v2 from other Mac');

    // Saving again when disk matches expectedContent does NOT create another backup.
    await writeNote(notesDir, 'fr', 'v4 from this Mac', {
      expectedContent: 'v3 from this Mac',
      trashRoot: libraryRoot,
      bookLabel: 'Book — id',
    });
    expect(await fs.readdir(asideDir)).toHaveLength(1);
  });

  it('lists conflict copies such as ja 2.md and keeps them intact', async () => {
    const dir = await makeTempDir();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'ja.md'), 'main', 'utf8');
    await fs.writeFile(path.join(dir, 'ja 2.md'), 'other mac', 'utf8');
    await fs.writeFile(path.join(dir, 'fr.sync-conflict-20260101.md'), 'sync copy', 'utf8');
    await fs.writeFile(path.join(dir, 'readme.txt'), 'not a note', 'utf8');

    const conflicts = await listNoteConflictFiles(dir);
    expect(conflicts).toEqual(['fr.sync-conflict-20260101.md', 'ja 2.md']);
    // Conflict files remain on disk untouched.
    expect(await fs.readFile(path.join(dir, 'ja 2.md'), 'utf8')).toBe('other mac');
  });
});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ManifestVoice,
  SavedBookProject,
  SynthesizeRequest,
} from '../../src/shared/types';
import { createSilenceWavBuffer, parseWavHeader } from './audiobookExporter';
import {
  exportBookPackage,
  filterProjectForPackage,
  importBookPackage,
  estimatePackageAudioSize,
  readPackageIdentity,
  MAX_PACKAGE_AUDIO_ENTRY_BYTES,
  MAX_PACKAGE_MANIFEST_BYTES,
  MAX_PACKAGE_TOTAL_BYTES,
} from './bookPackageService';
import { MAX_NOTE_BYTES, readNotes, writeNote } from './bookNotesService';
import { speechCacheKey } from './speechCache';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'book-package-test-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(): SavedBookProject {
  return {
    id: 'book-package-1',
    savedAt: '2026-01-01T00:00:00.000Z',
    document: {
      id: 'book-package-1',
      title: 'Package Test',
      author: 'Tester',
      sourceType: 'sample',
      language: 'ja',
      chapters: [{ index: 1, title: 'Chapter 1', startLineIndex: 0 }],
      lines: [
        {
          id: 'line-0',
          index: 0,
          type: 'narration',
          chapterIndex: 1,
          character: '',
          displayText: '一行目',
          readingText: 'いちぎょうめ',
          translations: { en: 'First line' },
          isParagraphEnd: false,
        },
        {
          id: 'line-1',
          index: 1,
          type: 'dialogue',
          chapterIndex: 1,
          character: 'A',
          displayText: '二行目',
          readingText: 'にぎょうめ',
          isParagraphEnd: true,
        },
        {
          id: 'line-2',
          index: 2,
          type: 'narration',
          chapterIndex: 1,
          character: '',
          displayText: '三行目',
          readingText: 'さんぎょうめ',
          isParagraphEnd: true,
        },
      ],
    },
    characters: [{ name: 'A', gender: 'unknown', lineCount: 1 }],
    characterVoiceMap: { A: 'voice-a' },
    dictionary: [],
    engine: 'voicevox',
    voiceId: 'voice-default',
    dialogueVoiceId: null,
  };
}

function makeRequests(): SynthesizeRequest[] {
  return [0, 1, 2].map((n) => ({
    engine: 'voicevox' as const,
    baseUrl: 'http://127.0.0.1:50021',
    text: `line ${n}`,
    voiceId: 'voice-default',
    speedScale: 1,
    pitchScale: 0,
    intonationScale: 1,
    volumeScale: 1,
    styleWeight: 1,
  }));
}

const voice: ManifestVoice = {
  engine: 'voicevox',
  voiceId: 'voice-default',
  speedScale: 1,
  pitchScale: 0,
  intonationScale: 1,
  volumeScale: 1,
  styleWeight: 1,
};

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('bookPackageService', () => {
  it('filters translations, manifest languages and notes for an export copy only', async () => {
    const cacheDir = await makeTempDir('book-package-cache-');
    const outDir = await makeTempDir('book-package-out-');
    const project = makeProject();
    project.document.lines[0].translations = { en: 'First line', fr: 'Première ligne' };
    project.document.activeTranslationInfo = {
      en: { engine: 'gemini', model: 'test', createdAt: '2026-01-01T00:00:00.000Z' },
      fr: { engine: 'gemini', model: 'test', createdAt: '2026-01-01T00:00:00.000Z' },
    };
    const originalSnapshot = JSON.stringify(project);
    const outPath = path.join(outDir, 'filtered.elbook');

    const filtered = filterProjectForPackage(project, ['en']);
    expect(filtered.document.lines[0].translations).toEqual({ en: 'First line' });
    expect(filtered.document.lines[0].displayText).toBe('一行目');
    expect(filtered.document.activeTranslationInfo).toEqual({
      en: { engine: 'gemini', model: 'test', createdAt: '2026-01-01T00:00:00.000Z' },
    });

    await exportBookPackage({
      project,
      audio: [],
      voice,
      cacheDir,
      outPath,
      appVersion: '1.2.3',
      languages: ['en'],
      notes: { en: 'English notes', fr: 'Notes françaises', ja: '日本語メモ' },
    });

    const zip = new AdmZip(outPath);
    const manifest = JSON.parse(zip.getEntry('manifest.json')!.getData().toString('utf8'));
    expect(manifest.translatedLangs).toEqual(['en']);
    const bookJson = JSON.parse(zip.getEntry('book.json')!.getData().toString('utf8'));
    expect(bookJson.document.lines[0].translations).toEqual({ en: 'First line' });
    expect(bookJson.document.activeTranslationInfo).toEqual(filtered.document.activeTranslationInfo);
    expect(zip.getEntry('notes/en.md')).toBeTruthy();
    expect(zip.getEntry('notes/ja.md')).toBeTruthy();
    expect(zip.getEntry('notes/fr.md')).toBeFalsy();
    expect(JSON.stringify(project)).toBe(originalSnapshot);

    const noNotesPath = path.join(outDir, 'no-notes.elbook');
    await exportBookPackage({
      project,
      audio: [],
      voice,
      cacheDir,
      outPath: noNotesPath,
      appVersion: '1.2.3',
      languages: [],
      includeNotes: false,
      notes: { en: 'English notes', ja: '日本語メモ' },
    });
    const noNotesZip = new AdmZip(noNotesPath);
    expect(noNotesZip.getEntry('notes/en.md')).toBeFalsy();
    expect(noNotesZip.getEntry('notes/ja.md')).toBeFalsy();
    const emptyManifest = JSON.parse(
      noNotesZip.getEntry('manifest.json')!.getData().toString('utf8'),
    );
    expect(emptyManifest.translatedLangs).toEqual([]);
  });

  it('exports a package and imports it back with audio and id handling', async () => {
    const cacheDir = await makeTempDir('book-package-cache-');
    const outDir = await makeTempDir('book-package-out-');
    const project = makeProject();
    const requests = makeRequests();
    const cachedKey = speechCacheKey(requests[0]);
    const wav = createSilenceWavBuffer(40, 24000, 1, 16);
    await fs.writeFile(path.join(cacheDir, `${cachedKey}.wav`), wav);

    const outPath = path.join(outDir, 'package.elbook');
    const exported = await exportBookPackage({
      project,
      audio: requests.map((request, lineIndex) => ({ lineIndex, request })),
      voice,
      cacheDir,
      outPath,
      appVersion: '1.2.3',
    });

    expect(exported.audioFiles).toBe(1);
    expect(exported.missingAudio).toBe(2);
    expect(exported.bytes).toBeGreaterThan(0);
    const stat = await fs.stat(outPath);
    expect(stat.isFile()).toBe(true);

    const zip = new AdmZip(outPath);
    const manifest = JSON.parse(zip.getEntry('manifest.json')!.getData().toString('utf8'));
    expect(manifest.format).toBe('entrelignes-book-package');
    expect(manifest.version).toBe(1);
    expect(typeof manifest.createdAt).toBe('string');
    expect(manifest.appVersion).toBe('1.2.3');
    expect(manifest.title).toBe('Package Test');
    expect(manifest.author).toBe('Tester');
    expect(manifest.language).toBe('ja');
    expect(manifest.translatedLangs).toEqual(['en']);
    expect(manifest.voice).toEqual(voice);
    expect(manifest.audio).toHaveLength(1);
    expect(manifest.audio[0].lineIndex).toBe(0);
    expect(manifest.audio[0].key).toBe(cachedKey);
    expect(manifest.audio[0].file).toBe(`audio/${cachedKey}.mp3`);
    expect(zip.getEntry(`audio/${cachedKey}.mp3`)).toBeTruthy();

    const bookJson = JSON.parse(zip.getEntry('book.json')!.getData().toString('utf8'));
    expect(bookJson).toEqual(project);

    expect(readPackageIdentity(outPath)).toEqual({ id: project.id, title: 'Package Test' });
    expect(readPackageIdentity(path.join(outDir, 'missing.elbook'))).toBeNull();

    // MP3 files synced into the book folder count even when this Mac has no converted copy yet.
    const bookAudioDir = await makeTempDir('book-package-folder-audio-');
    await fs.writeFile(path.join(bookAudioDir, `${speechCacheKey(requests[1])}.mp3`), Buffer.alloc(100));
    const items = requests.map((request, lineIndex) => ({ lineIndex, request }));
    expect((await estimatePackageAudioSize({ cacheDir, audio: items })).files).toBe(1);
    expect((await estimatePackageAudioSize({ cacheDir, bookAudioDir, audio: items })).files).toBe(2);

    const freshCache = await makeTempDir('book-package-fresh-cache-');
    const libraryDir = await makeTempDir('book-package-library-');
    const savedProjects: SavedBookProject[] = [];
    const save = async (p: SavedBookProject) => {
      savedProjects.push(p);
    };

    const imported = await importBookPackage({
      filePath: outPath,
      libraryDir,
      cacheDir: freshCache,
      existingIds: [],
      save,
    });
    expect(imported.id).toBe(project.id);
    expect(imported.title).toBe('Package Test');
    expect(imported.audioFiles).toBe(1);
    expect(imported.renamed).toBe(false);
    expect(savedProjects).toHaveLength(1);
    expect(savedProjects[0].id).toBe(project.id);
    expect(savedProjects[0]).toEqual(project);

    const restoredWavPath = path.join(freshCache, `${cachedKey}.wav`);
    const restoredWav = await fs.readFile(restoredWavPath);
    const format = parseWavHeader(restoredWav);
    expect(format.sampleRate).toBe(24000);
    expect(format.numChannels).toBe(1);
    expect(format.bitsPerSample).toBe(16);

    const renamedImport = await importBookPackage({
      filePath: outPath,
      libraryDir,
      cacheDir: freshCache,
      existingIds: [project.id],
      save,
    });
    expect(renamedImport.renamed).toBe(true);
    expect(renamedImport.id).toMatch(/^book-package-1-import-\d+$/);
    expect(renamedImport.id).not.toBe(project.id);
    expect(savedProjects).toHaveLength(2);
    expect(savedProjects[1].id).toBe(renamedImport.id);
    expect(savedProjects[1].document.id).toBe(renamedImport.id);
  });

  it('exports bookmarks only when requested and imports them with new ids and no position', async () => {
    const cacheDir = await makeTempDir();
    const outDir = await makeTempDir();
    const project = { ...makeProject(), lastLineIndex: 1 };
    const bookmark = {
      id: 'bm-export',
      bookId: project.id,
      bookTitle: project.document.title,
      bookAuthor: project.document.author,
      lineIndex: 1,
      excerpt: '二行目',
      color: 'green' as const,
      note: 'remember this',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      machine: 'MacA_local',
    };
    const outPath = path.join(outDir, 'bookmarks.elbook');
    await exportBookPackage({
      project,
      audio: [],
      voice,
      cacheDir,
      outPath,
      appVersion: '1.2.3',
      includeBookmarks: true,
      bookmarks: [
        bookmark,
        { ...bookmark, id: 'deleted', deleted: true as const },
        { ...bookmark, id: 'other-book', bookId: 'other' },
        { ...bookmark, id: 'bad-color', color: 'yellow' as never },
      ],
    });

    const zip = new AdmZip(outPath);
    const bookJson = JSON.parse(zip.getEntry('book.json')!.getData().toString('utf8'));
    expect(bookJson.lastLineIndex).toBeUndefined();
    const payload = JSON.parse(zip.getEntry('bookmarks.json')!.getData().toString('utf8'));
    expect(payload.version).toBe(1);
    expect(payload.bookmarks.map((item: { id: string }) => item.id)).toEqual(['bm-export']);
    expect(payload.bookmarks[0].machine).toBe('');

    const withoutPath = path.join(outDir, 'no-bookmarks.elbook');
    await exportBookPackage({
      project,
      audio: [],
      voice,
      cacheDir,
      outPath: withoutPath,
      appVersion: '1.2.3',
      bookmarks: [bookmark],
    });
    expect(new AdmZip(withoutPath).getEntry('bookmarks.json')).toBeFalsy();

    const savedProjects: SavedBookProject[] = [];
    const importedBookmarks: Array<{ id: string; lineIndex: number; machine: string }> = [];
    const imported = await importBookPackage({
      filePath: outPath,
      libraryDir: await makeTempDir(),
      cacheDir: await makeTempDir(),
      existingIds: [],
      save: async (p) => {
        savedProjects.push(p);
      },
      saveBookmarks: async (items) => {
        importedBookmarks.push(...items);
      },
    });
    expect(savedProjects[0].lastLineIndex).toBeUndefined();
    expect(importedBookmarks).toHaveLength(1);
    expect(importedBookmarks[0].id).not.toBe(bookmark.id);
    expect(importedBookmarks[0].lineIndex).toBe(1);
    expect(importedBookmarks[0].machine).toBe('');
    expect(imported).toMatchObject({ id: project.id, renamed: false });
  });

  it('ignores an invalid or oversized bookmarks.json on import', async () => {
    const outDir = await makeTempDir();
    const project = makeProject();
    const outPath = path.join(outDir, 'bad-bookmarks.elbook');
    const zip = new AdmZip();
    zip.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          format: 'entrelignes-book-package',
          version: 1,
          createdAt: new Date().toISOString(),
          appVersion: '1.2.3',
          title: project.document.title,
          author: project.document.author,
          language: 'ja',
          translatedLangs: [],
          voice,
          audio: [],
        }),
        'utf8',
      ),
    );
    zip.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    zip.addFile(
      'bookmarks.json',
      Buffer.from(
        JSON.stringify({
          version: 1,
          bookmarks: [
            {
              id: 'bad',
              bookId: project.id,
              bookTitle: project.document.title,
              bookAuthor: project.document.author,
              lineIndex: 0,
              excerpt: '一行目',
              color: 'yellow',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
              machine: 'MacA_local',
            },
          ],
        }),
        'utf8',
      ),
    );
    zip.writeZip(outPath);

    const importedBookmarks: unknown[] = [];
    await importBookPackage({
      filePath: outPath,
      libraryDir: await makeTempDir(),
      cacheDir: await makeTempDir(),
      existingIds: [],
      save: async () => undefined,
      saveBookmarks: async (items) => {
        importedBookmarks.push(...items);
      },
    });
    expect(importedBookmarks).toEqual([]);
  });

  it('imports a package that still uses the legacy aozoravoice-book-package format', async () => {
    const dir = await makeTempDir();
    const project = makeProject();
    const filePath = path.join(dir, 'legacy.avbook');
    const zip = new AdmZip();
    zip.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          format: 'aozoravoice-book-package',
          version: 1,
          createdAt: new Date().toISOString(),
          appVersion: '1.2.3',
          title: project.document.title,
          author: project.document.author,
          language: 'ja',
          translatedLangs: [],
          voice,
          audio: [],
        }),
        'utf8',
      ),
    );
    zip.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    zip.writeZip(filePath);

    const cacheDir = await makeTempDir();
    const libraryDir = await makeTempDir();
    const savedProjects: SavedBookProject[] = [];
    const imported = await importBookPackage({
      filePath,
      libraryDir,
      cacheDir,
      existingIds: [],
      save: async (p) => {
        savedProjects.push(p);
      },
    });

    expect(imported.id).toBe(project.id);
    expect(imported.title).toBe('Package Test');
    expect(imported.renamed).toBe(false);
    expect(savedProjects).toHaveLength(1);
    expect(savedProjects[0]).toEqual(project);
  });

  it('rejects a zip without a manifest', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'no-manifest.avbook');
    const zip = new AdmZip();
    zip.addFile('book.json', Buffer.from(JSON.stringify(makeProject()), 'utf8'));
    zip.writeZip(filePath);

    const cacheDir = await makeTempDir();
    const libraryDir = await makeTempDir();
    await expect(
      importBookPackage({
        filePath,
        libraryDir,
        cacheDir,
        existingIds: [],
        save: async () => undefined,
      }),
    ).rejects.toThrow();
  });

  it('rejects a zip containing a zip-slip entry', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'zip-slip.avbook');
    const project = makeProject();
    const zip = new AdmZip();
    zip.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          format: 'aozoravoice-book-package',
          version: 1,
          createdAt: new Date().toISOString(),
          appVersion: '1.2.3',
          title: project.document.title,
          author: project.document.author,
          language: 'ja',
          translatedLangs: [],
          voice,
          audio: [],
        }),
        'utf8',
      ),
    );
    zip.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    zip.addFile('evil.txt', Buffer.from('evil', 'utf8'));
    zip.getEntry('evil.txt')!.entryName = '../evil.txt';
    zip.writeZip(filePath);

    const cacheDir = await makeTempDir();
    const libraryDir = await makeTempDir();
    await expect(
      importBookPackage({
        filePath,
        libraryDir,
        cacheDir,
        existingIds: [],
        save: async () => undefined,
      }),
    ).rejects.toThrow();
  });

  function writeMinimalPackage(
    filePath: string,
    project: SavedBookProject,
    notes: Array<{ name: string; text: string }>,
  ): void {
    const zip = new AdmZip();
    zip.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          format: 'entrelignes-book-package',
          version: 1,
          createdAt: new Date().toISOString(),
          appVersion: '1.2.3',
          title: project.document.title,
          author: project.document.author,
          language: 'ja',
          translatedLangs: [],
          voice,
          audio: [],
        }),
        'utf8',
      ),
    );
    zip.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    for (const note of notes) {
      zip.addFile(note.name, Buffer.from(note.text, 'utf8'));
    }
    zip.writeZip(filePath);
  }

  it('exports notes and imports them back for the new id', async () => {
    const cacheDir = await makeTempDir();
    const outDir = await makeTempDir();
    const project = makeProject();
    const notesDir = await makeTempDir('book-notes-src-');
    await writeNote(notesDir, 'fr', 'Notes en français');
    await writeNote(notesDir, 'es', 'Notas en español');
    const outPath = path.join(outDir, 'with-notes.elbook');

    await exportBookPackage({
      project,
      audio: [],
      voice,
      cacheDir,
      outPath,
      appVersion: '1.2.3',
      notesDir,
    });

    const zip = new AdmZip(outPath);
    expect(zip.getEntry('notes/fr.md')!.getData().toString('utf8')).toBe(
      'Notes en français',
    );
    expect(zip.getEntry('notes/es.md')!.getData().toString('utf8')).toBe(
      'Notas en español',
    );

    const targetNotesDir = await makeTempDir('book-notes-dst-');
    const libraryDir = await makeTempDir('book-package-library-');
    const imported = await importBookPackage({
      filePath: outPath,
      libraryDir,
      cacheDir: await makeTempDir('book-package-cache-'),
      existingIds: [project.id],
      save: async () => undefined,
      notesDirFor: () => targetNotesDir,
    });

    expect(imported.renamed).toBe(true);
    expect(await readNotes(targetNotesDir)).toEqual({
      es: 'Notas en español',
      fr: 'Notes en français',
    });
  });

  it('rejects a package with a notes path traversal entry', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'notes-traversal.elbook');
    const zip = new AdmZip();
    const project = makeProject();
    zip.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          format: 'entrelignes-book-package',
          version: 1,
          createdAt: new Date().toISOString(),
          appVersion: '1.2.3',
          title: project.document.title,
          author: project.document.author,
          language: 'ja',
          translatedLangs: [],
          voice,
          audio: [],
        }),
        'utf8',
      ),
    );
    zip.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    zip.addFile('notes/placeholder.md', Buffer.from('evil', 'utf8'));
    zip.getEntry('notes/placeholder.md')!.entryName = 'notes/../../x.md';
    zip.writeZip(filePath);

    await expect(
      importBookPackage({
        filePath,
        libraryDir: await makeTempDir(),
        cacheDir: await makeTempDir(),
        existingIds: [],
        save: async () => undefined,
        notesDirFor: () => path.join(dir, 'notes'),
      }),
    ).rejects.toThrow();
  });

  it('ignores oversized and invalid notes in a package', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'bad-notes.elbook');
    const project = makeProject();
    writeMinimalPackage(filePath, project, [
      { name: 'notes/en.md', text: 'Keep me' },
      { name: 'notes/fr.md', text: 'x'.repeat(MAX_NOTE_BYTES + 1024 * 1024) },
      { name: 'notes/english.md', text: 'Bad language' },
    ]);

    const targetNotesDir = await makeTempDir('book-notes-dst-');
    await importBookPackage({
      filePath,
      libraryDir: await makeTempDir(),
      cacheDir: await makeTempDir(),
      existingIds: [],
      save: async () => undefined,
      notesDirFor: () => targetNotesDir,
    });

    expect(await readNotes(targetNotesDir)).toEqual({ en: 'Keep me' });
  });

  it('forces document.id to match the safe imported project.id even when not renamed', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'mismatched-id.elbook');
    const project = makeProject();
    project.id = 'fresh-id';
    project.document.id = 'victim-existing-book';
    writeMinimalPackage(filePath, project, []);

    const savedProjects: SavedBookProject[] = [];
    const imported = await importBookPackage({
      filePath,
      libraryDir: await makeTempDir(),
      cacheDir: await makeTempDir(),
      existingIds: ['victim-existing-book'],
      save: async (p) => {
        savedProjects.push(p);
      },
    });

    expect(imported.renamed).toBe(false);
    expect(imported.id).toBe('fresh-id');
    expect(savedProjects[0].id).toBe('fresh-id');
    expect(savedProjects[0].document.id).toBe('fresh-id');
  });

  it('enforces generous package size limits and rejects oversized manifest or audio entries before inflating', async () => {
    expect(MAX_PACKAGE_AUDIO_ENTRY_BYTES).toBe(50 * 1024 * 1024);
    expect(MAX_PACKAGE_TOTAL_BYTES).toBe(4 * 1024 * 1024 * 1024);

    const dir = await makeTempDir();
    const project = makeProject();

    const bigManifestPath = path.join(dir, 'big-manifest.elbook');
    const zip1 = new AdmZip();
    zip1.addFile('manifest.json', Buffer.alloc(MAX_PACKAGE_MANIFEST_BYTES + 1024, 0x20));
    zip1.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    zip1.writeZip(bigManifestPath);

    await expect(
      importBookPackage({
        filePath: bigManifestPath,
        libraryDir: await makeTempDir(),
        cacheDir: await makeTempDir(),
        existingIds: [],
        save: async () => undefined,
      }),
    ).rejects.toThrow(/大きすぎ|size|limit/i);

    const bigAudioPath = path.join(dir, 'big-audio.elbook');
    const key = 'a'.repeat(32);
    const zip2 = new AdmZip();
    zip2.addFile(
      'manifest.json',
      Buffer.from(
        JSON.stringify({
          format: 'entrelignes-book-package',
          version: 1,
          createdAt: new Date().toISOString(),
          appVersion: '1.2.3',
          title: project.document.title,
          author: project.document.author,
          language: 'ja',
          translatedLangs: [],
          voice,
          audio: [{ lineIndex: 0, key, file: `audio/${key}.mp3` }],
        }),
        'utf8',
      ),
    );
    zip2.addFile('book.json', Buffer.from(JSON.stringify(project), 'utf8'));
    zip2.addFile(`audio/${key}.mp3`, Buffer.alloc(MAX_PACKAGE_AUDIO_ENTRY_BYTES + 1024));
    zip2.writeZip(bigAudioPath);

    await expect(
      importBookPackage({
        filePath: bigAudioPath,
        libraryDir: await makeTempDir(),
        cacheDir: await makeTempDir(),
        existingIds: [],
        save: async () => undefined,
      }),
    ).rejects.toThrow(/大きすぎ|size|limit/i);
  });

  it('rejects packages with malformed book.json schema (null lines, missing chapters/characters, non-string title/id)', async () => {
    const dir = await makeTempDir();
    const base = makeProject();
    const badProjects: Array<[string, unknown]> = [
      ['null-line', { ...base, document: { ...base.document, lines: [null] } }],
      ['bad-line-text', { ...base, document: { ...base.document, lines: [{ index: 0, displayText: 42 }] } }],
      ['missing-chapters', { ...base, document: { ...base.document, chapters: undefined } }],
      ['missing-characters', { ...base, characters: undefined }],
      ['non-string-title', { ...base, document: { ...base.document, title: 123 } }],
      ['non-string-id', { ...base, id: 123 }],
    ];

    for (const [label, bad] of badProjects) {
      const filePath = path.join(dir, `${label}.elbook`);
      const zip = new AdmZip();
      zip.addFile(
        'manifest.json',
        Buffer.from(
          JSON.stringify({
            format: 'entrelignes-book-package',
            version: 1,
            createdAt: new Date().toISOString(),
            appVersion: '1.2.3',
            title: 'Bad',
            author: 'A',
            language: 'ja',
            translatedLangs: [],
            voice,
            audio: [],
          }),
          'utf8',
        ),
      );
      zip.addFile('book.json', Buffer.from(JSON.stringify(bad), 'utf8'));
      zip.writeZip(filePath);

      await expect(
        importBookPackage({
          filePath,
          libraryDir: await makeTempDir(),
          cacheDir: await makeTempDir(),
          existingIds: [],
          save: async () => undefined,
        }),
        `expected ${label} to be rejected`,
      ).rejects.toThrow(/形式が正しくありません/);
    }
  });
});

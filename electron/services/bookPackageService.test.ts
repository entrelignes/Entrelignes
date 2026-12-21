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
import { exportBookPackage, importBookPackage } from './bookPackageService';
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
});

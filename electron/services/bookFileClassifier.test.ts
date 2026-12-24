import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { afterEach, describe, expect, it } from 'vitest';
import { classifyBookFile, isSupportedBookFile } from './bookFileClassifier';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'book-file-classifier-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeZipBuffer(entries: Record<string, string>): Buffer {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.addFile(name, Buffer.from(content, 'utf8'));
  }
  return zip.toBuffer();
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('bookFileClassifier', () => {
  it('recognizes supported extensions', () => {
    expect(isSupportedBookFile('book.elbook')).toBe(true);
    expect(isSupportedBookFile('book.AVBOOK')).toBe(true);
    expect(isSupportedBookFile('book.epub')).toBe(true);
    expect(isSupportedBookFile('book.zip')).toBe(true);
    expect(isSupportedBookFile('book.pdf')).toBe(false);
  });

  it('classifies elbook and avbook as packages', async () => {
    const dir = await makeTempDir();
    const elbook = path.join(dir, 'book.elbook');
    const avbook = path.join(dir, 'book.avbook');
    await fs.writeFile(elbook, 'placeholder');
    await fs.writeFile(avbook, 'placeholder');
    await expect(classifyBookFile(elbook)).resolves.toBe('package');
    await expect(classifyBookFile(avbook)).resolves.toBe('package');
  });

  it('classifies text and epub files as documents', async () => {
    const dir = await makeTempDir();
    for (const name of ['book.txt', 'book.html', 'book.htm', 'book.xhtml', 'book.epub']) {
      const file = path.join(dir, name);
      await fs.writeFile(file, 'placeholder');
      await expect(classifyBookFile(file)).resolves.toBe('document');
    }
  });

  it('classifies a zip with a valid package manifest as a package', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'shared.zip');
    const manifest = {
      format: 'entrelignes-book-package',
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      appVersion: '1.0.0',
      title: 'Test',
      author: 'Author',
      language: 'ja',
      translatedLangs: [],
      voice: {},
      audio: [],
    };
    await fs.writeFile(file, makeZipBuffer({ 'manifest.json': JSON.stringify(manifest) }));
    await expect(classifyBookFile(file)).resolves.toBe('package');
  });

  it('classifies a zip without a valid manifest as a document', async () => {
    const dir = await makeTempDir();
    const noManifest = path.join(dir, 'text.zip');
    await fs.writeFile(noManifest, makeZipBuffer({ 'book.txt': 'hello' }));
    await expect(classifyBookFile(noManifest)).resolves.toBe('document');

    const badManifest = path.join(dir, 'bad.zip');
    await fs.writeFile(
      badManifest,
      makeZipBuffer({
        'manifest.json': JSON.stringify({ format: 'something-else', version: 1, audio: [] }),
      }),
    );
    await expect(classifyBookFile(badManifest)).resolves.toBe('document');
  });

  it('rejects unsupported extensions', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'book.pdf');
    await fs.writeFile(file, 'placeholder');
    await expect(classifyBookFile(file)).rejects.toThrow(/Unsupported/);
  });

  it('does not inflate an oversized manifest.json when classifying a .zip', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'bomb.zip');
    const zip = new AdmZip();
    const valid = JSON.stringify({
      format: 'entrelignes-book-package',
      version: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      appVersion: '1.0.0',
      title: 'Test',
      author: 'Author',
      language: 'ja',
      translatedLangs: [],
      voice: {},
      audio: [],
    });
    // Pad manifest with spaces to exceed 32 MB uncompressed while staying tiny compressed.
    const hugeManifest = Buffer.concat([
      Buffer.from(valid, 'utf8'),
      Buffer.alloc(33 * 1024 * 1024, 0x20),
    ]);
    zip.addFile('manifest.json', hugeManifest);
    zip.writeZip(file);
    await expect(classifyBookFile(file)).resolves.toBe('document');
  });
});

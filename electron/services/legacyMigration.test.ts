import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LEGACY_MIGRATION_MARKER,
  LEGACY_USER_DATA_ENTRIES,
  migrateLegacyUserData,
} from './legacyMigration';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'legacy-migration-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function populateLegacyDir(dir: string): void {
  writeFile(path.join(dir, 'library', 'book-1.json'), '{"id":"book-1"}');
  writeFile(path.join(dir, 'audio-cache', 'a.wav'), 'audio');
  writeFile(path.join(dir, 'gutenberg-catalog', 'catalog.json'), '[]');
  writeFile(path.join(dir, 'ai-settings.json'), '{"model":"x"}');
  writeFile(path.join(dir, 'ui-prefs.json'), '{"zoomPercent":100}');
  writeFile(path.join(dir, 'morpheme-cache.json'), '{}');
  writeFile(path.join(dir, 'Local Storage', 'leveldb', '000001.log'), 'data');
  writeFile(path.join(dir, 'unrelated.txt'), 'ignore me');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('migrateLegacyUserData', () => {
  it('copies the listed entries, writes the marker, and keeps the old folder', () => {
    const root = makeTempDir();
    const oldDir = path.join(root, 'aozora-voice-multilingual');
    const newDir = path.join(root, 'entrelignes');
    populateLegacyDir(oldDir);

    const result = migrateLegacyUserData(newDir, oldDir);

    expect(result.migrated).toBe(true);
    expect(result.copied).toEqual([...LEGACY_USER_DATA_ENTRIES]);

    expect(fs.readFileSync(path.join(newDir, 'library', 'book-1.json'), 'utf8')).toBe(
      '{"id":"book-1"}',
    );
    expect(fs.readFileSync(path.join(newDir, 'audio-cache', 'a.wav'), 'utf8')).toBe('audio');
    expect(fs.readFileSync(path.join(newDir, 'gutenberg-catalog', 'catalog.json'), 'utf8')).toBe(
      '[]',
    );
    expect(fs.readFileSync(path.join(newDir, 'ai-settings.json'), 'utf8')).toBe(
      '{"model":"x"}',
    );
    expect(fs.readFileSync(path.join(newDir, 'ui-prefs.json'), 'utf8')).toBe(
      '{"zoomPercent":100}',
    );
    expect(fs.readFileSync(path.join(newDir, 'morpheme-cache.json'), 'utf8')).toBe('{}');
    expect(
      fs.readFileSync(path.join(newDir, 'Local Storage', 'leveldb', '000001.log'), 'utf8'),
    ).toBe('data');
    expect(fs.existsSync(path.join(newDir, 'unrelated.txt'))).toBe(false);

    const marker = path.join(newDir, LEGACY_MIGRATION_MARKER);
    expect(fs.existsSync(marker)).toBe(true);
    const markerText = fs.readFileSync(marker, 'utf8');
    expect(Number.isNaN(Date.parse(markerText))).toBe(false);

    expect(fs.existsSync(path.join(oldDir, 'library', 'book-1.json'))).toBe(true);
  });

  it('does nothing on a second call', () => {
    const root = makeTempDir();
    const oldDir = path.join(root, 'old');
    const newDir = path.join(root, 'new');
    populateLegacyDir(oldDir);

    expect(migrateLegacyUserData(newDir, oldDir).migrated).toBe(true);
    const markerBefore = fs.readFileSync(path.join(newDir, LEGACY_MIGRATION_MARKER), 'utf8');
    const again = migrateLegacyUserData(newDir, oldDir);
    expect(again).toEqual({ migrated: false, copied: [] });
    expect(fs.readFileSync(path.join(newDir, LEGACY_MIGRATION_MARKER), 'utf8')).toBe(markerBefore);
  });

  it('does nothing when the old directory is missing', () => {
    const root = makeTempDir();
    const newDir = path.join(root, 'new');
    const result = migrateLegacyUserData(newDir, path.join(root, 'missing'));
    expect(result).toEqual({ migrated: false, copied: [] });
    expect(fs.existsSync(newDir)).toBe(false);
  });

  it('does nothing when the new library already contains a book', () => {
    const root = makeTempDir();
    const oldDir = path.join(root, 'old');
    const newDir = path.join(root, 'new');
    populateLegacyDir(oldDir);
    writeFile(path.join(newDir, 'library', 'existing.json'), '{"id":"existing"}');

    const result = migrateLegacyUserData(newDir, oldDir);
    expect(result).toEqual({ migrated: false, copied: [] });
    expect(fs.existsSync(path.join(newDir, LEGACY_MIGRATION_MARKER))).toBe(false);
    expect(fs.existsSync(path.join(newDir, 'audio-cache'))).toBe(false);
    expect(fs.existsSync(path.join(newDir, 'library', 'existing.json'))).toBe(true);
  });
});

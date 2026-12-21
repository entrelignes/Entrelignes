import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getAppSettingsPath,
  loadAppSettings,
  saveAppSettings,
  setLibraryFolder,
} from './appSettings';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'app-settings-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('appSettings', () => {
  it('returns the default (no folder) when the file does not exist', async () => {
    const dir = await makeTempDir();
    expect(await loadAppSettings(dir)).toEqual({ libraryFolder: null });
  });

  it('writes and reads back libraryFolder atomically', async () => {
    const dir = await makeTempDir();
    const folder = path.join(dir, 'Synced Library');
    const saved = await saveAppSettings(dir, { libraryFolder: folder });
    expect(saved).toEqual({ libraryFolder: folder });
    expect(await loadAppSettings(dir)).toEqual({ libraryFolder: folder });

    const raw = await fs.readFile(getAppSettingsPath(dir), 'utf-8');
    expect(JSON.parse(raw)).toEqual({ libraryFolder: folder });
    const leftovers = (await fs.readdir(dir)).filter((name) => name.endsWith('.tmp'));
    expect(leftovers).toEqual([]);

    await setLibraryFolder(dir, null);
    expect(await loadAppSettings(dir)).toEqual({ libraryFolder: null });
  });

  it('falls back to defaults for corrupt files and normalizes blank paths', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(getAppSettingsPath(dir), '{not json', 'utf-8');
    expect(await loadAppSettings(dir)).toEqual({ libraryFolder: null });

    await saveAppSettings(dir, { libraryFolder: '   ' });
    expect(await loadAppSettings(dir)).toEqual({ libraryFolder: null });
  });
});

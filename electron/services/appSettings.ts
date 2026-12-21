import fs from 'node:fs/promises';
import path from 'node:path';

export interface AppSettings {
  libraryFolder: string | null;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  libraryFolder: null,
};

export function getAppSettingsPath(userDataDir: string): string {
  return path.join(userDataDir, 'app-settings.json');
}

let settingsWriteChain: Promise<unknown> = Promise.resolve();
function serializeSettingsWrite<T>(task: () => Promise<T>): Promise<T> {
  const result = settingsWriteChain.then(task, task);
  settingsWriteChain = result.catch(() => undefined);
  return result;
}

export async function loadAppSettings(userDataDir: string): Promise<AppSettings> {
  try {
    const raw = await fs.readFile(getAppSettingsPath(userDataDir), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppSettings> | null;
    const folder =
      parsed && typeof parsed.libraryFolder === 'string' && parsed.libraryFolder.trim()
        ? parsed.libraryFolder.trim()
        : null;
    return { libraryFolder: folder };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function saveAppSettings(
  userDataDir: string,
  settings: AppSettings,
): Promise<AppSettings> {
  const normalized: AppSettings = {
    libraryFolder:
      typeof settings.libraryFolder === 'string' && settings.libraryFolder.trim()
        ? settings.libraryFolder.trim()
        : null,
  };
  return serializeSettingsWrite(async () => {
    await fs.mkdir(userDataDir, { recursive: true });
    const targetPath = getAppSettingsPath(userDataDir);
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(normalized, null, 2), 'utf-8');
    try {
      await fs.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw err;
    }
    return normalized;
  });
}

export async function setLibraryFolder(
  userDataDir: string,
  libraryFolder: string | null,
): Promise<AppSettings> {
  return serializeSettingsWrite(async () => {
    const current = await loadAppSettings(userDataDir);
    const normalized: AppSettings = {
      ...current,
      libraryFolder:
        typeof libraryFolder === 'string' && libraryFolder.trim()
          ? libraryFolder.trim()
          : null,
    };
    await fs.mkdir(userDataDir, { recursive: true });
    const targetPath = getAppSettingsPath(userDataDir);
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(normalized, null, 2), 'utf-8');
    try {
      await fs.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw err;
    }
    return normalized;
  });
}

export const readAppSettings = loadAppSettings;
export const writeAppSettings = saveAppSettings;

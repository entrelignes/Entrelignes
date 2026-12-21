import fs from 'node:fs';
import path from 'node:path';

export const LEGACY_MIGRATION_MARKER = '.migrated-from-aozora-voice-multilingual';

export const LEGACY_USER_DATA_ENTRIES = [
  'library',
  'audio-cache',
  'gutenberg-catalog',
  'ai-settings.json',
  'ui-prefs.json',
  'morpheme-cache.json',
  'Local Storage',
] as const;

export interface LegacyMigrationResult {
  migrated: boolean;
  copied: string[];
}

function libraryHasJsonFile(libraryDir: string): boolean {
  try {
    return fs
      .readdirSync(libraryDir, { withFileTypes: true })
      .some((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'));
  } catch {
    return false;
  }
}

export function migrateLegacyUserData(newDir: string, oldDir: string): LegacyMigrationResult {
  try {
    if (!newDir || !oldDir) return { migrated: false, copied: [] };
    if (!fs.existsSync(oldDir)) return { migrated: false, copied: [] };
    if (!fs.statSync(oldDir).isDirectory()) return { migrated: false, copied: [] };
    if (fs.existsSync(path.join(newDir, LEGACY_MIGRATION_MARKER))) {
      return { migrated: false, copied: [] };
    }
    if (libraryHasJsonFile(path.join(newDir, 'library'))) {
      return { migrated: false, copied: [] };
    }

    fs.mkdirSync(newDir, { recursive: true });
    const copied: string[] = [];
    for (const name of LEGACY_USER_DATA_ENTRIES) {
      const src = path.join(oldDir, name);
      if (!fs.existsSync(src)) continue;
      const dst = path.join(newDir, name);
      fs.cpSync(src, dst, {
        recursive: true,
        force: false,
        errorOnExist: false,
        mode: fs.constants.COPYFILE_FICLONE,
      });
      copied.push(name);
    }

    fs.writeFileSync(
      path.join(newDir, LEGACY_MIGRATION_MARKER),
      new Date().toISOString(),
      'utf8',
    );
    return { migrated: true, copied };
  } catch (err) {
    console.error('[legacyMigration] failed to migrate legacy user data:', err);
    return { migrated: false, copied: [] };
  }
}

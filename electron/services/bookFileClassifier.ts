import path from 'node:path';
import {
  isValidPackageManifest,
  MAX_PACKAGE_MANIFEST_BYTES,
} from './bookPackageService';
import { SafeZipReader } from './safeZipReader';

export const ADD_BOOK_EXTENSIONS = [
  'elbook',
  'avbook',
  'epub',
  'txt',
  'html',
  'htm',
  'xhtml',
  'zip',
] as const;

export type BookFileKind = 'package' | 'document';

export function isSupportedBookFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, '');
  return (ADD_BOOK_EXTENSIONS as readonly string[]).includes(ext);
}

/**
 * Decide whether a local file is an Entrelignes package or a plain text/EPUB book.
 * A .zip is a package only when it contains a valid manifest.json with an accepted format.
 */
export async function classifyBookFile(filePath: string): Promise<BookFileKind> {
  const ext = path.extname(filePath).toLowerCase();
  const bareExt = ext.replace(/^\./, '');
  if (!(ADD_BOOK_EXTENSIONS as readonly string[]).includes(bareExt)) {
    throw new Error(`Unsupported book file: ${filePath}`);
  }
  if (ext === '.elbook' || ext === '.avbook') return 'package';
  if (ext === '.zip') {
    let zip: SafeZipReader | null = null;
    try {
      zip = await SafeZipReader.open(filePath);
      const manifestEntry = zip.getEntry('manifest.json');
      if (manifestEntry && !manifestEntry.isDirectory) {
        const data = await zip.readEntryBuffer(manifestEntry, MAX_PACKAGE_MANIFEST_BYTES);
        const parsed = JSON.parse(data.toString('utf8'));
        if (isValidPackageManifest(parsed)) return 'package';
      }
    } catch {
      // Not a readable package zip: fall through to the text/EPUB loader.
    } finally {
      if (zip) await zip.close();
    }
  }
  return 'document';
}

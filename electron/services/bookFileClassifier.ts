import path from 'node:path';
import AdmZip from 'adm-zip';
import { isValidPackageManifest } from './bookPackageService';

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
    try {
      const zip = new AdmZip(filePath);
      const manifestEntry = zip.getEntry('manifest.json');
      if (manifestEntry) {
        const parsed = JSON.parse(manifestEntry.getData().toString('utf8'));
        if (isValidPackageManifest(parsed)) return 'package';
      }
    } catch {
      // Not a readable package zip: fall through to the text/EPUB loader.
    }
  }
  return 'document';
}

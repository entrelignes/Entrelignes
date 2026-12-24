import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MAC_BUNDLE_EXTENSIONS = new Set([
  '.app',
  '.pkg',
  '.mpkg',
  '.workflow',
  '.action',
  '.scptd',
  '.bundle',
  '.prefpane',
  '.plugin',
  '.appex',
  '.framework',
  '.kext',
  '.xpc',
  '.saver',
  '.qlgenerator',
  '.mdimporter',
  '.wdgt',
  '.osax',
  '.component',
]);

export function isMacBundlePath(targetPath: string): boolean {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return true;
  const resolved = path.resolve(targetPath);
  const ext = path.extname(resolved).toLowerCase();
  return MAC_BUNDLE_EXTENSIONS.has(ext);
}

export async function isSafeFolderToOpen(folderPath: string): Promise<boolean> {
  if (typeof folderPath !== 'string' || !folderPath.trim()) return false;
  if (isMacBundlePath(folderPath)) return false;
  try {
    const stat = await fs.stat(folderPath);
    if (!stat.isDirectory()) return false;
    const real = await fs.realpath(folderPath);
    if (isMacBundlePath(real)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isAllowedAppUrl(
  url: string,
  opts: { isDev: boolean; devOrigin?: string; indexHtmlPath: string },
): boolean {
  try {
    const parsed = new URL(url);
    if (opts.isDev) {
      const origin = opts.devOrigin ?? 'http://localhost:5173';
      return parsed.origin === origin;
    }
    const expected = pathToFileURL(path.resolve(opts.indexHtmlPath));
    return parsed.protocol === 'file:' && parsed.pathname === expected.pathname;
  } catch {
    return false;
  }
}

export function buildWindowWebPreferences(preloadPath: string): {
  preload: string;
  contextIsolation: true;
  nodeIntegration: false;
  sandbox: true;
} {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  };
}

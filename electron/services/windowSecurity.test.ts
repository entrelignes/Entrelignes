import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildWindowWebPreferences,
  isAllowedAppUrl,
  isMacBundlePath,
  isSafeFolderToOpen,
} from './windowSecurity';

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('windowSecurity - openFolder', () => {
  it('detects macOS executable bundle extensions case-insensitively', () => {
    expect(isMacBundlePath('/Applications/Calculator.app')).toBe(true);
    expect(isMacBundlePath('/tmp/Evil.APP/')).toBe(true);
    expect(isMacBundlePath('/tmp/install.pkg')).toBe(true);
    expect(isMacBundlePath('/tmp/run.workflow')).toBe(true);
    expect(isMacBundlePath('/tmp/do.action')).toBe(true);
    expect(isMacBundlePath('/tmp/script.scptd')).toBe(true);
    expect(isMacBundlePath('/tmp/ext.prefPane')).toBe(true);
    expect(isMacBundlePath('/tmp/plugin.bundle')).toBe(true);
    expect(isMacBundlePath('/Users/alice/Books')).toBe(false);
    expect(isMacBundlePath('/Users/alice/app.notes')).toBe(false);
  });

  it('allows ordinary directories and rejects .app bundles and symlinks to .app bundles', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'open-folder-test-'));
    tempDirs.push(dir);

    const normalDir = path.join(dir, 'books');
    const appDir = path.join(dir, 'Fake.app');
    const linkToApp = path.join(dir, 'innocent-folder');
    const plainFile = path.join(dir, 'file.txt');
    await fs.mkdir(normalDir);
    await fs.mkdir(appDir);
    await fs.symlink(appDir, linkToApp);
    await fs.writeFile(plainFile, 'hi');

    expect(await isSafeFolderToOpen(normalDir)).toBe(true);
    expect(await isSafeFolderToOpen(appDir)).toBe(false);
    expect(await isSafeFolderToOpen(linkToApp)).toBe(false);
    expect(await isSafeFolderToOpen(plainFile)).toBe(false);
    expect(await isSafeFolderToOpen(path.join(dir, 'missing'))).toBe(false);
  });
});

describe('windowSecurity - isAllowedAppUrl', () => {
  it('only allows the exact bundled dist/index.html in production and devOrigin in dev', () => {
    const indexHtmlPath = '/Applications/Entrelignes.app/Contents/Resources/app/dist/index.html';
    const expectedHref = pathToFileURL(indexHtmlPath).href;

    expect(isAllowedAppUrl(expectedHref, { isDev: false, indexHtmlPath })).toBe(true);
    expect(isAllowedAppUrl(`${expectedHref}#reader`, { isDev: false, indexHtmlPath })).toBe(true);
    expect(
      isAllowedAppUrl('file:///tmp/evil/dist/index.html', { isDev: false, indexHtmlPath }),
    ).toBe(false);
    expect(isAllowedAppUrl('https://example.com', { isDev: false, indexHtmlPath })).toBe(false);

    expect(
      isAllowedAppUrl('http://localhost:5173/', {
        isDev: true,
        devOrigin: 'http://localhost:5173',
        indexHtmlPath,
      }),
    ).toBe(true);
    expect(
      isAllowedAppUrl('http://localhost:5174/', {
        isDev: true,
        devOrigin: 'http://localhost:5173',
        indexHtmlPath,
      }),
    ).toBe(false);
  });
});

describe('windowSecurity - buildWindowWebPreferences', () => {
  it('explicitly enables sandbox and contextIsolation while disabling nodeIntegration', () => {
    expect(buildWindowWebPreferences('/app/preload.js')).toEqual({
      preload: '/app/preload.js',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    });
  });
});

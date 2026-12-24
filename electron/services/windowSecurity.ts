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

/**
 * Renderer Content-Security-Policy derived from the exact resource types used by the window:
 * - scripts: bundled ES modules ('self'); dev adds 'unsafe-inline' for Vite React Refresh preamble
 * - styles: bundled Tailwind CSS + React inline style attributes ('self' 'unsafe-inline')
 * - images: local assets + book images via IPC data: URLs + blob: previews ('self' data: blob:)
 * - audio: TTS playback via URL.createObjectURL blob: URLs + data: fallback ('self' blob: data:)
 * - fonts: OS system fonts only + data: fallback ('self' data:)
 * - connect (fetch/XHR/WS): none in production (all network calls run in main via IPC);
 *   dev adds Vite HTTP + WebSocket HMR origins
 */
export function buildRendererCsp(opts: {
  isDev: boolean;
  devOrigin?: string;
  forMeta?: boolean;
}): string {
  const devOrigin = opts.devOrigin ?? 'http://localhost:5173';
  let wsOrigin = 'ws://localhost:5173';
  if (opts.isDev) {
    try {
      const parsed = new URL(devOrigin);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      wsOrigin = `${wsProto}//${parsed.host}`;
    } catch {
      wsOrigin = 'ws://localhost:5173';
    }
  }

  const directives = [
    "default-src 'self'",
    opts.isDev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: data:",
    "font-src 'self' data:",
    opts.isDev ? `connect-src 'self' ${devOrigin} ${wsOrigin}` : "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
  ];

  if (!opts.forMeta) {
    directives.push("frame-ancestors 'none'");
  }

  return directives.join('; ');
}

export function applyRendererCspHeader(
  responseHeaders: Record<string, string[]> | undefined,
  csp: string,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(responseHeaders ?? {})) {
    if (key.toLowerCase() === 'content-security-policy') continue;
    next[key] = value;
  }
  next['Content-Security-Policy'] = [csp];
  return next;
}

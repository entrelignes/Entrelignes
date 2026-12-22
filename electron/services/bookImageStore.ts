import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeId } from './libraryService';

export const BOOK_IMAGE_FILE_RE = /^[0-9a-f]{24}\.(jpg|png|gif|webp)$/;
export const MAX_BOOK_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_BOOK_IMAGES_TOTAL_BYTES = 150 * 1024 * 1024;
export const MIN_PICTURE_SIZE = 40;

export type BookImageFormat = 'jpg' | 'png' | 'gif' | 'webp';

export interface DetectedBookImage {
  format: BookImageFormat;
  mime: string;
  width?: number;
  height?: number;
}

const MIME_BY_FORMAT: Record<BookImageFormat, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function isValidBookImageFile(file: unknown): file is string {
  return typeof file === 'string' && BOOK_IMAGE_FILE_RE.test(file);
}

export function bookImageMime(file: string): string | null {
  if (!isValidBookImageFile(file)) return null;
  const ext = file.slice(file.lastIndexOf('.') + 1) as BookImageFormat;
  return MIME_BY_FORMAT[ext] ?? null;
}

function readJpegSize(buf: Buffer): { width?: number; height?: number } {
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    const marker = buf[offset];
    offset += 1;
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }
    if (marker === 0xda) break;
    if (offset + 2 > buf.length) break;
    const length = buf.readUInt16BE(offset);
    if (length < 2 || offset + length > buf.length) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 <= buf.length) {
      return {
        height: buf.readUInt16BE(offset + 3),
        width: buf.readUInt16BE(offset + 5),
      };
    }
    offset += length;
  }
  return {};
}

function readWebpSize(buf: Buffer): { width?: number; height?: number } {
  if (buf.length < 30) return {};
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  return {};
}

/** Detect JPEG / PNG / GIF / WebP bytes. SVG and everything else returns null. */
export function detectBookImage(buf: Buffer): DetectedBookImage | null {
  if (!buf || buf.length < 10) return null;

  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const dims = readJpegSize(buf);
    return {
      format: 'jpg',
      mime: MIME_BY_FORMAT.jpg,
      ...(dims.width && dims.height ? { width: dims.width, height: dims.height } : {}),
    };
  }

  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length >= 24 && buf.subarray(0, 8).equals(pngMagic)) {
    return {
      format: 'png',
      mime: MIME_BY_FORMAT.png,
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }

  const head6 = buf.toString('ascii', 0, 6);
  if ((head6 === 'GIF87a' || head6 === 'GIF89a') && buf.length >= 10) {
    return {
      format: 'gif',
      mime: MIME_BY_FORMAT.gif,
      width: buf.readUInt16LE(6),
      height: buf.readUInt16LE(8),
    };
  }

  if (
    buf.length >= 16 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const dims = readWebpSize(buf);
    return {
      format: 'webp',
      mime: MIME_BY_FORMAT.webp,
      ...(dims.width && dims.height ? { width: dims.width, height: dims.height } : {}),
    };
  }

  return null;
}

export function decodeImageDataUrl(url: string): Buffer | null {
  if (!/^data:/i.test(url)) return null;
  const comma = url.indexOf(',');
  if (comma < 0) return null;
  const meta = url.slice(5, comma);
  const payload = url.slice(comma + 1);
  try {
    if (/;base64(?:;|$)/i.test(meta)) {
      return Buffer.from(payload.replace(/\s+/g, ''), 'base64');
    }
    const decoded = decodeURIComponent(payload);
    return Buffer.from(decoded, 'latin1');
  } catch {
    return null;
  }
}

export function bookImageFileName(buf: Buffer): { file: string; image: DetectedBookImage } | null {
  const image = detectBookImage(buf);
  if (!image) return null;
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24);
  return { file: `${hash}.${image.format}`, image };
}

export function isValidImageBytesForFile(buf: Buffer, file: string): boolean {
  if (!isValidBookImageFile(file)) return false;
  const image = detectBookImage(buf);
  if (!image) return false;
  return file.endsWith(`.${image.format}`);
}

let configuredUserDataDir: string | null = null;

/** Configure the app's userData directory so loaders can store embedded pictures. */
export function setBookImageUserDataDir(dir: string | null): void {
  configuredUserDataDir = dir ? path.resolve(dir) : null;
}

export function getBookImageUserDataDir(): string | null {
  return configuredUserDataDir;
}

export function bookImagesDirFor(userDataDir: string, bookId: string): string {
  return path.join(path.resolve(userDataDir), 'book-images', sanitizeId(bookId));
}

export function folderBookImagesDir(bookFolder: string): string {
  return path.join(bookFolder, 'images');
}

export async function writeBookImages(
  userDataDir: string,
  bookId: string,
  files: Array<{ file: string; data: Buffer }>,
): Promise<string[]> {
  if (!files.length) return [];
  const dir = bookImagesDirFor(userDataDir, bookId);
  await fs.mkdir(dir, { recursive: true });
  const written: string[] = [];
  for (const { file, data } of files) {
    if (!isValidBookImageFile(file)) continue;
    if (!data || data.byteLength === 0 || data.byteLength > MAX_BOOK_IMAGE_BYTES) continue;
    await fs.writeFile(path.join(dir, file), data);
    written.push(file);
  }
  return written;
}

/** Write pictures to the configured userData store when one is configured. */
export async function writeConfiguredBookImages(
  bookId: string,
  files: Array<{ file: string; data: Buffer }>,
): Promise<void> {
  if (!configuredUserDataDir || !files.length) return;
  try {
    await writeBookImages(configuredUserDataDir, bookId, files);
  } catch {
    // A picture cache write must never make an import fail.
  }
}

async function readValidImageFile(dir: string, file: string): Promise<Buffer | null> {
  if (!isValidBookImageFile(file)) return null;
  try {
    const stat = await fs.stat(path.join(dir, file));
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_BOOK_IMAGE_BYTES) return null;
    return await fs.readFile(path.join(dir, file));
  } catch {
    return null;
  }
}

export async function readBookImageDataUrl(
  dirs: string[],
  file: string,
): Promise<string | null> {
  if (!isValidBookImageFile(file)) return null;
  const mime = bookImageMime(file);
  if (!mime) return null;
  for (const dir of dirs) {
    if (!dir) continue;
    const data = await readValidImageFile(dir, file);
    if (data) return `data:${mime};base64,${data.toString('base64')}`;
  }
  return null;
}

export async function copyBookImages(
  sourceDir: string,
  targetDir: string,
  files?: Iterable<string>,
): Promise<number> {
  let names: string[];
  if (files) {
    names = Array.from(new Set(files));
  } else {
    try {
      names = await fs.readdir(sourceDir);
    } catch {
      return 0;
    }
  }
  let copied = 0;
  for (const file of names) {
    if (!isValidBookImageFile(file)) continue;
    const targetPath = path.join(targetDir, file);
    try {
      const stat = await fs.stat(targetPath);
      if (stat.isFile()) continue;
    } catch {
      // Copy below.
    }
    const data = await readValidImageFile(sourceDir, file);
    if (!data) continue;
    await fs.mkdir(targetDir, { recursive: true });
    await fs.writeFile(targetPath, data);
    copied += 1;
  }
  return copied;
}

export async function copyReferencedImagesToFolder(
  sourceDir: string,
  targetDir: string,
  files: Iterable<string>,
): Promise<number> {
  return copyBookImages(sourceDir, targetDir, files);
}

export async function deleteStoredBookImages(userDataDir: string, bookId: string): Promise<void> {
  try {
    await fs.rm(bookImagesDirFor(userDataDir, bookId), { recursive: true, force: true });
  } catch {
    // Ignore cleanup failures.
  }
}

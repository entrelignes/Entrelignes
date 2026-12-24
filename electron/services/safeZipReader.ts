import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

const EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CD_HEADER_SIG = 0x02014b50;
const LOCAL_HEADER_SIG = 0x04034b50;
const MAX_CENTRAL_DIR_BYTES = 64 * 1024 * 1024;
const MAX_EOCD_SEARCH_BYTES = 65_557;

export interface SafeZipEntry {
  entryName: string;
  isDirectory: boolean;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export class ZipEntryTooLargeError extends Error {
  constructor(entryName: string, limitBytes: number) {
    super(`ZIP entry exceeds size limit (${limitBytes} bytes): ${entryName}`);
    this.name = 'ZipEntryTooLargeError';
  }
}

interface CentralDirMeta {
  cdOffset: number;
  cdSize: number;
  entryCount: number;
}

function findEocdOffset(tail: Buffer): number {
  for (let offset = tail.length - 22; offset >= 0; offset -= 1) {
    if (tail.readUInt32LE(offset) !== EOCD_SIG) continue;
    const commentLen = tail.readUInt16LE(offset + 20);
    if (offset + 22 + commentLen === tail.length) {
      return offset;
    }
  }
  return -1;
}

function parseZip64Extra(
  extra: Buffer,
  needUncompressed: boolean,
  needCompressed: boolean,
  needOffset: boolean,
): { uncompressedSize?: number; compressedSize?: number; localHeaderOffset?: number } {
  let pos = 0;
  while (pos + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(pos);
    const dataSize = extra.readUInt16LE(pos + 2);
    pos += 4;
    if (pos + dataSize > extra.length) break;
    if (headerId === 0x0001) {
      let cur = pos;
      const out: {
        uncompressedSize?: number;
        compressedSize?: number;
        localHeaderOffset?: number;
      } = {};
      if (needUncompressed && cur + 8 <= pos + dataSize) {
        out.uncompressedSize = Number(extra.readBigUInt64LE(cur));
        cur += 8;
      }
      if (needCompressed && cur + 8 <= pos + dataSize) {
        out.compressedSize = Number(extra.readBigUInt64LE(cur));
        cur += 8;
      }
      if (needOffset && cur + 8 <= pos + dataSize) {
        out.localHeaderOffset = Number(extra.readBigUInt64LE(cur));
      }
      return out;
    }
    pos += dataSize;
  }
  return {};
}

function parseCentralDirectory(cd: Buffer, expectedEntries: number): SafeZipEntry[] {
  const entries: SafeZipEntry[] = [];
  let pos = 0;
  while (pos + 46 <= cd.length && entries.length < expectedEntries) {
    if (cd.readUInt32LE(pos) !== CD_HEADER_SIG) {
      throw new Error('Invalid ZIP central directory header.');
    }
    const flags = cd.readUInt16LE(pos + 8);
    const method = cd.readUInt16LE(pos + 10);
    let compressedSize = cd.readUInt32LE(pos + 20);
    let uncompressedSize = cd.readUInt32LE(pos + 24);
    const nameLen = cd.readUInt16LE(pos + 28);
    const extraLen = cd.readUInt16LE(pos + 30);
    const commentLen = cd.readUInt16LE(pos + 32);
    let localHeaderOffset = cd.readUInt32LE(pos + 42);

    const nameStart = pos + 46;
    const extraStart = nameStart + nameLen;
    const nextPos = extraStart + extraLen + commentLen;
    if (nextPos > cd.length) {
      throw new Error('Truncated ZIP central directory entry.');
    }

    const entryName = cd.subarray(nameStart, extraStart).toString('utf8');
    if (
      uncompressedSize === 0xffffffff ||
      compressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      const zip64 = parseZip64Extra(
        cd.subarray(extraStart, extraStart + extraLen),
        uncompressedSize === 0xffffffff,
        compressedSize === 0xffffffff,
        localHeaderOffset === 0xffffffff,
      );
      if (zip64.uncompressedSize !== undefined) uncompressedSize = zip64.uncompressedSize;
      if (zip64.compressedSize !== undefined) compressedSize = zip64.compressedSize;
      if (zip64.localHeaderOffset !== undefined) localHeaderOffset = zip64.localHeaderOffset;
    }

    entries.push({
      entryName,
      isDirectory: entryName.endsWith('/'),
      flags,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    pos = nextPos;
  }
  return entries;
}

function readRangeSync(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const n = fsSync.readSync(fd, buf, total, length - total, offset + total);
    if (n <= 0) throw new Error('Unexpected end of ZIP file.');
    total += n;
  }
  return buf;
}

async function readRangeAsync(
  fh: fs.FileHandle,
  offset: number,
  length: number,
): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const { bytesRead } = await fh.read(buf, total, length - total, offset + total);
    if (bytesRead <= 0) throw new Error('Unexpected end of ZIP file.');
    total += bytesRead;
  }
  return buf;
}

function resolveCentralDirSync(fd: number, fileSize: number): CentralDirMeta {
  if (fileSize < 22) throw new Error('Invalid ZIP file.');
  const tailLen = Math.min(fileSize, MAX_EOCD_SEARCH_BYTES);
  const tailStart = fileSize - tailLen;
  const tail = readRangeSync(fd, tailStart, tailLen);
  const eocdRel = findEocdOffset(tail);
  if (eocdRel < 0) throw new Error('ZIP end-of-central-directory not found.');

  let entryCount = tail.readUInt16LE(eocdRel + 10);
  let cdSize = tail.readUInt32LE(eocdRel + 12);
  let cdOffset = tail.readUInt32LE(eocdRel + 16);

  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const locatorRel = eocdRel - 20;
    if (locatorRel < 0 || tail.readUInt32LE(locatorRel) !== ZIP64_LOCATOR_SIG) {
      throw new Error('Missing ZIP64 locator.');
    }
    const zip64Offset = Number(tail.readBigUInt64LE(locatorRel + 8));
    if (zip64Offset < 0 || zip64Offset + 56 > fileSize) {
      throw new Error('Invalid ZIP64 EOCD offset.');
    }
    const zip64 = readRangeSync(fd, zip64Offset, 56);
    if (zip64.readUInt32LE(0) !== ZIP64_EOCD_SIG) {
      throw new Error('Invalid ZIP64 EOCD signature.');
    }
    entryCount = Number(zip64.readBigUInt64LE(32));
    cdSize = Number(zip64.readBigUInt64LE(40));
    cdOffset = Number(zip64.readBigUInt64LE(48));
  }

  if (
    !Number.isSafeInteger(cdSize) ||
    !Number.isSafeInteger(cdOffset) ||
    cdSize > MAX_CENTRAL_DIR_BYTES ||
    cdOffset < 0 ||
    cdOffset + cdSize > fileSize
  ) {
    throw new Error('Invalid ZIP central directory bounds.');
  }
  return { cdOffset, cdSize, entryCount };
}

async function resolveCentralDirAsync(fh: fs.FileHandle, fileSize: number): Promise<CentralDirMeta> {
  if (fileSize < 22) throw new Error('Invalid ZIP file.');
  const tailLen = Math.min(fileSize, MAX_EOCD_SEARCH_BYTES);
  const tailStart = fileSize - tailLen;
  const tail = await readRangeAsync(fh, tailStart, tailLen);
  const eocdRel = findEocdOffset(tail);
  if (eocdRel < 0) throw new Error('ZIP end-of-central-directory not found.');

  let entryCount = tail.readUInt16LE(eocdRel + 10);
  let cdSize = tail.readUInt32LE(eocdRel + 12);
  let cdOffset = tail.readUInt32LE(eocdRel + 16);

  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const locatorRel = eocdRel - 20;
    if (locatorRel < 0 || tail.readUInt32LE(locatorRel) !== ZIP64_LOCATOR_SIG) {
      throw new Error('Missing ZIP64 locator.');
    }
    const zip64Offset = Number(tail.readBigUInt64LE(locatorRel + 8));
    if (zip64Offset < 0 || zip64Offset + 56 > fileSize) {
      throw new Error('Invalid ZIP64 EOCD offset.');
    }
    const zip64 = await readRangeAsync(fh, zip64Offset, 56);
    if (zip64.readUInt32LE(0) !== ZIP64_EOCD_SIG) {
      throw new Error('Invalid ZIP64 EOCD signature.');
    }
    entryCount = Number(zip64.readBigUInt64LE(32));
    cdSize = Number(zip64.readBigUInt64LE(40));
    cdOffset = Number(zip64.readBigUInt64LE(48));
  }

  if (
    !Number.isSafeInteger(cdSize) ||
    !Number.isSafeInteger(cdOffset) ||
    cdSize > MAX_CENTRAL_DIR_BYTES ||
    cdOffset < 0 ||
    cdOffset + cdSize > fileSize
  ) {
    throw new Error('Invalid ZIP central directory bounds.');
  }
  return { cdOffset, cdSize, entryCount };
}

function validateEntryForRead(entry: SafeZipEntry, maxBytes: number): void {
  if ((entry.flags & 1) !== 0) {
    throw new Error(`Encrypted ZIP entry is not supported: ${entry.entryName}`);
  }
  if (entry.method !== 0 && entry.method !== 8) {
    throw new Error(`Unsupported ZIP compression method (${entry.method}): ${entry.entryName}`);
  }
  if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize > maxBytes) {
    throw new ZipEntryTooLargeError(entry.entryName, maxBytes);
  }
  const maxCompressed = entry.method === 0 ? maxBytes : maxBytes + 1024 * 1024;
  if (!Number.isSafeInteger(entry.compressedSize) || entry.compressedSize > maxCompressed) {
    throw new ZipEntryTooLargeError(entry.entryName, maxBytes);
  }
}

function parseDataOffset(localHeader: Buffer, entry: SafeZipEntry, fileSize: number): number {
  if (localHeader.length < 30 || localHeader.readUInt32LE(0) !== LOCAL_HEADER_SIG) {
    throw new Error(`Invalid ZIP local header: ${entry.entryName}`);
  }
  const nameLen = localHeader.readUInt16LE(26);
  const extraLen = localHeader.readUInt16LE(28);
  const dataOffset = entry.localHeaderOffset + 30 + nameLen + extraLen;
  if (dataOffset < 0 || dataOffset + entry.compressedSize > fileSize) {
    throw new Error(`ZIP entry data out of bounds: ${entry.entryName}`);
  }
  return dataOffset;
}

export class SafeZipReader {
  private readonly byName = new Map<string, SafeZipEntry>();

  private constructor(
    private readonly filePath: string,
    private readonly fh: fs.FileHandle,
    private readonly fileSize: number,
    public readonly entries: SafeZipEntry[],
  ) {
    for (const entry of entries) {
      if (!this.byName.has(entry.entryName)) {
        this.byName.set(entry.entryName, entry);
      }
    }
  }

  static async open(filePath: string): Promise<SafeZipReader> {
    const fh = await fs.open(filePath, 'r');
    try {
      const stat = await fh.stat();
      const meta = await resolveCentralDirAsync(fh, stat.size);
      const cd = meta.cdSize > 0 ? await readRangeAsync(fh, meta.cdOffset, meta.cdSize) : Buffer.alloc(0);
      const entries = parseCentralDirectory(cd, meta.entryCount);
      return new SafeZipReader(filePath, fh, stat.size, entries);
    } catch (err) {
      await fh.close().catch(() => undefined);
      throw err;
    }
  }

  getEntry(entryName: string): SafeZipEntry | undefined {
    return this.byName.get(entryName);
  }

  async readEntryBuffer(entry: SafeZipEntry, maxBytes: number): Promise<Buffer> {
    validateEntryForRead(entry, maxBytes);
    if (entry.localHeaderOffset + 30 > this.fileSize) {
      throw new Error(`Invalid local header offset: ${entry.entryName}`);
    }
    const localHeader = await readRangeAsync(this.fh, entry.localHeaderOffset, 30);
    const dataOffset = parseDataOffset(localHeader, entry, this.fileSize);
    if (entry.compressedSize === 0) {
      return Buffer.alloc(0);
    }
    const raw = await readRangeAsync(this.fh, dataOffset, entry.compressedSize);
    if (entry.method === 0) {
      if (raw.byteLength > maxBytes) {
        throw new ZipEntryTooLargeError(entry.entryName, maxBytes);
      }
      return raw;
    }
    try {
      const out = zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
      if (out.byteLength > maxBytes) {
        throw new ZipEntryTooLargeError(entry.entryName, maxBytes);
      }
      return out;
    } catch (err) {
      if (err instanceof ZipEntryTooLargeError) throw err;
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength/i.test(String(err))) {
        throw new ZipEntryTooLargeError(entry.entryName, maxBytes);
      }
      throw err;
    }
  }

  async extractEntryToFile(
    entry: SafeZipEntry,
    outPath: string,
    maxBytes: number,
  ): Promise<number> {
    validateEntryForRead(entry, maxBytes);
    if (entry.localHeaderOffset + 30 > this.fileSize) {
      throw new Error(`Invalid local header offset: ${entry.entryName}`);
    }
    const localHeader = await readRangeAsync(this.fh, entry.localHeaderOffset, 30);
    const dataOffset = parseDataOffset(localHeader, entry, this.fileSize);
    if (entry.compressedSize === 0) {
      await fs.writeFile(outPath, Buffer.alloc(0));
      return 0;
    }
    let written = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        written += chunk.byteLength;
        if (written > maxBytes) {
          callback(new ZipEntryTooLargeError(entry.entryName, maxBytes));
          return;
        }
        callback(null, chunk);
      },
    });
    const source = fsSync.createReadStream(this.filePath, {
      start: dataOffset,
      end: dataOffset + entry.compressedSize - 1,
    });
    const dest = fsSync.createWriteStream(outPath);
    try {
      if (entry.method === 0) {
        await pipeline(source, limiter, dest);
      } else {
        const inflater = zlib.createInflateRaw({ maxOutputLength: maxBytes });
        await pipeline(source, inflater, limiter, dest);
      }
      return written;
    } catch (err) {
      await fs.unlink(outPath).catch(() => undefined);
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength/i.test(String(err))) {
        throw new ZipEntryTooLargeError(entry.entryName, maxBytes);
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    await this.fh.close().catch(() => undefined);
  }
}

export function readZipEntrySync(
  filePath: string,
  entryName: string,
  maxBytes: number,
): Buffer | null {
  let fd: number | null = null;
  try {
    fd = fsSync.openSync(filePath, 'r');
    const stat = fsSync.fstatSync(fd);
    const meta = resolveCentralDirSync(fd, stat.size);
    const cd = meta.cdSize > 0 ? readRangeSync(fd, meta.cdOffset, meta.cdSize) : Buffer.alloc(0);
    const entries = parseCentralDirectory(cd, meta.entryCount);
    const entry = entries.find((item) => item.entryName === entryName);
    if (!entry || entry.isDirectory) return null;
    validateEntryForRead(entry, maxBytes);
    if (entry.localHeaderOffset + 30 > stat.size) return null;
    const localHeader = readRangeSync(fd, entry.localHeaderOffset, 30);
    const dataOffset = parseDataOffset(localHeader, entry, stat.size);
    if (entry.compressedSize === 0) return Buffer.alloc(0);
    const raw = readRangeSync(fd, dataOffset, entry.compressedSize);
    if (entry.method === 0) {
      return raw.byteLength <= maxBytes ? raw : null;
    }
    const out = zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
    return out.byteLength <= maxBytes ? out : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fsSync.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

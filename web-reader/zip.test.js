import AdmZip from 'adm-zip';
import { describe, expect, it } from 'vitest';
import { readZip } from './zip.js';

function toArrayBuffer(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

function replaceAll(buffer, search, replacement) {
  const needle = Buffer.from(search, 'utf8');
  const replacementBytes = Buffer.from(replacement, 'utf8');
  const parts = [];
  let start = 0;
  let index = buffer.indexOf(needle, start);
  while (index !== -1) {
    parts.push(buffer.subarray(start, index), replacementBytes);
    start = index + needle.length;
    index = buffer.indexOf(needle, start);
  }
  parts.push(buffer.subarray(start));
  return Buffer.concat(parts);
}

describe('readZip', () => {
  it('reads stored and deflated entries including UTF-8 names', async () => {
    const storedBytes = Buffer.from('stored payload', 'utf8');
    const deflatedText = 'こんにちは、青空文庫。'.repeat(40);
    const deflatedBytes = Buffer.from(deflatedText, 'utf8');
    const audioBytes = Buffer.from('fake mp3 bytes for the reader test', 'utf8');

    const zip = new AdmZip();
    zip.addFile('stored.txt', storedBytes);
    zip.getEntry('stored.txt').header.method = 0;
    zip.addFile('long/deflated.txt', deflatedBytes);
    zip.addFile('audio/é.mp3', audioBytes);
    const buffer = zip.toBuffer();

    expect(zip.getEntry('stored.txt').header.method).toBe(0);

    const entries = await readZip(toArrayBuffer(buffer));

    expect(Buffer.from(entries.get('stored.txt'))).toEqual(storedBytes);
    expect(Buffer.from(entries.get('long/deflated.txt'))).toEqual(deflatedBytes);
    expect(Buffer.from(entries.get('audio/é.mp3'))).toEqual(audioBytes);
    expect(entries.has('missing.txt')).toBe(false);
  });

  it('rejects an entry whose name contains ..', async () => {
    const zip = new AdmZip();
    zip.addFile('aa/x', Buffer.from('evil', 'utf8'));
    const buffer = replaceAll(zip.toBuffer(), 'aa/x', '../x');

    await expect(readZip(toArrayBuffer(buffer))).rejects.toThrow();
  });

  it('parses a valid ZIP whose archive comment contains an EOCD signature', async () => {
    const zip = new AdmZip();
    zip.addFile('hello.txt', Buffer.from('world', 'utf8'));
    const base = zip.toBuffer();
    // Append a 26-byte comment containing PK\x05\x06 and update the EOCD commentLength field
    const eocdOffset = base.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const fakeComment = Buffer.concat([
      Buffer.from('prefix', 'utf8'),
      Buffer.from([0x50, 0x4b, 0x05, 0x06]),
      Buffer.alloc(22, 0x41),
    ]);
    const patched = Buffer.concat([base, fakeComment]);
    patched.writeUInt16LE(fakeComment.length, eocdOffset + 20);

    const entries = await readZip(toArrayBuffer(patched));
    expect(Buffer.from(entries.get('hello.txt')).toString('utf8')).toBe('world');
  });

  it('rejects encrypted ZIP entries', async () => {
    const zip = new AdmZip();
    zip.addFile('secret.txt', Buffer.from('secret', 'utf8'));
    const buf = Buffer.from(zip.toBuffer());
    const cdOffset = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt16LE(buf.readUInt16LE(cdOffset + 8) | 0x0001, cdOffset + 8);

    await expect(readZip(toArrayBuffer(buf))).rejects.toThrow(/encrypted/i);
  });

  it('rejects per-entry ZIP64 0xffffffff sentinels', async () => {
    const zip = new AdmZip();
    zip.addFile('big.txt', Buffer.from('abc', 'utf8'));
    const buf = Buffer.from(zip.toBuffer());
    const cdOffset = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt32LE(0xffffffff, cdOffset + 24);

    await expect(readZip(toArrayBuffer(buf))).rejects.toThrow(/ZIP64/i);
  });

  it('rejects central directory overflowing EOCD offset', async () => {
    const zip = new AdmZip();
    zip.addFile('a.txt', Buffer.from('hello', 'utf8'));
    const buf = Buffer.from(zip.toBuffer());
    const eocdOffset = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const origSize = buf.readUInt32LE(eocdOffset + 12);
    buf.writeUInt32LE(origSize + 4, eocdOffset + 12);

    await expect(readZip(toArrayBuffer(buf))).rejects.toThrow(/out of bounds/i);
  });

  it('rejects entries with CRC-32 mismatch', async () => {
    const zip = new AdmZip();
    zip.addFile('check.txt', Buffer.from('hello world', 'utf8'));
    zip.getEntry('check.txt').header.method = 0;
    const buf = Buffer.from(zip.toBuffer());
    const cdOffset = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    // Flip a bit in the stored CRC-32 in central directory
    buf.writeUInt32LE((buf.readUInt32LE(cdOffset + 16) ^ 1) >>> 0, cdOffset + 16);

    await expect(readZip(toArrayBuffer(buf))).rejects.toThrow(/CRC/i);
  });

  it('rejects duplicate entry names (#49)', async () => {
    const zip = new AdmZip();
    zip.addFile('a.txt', Buffer.from('one', 'utf8'));
    zip.addFile('b.txt', Buffer.from('two', 'utf8'));
    const buf = replaceAll(zip.toBuffer(), 'b.txt', 'a.txt');

    await expect(readZip(toArrayBuffer(buf))).rejects.toThrow(/duplicate/i);
  });

  it('rejects overlapping local entry ranges (#49)', async () => {
    const zip = new AdmZip();
    zip.addFile('first.txt', Buffer.from('payload-1', 'utf8'));
    zip.addFile('second.txt', Buffer.from('payload-2', 'utf8'));
    const buf = Buffer.from(zip.toBuffer());
    const firstCd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const secondCd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), firstCd + 4);
    const firstLocalOffset = buf.readUInt32LE(firstCd + 42);
    // Point second central-directory entry at the first entry's local header
    buf.writeUInt32LE(firstLocalOffset, secondCd + 42);
    buf.writeUInt32LE(buf.readUInt32LE(firstCd + 16), secondCd + 16);
    buf.writeUInt32LE(buf.readUInt32LE(firstCd + 20), secondCd + 20);
    buf.writeUInt32LE(buf.readUInt32LE(firstCd + 24), secondCd + 24);

    await expect(readZip(toArrayBuffer(buf))).rejects.toThrow(/overlap/i);
  });

  it('enforces per-entry and total uncompressed size limits including spoofed DEFLATE streams (#49)', async () => {
    const zip = new AdmZip();
    zip.addFile('bomb.txt', Buffer.alloc(4096, 0x41));
    const buf = zip.toBuffer();

    // Per-entry limit enforced
    await expect(readZip(toArrayBuffer(buf), { maxEntryBytes: 1024 })).rejects.toThrow(/limit|too large/i);

    // Spoofed small uncompressedSize header still caught while inflating
    const spoofed = Buffer.from(buf);
    const cdOffset = spoofed.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    spoofed.writeUInt32LE(100, cdOffset + 24);
    await expect(
      readZip(toArrayBuffer(spoofed), { maxEntryBytes: 1024 }),
    ).rejects.toThrow(/limit|too large/i);

    // Total cumulative limit enforced across multiple entries
    const multi = new AdmZip();
    multi.addFile('one.txt', Buffer.alloc(600, 0x41));
    multi.addFile('two.txt', Buffer.alloc(600, 0x42));
    await expect(
      readZip(toArrayBuffer(multi.toBuffer()), { maxEntryBytes: 1000, maxTotalBytes: 1000 }),
    ).rejects.toThrow(/limit|too large/i);

    // Default limits easily allow a 400 MB book
    const valid = await readZip(toArrayBuffer(multi.toBuffer()));
    expect(valid.get('one.txt').byteLength).toBe(600);
    expect(valid.get('two.txt').byteLength).toBe(600);
  });
});

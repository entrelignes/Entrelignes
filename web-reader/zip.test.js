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
});

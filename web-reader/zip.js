const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
const MAX_COMMENT_SIZE = 65535;

function decodeUtf8(bytes) {
  return new TextDecoder('utf-8').decode(bytes);
}

function isSafeEntryName(name) {
  if (!name) return false;
  if (name.includes('..')) return false;
  if (name.startsWith('/') || name.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(name)) return false;
  return true;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function findEndOfCentralDirectory(view, byteLength) {
  const minOffset = Math.max(0, byteLength - EOCD_MIN_SIZE - MAX_COMMENT_SIZE);
  for (let offset = byteLength - EOCD_MIN_SIZE; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      const commentLength = view.getUint16(offset + 20, true);
      if (commentLength === byteLength - (offset + EOCD_MIN_SIZE)) {
        return offset;
      }
    }
  }
  return -1;
}

async function inflateRaw(compressed) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress DEFLATE entries.');
  }
  const stream = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Minimal ZIP reader for .elbook packages.
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZip(input) {
  const arrayBuffer =
    input instanceof Uint8Array
      ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
      : input;
  if (!(arrayBuffer instanceof ArrayBuffer)) {
    throw new Error('readZip expects an ArrayBuffer or Uint8Array.');
  }
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < EOCD_MIN_SIZE) {
    throw new Error('Not a valid ZIP file (too small).');
  }
  const view = new DataView(arrayBuffer);

  const eocdOffset = findEndOfCentralDirectory(view, bytes.length);
  if (eocdOffset < 0) {
    throw new Error('Not a valid ZIP file (end of central directory not found).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (
    totalEntries === 0xffff ||
    centralDirOffset === 0xffffffff ||
    centralDirSize === 0xffffffff
  ) {
    throw new Error('ZIP64 archives are not supported.');
  }
  const centralDirEnd = centralDirOffset + centralDirSize;
  if (centralDirEnd > eocdOffset) {
    throw new Error('Corrupt ZIP file (central directory out of bounds).');
  }

  const entries = new Map();
  let pointer = centralDirOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (
      pointer + 46 > centralDirEnd ||
      view.getUint32(pointer, true) !== CENTRAL_DIRECTORY_SIGNATURE
    ) {
      throw new Error('Corrupt ZIP file (bad central directory entry).');
    }

    const flags = view.getUint16(pointer + 8, true);
    if ((flags & 0x0001) !== 0) {
      throw new Error('Encrypted ZIP entries are not supported.');
    }
    const method = view.getUint16(pointer + 10, true);
    const expectedCrc = view.getUint32(pointer + 16, true);
    const compressedSize = view.getUint32(pointer + 20, true);
    const uncompressedSize = view.getUint32(pointer + 24, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const localHeaderOffset = view.getUint32(pointer + 42, true);

    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new Error('ZIP64 archives are not supported.');
    }

    const nameStart = pointer + 46;
    const nameEnd = nameStart + nameLength;
    const nextPointer = nameEnd + extraLength + commentLength;
    if (nextPointer > centralDirEnd) {
      throw new Error('Corrupt ZIP file (entry out of central directory bounds).');
    }
    const name = decodeUtf8(bytes.subarray(nameStart, nameEnd));
    if (name.includes('..') || name.startsWith('/')) {
      throw new Error(`Unsafe path in ZIP entry: ${name}`);
    }
    if (!isSafeEntryName(name)) {
      throw new Error(`Invalid ZIP entry name: ${name}`);
    }

    pointer = nextPointer;

    if (
      localHeaderOffset + 30 > centralDirOffset ||
      view.getUint32(localHeaderOffset, true) !== LOCAL_HEADER_SIGNATURE
    ) {
      throw new Error(`Corrupt ZIP file (bad local header for ${name}).`);
    }
    const localFlags = view.getUint16(localHeaderOffset + 6, true);
    if ((localFlags & 0x0001) !== 0) {
      throw new Error('Encrypted ZIP entries are not supported.');
    }
    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > centralDirOffset) {
      throw new Error(`Corrupt ZIP file (data out of bounds for ${name}).`);
    }
    const raw = bytes.subarray(dataStart, dataEnd);

    let data;
    if (method === 0) {
      if (compressedSize !== uncompressedSize) {
        throw new Error(`Corrupt ZIP file (size mismatch for ${name}).`);
      }
      data = raw.slice();
    } else if (method === 8) {
      try {
        data = await inflateRaw(raw);
      } catch (err) {
        throw new Error(
          `Could not decompress ZIP entry ${name}: ${err && err.message ? err.message : err}`,
        );
      }
      if (data.byteLength !== uncompressedSize) {
        throw new Error(`Corrupt ZIP file (size mismatch for ${name}).`);
      }
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}.`);
    }

    if (crc32(data) !== expectedCrc) {
      throw new Error(`Corrupt ZIP file (CRC mismatch for ${name}).`);
    }

    entries.set(name, data);
  }

  return entries;
}

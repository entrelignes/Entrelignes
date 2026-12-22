import iconv from 'iconv-lite';

/**
 * 厳密デコードを試し、バイト列として正しいエンコーディングならその文字列を返す。
 * 通常の（置換しながら読む）デコードと違い、正規の U+FFFD を含む UTF-8 を
 * 「文字化け」と誤判定しないための判定に使う。
 */
export function tryDecodeStrict(buf: Buffer, encoding: string): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

function hasUtf8Bom(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

function decodeWithBom(buf: Buffer): string | null {
  if (hasUtf8Bom(buf)) return buf.subarray(3).toString('utf-8');
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return iconv.decode(buf, 'utf-16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return iconv.decode(buf, 'utf-16be');
  return null;
}

/**
 * バイト列から日本語の文字コードを推定してデコードする
 */
export function decodeJapaneseBuffer(buf: Buffer, hintHtml = false): string {
  const bom = decodeWithBom(buf);
  if (bom !== null) return bom;

  if (hintHtml) {
    // 先頭8KBだけASCIIとして読み、charset指定を確認
    const headAscii = buf.subarray(0, 8192).toString('ascii').toLowerCase();
    if (headAscii.includes('shift_jis') || headAscii.includes('shift-jis') || headAscii.includes('sjis')) {
      return iconv.decode(buf, 'cp932');
    }
    if (headAscii.includes('utf-8') || headAscii.includes('utf8')) {
      return buf.toString('utf-8');
    }
    if (headAscii.includes('euc-jp') || headAscii.includes('eucjp')) {
      return iconv.decode(buf, 'euc-jp');
    }
  }

  // UTF-8 として厳密に読めれば UTF-8（本文中の正規の U+FFFD で誤判定しない）
  const utf8Text = tryDecodeStrict(buf, 'utf-8');
  if (utf8Text !== null) {
    return utf8Text;
  }
  // EUC-JP として厳密に読める場合はそちら（CP932 のバイト列は通常ここで弾かれる）
  const eucText = tryDecodeStrict(buf, 'euc-jp');
  if (eucText !== null) {
    return eucText;
  }
  return iconv.decode(buf, 'cp932');
}

function normalizeCharset(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').toLowerCase();
  if (!cleaned) return null;
  if (cleaned === 'shift_jis' || cleaned === 'shift-jis' || cleaned === 'sjis' || cleaned === 'x-sjis' || cleaned === 'windows-31j' || cleaned === 'ms932') {
    return 'cp932';
  }
  if (cleaned === 'euc-jp' || cleaned === 'eucjp' || cleaned === 'x-euc-jp') return 'euc-jp';
  if (cleaned === 'iso-2022-jp') return 'iso-2022-jp';
  if (cleaned === 'utf8' || cleaned === 'utf-8') return 'utf-8';
  if (cleaned === 'latin1' || cleaned === 'iso-8859-1' || cleaned === 'windows-1252' || cleaned === 'cp1252') {
    return 'windows-1252';
  }
  return cleaned;
}

function isJapaneseEncoding(encoding: string): boolean {
  return encoding === 'cp932' || encoding === 'euc-jp' || encoding === 'iso-2022-jp';
}

function charsetFromMeta(buf: Buffer): string | null {
  const head = buf.subarray(0, 16384).toString('ascii');
  const match =
    /<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)/i.exec(head) ??
    /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([a-zA-Z0-9._-]+)/i.exec(head);
  return normalizeCharset(match?.[1]);
}

function decodeUsing(buf: Buffer, encoding: string): string | null {
  try {
    if (encoding === 'utf-8') {
      const strict = tryDecodeStrict(buf, 'utf-8');
      return strict ?? buf.toString('utf-8');
    }
    if (isJapaneseEncoding(encoding)) {
      return iconv.decode(buf, encoding);
    }
    if (iconv.encodingExists(encoding)) return iconv.decode(buf, encoding);
  } catch {
    // fall through to windows-1252
  }
  return null;
}

/**
 * Decode a web page / text response: HTTP charset, then meta charset, then
 * strict UTF-8, then windows-1252. Japanese legacy encodings keep using the
 * existing Japanese heuristic decoder.
 */
export function decodeWebBuffer(buf: Buffer, charsetHeader?: string | null): string {
  const bom = decodeWithBom(buf);
  if (bom !== null) return bom;

  const fromHeader = normalizeCharset(charsetHeader);
  if (fromHeader) {
    const decoded = decodeUsing(buf, fromHeader);
    if (decoded !== null) return decoded;
  }
  const fromMeta = charsetFromMeta(buf);
  if (fromMeta) {
    const decoded = decodeUsing(buf, fromMeta);
    if (decoded !== null) return decoded;
  }
  const utf8 = tryDecodeStrict(buf, 'utf-8');
  if (utf8 !== null) return utf8;
  return iconv.decode(buf, 'windows-1252');
}

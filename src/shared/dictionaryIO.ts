import type { DictionaryEntry } from './types';

export interface ImportedDictionaryItem {
  surface: string;
  reading: string;
  romaji?: string;
}

function escapeCsvField(value: string): string {
  // 「#」始まりは取り込み時に説明行と見なされ、タブは区切り文字と見なされるため、どちらも引用符で囲む
  if (/[",\t\r\n]/.test(value) || value.startsWith('#')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** 引用符の外にタブがあれば TSV とみなす */
function hasUnquotedTab(line: string): boolean {
  let inQuote = false;
  for (const ch of line) {
    if (ch === '"') inQuote = !inQuote;
    else if (ch === '\t' && !inQuote) return true;
  }
  return false;
}

/**
 * CSV/TSV 全体を文字ストリームとして読み、レコード（行）ごとのフィールド配列に分解する。
 * 引用符で囲まれたフィールド内の改行はレコードの区切りとみなさない
 * （先に行分割してから解釈すると、改行を含む項目が往復で壊れてしまうため）
 */
function splitCsvRecords(text: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuote = false;
  const pushField = () => {
    row.push(cur.trim());
    cur = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuote && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuote = !inQuote;
      }
    } else if (ch === delimiter && !inQuote) {
      pushField();
    } else if ((ch === '\n' || ch === '\r') && !inQuote) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      pushRow();
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    pushRow();
  }
  return rows;
}

/**
 * 「#」で始まる説明行を取り除く。引用符の中の改行は行の区切りとみなさず、
 * 引用符で囲まれた「#始まりの項目」を説明行と誤認しない
 */
function stripCommentLines(text: string): string {
  const kept: string[] = [];
  let inQuote = false;
  for (const line of text.split('\n')) {
    if (!inQuote && line.trim().startsWith('#')) {
      continue;
    }
    kept.push(line);
    for (const ch of line) {
      if (ch === '"') inQuote = !inQuote;
    }
  }
  return kept.join('\n');
}

/**
 * 読み辞書を UTF-8 BOM 付き CSV に変換する（Excel でも文字化けせず開ける）
 */
export function exportDictionaryToCsv(entries: DictionaryEntry[]): string {
  const header = 'surface,reading,romaji';
  const rows = entries.map((e) =>
    [
      escapeCsvField(e.surface),
      escapeCsvField(e.reading),
      escapeCsvField(e.romaji ?? ''),
    ].join(','),
  );
  return `\uFEFF${[header, ...rows].join('\r\n')}\r\n`;
}

/**
 * 読み辞書を共有用 JSON に変換する
 */
export function exportDictionaryToJson(entries: DictionaryEntry[]): string {
  const payload = {
    app: 'AozoraVoice',
    version: 1,
    entries: entries.map((e) => ({
      surface: e.surface,
      reading: e.reading,
      ...(e.romaji ? { romaji: e.romaji } : {}),
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export const GITHUB_DICTIONARY_CATEGORY_SLUG = 'ユーザー辞書共有-dictionaries';
export const GITHUB_DICTIONARY_BROWSE_URL = `https://github.com/benoitcollins/Entrelignes/discussions/categories/${encodeURIComponent(GITHUB_DICTIONARY_CATEGORY_SLUG)}`;

/**
 * GitHub Discussions の新規投稿画面（タイトル＆CSV本文自動入力済み）のURLを生成する。
 * URL長が長すぎる場合は truncated=true を返し、呼び出し側でクリップボードコピーを併用できる。
 */
export function buildDictionaryShareUrl(
  entries: DictionaryEntry[],
  options?: { bookTitle?: string; locale?: string },
): { url: string; csvText: string; truncated: boolean } {
  const isJa = (options?.locale ?? 'ja') === 'ja';
  const csvBody = [
    'surface,reading,romaji',
    ...entries.map((e) =>
      [
        escapeCsvField(e.surface),
        escapeCsvField(e.reading),
        escapeCsvField(e.romaji ?? ''),
      ].join(','),
    ),
  ].join('\n');

  const prefix = options?.bookTitle ? (isJa ? `【${options.bookTitle}】` : `[${options.bookTitle}] `) : '';
  const title = isJa
    ? `${prefix}ユーザー辞書（${entries.length}語）`
    : `${prefix}User Dictionary (${entries.length} entries)`;

  const fullBody = isJa
    ? [
        `Entrelignes の読み辞書（${entries.length}語）を共有します。`,
        '',
        '以下のブロックをコピーして、アプリの「辞書」タブ →「貼付」ボタンからそのまま取り込めます。',
        '',
        '```csv',
        csvBody,
        '```',
      ].join('\n')
    : [
        `Sharing an Entrelignes reading dictionary (${entries.length} entries).`,
        '',
        'Copy the block below and click "Paste" in the Dictionary tab to import directly.',
        '',
        '```csv',
        csvBody,
        '```',
      ].join('\n');

  const base = 'https://github.com/benoitcollins/Entrelignes/discussions/new';
  const params = new URLSearchParams({
    category: GITHUB_DICTIONARY_CATEGORY_SLUG,
    title,
    body: fullBody,
  });
  const candidateUrl = `${base}?${params.toString()}`;

  if (candidateUrl.length <= 6000) {
    return { url: candidateUrl, csvText: csvBody, truncated: false };
  }

  const shortBody = isJa
    ? `Entrelignes の読み辞書（${entries.length}語）を共有します。\n\n（※ 語数が多いため、クリップボードにコピーされた CSV を下に貼り付けるか、エクスポートした CSV ファイルをドラッグ＆ドロップして添付してください）\n\n\`\`\`csv\n\n\`\`\``
    : `Sharing an Entrelignes reading dictionary (${entries.length} entries).\n\n(Paste the CSV from your clipboard below or attach the exported CSV file.)\n\n\`\`\`csv\n\n\`\`\``;
  const fallbackParams = new URLSearchParams({
    category: GITHUB_DICTIONARY_CATEGORY_SLUG,
    title,
    body: shortBody,
  });
  return { url: `${base}?${fallbackParams.toString()}`, csvText: csvBody, truncated: true };
}

/**
 * JSON / CSV / TSV 形式の辞書ファイル文字列（またはMarkdownコードブロックを含む投稿本文）を自動判別してパースする
 */
export function parseImportedDictionary(rawContent: string): ImportedDictionaryItem[] {
  let content = rawContent.replace(/^\uFEFF/, '').trim();
  if (!content) return [];

  // Markdown のコードブロック（```csv ... ``` / ```json ... ``` 等）が含まれていれば中身を優先抽出
  const fencedMatch = content.match(/```(?:csv|tsv|json|txt)?\s*\r?\n([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]?.trim()) {
    content = fencedMatch[1].trim();
  }

  // 1. JSON 形式（配列 または { entries: [...] }）
  if (content.startsWith('{') || content.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error('JSONとして読み取れませんでした。形式を確認してください。');
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { entries?: unknown }).entries)
        ? (parsed as { entries: unknown[] }).entries
        : [];
    const items: ImportedDictionaryItem[] = [];
    for (const row of list) {
      if (!row || typeof row !== 'object') continue;
      const obj = row as Record<string, unknown>;
      const surface = typeof obj.surface === 'string' ? obj.surface.trim() : '';
      const reading = typeof obj.reading === 'string' ? obj.reading.trim() : '';
      const romaji = typeof obj.romaji === 'string' ? obj.romaji.trim() : '';
      if (surface && (reading || romaji)) {
        items.push({ surface, reading, ...(romaji ? { romaji } : {}) });
      }
    }
    return items;
  }

  // 2. CSV / TSV 形式
  const withoutComments = stripCommentLines(content);
  const firstLine = withoutComments.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const delimiter: ',' | '\t' = hasUnquotedTab(firstLine) ? '\t' : ',';
  const rows = splitCsvRecords(withoutComments, delimiter);
  const items: ImportedDictionaryItem[] = [];

  for (const cols of rows) {
    const surface = (cols[0] ?? '').trim();
    const reading = (cols[1] ?? '').trim();
    const romaji = (cols[2] ?? '').trim();

    // ヘッダー行を自動スキップ（コメント行の直後にヘッダーが来る場合にも対応）
    if (
      items.length === 0 &&
      (surface.toLowerCase() === 'surface' || surface === '表記' || surface === '単語') &&
      (reading.toLowerCase() === 'reading' || reading === '読み' || reading === 'よみ')
    ) {
      continue;
    }

    if (surface && (reading || romaji)) {
      items.push({ surface, reading, ...(romaji ? { romaji } : {}) });
    }
  }

  return items;
}

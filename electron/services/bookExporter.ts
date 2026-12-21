import fs from 'node:fs/promises';
import path from 'node:path';
import { applyRubyHintsAndDictionary } from '../../src/shared/morphemeDictionary';
import type {
  AozoraDocument,
  BookExportContentMode,
  BookExportRubyMode,
  ExportBookRequest,
  ExportBookResult,
  MorphemeToken,
} from '../../src/shared/types';
import { analyzeMorphemesBatch } from './morphemeService';

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    // 末尾のドットや空白は Windows で扱いが不安定なため落とす
    .replace(/[. ]+$/g, '')
    .trim();
  // 長い題名・著者名で出力パスが Windows の上限を超えないよう抑える
  const capped =
    cleaned.length > 120 ? cleaned.slice(0, 120).replace(/[. ]+$/g, '') : cleaned;
  return capped || 'book';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildColophonLines(
  doc: AozoraDocument,
  contentMode: BookExportContentMode,
  translationLang: string,
): string[] {
  const lines: string[] = [
    `作品名 / Title: ${doc.title}`,
    `著者 / Author: ${doc.author}`,
  ];
  if (doc.sourceUrl) {
    lines.push(`出典 / Source (青空文庫 Aozora Bunko): ${doc.sourceUrl}`);
  } else {
    lines.push('出典 / Source: 青空文庫 (Aozora Bunko) / ローカルテキスト');
  }
  if (contentMode !== 'original') {
    lines.push(
      `翻訳・編集注記 / Translation Note: 青空文庫収録ファイルを底本として ${translationLang.toUpperCase()} へ翻訳・整形しました（Entrelignes 出力）。`,
    );
  }
  if (doc.colophon) {
    lines.push('', '--- 底本・入力・校正情報（青空文庫より） ---', doc.colophon);
  }
  lines.push(
    '',
    '※ 青空文庫収録ファイルの取り扱い規準 (https://www.aozora.gr.jp/guide/kijyunn.html) に基づき出典情報を保持しています。',
  );
  return lines;
}

export function renderBookPlainText(req: ExportBookRequest): {
  content: string;
  translatedLines: number;
} {
  const { document: doc, contentMode, translationLang, includeColophon } = req;
  const out: string[] = [doc.title, doc.author, '', '========================================', ''];
  let translatedLines = 0;

  for (const line of doc.lines) {
    const orig = line.displayText.trim();
    const tr = line.translations?.[translationLang]?.trim() ?? '';
    if (tr) translatedLines++;

    if (line.type === 'chapter') {
      out.push('');
      if (contentMode === 'bilingual' && tr) {
        out.push(`【${orig} / ${tr}】`);
      } else if (contentMode === 'translation') {
        out.push(`【${tr || orig}】`);
      } else {
        out.push(`【${orig}】`);
      }
      out.push('');
      continue;
    }

    if (contentMode === 'bilingual') {
      out.push(orig);
      if (tr) out.push(tr);
      out.push('');
    } else if (contentMode === 'translation') {
      out.push(tr || orig);
      if (line.isParagraphEnd) out.push('');
    } else {
      out.push(orig);
      if (line.isParagraphEnd) out.push('');
    }
  }

  if (includeColophon) {
    out.push('', '========================================', '奥付 / Colophon', '========================================');
    out.push(...buildColophonLines(doc, contentMode, translationLang));
  }

  return { content: `${out.join('\n').trim()}\n`, translatedLines };
}

export function renderBookMarkdown(req: ExportBookRequest): {
  content: string;
  translatedLines: number;
} {
  const { document: doc, contentMode, translationLang, includeColophon } = req;
  const out: string[] = [`# ${doc.title}`, '', `*${doc.author}*`, '', '---', ''];
  let translatedLines = 0;

  for (const line of doc.lines) {
    const orig = line.displayText.trim();
    const tr = line.translations?.[translationLang]?.trim() ?? '';
    if (tr) translatedLines++;

    if (line.type === 'chapter') {
      if (contentMode === 'bilingual' && tr) {
        out.push(`## ${orig} — ${tr}`, '');
      } else if (contentMode === 'translation') {
        out.push(`## ${tr || orig}`, '');
      } else {
        out.push(`## ${orig}`, '');
      }
      continue;
    }

    if (contentMode === 'bilingual') {
      out.push(orig);
      if (tr) out.push(`> ${tr}`);
      out.push('');
    } else if (contentMode === 'translation') {
      out.push(tr || orig, '');
    } else {
      out.push(orig, '');
    }
  }

  if (includeColophon) {
    out.push('---', '', '### 奥付 / Colophon', '');
    for (const cLine of buildColophonLines(doc, contentMode, translationLang)) {
      out.push(cLine ? `${cLine}  ` : '');
    }
  }

  return { content: `${out.join('\n').trim()}\n`, translatedLines };
}

function renderRubyTokensHtml(
  text: string,
  rubyMode: BookExportRubyMode,
  tokens?: MorphemeToken[],
): string {
  if (rubyMode === 'none' || !tokens || tokens.length === 0) {
    return escapeHtml(text);
  }
  if (rubyMode === 'furigana') {
    return tokens
      .map((t) =>
        t.hasKanji && t.hiragana && t.hiragana !== t.surface
          ? `<ruby>${escapeHtml(t.surface)}<rt>${escapeHtml(t.hiragana)}</rt></ruby>`
          : escapeHtml(t.surface),
      )
      .join('');
  }
  // romaji
  return tokens
    .map((t) =>
      t.isSymbol || !t.romaji
        ? escapeHtml(t.surface)
        : `<ruby>${escapeHtml(t.surface)}<rt>${escapeHtml(t.romaji)}</rt></ruby>`,
    )
    .join('');
}

export function renderBookHtml(
  req: ExportBookRequest,
  morphemeMap?: Record<string, MorphemeToken[]>,
): {
  content: string;
  translatedLines: number;
} {
  const { document: doc, contentMode, translationLang, includeColophon } = req;
  const rubyMode: BookExportRubyMode =
    contentMode === 'translation' ? 'none' : (req.rubyMode ?? 'none');
  const origRubyClass =
    rubyMode === 'romaji'
      ? ' book-ruby-romaji'
      : rubyMode === 'furigana'
        ? ' book-ruby-furigana'
        : '';
  const bodyBlocks: string[] = [];
  let translatedLines = 0;

  for (const line of doc.lines) {
    const orig = line.displayText.trim();
    const tr = line.translations?.[translationLang]?.trim() ?? '';
    if (tr) translatedLines++;

    const origHtml = renderRubyTokensHtml(orig, rubyMode, morphemeMap?.[orig]);

    if (line.type === 'chapter') {
      const headingText =
        contentMode === 'bilingual' && tr
          ? `${origHtml} <span class="ch-tr">${escapeHtml(tr)}</span>`
          : contentMode === 'translation'
            ? escapeHtml(tr || orig)
            : origHtml;
      bodyBlocks.push(`<h2 class="chapter${origRubyClass}">${headingText}</h2>`);
      continue;
    }

    if (contentMode === 'bilingual') {
      bodyBlocks.push(
        `<div class="bilingual-block"><p class="orig${origRubyClass}">${origHtml}</p>${
          tr ? `<p class="trans">${escapeHtml(tr)}</p>` : ''
        }</div>`,
      );
    } else if (contentMode === 'translation') {
      bodyBlocks.push(`<p class="para">${escapeHtml(tr || orig)}</p>`);
    } else {
      bodyBlocks.push(`<p class="para${origRubyClass}">${origHtml}</p>`);
    }
  }

  const colophonHtml = includeColophon
    ? `<footer class="colophon"><h3>奥付 / Colophon</h3><pre>${escapeHtml(
        buildColophonLines(doc, contentMode, translationLang).join('\n'),
      )}</pre></footer>`
    : '';

  const sanitizeCssFont = (raw?: string, fallback = 'Georgia, "Yu Mincho", "Hiragino Mincho ProN", serif') => {
    const cleaned = (raw ?? '').replace(/[;{}<>]/g, '').trim();
    return cleaned || fallback;
  };
  const bodyCssFont = sanitizeCssFont(req.bodyFontFamily);
  const transCssFont = sanitizeCssFont(req.translationFontFamily, bodyCssFont);
  const mainArticleFont = contentMode === 'translation' ? transCssFont : bodyCssFont;

  const html = `<!doctype html>
<html lang="${contentMode === 'original' ? 'ja' : escapeHtml(translationLang)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.title)} — ${escapeHtml(doc.author)}</title>
  <style>
    body {
      max-width: 760px;
      margin: 48px auto;
      padding: 0 24px 64px;
      font-family: ${mainArticleFont};
      line-height: 1.9;
      color: #1e293b;
      background: #fdfcf8;
    }
    header.book-title {
      text-align: center;
      margin-bottom: 48px;
      padding-bottom: 24px;
      border-bottom: 1px solid #cbd5e1;
    }
    header.book-title h1 { font-size: 2rem; margin: 0 0 8px; }
    header.book-title p { font-size: 1.05rem; color: #475569; margin: 0; }
    h2.chapter {
      margin: 40px 0 18px;
      font-size: 1.3rem;
      border-left: 4px solid #4f46e5;
      padding-left: 12px;
    }
    h2.chapter .ch-tr { font-weight: 400; color: #475569; font-size: 0.95rem; margin-left: 8px; font-family: ${transCssFont}; }
    p.para { margin: 0 0 1em; text-align: justify; }
    .bilingual-block { margin: 0 0 1.4em; padding-bottom: 0.8em; border-bottom: 1px dotted #e2e8f0; }
    .bilingual-block p.orig { margin: 0 0 0.3em; color: #334155; font-family: ${bodyCssFont}; }
    .bilingual-block p.trans { margin: 0; color: #0f172a; font-family: ${transCssFont}; }
    .book-ruby-romaji { line-height: 2.55; }
    .book-ruby-furigana { line-height: 2.35; }
    .book-ruby-romaji ruby, .book-ruby-furigana ruby { ruby-position: over; ruby-align: center; margin-inline: 0.06em; }
    .book-ruby-romaji rt { font-family: "Segoe UI", "Inter", system-ui, sans-serif; font-size: 0.78em; font-weight: 500; color: #4f46e5; }
    .book-ruby-furigana rt { font-size: 0.58em; color: #0284c7; }
    footer.colophon {
      margin-top: 64px;
      padding-top: 24px;
      border-top: 2px solid #cbd5e1;
      font-size: 0.85rem;
      color: #475569;
    }
    footer.colophon pre {
      white-space: pre-wrap;
      font-family: inherit;
      line-height: 1.7;
    }
    @media print {
      body { background: #fff; margin: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <header class="book-title">
    <h1>${escapeHtml(doc.title)}</h1>
    <p>${escapeHtml(doc.author)}</p>
  </header>
  <article>
    ${bodyBlocks.join('\n    ')}
  </article>
  ${colophonHtml}
</body>
</html>
`;

  return { content: html, translatedLines };
}

export async function exportBookFile(req: ExportBookRequest): Promise<ExportBookResult> {
  await fs.mkdir(req.outputDir, { recursive: true });

  const rubyMode: BookExportRubyMode =
    req.format === 'html' && req.contentMode !== 'translation' ? (req.rubyMode ?? 'none') : 'none';

  let morphemeMap: Record<string, MorphemeToken[]> | undefined;
  if (rubyMode !== 'none') {
    const texts = req.document.lines.map((l) => l.displayText.trim()).filter(Boolean);
    const rawMap = await analyzeMorphemesBatch(texts);
    morphemeMap = {};
    const hintsByText = new Map<string, Array<{ surface: string; reading: string }>>();
    for (const l of req.document.lines) {
      if (l.rubyHints && l.rubyHints.length > 0) {
        const key = l.displayText.trim();
        const prev = hintsByText.get(key) ?? [];
        hintsByText.set(key, [...prev, ...l.rubyHints]);
      }
    }
    const dict = req.dictionary ?? [];
    for (const [k, tokens] of Object.entries(rawMap)) {
      morphemeMap[k] =
        applyRubyHintsAndDictionary(tokens, hintsByText.get(k), dict) ?? tokens;
    }
  }

  const baseSuffix =
    req.contentMode === 'original'
      ? 'ja'
      : req.contentMode === 'bilingual'
        ? `bilingual_${req.translationLang}`
        : req.translationLang;
  const suffix = rubyMode !== 'none' ? `${baseSuffix}_${rubyMode}` : baseSuffix;
  const safeBase = sanitizeFileName(`${req.document.title}_${req.document.author}_${suffix}`);
  const outPath = path.join(req.outputDir, `${safeBase}.${req.format}`);

  const rendered =
    req.format === 'html'
      ? renderBookHtml(req, morphemeMap)
      : req.format === 'md'
        ? renderBookMarkdown(req)
        : renderBookPlainText(req);

  await fs.writeFile(outPath, rendered.content, 'utf-8');

  return {
    success: true,
    outputDir: req.outputDir,
    bookFile: outPath,
    translatedLines: rendered.translatedLines,
    totalLines: req.document.lines.length,
  };
}

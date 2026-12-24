import * as cheerio from 'cheerio';
import { assertSafeHtmlDepth } from './htmlDepthGuard';
import { normalizeLanguageTag } from './bookLanguage';
import { splitLatinSentences } from './latinSentences';
import type { AozoraDocument, ChapterInfo, DictionaryEntry, RubyHint, ScriptLine } from './types';

interface ParsedPair {
  displayText: string;
  readingText: string;
  rubyHints: RubyHint[];
}

function dedupeRubyHints(hints: RubyHint[]): RubyHint[] {
  const seen = new Set<string>();
  const out: RubyHint[] = [];
  for (const h of hints) {
    const surface = h.surface.trim();
    const reading = h.reading.trim();
    if (!surface || !reading || surface === reading) continue;
    const key = `${surface}\0${reading}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ surface, reading });
  }
  return out;
}

function filterRubyHintsForText(text: string, hints: RubyHint[]): RubyHint[] {
  if (!hints.length || !text) return [];
  return hints.filter((h) => text.includes(h.surface));
}

/**
 * 青空文庫のルビ・注記付きプレーンテキスト1行から
 * 「表示用テキスト（漢字）」と「読み上げ用テキスト（ルビ展開済み）」および「原文ルビヒント」を生成する
 */
export function parseAozoraInlineText(raw: string): ParsedPair {
  // 注記 ［＃...］ を除去
  const withoutNotes = raw.replace(/［＃[^］]*］/g, '');

  // 原文ルビの抽出（1: ｜親文字《ルビ》、2: 漢字連続《ルビ》）
  const collectedHints: RubyHint[] = [];
  let reading = withoutNotes.replace(/｜([^｜《》\r\n]+)《([^》]+)》/g, (_m, base: string, rt: string) => {
    collectedHints.push({ surface: base, reading: rt });
    return rt;
  });
  reading = reading.replace(
    // 正式記法では送り仮名を含む親文字には ｜ が必須だが、変換由来のテキストでは
    // ｜なしで「静か《しずか》」のような形が混ざるため、漢字の後に続くかな
    // （送り仮名）までと、カタカナだけの親文字も拾う
    /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〇〆]+[\u3040-\u30FF]*|[ァ-ヶー]+)《([^》]+)》/g,
    (_m, base: string, rt: string) => {
      collectedHints.push({ surface: base, reading: rt });
      return rt;
    },
  );

  // 表示用：｜と《ルビ》を除去して元の表記を残す
  const displayText = withoutNotes
    .replace(/｜/g, '')
    .replace(/《[^》]*》/g, '')
    .replace(/\u3000+/g, ' ')
    .trim();

  // 万一残った ｜ や 《...》 を除去
  reading = reading
    .replace(/｜/g, '')
    .replace(/《[^》]*》/g, '')
    .replace(/\u3000+/g, ' ')
    .trim();

  return { displayText, readingText: reading, rubyHints: dedupeRubyHints(collectedHints) };
}

/**
 * 読み辞書を事前フィルタ＆長さ降順ソートして再利用可能にする
 */
export function prepareDictionary(entries: DictionaryEntry[]): DictionaryEntry[] {
  if (!entries.length) return [];
  return [...entries]
    .filter((e) => e.surface.trim().length > 0 && e.reading.trim().length > 0)
    .sort((a, b) => b.surface.length - a.surface.length);
}

/**
 * 事前ソート済みの読み辞書を適用する（毎行のソートコストを回避）
 */
export function applyPreparedDictionary(text: string, prepared: DictionaryEntry[]): string {
  if (!prepared.length) return text;
  let result = text;
  for (const entry of prepared) {
    if (result.includes(entry.surface)) {
      result = result.split(entry.surface).join(entry.reading);
    }
  }
  return result;
}

/**
 * 指定した章の行だけを残した文書を返す（書き出し対象の絞り込み用）。
 * chapterIndices が省略された場合は、そのまま返す。
 */
export function filterDocumentByChapters(
  doc: AozoraDocument,
  chapterIndices?: number[],
): AozoraDocument {
  if (!chapterIndices) return doc;
  const selected = new Set(chapterIndices);
  return { ...doc, lines: doc.lines.filter((line) => selected.has(line.chapterIndex)) };
}

/**
 * 漢字の本文（displayText）と読み上げ用テキスト（text）を先頭から照らし合わせ、
 * 原文ルビから来た読みの範囲だけを正確に特定する。
 * ルビの付いた語の位置では、読み上げ用テキストにそのルビの読みが入っているはずなので、
 * 本文側の表記と読み上げ側の読みが両方一致したときだけ「ルビ由来」とみなす。
 * 照らし合わせが途中で合わなくなった場合（手動で読みを直した行など）は null を返す。
 */
function locateRubyReadings(
  text: string,
  displayText: string,
  rubyHints: RubyHint[],
): Uint8Array | null {
  const hints = rubyHints
    .map((h) => ({ surface: h.surface.trim(), reading: h.reading.trim() }))
    .filter((h) => h.surface.length > 0 && h.reading.length > 0)
    .sort((a, b) => b.surface.length - a.surface.length);

  const mask = new Uint8Array(text.length);
  let i = 0; // 本文側の位置
  let j = 0; // 読み上げ側の位置
  while (i < displayText.length) {
    const hint = hints.find(
      (h) => displayText.startsWith(h.surface, i) && text.startsWith(h.reading, j),
    );
    if (hint) {
      mask.fill(1, j, j + hint.reading.length);
      i += hint.surface.length;
      j += hint.reading.length;
      continue;
    }
    if (j < text.length && displayText[i] === text[j]) {
      i += 1;
      j += 1;
      continue;
    }
    return null;
  }
  return j === text.length ? mask : null;
}

/**
 * ルビの読みと同じ文字列を読み上げ用テキストから探して保護範囲にする（簡易判定）。
 * 本文との照らし合わせができない行で使う。ルビの読みと同じ文字列が別の箇所にあると、そこも保護される。
 */
function locateRubyReadingsBySearch(text: string, rubyHints: RubyHint[]): Uint8Array {
  const mask = new Uint8Array(text.length);
  const readings = Array.from(
    new Set(rubyHints.map((h) => h.reading.trim()).filter((r) => r.length > 0)),
  );
  for (const reading of readings) {
    let from = 0;
    for (;;) {
      const idx = text.indexOf(reading, from);
      if (idx === -1) break;
      mask.fill(1, idx, idx + reading.length);
      from = idx + reading.length;
    }
  }
  return mask;
}

/**
 * 読み上げ用テキストに事前ソート済みの読み辞書を適用する。
 * ただし青空文庫の原文ルビ（rubyHints）の読みに当たる範囲は、辞書で上書きしない。
 * 優先順位: 原文ルビ（最優先） ＞ 読み辞書 ＞ 音声エンジンの推定
 * displayText（漢字の本文）を渡すと、本文と照らし合わせてルビの付いた箇所だけを正確に保護する。
 * 照らし合わせができない行（手動で読みを直した行など）は、ルビの読みと同じ文字列を探して保護する。
 */
export function applyPreparedDictionaryKeepingRuby(
  text: string,
  prepared: DictionaryEntry[],
  rubyHints?: RubyHint[],
  displayText?: string,
): string {
  if (!prepared.length) return text;

  const hints = rubyHints ?? [];
  const protectedMask =
    (displayText !== undefined && locateRubyReadings(text, displayText, hints)) ||
    locateRubyReadingsBySearch(text, hints);

  // 先頭から順に走査し、各位置では最も長い（ソート順で先の）辞書語を採用する
  let out = '';
  let i = 0;
  while (i < text.length) {
    let matched = false;
    for (const entry of prepared) {
      const len = entry.surface.length;
      if (len === 0 || i + len > text.length) continue;
      if (!text.startsWith(entry.surface, i)) continue;
      if (protectedMask.subarray(i, i + len).some((v) => v === 1)) continue;
      out += entry.reading;
      i += len;
      matched = true;
      break;
    }
    if (!matched) {
      out += text[i];
      i += 1;
    }
  }
  return out;
}

/**
 * 読み辞書を適用する（長い表記を優先して置換）
 */
export function applyDictionary(text: string, entries: DictionaryEntry[]): string {
  if (!entries.length) return text;
  return applyPreparedDictionary(text, prepareDictionary(entries));
}

/**
 * 1段落のテキストを「地の文」と「セリフ」に分けつつ、自然な長さの文単位に分割する
 */
function splitParagraphToSegments(
  displayParagraph: string,
  readingParagraph: string,
  language?: string,
): Array<{ type: 'narration' | 'dialogue'; displayText: string; readingText: string }> {
  if (language && language !== 'ja') {
    return splitIntoRawChunks(displayParagraph, language).map((chunk) => ({
      type: chunk.type,
      displayText: chunk.text.trim(),
      readingText: chunk.text.trim(),
    }));
  }

  const displayChunks = splitIntoRawChunks(displayParagraph, language);
  const readingChunks = splitIntoRawChunks(readingParagraph, language);

  // 分割数が一致すれば1対1で対応付け（通常は句読点とかぎ括弧が一致するため一致する）
  if (displayChunks.length === readingChunks.length) {
    return displayChunks
      .map((chunk, i) => ({
        type: chunk.type,
        displayText: chunk.text.trim(),
        readingText: readingChunks[i].text.trim(),
      }))
      .filter((item) => item.displayText.length > 0);
  }

  // 万一ルビに句点や括弧が含まれてズレた場合は安全に段落全体でフォールバック
  const trimmedDisplay = displayParagraph.trim();
  const isDialogue =
    (trimmedDisplay.startsWith('「') && trimmedDisplay.endsWith('」')) ||
    (trimmedDisplay.startsWith('『') && trimmedDisplay.endsWith('』'));

  return trimmedDisplay
    ? [
        {
          type: isDialogue ? 'dialogue' : 'narration',
          displayText: trimmedDisplay,
          readingText: readingParagraph.trim(),
        },
      ]
    : [];
}

function splitIntoRawChunks(
  text: string,
  language?: string,
): Array<{ type: 'narration' | 'dialogue'; text: string }> {
  if (language && language !== 'ja') {
    return splitLatinSentences(text);
  }

  const results: Array<{ type: 'narration' | 'dialogue'; text: string }> = [];
  let buf = '';
  // 対応する閉じ括弧のスタック。「」の中に「」や『』が入っても、内側が
  // 閉じるだけでは外側の引用を閉じない（単一フラグだと内側の閉じ括弧で
  // 外側が閉じたことになり、残りが地の文に化ける）
  const quoteStack: string[] = [];
  const inQuote = () => quoteStack.length > 0;

  const flush = (type: 'narration' | 'dialogue') => {
    const trimmed = buf.trim();
    if (trimmed) {
      results.push({ type, text: trimmed });
    }
    buf = '';
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (ch === '「' || ch === '『') {
      if (!inQuote()) {
        flush('narration');
      }
      quoteStack.push(ch === '「' ? '」' : '』');
      buf += ch;
      continue;
    }

    if (inQuote() && ch === quoteStack[quoteStack.length - 1]) {
      buf += ch;
      quoteStack.pop();
      if (!inQuote()) {
        flush('dialogue');
      }
      continue;
    }

    buf += ch;

    // 地の文では句点・感嘆符・疑問符で文を区切る（閉じ括弧の直前でない場合）
    if (!inQuote() && (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?')) {
      const next = text[i + 1];
      if (next !== '」' && next !== '』' && next !== '）' && next !== ')') {
        flush('narration');
      }
    }
  }

  flush(inQuote() ? 'dialogue' : 'narration');
  return results;
}

/**
 * 青空文庫プレーンテキスト形式をパースして AozoraDocument を生成する
 */
export function parseAozoraPlainText(
  rawText: string,
  meta?: {
    title?: string;
    author?: string;
    sourceUrl?: string;
    sourceType?: AozoraDocument['sourceType'];
    /** 本文の冒頭に作品名がないときだけ使う作品名（ローカルファイルのファイル名など） */
    fallbackTitle?: string;
    language?: string;
  },
): AozoraDocument {
  const language = normalizeLanguageTag(meta?.language);
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');

  let title = meta?.title ?? '';
  let author = meta?.author ?? '';
  let bodyStart = 0;

  // 先頭のタイトル・著者および注記説明ブロック（----- で囲まれた箇所）を検出
  const separatorIndices: number[] = [];
  for (let i = 0; i < Math.min(rawLines.length, 100); i++) {
    if (/^-{10,}$/.test(rawLines[i].trim())) {
      separatorIndices.push(i);
    }
  }

  if (separatorIndices.length >= 2) {
    const headerLines = rawLines
      .slice(0, separatorIndices[0])
      .map((l) => l.trim())
      .filter(Boolean);
    if (!title && headerLines[0]) title = headerLines[0];
    if (!author && headerLines[1]) author = headerLines[1];
    bodyStart = separatorIndices[1] + 1;
  } else if (separatorIndices.length === 1 && separatorIndices[0] <= 10) {
    // 区切りが1本だけの形式（他サイト由来など）: 直前が作品名・著者らしい
    // 短い行だけなら、そこまでをヘッダーとして扱う
    const headerLines = rawLines
      .slice(0, separatorIndices[0])
      .map((l) => l.trim())
      .filter(Boolean);
    if (
      headerLines.length >= 1 &&
      headerLines.length <= 3 &&
      headerLines.every((l) => l.length <= 60 && !/[。．.!?！？]/.test(l))
    ) {
      if (!title && headerLines[0]) title = headerLines[0];
      if (!author && headerLines[1]) author = headerLines[1];
      bodyStart = separatorIndices[0] + 1;
    }
  }
  // 冒頭から作品名が取れなかったときは、ファイル名など代わりの作品名を使う
  if (!title) title = meta?.fallbackTitle || '無題のテキスト';

  // フッタ（底本：以降）を奥付情報として保持しつつ本文から除外
  let bodyEnd = rawLines.length;
  for (let i = bodyStart; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (trimmed.startsWith('底本：') || trimmed.startsWith('入力：') || trimmed.startsWith('校正：')) {
      bodyEnd = i;
      break;
    }
  }
  const colophonText =
    bodyEnd < rawLines.length
      ? rawLines
          .slice(bodyEnd)
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n')
      : undefined;

  const lines: ScriptLine[] = [];
  const chapters: ChapterInfo[] = [];
  let currentChapterIndex = 0;

  for (let i = bodyStart; i < bodyEnd; i++) {
    const rawLine = rawLines[i];
    const trimmedRaw = rawLine.trim();
    if (!trimmedRaw) continue;

    // 見出し注記がある場合はチャプターとして扱う。
    // ただし「本文中の『見出し』という語への傍点注記」などと区別するため、
    // 注記が行末にあり、見出し語が注記の動作になっている場合だけを対象にする
    const isHeading =
      /［＃(?:[^］]*?(?:は|から))?(?:大見出し|中見出し|小見出し|見出し)[^］]*］$/.test(trimmedRaw) ||
      /［＃(?:大見出し|中見出し|小見出し|見出し)］$/.test(trimmedRaw);
    const { displayText, readingText, rubyHints } = parseAozoraInlineText(trimmedRaw);
    if (!displayText) continue;

    if (isHeading) {
      currentChapterIndex = chapters.length + 1;
      chapters.push({
        index: currentChapterIndex,
        title: displayText,
        startLineIndex: lines.length,
      });
      lines.push({
        id: `line-${lines.length}`,
        index: lines.length,
        type: 'chapter',
        chapterIndex: currentChapterIndex,
        character: 'ナレーター',
        displayText,
        readingText,
        ...(rubyHints.length > 0 ? { rubyHints } : {}),
        isParagraphEnd: true,
      });
      continue;
    }

    const segments = splitParagraphToSegments(displayText, readingText, language);
    segments.forEach((seg, segIdx) => {
      const segHints = filterRubyHintsForText(seg.displayText, rubyHints);
      lines.push({
        id: `line-${lines.length}`,
        index: lines.length,
        type: seg.type,
        chapterIndex: currentChapterIndex,
        character: seg.type === 'dialogue' ? 'セリフ' : 'ナレーター',
        displayText: seg.displayText,
        readingText: seg.readingText,
        ...(segHints.length > 0 ? { rubyHints: segHints } : {}),
        isParagraphEnd: segIdx === segments.length - 1,
      });
    });
  }

  return {
    id: `doc-${Date.now()}`,
    title: title || '無題の作品',
    author: author || '著者不明',
    sourceUrl: meta?.sourceUrl,
    sourceType: meta?.sourceType ?? 'local-file',
    ...(language ? { language } : {}),
    colophon: colophonText,
    lines,
    chapters,
  };
}

const CHAPTER_HEADING_PATTERN =
  /^(?:(?:chapitre|chapter|kapitel|cap[ií]tulo|capitolo)\s+(?:\d+|[ivxlcdm]+)\b|第[0-9０-９一二三四五六七八九十百千]+章)/i;

/** True when a short paragraph reads like a chapter heading (shared by EPUB and web imports). */
export function isChapterHeadingText(text: string): boolean {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length >= 90) return false;
  return CHAPTER_HEADING_PATTERN.test(normalized);
}

/**
 * 青空文庫XHTML（files/*.html）をパースして AozoraDocument を生成する
 */
export function parseAozoraXhtml(
  html: string,
  meta?: { sourceUrl?: string; sourceType?: AozoraDocument['sourceType']; language?: string },
): AozoraDocument {
  const language = normalizeLanguageTag(meta?.language);
  assertSafeHtmlDepth(html);
  const $ = cheerio.load(html);

  const title =
    $('h1.title').first().text().trim() ||
    $('title').first().text().trim() ||
    '無題の作品';
  const author = $('h2.author').first().text().trim() || '著者不明';

  const bibInfo = $('.bibliographical_information').first().text().trim();
  const notationInfo = $('.notation_notes').first().text().trim();
  const colophon = [bibInfo, notationInfo].filter(Boolean).join('\n\n') || undefined;

  const mainText = $('div.main_text').first();
  if (!mainText.length) {
    // 万一 main_text がない場合はプレーンテキストとしてフォールバック
    return parseAozoraPlainText($('body').text(), {
      title,
      author,
      sourceUrl: meta?.sourceUrl,
      sourceType: meta?.sourceType ?? 'aozora-url',
      language,
    });
  }

  // 不要な注記要素を除去
  mainText.find('.notes, .jisage_notes').remove();

  // <br> を改行マーカーに変換し、見出し要素にもマーカーを付与
  const paragraphs: Array<{
    isHeading: boolean;
    display: string;
    reading: string;
    rubyHints: RubyHint[];
  }> = [];

  // ruby要素を展開するためのヘルパー
  const extractPairFromHtmlFragment = (fragmentHtml: string): ParsedPair => {
    const $frag = cheerio.load(`<div id="root">${fragmentHtml}</div>`);
    const collectedHints: RubyHint[] = [];
    // 外字は <img class="gaiji" alt="※［＃...］"> で表され、.text() では
    // 無言で脱落してしまうため、先に alt の文字列へ置き換える
    // （プレーンテキスト形式の ※［＃...］ 表記と同じ扱いになる）
    $frag('#root img').each((_, img) => {
      const $img = $frag(img);
      const alt = $img.attr('alt') ?? '';
      // 対象は外字だけ（挿絵などの alt を本文に混ぜない）。alt は HTML として
      // 解釈されないようエスケープしてから差し込む
      if ($img.hasClass('gaiji') || alt.startsWith('※')) {
        const escaped = alt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        $img.replaceWith(escaped);
      }
    });
    const $rootDisplay = $frag('#root').clone();
    $rootDisplay.find('rt, rp').remove();
    const displayText = $rootDisplay
      .text()
      .replace(/［＃[^］]*］/g, '')
      .replace(/\u3000+/g, ' ')
      .trim();

    const $rootReading = $frag('#root').clone();
    $rootReading.find('ruby').each((_, el) => {
      const $ruby = $frag(el);
      const rtText = $ruby.find('rt').text().trim();
      const $baseClone = $ruby.clone();
      $baseClone.find('rt, rp').remove();
      const baseText = $baseClone.text().trim();
      if (baseText && rtText) {
        collectedHints.push({ surface: baseText, reading: rtText });
      }
      if (rtText) {
        $ruby.replaceWith(rtText);
      } else {
        $ruby.find('rp').remove();
        $ruby.replaceWith($ruby.text());
      }
    });
    const readingText = $rootReading
      .text()
      .replace(/［＃[^］]*］/g, '')
      .replace(/\u3000+/g, ' ')
      .trim();

    return { displayText, readingText, rubyHints: dedupeRubyHints(collectedHints) };
  };

  // Entirely bold short paragraphs beginning with Chapitre/Chapter/Kapitel/Capítulo/
  // Capitolo + number or 第…章 are chapter headings in EPUB and web pages alike.
  mainText.find('p').each((_, el) => {
    const $p = $(el);
    const text = $p.text();
    if (!isChapterHeadingText(text)) return;
    const inlineHtml = $p.html() ?? '';
    if (!inlineHtml) return;
    const $frag = cheerio.load(`<div id="root">${inlineHtml}</div>`);
    const $root = $frag('#root');
    const $remaining = $root.clone();
    $remaining.find('b, strong').remove();
    const outsideBoldLength = $remaining.text().replace(/\s+/g, '').length;
    const allBold = outsideBoldLength === 0 && $root.find('b, strong').length > 0;
    const style = $p.attr('style') ?? '';
    const className = $p.attr('class') ?? '';
    const styleBold =
      /(?:^|;)\s*font-weight\s*:\s*(?:bold|[6-9]00)\b/i.test(style) ||
      /(?:^|\s)(?:bold|chapter[-_]?title)(?:\s|$)/i.test(className);
    if (!allBold && !styleBold) return;
    $p.replaceWith(`<h3>${inlineHtml}</h3>`);
  });

  // main_text のHTMLを <br> や見出しタグ単位で分割して処理
  // 見出しタグを特殊トークンで囲む
  mainText.find('h3, h4, h5, .o-midashi, .naka-midashi, .ko-midashi').each((_, el) => {
    const $el = $(el);
    // 見出し内の <br> やソースの改行を残すと、後段の改行分割で開始・終了
    // マーカーが別々の行に割れて見出し判定に失敗し、マーカー文字列自体が
    // 本文に混入してしまうため、ここで1行に潰しておく
    const headingHtml = ($el.html() ?? '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/\s*\n\s*/g, ' ');
    $el.replaceWith(`\n__HEADING_START__${headingHtml}__HEADING_END__\n`);
  });

  // ブロック要素・<br> を改行に変換
  let rawHtml = mainText.html() ?? '';
  if (language && language !== 'ja') {
    // 欧文書籍はソース内の印刷改行を段落内の空白として扱う（見出しマーカーは行として残す）
    rawHtml = rawHtml
      .split(/(__HEADING_START__[\s\S]*?__HEADING_END__)/)
      .map((part, idx) => (idx % 2 === 1 ? `\n${part}\n` : part.replace(/\s*\n\s*/g, ' ')))
      .join('');
  }
  rawHtml = rawHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr[^>]*>/gi, '\n')
    .replace(/<\/(p|div)>/gi, '\n');

  for (const chunk of rawHtml.split('\n')) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;

    const headingMatch = trimmed.match(/^__HEADING_START__(.*)__HEADING_END__$/);
    if (headingMatch) {
      const pair = extractPairFromHtmlFragment(headingMatch[1]);
      if (pair.displayText) {
        paragraphs.push({
          isHeading: true,
          display: pair.displayText,
          reading: pair.readingText,
          rubyHints: pair.rubyHints,
        });
      }
      continue;
    }

    const pair = extractPairFromHtmlFragment(trimmed);
    if (pair.displayText) {
      paragraphs.push({
        isHeading: false,
        display: pair.displayText,
        reading: pair.readingText,
        rubyHints: pair.rubyHints,
      });
    }
  }

  const lines: ScriptLine[] = [];
  const chapters: ChapterInfo[] = [];
  let currentChapterIndex = 0;

  for (const p of paragraphs) {
    if (p.isHeading) {
      currentChapterIndex = chapters.length + 1;
      chapters.push({
        index: currentChapterIndex,
        title: p.display,
        startLineIndex: lines.length,
      });
      lines.push({
        id: `line-${lines.length}`,
        index: lines.length,
        type: 'chapter',
        chapterIndex: currentChapterIndex,
        character: 'ナレーター',
        displayText: p.display,
        readingText: p.reading,
        ...(p.rubyHints.length > 0 ? { rubyHints: p.rubyHints } : {}),
        isParagraphEnd: true,
      });
      continue;
    }

    const segments = splitParagraphToSegments(p.display, p.reading, language);
    segments.forEach((seg, segIdx) => {
      const segHints = filterRubyHintsForText(seg.displayText, p.rubyHints);
      lines.push({
        id: `line-${lines.length}`,
        index: lines.length,
        type: seg.type,
        chapterIndex: currentChapterIndex,
        character: seg.type === 'dialogue' ? 'セリフ' : 'ナレーター',
        displayText: seg.displayText,
        readingText: seg.readingText,
        ...(segHints.length > 0 ? { rubyHints: segHints } : {}),
        isParagraphEnd: segIdx === segments.length - 1,
      });
    });
  }

  return {
    id: `doc-${Date.now()}`,
    title,
    author,
    sourceUrl: meta?.sourceUrl,
    sourceType: meta?.sourceType ?? 'aozora-url',
    ...(language ? { language } : {}),
    colophon,
    lines,
    chapters,
  };
}

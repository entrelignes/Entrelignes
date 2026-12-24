export const MAX_HTML_NESTING_DEPTH = 1000;

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

// HTML tags that commonly appear unclosed in real-world documents and auto-close siblings
// rather than nesting arbitrarily deep.
const NON_NESTING_TAGS = new Set([
  'a', // old pages leave <a name="…"> open; the next <a> closes it
  'p',
  'li',
  'dt',
  'dd',
  'option',
  'optgroup',
  'tr',
  'td',
  'th',
  'thead',
  'tbody',
  'tfoot',
  'colgroup',
  'rb',
  'rt',
  'rtc',
  'rp',
]);

const RAW_TEXT_TAGS = new Set(['script', 'style']);

function isTagNameChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    code === 45 || // -
    code === 58 || // :
    code === 95 // _
  );
}

/**
 * Single-pass linear-time counter for HTML/XML nesting depth.
 * Ignores void tags, self-closing tags, comments/CDATA, raw script/style bodies,
 * and common unclosed HTML tags (<p>, <li>, <br>, <img>, etc.).
 */
export function measureHtmlNestingDepth(html: string, stopAbove?: number): number {
  const len = html.length;
  let depth = 0;
  let maxDepth = 0;
  let i = 0;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    i = lt + 1;
    if (i >= len) break;

    const first = html.charCodeAt(i);

    // Comment, DOCTYPE, CDATA: <!-- ... -->, <![CDATA[ ... ]]>, <! ... >
    if (first === 33) {
      if (html.startsWith('!--', i)) {
        const end = html.indexOf('-->', i + 3);
        i = end === -1 ? len : end + 3;
      } else if (html.startsWith('![CDATA[', i)) {
        const end = html.indexOf(']]>', i + 8);
        i = end === -1 ? len : end + 3;
      } else {
        const end = html.indexOf('>', i + 1);
        i = end === -1 ? len : end + 1;
      }
      continue;
    }

    // Processing instruction: <? ... ?>
    if (first === 63) {
      const end = html.indexOf('?>', i + 1);
      i = end === -1 ? len : end + 2;
      continue;
    }

    let isClosing = false;
    if (first === 47) {
      isClosing = true;
      i += 1;
    }

    const nameStart = i;
    while (i < len && isTagNameChar(html.charCodeAt(i))) {
      i += 1;
    }
    if (i === nameStart) continue;
    const tag = html.slice(nameStart, i).toLowerCase();

    // Scan to closing '>', respecting quoted attribute values.
    let quote = 0;
    let lastNonSpace = 0;
    while (i < len) {
      const c = html.charCodeAt(i);
      if (quote !== 0) {
        if (c === quote) quote = 0;
      } else if (c === 34 || c === 39) {
        quote = c;
      } else if (c === 62) {
        i += 1;
        break;
      } else if (c > 32) {
        lastNonSpace = c;
      }
      i += 1;
    }

    const isSelfClosing = !isClosing && lastNonSpace === 47; // '/'
    if (VOID_TAGS.has(tag) || NON_NESTING_TAGS.has(tag) || isSelfClosing) {
      continue;
    }

    if (!isClosing && RAW_TEXT_TAGS.has(tag)) {
      const closeRe = tag === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi;
      closeRe.lastIndex = i;
      const match = closeRe.exec(html);
      i = match ? closeRe.lastIndex : len;
      continue;
    }

    if (isClosing) {
      if (depth > 0) depth -= 1;
    } else {
      depth += 1;
      if (depth > maxDepth) {
        maxDepth = depth;
        if (stopAbove !== undefined && maxDepth > stopAbove) {
          return maxDepth;
        }
      }
    }
  }

  return maxDepth;
}

export function assertSafeHtmlDepth(
  html: string,
  maxDepth: number = MAX_HTML_NESTING_DEPTH,
): void {
  if (typeof html !== 'string' || html.length === 0) return;
  const depth = measureHtmlNestingDepth(html, maxDepth);
  if (depth > maxDepth) {
    throw new Error(
      `HTML/XML nesting depth exceeds the safe limit (${maxDepth}).`,
    );
  }
}

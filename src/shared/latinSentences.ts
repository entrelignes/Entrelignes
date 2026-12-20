const ABBREVIATIONS = new Set(
  [
    'Mr.',
    'Mrs.',
    'Ms.',
    'Dr.',
    'St.',
    'Mt.',
    'Jr.',
    'Sr.',
    'Prof.',
    'Rev.',
    'Gen.',
    'Capt.',
    'Col.',
    'Lt.',
    'vs.',
    'etc.',
    'i.e.',
    'e.g.',
    'No.',
    'Vol.',
    'ch.',
    'p.',
    'M.',
    'Mme.',
    'Mlle.',
    'Hr.',
    'Fr.',
    'z.B.',
    'usw.',
    'Sra.',
    'Srta.',
    'Ud.',
    'Uds.',
  ].map((a) => a.toLowerCase()),
);

const TERMINATORS = new Set(['.', '!', '?', '…']);
const CLOSING_CHARS = new Set(['"', '”', '’', "'", '»', ')', ']']);
const OPENING_NEXT_CHARS = new Set(['"', '“', '‘', '«', '¿', '¡']);
const DIALOGUE_START_CHARS = new Set(['"', '“', '«', '—']);

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

function isUppercaseLetter(ch: string): boolean {
  return /\p{Lu}/u.test(ch);
}

function isAbbreviationAt(text: string, terminatorIndex: number): boolean {
  const before = text.slice(0, terminatorIndex + 1);
  const match = before.match(/(?:[\p{L}]+\.)+$/u);
  if (!match) return false;
  const token = match[0];
  if (ABBREVIATIONS.has(token.toLowerCase())) return true;
  // Single uppercase letter followed by a period: initials like "J. K."
  // The English pronoun "I." is a normal sentence end, not an initial.
  if (token === 'I.') return false;
  if (token.length === 2 && /^\p{Lu}\.$/u.test(token)) return true;
  return false;
}

export function splitLatinSentences(
  text: string,
): Array<{ type: 'narration' | 'dialogue'; text: string }> {
  const results: Array<{ type: 'narration' | 'dialogue'; text: string }> = [];
  const n = text.length;
  let start = 0;
  let i = 0;

  const pushChunk = (end: number) => {
    const chunk = text.slice(start, end).trim();
    if (chunk) {
      const type = DIALOGUE_START_CHARS.has(chunk[0])
        ? 'dialogue'
        : 'narration';
      results.push({ type, text: chunk });
    }
  };

  while (i < n) {
    const ch = text[i];
    if (!TERMINATORS.has(ch)) {
      i += 1;
      continue;
    }

    // Consume a run of terminators (e.g. "...", "?!", "…").
    let j = i + 1;
    while (j < n && TERMINATORS.has(text[j])) j += 1;

    if (isAbbreviationAt(text, i)) {
      i = j;
      continue;
    }

    // Absorb closing quotes/brackets only when they immediately follow the
    // terminator (or another absorbed closing character). Exception: "»" may
    // be preceded by whitespace (French typography: "Dupont. »").
    let pos = j;
    let end = j;
    for (;;) {
      if (pos < n && CLOSING_CHARS.has(text[pos])) {
        end = pos + 1;
        pos = pos + 1;
        continue;
      }
      let p = pos;
      while (p < n && isWhitespace(text[p])) p += 1;
      if (p > pos && p < n && text[p] === '»') {
        end = p + 1;
        pos = p + 1;
        continue;
      }
      break;
    }

    let next = pos;
    while (next < n && isWhitespace(text[next])) next += 1;

    const isBoundary =
      next >= n ||
      (next > pos &&
        (isUppercaseLetter(text[next]) ||
          OPENING_NEXT_CHARS.has(text[next]) ||
          text[next] === '—'));

    if (isBoundary) {
      pushChunk(end);
      start = pos;
    }
    i = pos;
  }

  pushChunk(n);
  return results;
}

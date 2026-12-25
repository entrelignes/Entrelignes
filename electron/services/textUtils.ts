export function sanitizeFileName(name: string, fallback = 'book'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    // 末尾のドットや空白は Windows で扱いが不安定なため落とす
    .replace(/[. ]+$/g, '')
    .trim();
  // 長い題名・著者名で出力パスが Windows の上限を超えないよう抑える
  const capped =
    cleaned.length > 120 ? cleaned.slice(0, 120).replace(/[. ]+$/g, '') : cleaned;
  return capped || fallback;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

import { describe, expect, it } from 'vitest';
import {
  assertSafeHtmlDepth,
  MAX_HTML_NESTING_DEPTH,
  measureHtmlNestingDepth,
} from './htmlDepthGuard';
import { parseAozoraXhtml } from './aozoraParser';

describe('htmlDepthGuard', () => {
  it('rejects documents nested deeper than MAX_HTML_NESTING_DEPTH in linear time', () => {
    expect(MAX_HTML_NESTING_DEPTH).toBe(1000);
    const deep = '<div>'.repeat(1200) + 'hello' + '</div>'.repeat(1200);
    expect(() => assertSafeHtmlDepth(deep)).toThrow(/nesting|depth|深すぎ/i);
    expect(() => parseAozoraXhtml(deep, { sourceType: 'local-file' })).toThrow(
      /nesting|depth|深すぎ/i,
    );
  });

  it('does not count unclosed <p>, <li>, <br>, <img> and similar HTML tags as deep nesting', () => {
    const html = [
      '<!DOCTYPE html><html><body>',
      '<p>Para '.repeat(2500),
      '<ul>',
      '<li>Item <br><img src="a.png"><hr>'.repeat(2500),
      '</ul>',
      '<ruby>漢<rt>かん<rp>(</rp></ruby>'.repeat(1500),
      '<script>for (let i = 0; i < 2000; i++) { if (a < b && c < d) {} }</script>',
      '</body></html>',
    ].join('');
    expect(measureHtmlNestingDepth(html)).toBeLessThan(10);
    expect(() => assertSafeHtmlDepth(html)).not.toThrow();
  });

  it('handles self-closing tags, comments, and normal nesting accurately', () => {
    const html = '<div><!-- <div><div><div> --><span/><p>ok</p></div>';
    expect(measureHtmlNestingDepth(html)).toBe(1);
    expect(() => assertSafeHtmlDepth('<div>'.repeat(500) + 'ok' + '</div>'.repeat(500))).not.toThrow();
  });

  it('accepts old pages with thousands of unclosed <a name> anchors', () => {
    const html = `<html><body>${'<A NAME="n">text\n'.repeat(3000)}</body></html>`;
    expect(() => assertSafeHtmlDepth(html)).not.toThrow();
  });
});

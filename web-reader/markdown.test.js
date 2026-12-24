import { describe, expect, it } from 'vitest';
import { parseMiniMarkdown } from './markdown.js';

function textOf(nodes) {
  return nodes
    .map((node) => (node.type === 'text' ? node.text : textOf(node.children)))
    .join('');
}

describe('web-reader markdown', () => {
  it('parses headings, lists, quotes and emphasis', () => {
    const blocks = parseMiniMarkdown('# Title\n\nHello **bold *italic***\n\n- one\n- two\n\n1. first\n\n> quote\n\n---');
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'numberedList',
      'blockquote',
      'hr',
    ]);
    expect(blocks[0]).toMatchObject({ level: 1 });
    expect(textOf(blocks[1].children)).toBe('Hello bold italic');
  });

  it('allows only http and https links and keeps HTML as plain text', () => {
    const blocks = parseMiniMarkdown(
      '[ok](https://example.com) [bad](javascript:alert(1)) <script>x</script> ![a](https://example.com/a.png)',
    );
    const paragraph = blocks[0];
    const links = paragraph.children.filter((node) => node.type === 'link');
    expect(links.map((link) => link.href)).toEqual(['https://example.com']);
    expect(textOf(paragraph.children)).toContain('[bad](javascript:alert(1))');
    expect(textOf(paragraph.children)).toContain('<script>x</script>');
    expect(textOf(paragraph.children)).toContain('![a](https://example.com/a.png)');
  });

  it('handles pathological unclosed delimiters in linear time without stack overflow', () => {
    const start = Date.now();
    const deep = '*_'.repeat(5000);
    const deepBlocks = parseMiniMarkdown(deep);
    expect(deepBlocks).toHaveLength(1);
    expect(textOf(deepBlocks[0].children).length).toBeGreaterThan(0);

    const alternating = '**a*b_c'.repeat(200);
    const blocks = parseMiniMarkdown(alternating);
    expect(blocks).toHaveLength(1);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

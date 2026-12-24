import { describe, expect, it } from 'vitest';
import { parseMiniMarkdown, type MiniMarkdownInline } from './miniMarkdown';

function textOf(nodes: MiniMarkdownInline[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.text;
      return textOf(node.children);
    })
    .join('');
}

describe('parseMiniMarkdown', () => {
  it('parses headings, paragraphs, lists, blockquote and horizontal rule', () => {
    const blocks = parseMiniMarkdown(
      [
        '# Title',
        '',
        'First paragraph',
        'continues here.',
        '',
        '## Section',
        '',
        '- one',
        '- two',
        '',
        '1. first',
        '2. second',
        '',
        '> quoted',
        '',
        '---',
      ].join('\n'),
    );

    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'bulletList',
      'numberedList',
      'blockquote',
      'hr',
    ]);
    expect(blocks[0]).toMatchObject({ type: 'heading', level: 1 });
    expect(blocks[2]).toMatchObject({ type: 'heading', level: 2 });
    if (blocks[3].type === 'bulletList') expect(blocks[3].items).toHaveLength(2);
    if (blocks[4].type === 'numberedList') expect(blocks[4].items).toHaveLength(2);
    if (blocks[5].type === 'blockquote') {
      expect(textOf(blocks[5].children)).toBe('quoted');
    }
  });

  it('parses bold, italic and nested emphasis', () => {
    const blocks = parseMiniMarkdown('**bold *italic* bold** and *plain* and ***both***');
    expect(blocks).toHaveLength(1);
    const paragraph = blocks[0];
    expect(paragraph.type).toBe('paragraph');
    if (paragraph.type !== 'paragraph') return;
    const strong = paragraph.children.find((node) => node.type === 'strong');
    expect(strong).toBeTruthy();
    if (strong && strong.type === 'strong') {
      expect(strong.children.some((node) => node.type === 'emphasis')).toBe(true);
      expect(textOf(strong.children)).toBe('bold italic bold');
    }
    expect(textOf(paragraph.children)).toBe('bold italic bold and plain and both');
  });

  it('keeps script tags as plain text', () => {
    const blocks = parseMiniMarkdown('<script>alert(1)</script>');
    expect(blocks).toHaveLength(1);
    if (blocks[0].type === 'paragraph') {
      expect(textOf(blocks[0].children)).toBe('<script>alert(1)</script>');
      expect(blocks[0].children.every((node) => node.type === 'text')).toBe(true);
    }
  });

  it('allows only http and https links; other schemes stay plain text', () => {
    const blocks = parseMiniMarkdown(
      '[ok](https://example.com/a) [also](http://example.org) [bad](javascript:alert(1))',
    );
    const paragraph = blocks[0];
    if (paragraph.type !== 'paragraph') throw new Error('expected paragraph');
    const links = paragraph.children.filter(
      (node): node is Extract<MiniMarkdownInline, { type: 'link' }> => node.type === 'link',
    );
    expect(links.map((link) => link.href)).toEqual(['https://example.com/a', 'http://example.org']);
    expect(links.map((link) => textOf(link.children))).toEqual(['ok', 'also']);
    expect(textOf(paragraph.children)).toContain('[bad](javascript:alert(1))');
    expect(links.some((link) => link.href.startsWith('javascript:'))).toBe(false);
  });

  it('does not turn images into links', () => {
    const blocks = parseMiniMarkdown('![alt](https://example.com/x.png)');
    const paragraph = blocks[0];
    if (paragraph.type !== 'paragraph') throw new Error('expected paragraph');
    expect(paragraph.children.every((node) => node.type === 'text')).toBe(true);
    expect(textOf(paragraph.children)).toBe('![alt](https://example.com/x.png)');
  });

  it('handles pathological unclosed delimiters in linear time without stack overflow', () => {
    const start1 = performance.now();
    const blocks1 = parseMiniMarkdown('**a*b_c'.repeat(35));
    const elapsed1 = performance.now() - start1;
    expect(blocks1).toHaveLength(1);
    expect(elapsed1).toBeLessThan(200);

    const start2 = performance.now();
    const blocks2 = parseMiniMarkdown('*_'.repeat(5000));
    const elapsed2 = performance.now() - start2;
    expect(blocks2).toHaveLength(1);
    expect(elapsed2).toBeLessThan(200);
  });
});

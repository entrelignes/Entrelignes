import React, { useMemo } from 'react';
import {
  parseMiniMarkdown,
  type MiniMarkdownBlock,
  type MiniMarkdownInline,
} from '@shared/miniMarkdown';

export interface MiniMarkdownProps {
  source: string;
  onOpenExternalUrl?: (url: string) => void;
  className?: string;
}

function renderInline(
  nodes: MiniMarkdownInline[],
  onOpenExternalUrl?: (url: string) => void,
  keyPrefix = 'i',
): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.text}</React.Fragment>;
      case 'strong':
        return <strong key={key}>{renderInline(node.children, onOpenExternalUrl, key)}</strong>;
      case 'emphasis':
        return <em key={key}>{renderInline(node.children, onOpenExternalUrl, key)}</em>;
      case 'link': {
        if (!/^https?:\/\//i.test(node.href)) {
          return (
            <React.Fragment key={key}>
              {renderInline(node.children, onOpenExternalUrl, key)}
            </React.Fragment>
          );
        }
        return (
          <a
            key={key}
            href={node.href}
            rel="noopener noreferrer"
            onClick={(event) => {
              if (onOpenExternalUrl) {
                event.preventDefault();
                onOpenExternalUrl(node.href);
              }
            }}
          >
            {renderInline(node.children, onOpenExternalUrl, key)}
          </a>
        );
      }
      default:
        return null;
    }
  });
}

function renderBlock(
  block: MiniMarkdownBlock,
  key: string,
  onOpenExternalUrl?: (url: string) => void,
): React.ReactNode {
  switch (block.type) {
    case 'heading': {
      const children = renderInline(block.children, onOpenExternalUrl, key);
      if (block.level === 1) return <h1 key={key}>{children}</h1>;
      if (block.level === 2) return <h2 key={key}>{children}</h2>;
      return <h3 key={key}>{children}</h3>;
    }
    case 'paragraph':
      return <p key={key}>{renderInline(block.children, onOpenExternalUrl, key)}</p>;
    case 'bulletList':
      return (
        <ul key={key}>
          {block.items.map((item, index) => (
            <li key={`${key}-${index}`}>{renderInline(item, onOpenExternalUrl, `${key}-${index}`)}</li>
          ))}
        </ul>
      );
    case 'numberedList':
      return (
        <ol key={key}>
          {block.items.map((item, index) => (
            <li key={`${key}-${index}`}>{renderInline(item, onOpenExternalUrl, `${key}-${index}`)}</li>
          ))}
        </ol>
      );
    case 'blockquote':
      return <blockquote key={key}>{renderInline(block.children, onOpenExternalUrl, key)}</blockquote>;
    case 'hr':
      return <hr key={key} />;
    default:
      return null;
  }
}

export const MiniMarkdown: React.FC<MiniMarkdownProps> = ({
  source,
  onOpenExternalUrl,
  className,
}) => {
  const blocks = useMemo(() => parseMiniMarkdown(source), [source]);
  return (
    <div className={className ? `notes-markdown ${className}` : 'notes-markdown'}>
      {blocks.map((block, index) => renderBlock(block, `b-${index}`, onOpenExternalUrl))}
    </div>
  );
};

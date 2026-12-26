import { describe, expect, it } from 'vitest';
import { localAiKind } from './localAiKind';

describe('localAiKind', () => {
  it('knows the models that Ollama runs in its cloud', () => {
    expect(localAiKind('http://127.0.0.1:11434/v1', 'deepseek-v4.1-flash:1214-cloud')).toBe('cloud');
    expect(localAiKind('http://127.0.0.1:11434/v1', 'gpt-oss:cloud')).toBe('cloud');
  });
  it('tells this Mac from another server', () => {
    expect(localAiKind('http://localhost:1234/v1', 'gemma3')).toBe('mac');
    expect(localAiKind('https://x.trycloudflare.com/v1', 'gemma3')).toBe('other');
    expect(localAiKind('', '')).toBe('other');
  });
});

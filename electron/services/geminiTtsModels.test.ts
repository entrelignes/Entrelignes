import { describe, expect, it } from 'vitest';
import { sortedGeminiTtsModels } from './ttsService';

describe('sortedGeminiTtsModels', () => {
  it('prefers the newest generation, then flash-lite', () => {
    const sorted = sortedGeminiTtsModels([
      'gemini-2.5-flash-lite-preview-tts',
      'gemini-2.5-pro-preview-tts',
      'gemini-3.8-flash-tts',
      'gemini-3.8-flash-lite-tts',
      'gemini-3.1-flash-tts-preview',
    ]);
    expect(sorted[0]).toBe('gemini-3.8-flash-lite-tts');
    expect(sorted).toHaveLength(5);
  });
});

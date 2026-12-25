import { describe, expect, it, vi } from 'vitest';
import { resolveInitialModelForNewKey } from './aiProviders';

describe('resolveInitialModelForNewKey', () => {
  it('passes the newly entered key to listModels and selects the default OpenRouter model', async () => {
    const listModels = vi.fn(async (_provider, key?: string) => {
      if (!key) {
        return { ok: false, models: [], reason: 'No key was provided.' };
      }
      return {
        ok: true,
        models: ['openai/gpt-4o-mini', 'deepseek/deepseek-v4.1-flash'],
      };
    });

    const result = await resolveInitialModelForNewKey(
      'openrouter',
      '',
      'sk-or-fresh-key',
      listModels,
    );

    expect(listModels).toHaveBeenCalledWith('openrouter', 'sk-or-fresh-key');
    expect(result.model).toBe('deepseek/deepseek-v4.1-flash');
    expect(result.models).toEqual(['openai/gpt-4o-mini', 'deepseek/deepseek-v4.1-flash']);
  });

  it('passes the newly entered key to listModels and selects a Haiku model for Anthropic', async () => {
    const listModels = vi.fn(async (_provider, key?: string) => {
      if (!key) {
        return { ok: false, models: [], reason: 'No key was provided.' };
      }
      return {
        ok: true,
        models: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
      };
    });

    const result = await resolveInitialModelForNewKey(
      'anthropic',
      '',
      'sk-ant-fresh-key',
      listModels,
    );

    expect(listModels).toHaveBeenCalledWith('anthropic', 'sk-ant-fresh-key');
    expect(result.model).toBe('claude-haiku-4-5');
  });

  it('keeps an already configured model without overriding it', async () => {
    const listModels = vi.fn(async () => ({
      ok: true,
      models: ['deepseek/deepseek-v4.1-flash', 'openai/gpt-4o'],
    }));

    const result = await resolveInitialModelForNewKey(
      'openrouter',
      'openai/gpt-4o',
      'sk-or-key',
      listModels,
    );

    expect(result.model).toBe('openai/gpt-4o');
  });

  it('uses the default Ollama Cloud model without calling listModels', async () => {
    const listModels = vi.fn();

    const result = await resolveInitialModelForNewKey(
      'ollama-cloud',
      '',
      'ollama-key',
      listModels,
    );

    expect(listModels).not.toHaveBeenCalled();
    expect(result.model).toBe('deepseek-v4.1-flash:1214');
  });
});

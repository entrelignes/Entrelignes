import type { QwenModelId } from './types';

export const QWEN_MODEL_DEFAULT: QwenModelId =
  'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit';
export const QWEN_MODEL_SMALL: QwenModelId =
  'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit';

export const QWEN_MODELS: readonly QwenModelId[] = [QWEN_MODEL_DEFAULT, QWEN_MODEL_SMALL];

export function isQwenModelId(value: unknown): value is QwenModelId {
  return value === QWEN_MODEL_DEFAULT || value === QWEN_MODEL_SMALL;
}

export function resolveQwenModel(value?: string | null): QwenModelId {
  return value === QWEN_MODEL_SMALL ? QWEN_MODEL_SMALL : QWEN_MODEL_DEFAULT;
}

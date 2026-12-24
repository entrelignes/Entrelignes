import { describe, expect, it } from 'vitest';
import { bookVoiceChanged, isPlaybackSpeed, voiceSettingsForBook } from './bookVoice';
import type { TtsVoiceSettings } from './types';

const factory = { engine: 'voicevox' as const, voiceId: '3' };
const known = () => true;
const prev = {
  engine: 'qwen-local',
  voiceId: 'qwen::ryan',
  dialogueVoiceId: null,
  speedScale: 2,
  characterVoiceMap: {},
} as unknown as TtsVoiceSettings;

describe('voiceSettingsForBook', () => {
  it("brings back the book's own voice and normal recording speed", () => {
    const next = voiceSettingsForBook(
      prev,
      { engine: 'qwen-local', voiceId: 'qwen::ono_anna', characterVoiceMap: {} },
      known,
      factory,
    );
    expect(next.voiceId).toBe('qwen::ono_anna');
    expect(next.speedScale).toBe(1);
  });
  it('keeps the present voice for a book that never had one chosen', () => {
    const next = voiceSettingsForBook(prev, { ...factory, characterVoiceMap: { A: '1' } }, known, factory);
    expect(next.voiceId).toBe('qwen::ryan');
    expect(next.characterVoiceMap).toEqual({});
  });
  it('ignores an engine this version does not know', () => {
    const next = voiceSettingsForBook(
      prev,
      { engine: 'future' as never, voiceId: 'x', characterVoiceMap: {} },
      () => false,
      factory,
    );
    expect(next.engine).toBe('qwen-local');
  });
});

it('accepts only sensible speeds', () => {
  expect(isPlaybackSpeed(1.5)).toBe(true);
  expect(isPlaybackSpeed(0)).toBe(false);
  expect(isPlaybackSpeed('2')).toBe(false);
});

describe('bookVoiceChanged', () => {
  const base = {
    engine: 'qwen-local' as const,
    voiceId: 'qwen::ryan',
    dialogueVoiceId: null,
    speedScale: 1,
    characterVoiceMap: { Melos: 'qwen::ryan' },
  };

  it('returns false when all voice fields match', () => {
    expect(
      bookVoiceChanged(base, {
        ...base,
        characterVoiceMap: { Melos: 'qwen::ryan' },
      }),
    ).toBe(false);
  });

  it('detects remote characterVoiceMap and speedScale changes', () => {
    expect(
      bookVoiceChanged(base, {
        ...base,
        characterVoiceMap: { Melos: 'qwen::serena' },
      }),
    ).toBe(true);
    expect(
      bookVoiceChanged(base, {
        ...base,
        characterVoiceMap: { Melos: 'qwen::ryan', Selinuntius: 'qwen::aiden' },
      }),
    ).toBe(true);
    expect(bookVoiceChanged(base, { ...base, speedScale: 1.25 })).toBe(true);
  });
});

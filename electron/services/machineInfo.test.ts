import { describe, expect, it } from 'vitest';
import {
  macosVersionFromRelease,
  recommendSetup,
  SETUP_NOTE_KEYS,
  type MachineInfo,
} from './machineInfo';

function machine(overrides: Partial<MachineInfo> = {}): MachineInfo {
  return {
    arch: 'arm64',
    chip: 'Apple M1',
    totalMemGB: 16,
    freeDiskGB: 256,
    macosVersion: '14',
    ...overrides,
  };
}

describe('recommendSetup', () => {
  it('recommends online tools on an 8 GB M1 with the low-memory note', () => {
    expect(recommendSetup(machine({ totalMemGB: 8, chip: 'Apple M1' }))).toEqual({
      voice: 'online',
      translation: 'online',
      notes: [SETUP_NOTE_KEYS.lowMem],
    });
  });

  it('recommends Qwen and PLaMo 8B on a 16 GB M1 with the multitasking note', () => {
    expect(recommendSetup(machine({ totalMemGB: 16, chip: 'Apple M1' }))).toEqual({
      voice: 'qwen',
      translation: 'plamo-8b',
      notes: [SETUP_NOTE_KEYS.dontMultitask],
    });
  });

  it('recommends Qwen and PLaMo 8B on a 48 GB M4 Pro without notes', () => {
    expect(
      recommendSetup(
        machine({ totalMemGB: 48, chip: 'Apple M4 Pro', freeDiskGB: 512 }),
      ),
    ).toEqual({
      voice: 'qwen',
      translation: 'plamo-8b',
      notes: [],
    });
  });

  it('recommends PLaMo 31B with plenty of memory and disk space', () => {
    expect(
      recommendSetup(
        machine({ totalMemGB: 128, chip: 'Apple M4 Max', freeDiskGB: 256 }),
      ),
    ).toEqual({
      voice: 'qwen',
      translation: 'plamo-31b',
      notes: [],
    });
  });

  it('downgrades translation when free disk space is low', () => {
    expect(recommendSetup(machine({ totalMemGB: 48, freeDiskGB: 12 }))).toEqual({
      voice: 'qwen',
      translation: 'plamo-2b',
      notes: [SETUP_NOTE_KEYS.lowDisk],
    });
  });

  it('downgrades everything to online when almost no disk space is free', () => {
    expect(recommendSetup(machine({ totalMemGB: 16, freeDiskGB: 1 }))).toEqual({
      voice: 'online',
      translation: 'online',
      notes: [SETUP_NOTE_KEYS.dontMultitask, SETUP_NOTE_KEYS.lowDisk],
    });
  });

  it('keeps everything online on non-Apple-Silicon Macs', () => {
    expect(
      recommendSetup(machine({ arch: 'x64', totalMemGB: 32, freeDiskGB: 512 })),
    ).toEqual({
      voice: 'online',
      translation: 'online',
      notes: [SETUP_NOTE_KEYS.notArm64],
    });
  });
});

describe('macosVersionFromRelease', () => {
  it('maps Darwin releases to marketing macOS versions', () => {
    expect(macosVersionFromRelease('23.6.0')).toBe('14');
    expect(macosVersionFromRelease('24.0.0')).toBe('15');
    expect(macosVersionFromRelease('25.1.0')).toBe('26');
  });

  it('falls back to the raw release for unknown versions', () => {
    expect(macosVersionFromRelease('99.1.0')).toBe('99.1.0');
  });
});

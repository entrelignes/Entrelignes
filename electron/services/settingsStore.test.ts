import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSafeStorage = vi.hoisted(() => ({
  isEncryptionAvailable: vi.fn(() => true),
  encryptString: vi.fn((value: string) => Buffer.from(`enc:${value}`, 'utf-8')),
  decryptString: vi.fn((buf: Buffer) => {
    const str = buf.toString('utf-8');
    if (!str.startsWith('enc:')) throw new Error('decrypt failed');
    return str.slice(4);
  }),
}));

vi.mock('electron', () => ({
  safeStorage: mockSafeStorage,
}));

import {
  KEYCHAIN_UNAVAILABLE_CODE,
  getResolvedAiSecrets,
  saveAiSettings,
} from './settingsStore';

describe('settingsStore security (#19)', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'entrelignes-settings-'));
    mockSafeStorage.isEncryptionAvailable.mockReturnValue(true);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  it('writes ai-settings.json with 0o600 permissions when saving settings', async () => {
    await saveAiSettings(tmpDir, {
      openaiApiKey: 'sk-secret-value',
    });

    const filePath = path.join(tmpDir, 'ai-settings.json');
    const stat = await fs.stat(filePath);
    if (process.platform !== 'win32') {
      expect(stat.mode & 0o777).toBe(0o600);
    }
    const raw = await fs.readFile(filePath, 'utf-8');
    expect(raw).not.toContain('sk-secret-value');

    const resolved = await getResolvedAiSecrets(tmpDir);
    expect(resolved.openaiApiKey).toBe('sk-secret-value');
  });

  it('refuses silent plaintext storage of API keys when OS safeStorage is unavailable', async () => {
    mockSafeStorage.isEncryptionAvailable.mockReturnValue(false);

    await expect(
      saveAiSettings(tmpDir, {
        geminiApiKey: 'AIza-plaintext-secret',
      }),
    ).rejects.toThrow(KEYCHAIN_UNAVAILABLE_CODE);

    const filePath = path.join(tmpDir, 'ai-settings.json');
    await expect(fs.stat(filePath)).rejects.toThrow();
  });

  it('still saves non-key settings with 0o600 permissions when safeStorage is unavailable', async () => {
    mockSafeStorage.isEncryptionAvailable.mockReturnValue(false);

    const pub = await saveAiSettings(tmpDir, {
      llmProvider: 'local',
      localBaseUrl: 'http://192.168.1.50:11434/v1',
    });

    expect(pub.llmProvider).toBe('local');
    expect(pub.localBaseUrl).toBe('http://192.168.1.50:11434/v1');
    const stat = await fs.stat(path.join(tmpDir, 'ai-settings.json'));
    if (process.platform !== 'win32') {
      expect(stat.mode & 0o777).toBe(0o600);
    }
  });
});

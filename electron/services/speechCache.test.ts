import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SynthesizeRequest } from '../../src/shared/types';
import { createSilenceWavBuffer } from './audiobookExporter';
import { speechCacheKey, synthesizeWithDiskCache } from './speechCache';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'speech-cache-test-'));
  tempDirs.push(dir);
  return dir;
}

function exporterFormula(req: SynthesizeRequest): string {
  const parts: Array<string | number | undefined> = [
    req.engine,
    req.baseUrl ?? '',
    req.voiceId,
    req.speedScale,
    req.pitchScale,
    req.intonationScale,
    req.volumeScale,
    req.styleWeight,
    ...(req.qwenModel ? [req.qwenModel] : []),
    req.text,
  ];
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

const sampleRequest: SynthesizeRequest = {
  engine: 'voicevox',
  baseUrl: 'http://127.0.0.1:50021',
  text: 'こんにちは',
  voiceId: '1',
  speedScale: 1.0,
  pitchScale: 0,
  intonationScale: 1,
  volumeScale: 1,
};

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('speechCacheKey', () => {
  it('matches the audiobook exporter formula, including undefined styleWeight', () => {
    expect(sampleRequest.styleWeight).toBeUndefined();
    expect(speechCacheKey(sampleRequest)).toBe(exporterFormula(sampleRequest));

    const withStyle: SynthesizeRequest = { ...sampleRequest, styleWeight: 0.5 };
    expect(speechCacheKey(withStyle)).toBe(exporterFormula(withStyle));
  });

  it('changes the key when the Qwen model changes', () => {
    const qwen: SynthesizeRequest = {
      ...sampleRequest,
      engine: 'qwen-local',
      qwenModel: 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit',
    };
    const small: SynthesizeRequest = {
      ...qwen,
      qwenModel: 'mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit',
    };
    expect(speechCacheKey(qwen)).not.toBe(speechCacheKey(small));
    expect(speechCacheKey(small)).toBe(exporterFormula(small));
  });
});

describe('synthesizeWithDiskCache', () => {
  it('stores the first result on disk and reuses it on the second call', async () => {
    const dir = await makeTempDir();
    const wav = createSilenceWavBuffer(20, 24000, 1, 16);
    const synth = vi.fn(async () => ({
      audioBase64: wav.toString('base64'),
      mimeType: 'audio/wav' as const,
    }));

    const first = await synthesizeWithDiskCache(sampleRequest, dir, synth);
    expect(first.cached).toBe(false);
    expect(synth).toHaveBeenCalledTimes(1);

    const cachePath = path.join(dir, `${speechCacheKey(sampleRequest)}.wav`);
    expect((await fs.readFile(cachePath)).equals(wav)).toBe(true);

    const second = await synthesizeWithDiskCache(sampleRequest, dir, synth);
    expect(second.cached).toBe(true);
    expect(synth).toHaveBeenCalledTimes(1);
    expect(second.audioBase64).toBe(wav.toString('base64'));
    expect(second.mimeType).toBe('audio/wav');
  });

  it('shares one in-flight synthesis for concurrent calls with the same key', async () => {
    const dir = await makeTempDir();
    const wav = createSilenceWavBuffer(20, 24000, 1, 16);
    let calls = 0;
    const synth = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { audioBase64: wav.toString('base64'), mimeType: 'audio/wav' as const };
    };

    const [a, b] = await Promise.all([
      synthesizeWithDiskCache(sampleRequest, dir, synth),
      synthesizeWithDiskCache(sampleRequest, dir, synth),
    ]);

    expect(calls).toBe(1);
    expect(a.audioBase64).toBe(wav.toString('base64'));
    expect(b.audioBase64).toBe(wav.toString('base64'));
  });
});

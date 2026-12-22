import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SynthesizeRequest } from '../../src/shared/types';
import { createSilenceWavBuffer } from './audiobookExporter';
import { hasUsableSpeech, speechCacheKey, synthesizeWithDiskCache } from './speechCache';
import { isReplacedByRetake, longestNormalSeconds } from './speechQuality';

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

describe('recordings far too long for their text', () => {
  const req = (over: Partial<SynthesizeRequest> = {}): SynthesizeRequest => ({
    engine: 'qwen-local', language: 'fr', text: 'Chacun prend sa lunette.', voiceId: 'qwen::ryan',
    speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1, ...over,
  });
  const take = (seconds: number) => ({
    audioBase64: createSilenceWavBuffer(seconds * 1000, 24000, 1, 16).toString('base64'),
    mimeType: 'audio/wav' as const,
  });
  const seconds = (r: { audioBase64: string }) => (Buffer.from(r.audioBase64, 'base64').length - 44) / 48000;
  const cacheIn = async () => path.join(await makeTempDir(), 'audio-cache');

  it('accepts normal lengths and rejects the real faulty one', () => {
    expect(longestNormalSeconds('Chacun prend sa lunette.', 'fr')).toBeGreaterThan(3);
    expect(longestNormalSeconds('Chacun prend sa lunette.', 'fr')).toBeLessThan(10);
  });

  it('makes a faulty recording again and keeps the good take', async () => {
    const synth = vi.fn().mockResolvedValueOnce(take(60)).mockResolvedValueOnce(take(2));
    const res = await synthesizeWithDiskCache(req(), await cacheIn(), synth);
    expect(synth).toHaveBeenCalledTimes(2);
    expect(seconds(res)).toBeCloseTo(2, 1);
  });

  it('stops after three takes, keeps the shortest and does not try again later', async () => {
    const dir = await cacheIn();
    const synth = vi.fn().mockResolvedValueOnce(take(60)).mockResolvedValueOnce(take(30)).mockResolvedValue(take(40));
    expect(seconds(await synthesizeWithDiskCache(req(), dir, synth))).toBeCloseTo(30, 1);
    expect(synth).toHaveBeenCalledTimes(3);
    expect(await hasUsableSpeech(req(), dir)).toBe(true);
  });

  it('repairs an old recording only when preparing, never while listening', async () => {
    const dir = await cacheIn();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${speechCacheKey(req())}.wav`), Buffer.from(take(60).audioBase64, 'base64'));
    expect(await hasUsableSpeech(req(), dir)).toBe(false);
    const synth = vi.fn().mockResolvedValue(take(2));
    expect(seconds(await synthesizeWithDiskCache(req(), dir, synth))).toBeCloseTo(60, 1);
    expect(synth).not.toHaveBeenCalled();
    expect(seconds(await synthesizeWithDiskCache(req({ recheck: true }), dir, synth))).toBeCloseTo(2, 1);
    expect(await hasUsableSpeech(req(), dir)).toBe(true);
    expect(speechCacheKey(req({ recheck: true }))).toBe(speechCacheKey(req()));
  });

  it('keeps the old recording when the voice is not available', async () => {
    const dir = await cacheIn();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `${speechCacheKey(req())}.wav`), Buffer.from(take(60).audioBase64, 'base64'));
    const synth = vi.fn().mockRejectedValue(new Error('offline'));
    expect(seconds(await synthesizeWithDiskCache(req({ recheck: true }), dir, synth))).toBeCloseTo(60, 1);
  });

  it('leaves the other voices alone', async () => {
    const synth = vi.fn().mockResolvedValue(take(60));
    await synthesizeWithDiskCache(req({ engine: 'edge-tts' }), await cacheIn(), synth);
    expect(synth).toHaveBeenCalledTimes(1);
  });

  it('exchanges retakes between Macs only when clearly shorter', () => {
    expect(isReplacedByRetake(146, 2)).toBe(true);
    expect(isReplacedByRetake(2, 146)).toBe(false);
    expect(isReplacedByRetake(5, 4.9)).toBe(false);
    expect(isReplacedByRetake(null, 3)).toBe(false);
  });
});

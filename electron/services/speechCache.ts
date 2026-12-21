import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SynthesizeRequest, SynthesizeResponse } from '../../src/shared/types';
import {
  normalizeWavSizes,
  parseWavHeader,
  writeCacheFileAtomic,
} from './audiobookExporter';

export function speechCacheKey(req: SynthesizeRequest): string {
  const parts: Array<string | number | undefined> = [
    req.engine,
    req.baseUrl ?? '',
    req.voiceId,
    req.speedScale,
    req.pitchScale,
    req.intonationScale,
    req.volumeScale,
    req.styleWeight,
    ...(req.qwenModel && req.qwenModel.includes('0.6B') ? [req.qwenModel] : []),
    req.text,
  ];
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

const inFlight = new Map<string, Promise<Buffer>>();

async function readCachedWav(filePath: string): Promise<Buffer | null> {
  try {
    const buf = await fs.readFile(filePath);
    parseWavHeader(buf);
    const now = new Date();
    void fs.utimes(filePath, now, now).catch(() => undefined);
    return buf;
  } catch {
    return null;
  }
}

export async function synthesizeWithDiskCache(
  req: SynthesizeRequest,
  cacheDir: string,
  synth: (req: SynthesizeRequest) => Promise<SynthesizeResponse>,
): Promise<SynthesizeResponse & { cached: boolean }> {
  const key = speechCacheKey(req);
  const filePath = path.join(cacheDir, `${key}.wav`);

  const cached = await readCachedWav(filePath);
  if (cached) {
    return { audioBase64: cached.toString('base64'), mimeType: 'audio/wav', cached: true };
  }

  const flightKey = `${cacheDir}\0${key}`;
  let pending = inFlight.get(flightKey);
  if (!pending) {
    pending = (async () => {
      await fs.mkdir(cacheDir, { recursive: true });
      const res = await synth(req);
      const buf = normalizeWavSizes(Buffer.from(res.audioBase64, 'base64'));
      parseWavHeader(buf);
      await writeCacheFileAtomic(filePath, buf);
      return buf;
    })().finally(() => {
      inFlight.delete(flightKey);
    });
    inFlight.set(flightKey, pending);
  }

  const buf = await pending;
  return { audioBase64: buf.toString('base64'), mimeType: 'audio/wav', cached: false };
}

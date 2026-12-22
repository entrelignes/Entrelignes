import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SynthesizeRequest, SynthesizeResponse } from '../../src/shared/types';
import {
  acceptLong,
  isAcceptedLong,
  isTooLong,
  wavFileSeconds,
  wavSeconds,
} from './speechQuality';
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

const MAX_TAKES = 3;

/** Seconds of a WAV held in memory. */
function secondsOf(buf: Buffer): number {
  return wavSeconds(buf, buf.length) ?? 0;
}

/** True when "Prepare audio" can skip this line: a recording exists and its length is plausible. */
export async function hasUsableSpeech(req: SynthesizeRequest, cacheDir: string): Promise<boolean> {
  const key = speechCacheKey(req);
  const seconds = await wavFileSeconds(path.join(cacheDir, `${key}.wav`));
  if (seconds === null) return false;
  return !isTooLong(req, seconds) || (await isAcceptedLong(cacheDir, key));
}

/** Makes a recording; one that is far too long for its text is made again, and the shortest is kept. */
async function synthesizeBestTake(
  req: SynthesizeRequest,
  cacheDir: string,
  key: string,
  synth: (req: SynthesizeRequest) => Promise<SynthesizeResponse>,
  previous: Buffer | null,
): Promise<Buffer> {
  let best = previous;
  for (let take = 0; take < MAX_TAKES; take++) {
    let buf: Buffer;
    try {
      buf = normalizeWavSizes(Buffer.from((await synth(req)).audioBase64, 'base64'));
      parseWavHeader(buf);
    } catch (err) {
      if (best) return best;
      throw err;
    }
    if (!best || (secondsOf(buf) > 0.2 && secondsOf(buf) < secondsOf(best))) best = buf;
    if (!isTooLong(req, secondsOf(best))) return best;
  }
  await acceptLong(cacheDir, key);
  return best as Buffer;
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
  const retake =
    cached !== null &&
    req.recheck === true &&
    isTooLong(req, secondsOf(cached)) &&
    !(await isAcceptedLong(cacheDir, key));
  if (cached && !retake) {
    return { audioBase64: cached.toString('base64'), mimeType: 'audio/wav', cached: true };
  }

  const flightKey = `${cacheDir}\0${key}`;
  let pending = inFlight.get(flightKey);
  if (!pending) {
    pending = (async () => {
      await fs.mkdir(cacheDir, { recursive: true });
      const buf = await synthesizeBestTake(req, cacheDir, key, synth, cached);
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

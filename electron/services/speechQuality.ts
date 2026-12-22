import fs from 'node:fs/promises';
import path from 'node:path';
import type { SynthesizeRequest } from '../../src/shared/types';

/**
 * The local Qwen voice sometimes makes a recording far too long for its text (silence, repeated or
 * invented sounds). These helpers notice it from the length alone. Limits were set on real books:
 * Japanese, French, English and Spanish, December 2026.
 */
const SECONDS_PER_LETTER: Record<string, number> = { ja: 0.17, zh: 0.24, ko: 0.17, es: 0.115 };
const DEFAULT_SECONDS_PER_LETTER = 0.095;

/** Longest normal duration in seconds for this text. */
export function longestNormalSeconds(text: string, language = '', speed = 1): number {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const digits = text.match(/\p{N}/gu)?.length ?? 0;
  const perLetter = SECONDS_PER_LETTER[language.slice(0, 2).toLowerCase()] ?? DEFAULT_SECONDS_PER_LETTER;
  const rate = Number.isFinite(speed) && speed > 0 ? speed : 1;
  // A digit is read as a whole word.
  const expected = 0.8 + letters * perLetter + digits * 0.6;
  return (1.7 * expected + 1.5) / rate;
}

export function canRetakeSpeech(req: Pick<SynthesizeRequest, 'engine'>): boolean {
  return req.engine === 'qwen-local';
}

export function isTooLong(req: SynthesizeRequest, seconds: number): boolean {
  return canRetakeSpeech(req) && seconds > longestNormalSeconds(req.text, req.language, req.speedScale);
}

export function wavSeconds(header: Buffer, totalBytes: number): number | null {
  if (header.length < 44 || header.toString('ascii', 0, 4) !== 'RIFF') return null;
  const bytesPerSecond = header.readUInt32LE(28);
  return bytesPerSecond > 0 ? Math.max(0, totalBytes - 44) / bytesPerSecond : null;
}

export async function wavFileSeconds(filePath: string): Promise<number | null> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(filePath, 'r');
    const head = Buffer.alloc(44);
    await handle.read(head, 0, 44, 0);
    return wavSeconds(head, (await handle.stat()).size);
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** Book folders hold constant 64 kbit/s MP3 files, so the size gives the duration. */
export async function mp3FileSeconds(filePath: string): Promise<number | null> {
  try {
    return (await fs.stat(filePath)).size / 8000;
  } catch {
    return null;
  }
}

/** Two recordings of the same line: true when `current` must give way to a clearly shorter retake. */
export function isReplacedByRetake(current: number | null, other: number | null): boolean {
  if (current === null || other === null || other < 0.3) return false;
  return current > other * 1.4 && current - other > 1.5;
}

/** Recordings that stay long after several takes are remembered, so they are not redone each time. */
const markerPath = (cacheDir: string, key: string) =>
  path.join(path.dirname(cacheDir), 'audio-checked', key);

export async function isAcceptedLong(cacheDir: string, key: string): Promise<boolean> {
  return fs.access(markerPath(cacheDir, key)).then(
    () => true,
    () => false,
  );
}

export async function acceptLong(cacheDir: string, key: string): Promise<void> {
  try {
    await fs.mkdir(path.dirname(markerPath(cacheDir, key)), { recursive: true });
    await fs.writeFile(markerPath(cacheDir, key), '');
  } catch {
    // Only a convenience: without the marker the line is checked again next time.
  }
}

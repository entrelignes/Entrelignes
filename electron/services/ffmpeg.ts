import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The sound converter shipped with the app (built by scripts/build-ffmpeg.sh), run as a separate
 * program. On a system it was not built for, an ffmpeg found in the PATH is used.
 */
export function ffmpegBinary(): string {
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [
    process.env.ENTRELIGNES_FFMPEG,
    process.resourcesPath ? path.join(process.resourcesPath, 'ffmpeg', name) : undefined,
    path.join(__dirname, '..', 'resources', 'ffmpeg', name),
    path.join(process.cwd(), 'resources', 'ffmpeg', name),
  ];
  const canRunHere = process.platform === 'darwin' && process.arch === 'arm64';
  for (const [index, candidate] of candidates.entries()) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    // The copy in the source folder is for Apple chips only.
    if (index >= 2 && !canRunHere) continue;
    return candidate;
  }
  return name;
}

const MP3_TO_WAV_TIMEOUT_MS = 60_000;

/** Converts one MP3 clip to 24 kHz mono WAV, in memory; `speed` changes the pace, not the pitch. */
export function mp3BufferToWav(mp3: Buffer, options: { speed?: number; label?: string } = {}): Promise<Buffer> {
  const speed = Math.max(0.5, Math.min(2.0, options.speed || 1.0));
  const filterArgs = Math.abs(speed - 1.0) > 0.02 ? ['-af', `atempo=${speed.toFixed(2)}`] : [];
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpegBinary(),
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'mp3',
        '-i',
        'pipe:0',
        ...filterArgs,
        '-f',
        'wav',
        '-acodec',
        'pcm_s16le',
        '-ar',
        '24000',
        '-ac',
        '1',
        'pipe:1',
      ],
      { windowsHide: true },
    );
    const outChunks: Buffer[] = [];
    let stderr = '';
    // If ffmpeg hangs, stopping it makes "close" report the failure.
    const watchdog = setTimeout(() => child.kill(), MP3_TO_WAV_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4096);
    });
    child.on('error', (err) => {
      clearTimeout(watchdog);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(watchdog);
      if (code === 0 && outChunks.length > 0) {
        resolve(Buffer.concat(outChunks));
      } else {
        reject(
          new Error(`${options.label ?? 'TTS'} WAV変換に失敗しました (code ${code}): ${stderr.slice(-300)}`),
        );
      }
    });
    // ffmpeg may end before reading everything; "close" decides whether it worked.
    child.stdin.on('error', () => {});
    child.stdin.end(mp3);
  });
}

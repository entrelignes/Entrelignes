import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ffmpegBinary, mp3BufferToWav } from './ffmpeg';

const onAppleChip = process.platform === 'darwin' && process.arch === 'arm64';

describe.runIf(onAppleChip)('bundled ffmpeg', () => {
  it('is the redistributable one and contains no path of the Mac that built it', () => {
    const licence = spawnSync(ffmpegBinary(), ['-hide_banner', '-L'], { encoding: 'utf8' });
    const text = `${licence.stdout}${licence.stderr}`;
    expect(text).toContain('Lesser General Public');
    expect(text).not.toContain('nonfree');
    const version = spawnSync(ffmpegBinary(), ['-version'], { encoding: 'utf8' }).stdout;
    expect(version).toContain('--enable-libmp3lame');
    expect(version).not.toContain('/Users/');
  });

  it('has everything the app asks for', () => {
    const list = (what: string) =>
      spawnSync(ffmpegBinary(), ['-hide_banner', what], { encoding: 'utf8' }).stdout;
    for (const name of ['libmp3lame', 'aac', 'flac', 'pcm_s16le']) expect(list('-encoders')).toContain(name);
    for (const name of ['concat', 'ffmetadata', 'mp3', 'wav']) expect(list('-demuxers')).toContain(name);
    for (const name of ['mp4', 'flac', 'mp3', 'wav']) expect(list('-muxers')).toContain(name);
    for (const name of ['loudnorm', 'atempo', 'aresample']) expect(list('-filters')).toContain(name);
  });

  it('converts an MP3 clip to WAV and changes its speed', async () => {
    const second = Buffer.alloc(44 + 48_000);
    second.write('RIFF', 0);
    second.writeUInt32LE(36 + 48_000, 4);
    second.write('WAVEfmt ', 8);
    second.writeUInt32LE(16, 16);
    second.writeUInt16LE(1, 20);
    second.writeUInt16LE(1, 22);
    second.writeUInt32LE(24_000, 24);
    second.writeUInt32LE(48_000, 28);
    second.writeUInt16LE(2, 32);
    second.writeUInt16LE(16, 34);
    second.write('data', 36);
    second.writeUInt32LE(48_000, 40);
    for (let i = 0; i < 24_000; i += 1) second.writeInt16LE(Math.round(8000 * Math.sin(i / 9)), 44 + i * 2);
    const mp3 = spawnSync(
      ffmpegBinary(),
      ['-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '64k', '-f', 'mp3', 'pipe:1'],
      { input: second },
    ).stdout;
    const wav = await mp3BufferToWav(mp3);
    expect(wav.toString('latin1', 0, 4)).toBe('RIFF');
    expect(Math.abs(wav.length - second.length)).toBeLessThan(6_000);
    const faster = await mp3BufferToWav(mp3, { speed: 2 });
    expect(faster.length).toBeLessThan(wav.length * 0.6);
  });
});

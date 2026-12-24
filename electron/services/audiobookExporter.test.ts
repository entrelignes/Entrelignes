import { describe, expect, it } from 'vitest';
import type { ScriptLine } from '../../src/shared/types';
import {
  FfmpegCancelledError,
  buildCreditsText,
  buildFfmetadataContent,
  buildSrtContent,
  createSilenceWavBuffer,
  formatSrtTimestamp,
  parseWavHeader,
  runFfmpeg,
  wrapSubtitleText,
} from './audiobookExporter';

describe('audiobookExporter', () => {
  it('無音WAV生成とヘッダ解析で正確な再生時間（ミリ秒）を取得できる', () => {
    const wav = createSilenceWavBuffer(1250, 24000, 1, 16);
    const info = parseWavHeader(wav);
    expect(info.sampleRate).toBe(24000);
    expect(info.numChannels).toBe(1);
    expect(info.bitsPerSample).toBe(16);
    expect(info.durationMs).toBe(1250);
  });

  it('SRTタイムスタンプと折り返し・バイリンガル字幕を正しく生成できる', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(3661520)).toBe('01:01:01,520');

    expect(wrapSubtitleText('メロスは激怒した。必ず王を除かねばならぬ。', 12)).toBe(
      'メロスは激怒した。\n必ず王を除かねばならぬ。',
    );

    const line: ScriptLine = {
      id: 'line-0',
      index: 0,
      type: 'dialogue',
      chapterIndex: 1,
      character: 'メロス',
      displayText: '「呆れた王だ。」',
      readingText: '「あきれた王だ。」',
      translations: { en: 'What an absurd king.' },
      isParagraphEnd: true,
    };

    const srt = buildSrtContent([{ index: 0, startMs: 1000, endMs: 3500, line }], {
      includeSpeaker: true,
      maxCharsPerLine: 25,
      mode: 'bilingual',
      translationLang: 'en',
    });

    expect(srt).toContain('00:00:01,000 --> 00:00:03,500');
    expect(srt).toContain('メロス：「呆れた王だ。」');
    expect(srt).toContain('What an absurd king.');
  });

  it('FFMETADATAチャプターとクレジットテキストを生成できる', () => {
    const meta = buildFfmetadataContent('走れメロス', '太宰 治', [
      { title: '一', startMs: 0, endMs: 60000 },
    ]);
    expect(meta).toContain(';FFMETADATA1');
    expect(meta).toContain('title=走れメロス');
    expect(meta).toContain('[CHAPTER]');
    expect(meta).toContain('END=60000');

    const credits = buildCreditsText({
      title: '走れメロス',
      author: '太宰 治',
      engineName: 'VOICEVOX',
      usedVoices: ['ずんだもん（ノーマル）'],
    });
    expect(credits).toContain('VOICEVOX:ずんだもん（ノーマル）');
  });
});

describe('normalizeWavSizes', () => {
  it('大きさ欄が 0 の WAV を、実際の長さに合わせて直す', async () => {
    const { createSilenceWavBuffer, normalizeWavSizes, parseWavHeader } = await import('./audiobookExporter');
    const wav = createSilenceWavBuffer(1000, 24000, 1, 16);
    const broken = Buffer.from(wav);
    broken.writeUInt32LE(0, 40); // data の大きさ欄
    expect(parseWavHeader(broken).durationMs).toBe(0);
    expect(parseWavHeader(normalizeWavSizes(broken)).durationMs).toBe(1000);
  });
  it('正常な WAV はそのまま', async () => {
    const { createSilenceWavBuffer, normalizeWavSizes } = await import('./audiobookExporter');
    const wav = createSilenceWavBuffer(500, 24000, 1, 16);
    expect(normalizeWavSizes(wav)).toBe(wav);
  });
});

describe('runFfmpeg cancellation, timeout, and bounded stderr (#23)', () => {
  it('kills the running process immediately when cancelled via AbortSignal', async () => {
    const controller = new AbortController();
    const start = Date.now();
    const promise = runFfmpeg(['-e', 'setTimeout(() => {}, 30000)'], {
      binaryPath: process.execPath,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 80);

    await expect(promise).rejects.toBeInstanceOf(FfmpegCancelledError);
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('enforces optional timeoutMs for single-clip operations', async () => {
    const start = Date.now();
    await expect(
      runFfmpeg(['-e', 'setTimeout(() => {}, 30000)'], {
        binaryPath: process.execPath,
        timeoutMs: 120,
      }),
    ).rejects.toThrow(/タイムアウト|timed out/i);
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('bounds stderr accumulation and surfaces the trailing output on failure', async () => {
    const script = [
      'for (let i = 0; i < 100; i++) process.stderr.write("A".repeat(1024));',
      'process.stderr.write("TAIL-MARKER-END");',
      'process.exitCode = 1;',
    ].join('');

    await expect(
      runFfmpeg(['-e', script], {
        binaryPath: process.execPath,
        timeoutMs: 5000,
      }),
    ).rejects.toThrow(/TAIL-MARKER-END/);
  });
});

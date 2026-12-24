import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import {
  applyPreparedDictionaryKeepingRuby,
  filterDocumentByChapters,
  prepareDictionary,
} from '../../src/shared/aozoraParser';
import { getEnginePreset } from '../../src/shared/ttsEngines';
import { QWEN_MODEL_DEFAULT } from '../../src/shared/qwenModels';
import { resolveVoiceForLanguage } from '../../src/shared/ttsVoiceMatcher';
import type {
  ExportAudiobookRequest,
  ExportAudiobookResult,
  ExportProgressEvent,
  ScriptLine,
  SubtitleMode,
} from '../../src/shared/types';
import { hasSpeakableText } from '../../src/shared/speakable';
import { pruneAudioCache } from './audioCacheService';
import { buildCueContent } from './cueSheet';
import { speechCacheKey } from './speechCache';
import { synthesizeSpeech, type TtsServiceAuth } from './ttsService';

export interface WavFormatInfo {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  byteRate: number;
  dataSize: number;
  durationMs: number;
}

export interface TimedSubtitleEntry {
  index: number;
  startMs: number;
  endMs: number;
  line: ScriptLine;
}

// キャンセル状態は書き出しごとに持つ。モジュール共有の単一フラグだと、
// 2つの書き出しが重なったときに片方の開始・キャンセルがもう片方へ漏れる
interface ExportRunState {
  cancelled: boolean;
  abortController: AbortController;
}
let currentExportRun: ExportRunState | null = null;

export function cancelCurrentExport() {
  if (currentExportRun) {
    currentExportRun.cancelled = true;
    currentExportRun.abortController.abort();
  }
}

/**
 * WAVバイナリのヘッダを解析してフォーマットと正確な再生時間（ミリ秒）を取得する
 */
/**
 * キャッシュファイルを壊れない書き方で保存する。
 * 一時ファイルに書き終えてから名前を付け替えるので、途中で止まっても中途半端な WAV が残らない。
 */
let cacheTmpCounter = 0;
export async function writeCacheFileAtomic(targetPath: string, data: Buffer): Promise<void> {
  cacheTmpCounter += 1;
  const tmpPath = `${targetPath}.${process.pid}-${cacheTmpCounter}.tmp`;
  await fs.writeFile(tmpPath, data);
  try {
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    // 別の処理が同じ音声をすでに保存していれば、それを使う
    try {
      await fs.access(targetPath);
    } catch {
      throw err;
    }
  }
}

/**
 * WAV の「大きさ」欄を、実際のデータの長さに合わせて書き直す。
 * 一部の音声合成エンジンは逐次送信のため大きさ欄を 0 や最大値のままにして返す。
 * そのままだと再生時間が 0 と計算されたり、結合時に音が欠けたりするため。
 */
export function normalizeWavSizes(buf: Buffer): Buffer {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return buf;
  }
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (chunkId === 'data') {
      const actual = buf.length - dataStart;
      // 大きさ欄が 0 か、実際より大きい（逐次送信の目印）ときだけ書き直す。
      // データの後ろに別の情報が付いている正常なファイルは触らない。
      if (chunkSize === 0 || chunkSize > actual) {
        const out = Buffer.from(buf);
        out.writeUInt32LE(actual, offset + 4);
        out.writeUInt32LE(out.length - 8, 4);
        return out;
      }
      return buf;
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  return buf;
}

export function parseWavHeader(buf: Buffer): WavFormatInfo {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('有効なWAVファイルではありません。');
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let byteRate = 48000;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const chunkDataStart = offset + 8;

    if (chunkId === 'fmt ' && chunkDataStart + 16 <= buf.length) {
      numChannels = buf.readUInt16LE(chunkDataStart + 2);
      sampleRate = buf.readUInt32LE(chunkDataStart + 4);
      byteRate = buf.readUInt32LE(chunkDataStart + 8);
      bitsPerSample = buf.readUInt16LE(chunkDataStart + 14);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buf.length - chunkDataStart);
      break;
    }

    offset = chunkDataStart + chunkSize + (chunkSize % 2);
  }

  const effectiveByteRate = byteRate > 0 ? byteRate : sampleRate * numChannels * (bitsPerSample / 8);
  const durationMs = effectiveByteRate > 0 ? Math.round((dataSize / effectiveByteRate) * 1000) : 0;

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    byteRate: effectiveByteRate,
    dataSize,
    durationMs,
  };
}

/**
 * 指定フォーマット・指定ミリ秒の無音PCM WAVバッファを生成する
 */
export function createSilenceWavBuffer(
  durationMs: number,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16,
): Buffer {
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const numSamples = Math.max(1, Math.round((sampleRate * durationMs) / 1000));
  const dataSize = numSamples * blockAlign;
  const byteRate = sampleRate * blockAlign;

  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  if (bitsPerSample === 8) {
    // 8bit PCM の無音は符号なしの中点 0x80。0 のままだと最大振幅の
    // DCオフセットになり、結合部でノイズになる
    buf.fill(0x80, 44);
  }
  // 16bit以上ではデータ部は Buffer.alloc により 0（無音）で初期化済み
  return buf;
}

/**
 * ミリ秒を SRT タイムスタンプ形式 (HH:MM:SS,mmm) に変換する
 */
export function formatSrtTimestamp(totalMs: number): string {
  const clamped = Math.max(0, Math.round(totalMs));
  const ms = clamped % 1000;
  const totalSec = Math.floor(clamped / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hour = Math.floor(totalMin / 60);

  return (
    `${String(hour).padStart(2, '0')}:` +
    `${String(min).padStart(2, '0')}:` +
    `${String(sec).padStart(2, '0')},` +
    `${String(ms).padStart(3, '0')}`
  );
}

/**
 * 長い字幕テキストを指定文字数で自然に折り返す
 */
export function wrapSubtitleText(text: string, maxCharsPerLine: number): string {
  const clean = text.trim();
  if (maxCharsPerLine <= 0 || clean.length <= maxCharsPerLine) {
    return clean;
  }

  const lines: string[] = [];
  let remaining = clean;

  while (remaining.length > maxCharsPerLine) {
    // 句読点やスペースがあればそこで切る（後半半分の中で探す）
    const slice = remaining.slice(0, maxCharsPerLine + 1);
    const minBreak = Math.floor(maxCharsPerLine * 0.5);
    let breakAt = -1;

    for (let i = slice.length - 1; i >= minBreak; i--) {
      const ch = slice[i];
      if (ch === '。' || ch === '、' || ch === '！' || ch === '？' || ch === ' ' || ch === '　') {
        breakAt = i + 1;
        break;
      }
    }

    if (breakAt === -1) {
      breakAt = maxCharsPerLine;
    }

    lines.push(remaining.slice(0, breakAt).trim());
    remaining = remaining.slice(breakAt).trim();
  }

  if (remaining) {
    lines.push(remaining);
  }
  return lines.join('\n');
}

/**
 * SRT字幕ファイルの中身を生成する
 */
export function buildSrtContent(
  entries: TimedSubtitleEntry[],
  options: {
    includeSpeaker: boolean;
    maxCharsPerLine: number;
    mode: SubtitleMode;
    translationLang: string;
    applyFont?: boolean;
    bodyFontName?: string;
    translationFontName?: string;
  },
): string {
  const blocks: string[] = [];
  const wrapFont = (text: string, fontName?: string) => {
    if (!options.applyFont || !fontName) return text;
    const safeFace = fontName.replace(/["<>]/g, '').trim();
    return safeFace ? `<font face="${safeFace}">${text}</font>` : text;
  };

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const original = entry.line.displayText.trim();
    const translated = entry.line.translations?.[options.translationLang]?.trim() ?? '';

    const speakerPrefix =
      options.includeSpeaker && entry.line.type === 'dialogue' && entry.line.character
        ? `${entry.line.character}：`
        : '';

    let body = '';
    if (options.mode === 'translation') {
      const text = translated || original;
      const wrapped = wrapSubtitleText(`${speakerPrefix}${text}`, options.maxCharsPerLine);
      body = wrapFont(wrapped, translated ? options.translationFontName : options.bodyFontName);
    } else if (options.mode === 'bilingual') {
      const origLine = wrapFont(
        wrapSubtitleText(`${speakerPrefix}${original}`, options.maxCharsPerLine),
        options.bodyFontName,
      );
      body = translated
        ? `${origLine}\n${wrapFont(
            wrapSubtitleText(translated, options.maxCharsPerLine),
            options.translationFontName ?? options.bodyFontName,
          )}`
        : origLine;
    } else {
      body = wrapFont(
        wrapSubtitleText(`${speakerPrefix}${original}`, options.maxCharsPerLine),
        options.bodyFontName,
      );
    }

    blocks.push(
      `${i + 1}\n${formatSrtTimestamp(entry.startMs)} --> ${formatSrtTimestamp(entry.endMs)}\n${body}`,
    );
  }

  return `${blocks.join('\n\n')}\n`;
}

/**
 * M4B チャプター埋め込み用の FFMETADATA1 テキストを生成する
 */
export function buildFfmetadataContent(
  title: string,
  author: string,
  chapters: Array<{ title: string; startMs: number; endMs: number }>,
): string {
  const escapeMeta = (s: string) => s.replace(/([=;#\\\n])/g, '\\$1');
  const lines = [
    ';FFMETADATA1',
    `title=${escapeMeta(title)}`,
    `artist=${escapeMeta(author)}`,
    `album=${escapeMeta(title)}`,
    'genre=Audiobook',
  ];

  for (const ch of chapters) {
    lines.push(
      '',
      '[CHAPTER]',
      'TIMEBASE=1/1000',
      `START=${Math.max(0, Math.round(ch.startMs))}`,
      `END=${Math.max(Math.round(ch.startMs) + 1, Math.round(ch.endMs))}`,
      `title=${escapeMeta(ch.title)}`,
    );
  }

  return `${lines.join('\n')}\n`;
}

/**
 * クレジット表記テキスト（動画概要欄・配布用）を生成する
 */
export function buildCreditsText(params: {
  title: string;
  author: string;
  sourceUrl?: string;
  engineName: string;
  usedVoices: string[];
}): string {
  const voiceLines =
    params.usedVoices.length > 0
      ? params.usedVoices.map((v) => `  - ${params.engineName}:${v}`).join('\n')
      : `  - ${params.engineName}`;

  const sourceLine = params.sourceUrl ? `出典: 青空文庫 (${params.sourceUrl})` : '出典: 青空文庫 / ローカルテキスト';

  return [
    '========================================',
    'クレジット表記（動画概要欄・配布用）',
    '========================================',
    `作品名: ${params.title}`,
    `著者: ${params.author}`,
    sourceLine,
    '',
    '音声合成:',
    voiceLines,
    '',
    '※ 音声合成キャラクターごとの利用規約（商用利用・クレジット表記方法など）を',
    '   公開前に必ずご確認ください。',
    '========================================',
    '',
  ].join('\n');
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    // 末尾のドットや空白は Windows で扱いが不安定なため落とす
    .replace(/[. ]+$/g, '')
    .trim();
  // 長い作品名・著者名で出力パスが Windows の上限を超えて書き出しが
  // 失敗しないよう、ファイル名部分に上限を設ける
  const capped =
    cleaned.length > 120 ? cleaned.slice(0, 120).replace(/[. ]+$/g, '') : cleaned;
  return capped || 'audiobook';
}

const MAX_FFMPEG_STDERR_CHARS = 4096;

export class FfmpegCancelledError extends Error {
  constructor() {
    super('FFmpeg の処理をキャンセルしました。');
    this.name = 'FfmpegCancelledError';
  }
}

export interface RunFfmpegOptions {
  /** Aborting kills the spawned FFmpeg process and rejects with FfmpegCancelledError. */
  signal?: AbortSignal;
  /** Optional watchdog timeout in ms (used for single-clip encode/decode; omitted for full audiobook exports). */
  timeoutMs?: number;
  /** Optional binary override for tests (defaults to bundled ffmpeg-static). */
  binaryPath?: string;
}

export function runFfmpeg(args: string[], options?: RunFfmpegOptions): Promise<void> {
  const bin =
    options?.binaryPath ??
    (ffmpegPath ? ffmpegPath.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1') : null);
  if (!bin) {
    return Promise.reject(new Error('同梱FFmpegバイナリが見つかりませんでした。'));
  }
  if (options?.signal?.aborted) {
    return Promise.reject(new FfmpegCancelledError());
  }

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    let settled = false;
    let killEscalation: NodeJS.Timeout | null = null;
    let timeoutHandle: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (killEscalation) {
        clearTimeout(killEscalation);
        killEscalation = null;
      }
      if (options?.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    const terminateChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // already exited
      }
      killEscalation = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // already exited
        }
      }, 1500);
      killEscalation.unref?.();
    };

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      terminateChild();
      finishError(new FfmpegCancelledError());
    };

    if (options?.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    if (
      typeof options?.timeoutMs === 'number' &&
      Number.isFinite(options.timeoutMs) &&
      options.timeoutMs > 0
    ) {
      timeoutHandle = setTimeout(() => {
        terminateChild();
        finishError(
          new Error(`FFmpeg がタイムアウトしました (${Math.round(options.timeoutMs! / 1000)}秒)`),
        );
      }, options.timeoutMs);
    }

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > MAX_FFMPEG_STDERR_CHARS) {
        stderr = stderr.slice(-MAX_FFMPEG_STDERR_CHARS);
      }
    });
    child.on('error', (err) => finishError(err));
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg が異常終了しました (code ${code}): ${stderr.slice(-500)}`));
      }
    });
  });
}

function escapeConcatPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/'/g, "'\\''");
}

/**
 * 1冊まるごとオーディオブック化＆.srt字幕・クレジット自動出力
 */
export async function exportAudiobook(
  req: ExportAudiobookRequest,
  cacheDir: string,
  onProgress: (event: ExportProgressEvent) => void,
  auth?: TtsServiceAuth,
): Promise<ExportAudiobookResult> {
  const runState: ExportRunState = { cancelled: false, abortController: new AbortController() };
  currentExportRun = runState;
  const { voiceSettings, dictionary } = req;
  // 章の指定があれば、その章の行だけを書き出す
  const doc = filterDocumentByChapters(req.document, req.chapterIndices);

  if (!doc.lines.length) {
    throw new Error('書き出す台本行がありません。');
  }

  await fs.mkdir(cacheDir, { recursive: true });
  // キャッシュが際限なく増えないよう、古いものから上限まで間引く
  await pruneAudioCache(cacheDir).catch(() => undefined);
  await fs.mkdir(req.outputDir, { recursive: true });

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-export-'));
  const usedVoiceIds = new Set<string>();
  let cachedHits = 0;

  interface SynthesizedItem {
    line: ScriptLine;
    /** 記号だけの行（「＊ ＊ ＊」など）は合成しないので null（無音の間だけ入れる） */
    wavPath: string | null;
    durationMs: number;
    pauseAfterMs: number;
    format: WavFormatInfo | null;
  }

  const synthesized: SynthesizedItem[] = new Array(doc.lines.length);
  const inFlightSynthesis = new Map<string, Promise<Buffer>>();
  const preparedDictionary = prepareDictionary(dictionary);
  const concurrency =
    voiceSettings.engine === 'edge-tts' || voiceSettings.engine === 'openai-tts'
      ? 4
      : voiceSettings.engine === 'google-tts' ||
          voiceSettings.engine === 'gemini-tts' ||
          voiceSettings.engine === 'openrouter-tts'
        ? 2
        : 1;

  try {
    // 1. 全行の音声合成（キャッシュ優先・クラウド系エンジンは安全な並列数で高速合成）
    let nextIndex = 0;
    let completedCount = 0;
    let firstError: unknown = null;

    const worker = async () => {
      while (true) {
        if (runState.cancelled || firstError) return;
        const i = nextIndex++;
        if (i >= doc.lines.length) return;

        const line = doc.lines[i];
        const charVoice = line.character ? voiceSettings.characterVoiceMap?.[line.character] : undefined;
        const rawVoiceId =
          line.voiceIdOverride ??
          charVoice ??
          (line.type === 'dialogue' && voiceSettings.dialogueVoiceId
            ? voiceSettings.dialogueVoiceId
            : voiceSettings.voiceId);

        const useTranslation = req.speechSource === 'translation';
        const translatedText = line.translations?.[req.translationLang]?.trim();
        const voiceId =
          useTranslation && translatedText
            ? resolveVoiceForLanguage(voiceSettings.engine, rawVoiceId, req.translationLang)
            : rawVoiceId;
        usedVoiceIds.add(voiceId);

        const baseReading =
          useTranslation && translatedText
            ? translatedText
            : (line.customReadingText ?? line.readingText);
        // 原文ルビの読みは辞書で上書きしない（優先順位: 原文ルビ ＞ 読み辞書）
        const textToSpeak = useTranslation
          ? baseReading
          : applyPreparedDictionaryKeepingRuby(
              baseReading,
              preparedDictionary,
              line.rubyHints,
              line.displayText,
            );

        const pauseAfterMsForLine =
          i === doc.lines.length - 1
            ? 500
            : line.type === 'chapter'
              ? voiceSettings.pauseChapterMs
              : line.isParagraphEnd
                ? voiceSettings.pauseParagraphMs
                : voiceSettings.pauseSentenceMs;

        // 記号だけの行は音声合成エンジンが空の音声やエラーを返すため、合成せず「間」だけにする
        if (!hasSpeakableText(textToSpeak)) {
          synthesized[i] = {
            line,
            wavPath: null,
            durationMs: 0,
            pauseAfterMs: pauseAfterMsForLine,
            format: null,
          };
          completedCount++;
          onProgress({
            phase: 'synthesizing',
            current: completedCount,
            total: doc.lines.length,
            cachedHits,
            message: `${completedCount} / ${doc.lines.length} 行目（記号のみのため無音）`,
          });
          continue;
        }

        const qwenModel =
          voiceSettings.engine === 'qwen-local'
            ? (voiceSettings.qwenModel ?? QWEN_MODEL_DEFAULT)
            : undefined;
        const hash = speechCacheKey({
          engine: voiceSettings.engine,
          baseUrl: req.engineBaseUrl,
          voiceId,
          speedScale: voiceSettings.speedScale,
          pitchScale: voiceSettings.pitchScale,
          intonationScale: voiceSettings.intonationScale,
          volumeScale: voiceSettings.volumeScale,
          styleWeight: voiceSettings.styleWeight,
          ...(qwenModel ? { qwenModel } : {}),
          text: textToSpeak,
        });
        const cachedWavPath = path.join(cacheDir, `${hash}.wav`);

        let wavBuf: Buffer;
        let hit = false;
        try {
          wavBuf = await fs.readFile(cachedWavPath);
          // 壊れたキャッシュは使わずに作り直す（下の catch で合成して上書きする）
          parseWavHeader(wavBuf);
          hit = true;
          cachedHits++;
          // 使った音声は「最近使った」扱いにして、キャッシュの自動整理で先に消されないようにする
          const now = new Date();
          void fs.utimes(cachedWavPath, now, now).catch(() => undefined);
        } catch {
          if (runState.cancelled || firstError) return;
          try {
            // 同じ内容の行（「はい」など）を同時に合成・保存しないよう、1回の合成を共有する
            let pending = inFlightSynthesis.get(hash);
            if (!pending) {
              pending = (async () => {
                const res = await synthesizeSpeech(
                  {
                    engine: voiceSettings.engine,
                    baseUrl: req.engineBaseUrl,
                    text: textToSpeak,
                    voiceId,
                    speedScale: voiceSettings.speedScale,
                    pitchScale: voiceSettings.pitchScale,
                    intonationScale: voiceSettings.intonationScale,
                    volumeScale: voiceSettings.volumeScale,
                    styleWeight: voiceSettings.styleWeight,
                    ...(qwenModel ? { qwenModel } : {}),
                  },
                  auth,
                );
                const buf = normalizeWavSizes(Buffer.from(res.audioBase64, 'base64'));
                // 壊れた音声を残さないよう、確認してから一時ファイル経由で保存する
                parseWavHeader(buf);
                await writeCacheFileAtomic(cachedWavPath, buf);
                return buf;
              })();
              inFlightSynthesis.set(hash, pending);
            }
            wavBuf = await pending;
          } catch (err) {
            if (!firstError) firstError = err;
            return;
          }
        }

        const wavFormat = parseWavHeader(wavBuf);

        synthesized[i] = {
          line,
          wavPath: cachedWavPath,
          durationMs: wavFormat.durationMs,
          pauseAfterMs: pauseAfterMsForLine,
          format: wavFormat,
        };

        completedCount++;
        onProgress({
          phase: 'synthesizing',
          current: completedCount,
          total: doc.lines.length,
          cachedHits,
          message: `${completedCount} / ${doc.lines.length} 行目を${hit ? 'キャッシュから再利用' : '音声合成'}しました`,
        });
      }
    };

    const workerCount = Math.min(concurrency, doc.lines.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (firstError) {
      throw firstError;
    }

    if (runState.cancelled) {
      onProgress({
        phase: 'cancelled',
        current: completedCount,
        total: doc.lines.length,
        cachedHits,
        message: '書き出しをキャンセルしました（生成済みの行はキャッシュに保存されています）。',
      });
      return {
        success: false,
        cancelled: true,
        outputDir: req.outputDir,
        audioFiles: [],
        totalDurationMs: 0,
        cachedHits,
      };
    }

    // 2. タイムライン計算（字幕 & チャプター用）＆無音WAV準備
    const baseFormat = synthesized.find((item) => item.format)?.format;
    if (!baseFormat) {
      throw new Error('読み上げられる文字を含む行がありません（記号だけの行は音声になりません）。');
    }
    const silenceCache = new Map<number, string>();
    const getSilenceFile = async (ms: number): Promise<string | null> => {
      if (ms <= 0) return null;
      const existing = silenceCache.get(ms);
      if (existing) return existing;
      const silencePath = path.join(tempDir, `silence-${ms}.wav`);
      const buf = createSilenceWavBuffer(
        ms,
        baseFormat.sampleRate,
        baseFormat.numChannels,
        baseFormat.bitsPerSample,
      );
      await fs.writeFile(silencePath, buf);
      silenceCache.set(ms, silencePath);
      return silencePath;
    };

    const concatEntries: string[] = [];
    const subtitleEntries: TimedSubtitleEntry[] = [];
    const chapterRanges: Array<{ index: number; title: string; startMs: number; endMs: number }> = [];
    const chapterConcatMap = new Map<number, { title: string; entries: string[] }>();

    let cursorMs = 0;

    for (const item of synthesized) {
      const startMs = cursorMs;
      const endMs = cursorMs + item.durationMs;

      // 無音の行（記号だけの行）は字幕に出さない
      if (item.wavPath) {
        subtitleEntries.push({
          index: item.line.index,
          startMs,
          endMs,
          line: item.line,
        });
      }

      // チャプター開始位置の記録
      if (item.line.type === 'chapter') {
        if (chapterRanges.length > 0) {
          chapterRanges[chapterRanges.length - 1].endMs = startMs;
        }
        chapterRanges.push({
          index: item.line.chapterIndex,
          title: item.line.displayText,
          startMs,
          endMs,
        });
      }

      const chKey = item.line.chapterIndex;
      if (!chapterConcatMap.has(chKey)) {
        const chTitle =
          doc.chapters.find((c) => c.index === chKey)?.title ??
          (chKey === 0 ? '導入' : `第${chKey}章`);
        chapterConcatMap.set(chKey, { title: chTitle, entries: [] });
      }

      if (item.wavPath) {
        concatEntries.push(`file '${escapeConcatPath(item.wavPath)}'`);
        chapterConcatMap.get(chKey)!.entries.push(`file '${escapeConcatPath(item.wavPath)}'`);
      }

      const silencePath = await getSilenceFile(item.pauseAfterMs);
      if (silencePath) {
        concatEntries.push(`file '${escapeConcatPath(silencePath)}'`);
        chapterConcatMap.get(chKey)!.entries.push(`file '${escapeConcatPath(silencePath)}'`);
      }

      cursorMs = endMs + item.pauseAfterMs;
    }

    if (chapterRanges.length > 0) {
      chapterRanges[chapterRanges.length - 1].endMs = cursorMs;
    }

    // 3. FFmpeg で結合＆エンコード
    onProgress({
      phase: 'merging',
      current: doc.lines.length,
      total: doc.lines.length,
      cachedHits,
      message: `FFmpeg で ${req.format.toUpperCase()} を書き出しています...`,
    });

    const safeBaseName = sanitizeFileName(`${doc.title}_${doc.author}`);
    const audioFiles: string[] = [];

    const concatListPath = path.join(tempDir, 'concat.txt');
    await fs.writeFile(concatListPath, `${concatEntries.join('\n')}\n`, 'utf-8');

    const mainOutputPath = path.join(req.outputDir, `${safeBaseName}.${req.format}`);
    // サンプリング周波数を必ず指定する。
    // - loudnorm は指定しないと出力を 192kHz にしてしまう
    // - 元の音声が 24kHz のままだと、MP3 は 192kbps を出せず 160kbps に下がる
    // FLAC / WAV は元の音声と同じ周波数（容量を増やさない）、MP3 / M4B は 48kHz にそろえる。
    const loudnormArgs = req.normalizeLoudness ? ['-af', 'loudnorm=I=-16:TP=-1.5:LRA=11'] : [];
    const lossySampleRateArgs = ['-ar', '48000'];
    const outputSampleRate =
      req.format === 'flac' || req.format === 'wav' ? baseFormat.sampleRate : 48000;
    const audioFilterArgs = [...loudnormArgs, '-ar', String(outputSampleRate)];

    const ffmpegSignal = { signal: runState.abortController.signal };

    try {
      if (req.format === 'm4b') {
        const metaPath = path.join(tempDir, 'ffmetadata.txt');
        await fs.writeFile(
          metaPath,
          buildFfmetadataContent(doc.title, doc.author, chapterRanges),
          'utf-8',
        );
        await runFfmpeg(
          [
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            concatListPath,
            '-i',
            metaPath,
            '-map_metadata',
            '1',
            ...audioFilterArgs,
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-movflags',
            '+faststart',
            '-f',
            'mp4',
            mainOutputPath,
          ],
          ffmpegSignal,
        );
      } else if (req.format === 'mp3') {
        // MP3 にも章情報（ID3v2 の CHAP フレーム）を埋め込む。
        // タイトル・作者・アルバム名は ffmetadata 経由で渡す（M4B と同じ経路）。
        const metaPath = path.join(tempDir, 'ffmetadata-mp3.txt');
        await fs.writeFile(
          metaPath,
          buildFfmetadataContent(doc.title, doc.author, chapterRanges),
          'utf-8',
        );
        await runFfmpeg(
          [
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            concatListPath,
            '-i',
            metaPath,
            '-map_metadata',
            '1',
            '-map_chapters',
            '1',
            ...audioFilterArgs,
            // 古いプレーヤーでも章を読めるよう ID3v2.3 で書く
            '-id3v2_version',
            '3',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '192k',
            mainOutputPath,
          ],
          ffmpegSignal,
        );
      } else {
        // FLAC / WAV: 章情報は埋め込めないため、章の位置を .cue ファイルに書き出す
        const losslessMetaPath = path.join(tempDir, 'ffmetadata-lossless.txt');
        await fs.writeFile(
          losslessMetaPath,
          buildFfmetadataContent(doc.title, doc.author, chapterRanges),
          'utf-8',
        );
        const codecArgs =
          req.format === 'flac' ? ['-c:a', 'flac', '-sample_fmt', 's16'] : ['-c:a', 'pcm_s16le'];
        await runFfmpeg(
          [
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            concatListPath,
            '-i',
            losslessMetaPath,
            '-map_metadata',
            '1',
            ...audioFilterArgs,
            ...codecArgs,
            mainOutputPath,
          ],
          ffmpegSignal,
        );

        if (chapterRanges.length > 0) {
          const cueContent = buildCueContent({
            fileName: path.basename(mainOutputPath),
            title: doc.title,
            author: doc.author,
            chapters: chapterRanges.map((c) => ({ title: c.title, startMs: c.startMs })),
          });
          await fs.writeFile(
            path.join(req.outputDir, `${safeBaseName}.cue`),
            `﻿${cueContent}`,
            'utf-8',
          );
        }
      }
      audioFiles.push(mainOutputPath);

      // 章ごとの分割書き出し（任意オプション）
      // FLAC / WAV は .cue で章を伝えるため、分割 MP3 は作らない
      const canSplitByChapter = req.format === 'mp3' || req.format === 'm4b';
      if (req.splitByChapter && canSplitByChapter && chapterConcatMap.size > 1) {
        const chaptersDir = path.join(req.outputDir, `${safeBaseName}_chapters`);
        await fs.mkdir(chaptersDir, { recursive: true });
        let chNum = 1;
        for (const [, chData] of chapterConcatMap) {
          if (runState.cancelled) throw new FfmpegCancelledError();
          // 記号だけの行しかない章（音も間もない章）は、ファイルを作らない
          if (chData.entries.length === 0) continue;
          const chListPath = path.join(tempDir, `chapter-${chNum}.txt`);
          await fs.writeFile(chListPath, `${chData.entries.join('\n')}\n`, 'utf-8');
          const chFileName = `${String(chNum).padStart(2, '0')}_${sanitizeFileName(chData.title)}.mp3`;
          const chOutputPath = path.join(chaptersDir, chFileName);
          await runFfmpeg(
            [
              '-y',
              '-f',
              'concat',
              '-safe',
              '0',
              '-i',
              chListPath,
              ...loudnormArgs,
              ...lossySampleRateArgs,
              '-metadata',
              `title=${chData.title}`,
              '-metadata',
              `artist=${doc.author}`,
              '-metadata',
              `album=${doc.title}`,
              '-c:a',
              'libmp3lame',
              '-b:a',
              '192k',
              chOutputPath,
            ],
            ffmpegSignal,
          );
          audioFiles.push(chOutputPath);
          chNum++;
        }
      }
    } catch (err) {
      if (err instanceof FfmpegCancelledError || runState.cancelled) {
        await fs.rm(mainOutputPath, { force: true }).catch(() => {});
        onProgress({
          phase: 'cancelled',
          current: doc.lines.length,
          total: doc.lines.length,
          cachedHits,
          message: '書き出しをキャンセルしました（生成済みの行はキャッシュに保存されています）。',
        });
        return {
          success: false,
          cancelled: true,
          outputDir: req.outputDir,
          audioFiles: [],
          totalDurationMs: 0,
          cachedHits,
        };
      }
      throw err;
    }

    // 4. .srt 字幕出力
    let srtFile: string | undefined;
    if (req.exportSrt) {
      onProgress({
        phase: 'subtitles',
        current: doc.lines.length,
        total: doc.lines.length,
        cachedHits,
        message: '同期字幕ファイル (.srt) を出力しています...',
      });
      const srtContent = buildSrtContent(subtitleEntries, {
        includeSpeaker: req.srtIncludeSpeaker,
        maxCharsPerLine: req.srtMaxCharsPerLine,
        mode: req.srtMode,
        translationLang: req.translationLang,
        applyFont: req.srtApplyFont,
        bodyFontName: req.bodyFontFamily,
        translationFontName: req.translationFontFamily,
      });
      srtFile = path.join(req.outputDir, `${safeBaseName}.srt`);
      await fs.writeFile(srtFile, `\uFEFF${srtContent}`, 'utf-8');
    }

    // 5. クレジット表記テキスト出力
    let creditsFile: string | undefined;
    if (req.exportCredits) {
      const engineName = getEnginePreset(voiceSettings.engine).name;
      const usedVoices = Array.from(usedVoiceIds).map((id) => req.voiceLabels[id] ?? id);
      const creditsText = buildCreditsText({
        title: doc.title,
        author: doc.author,
        sourceUrl: doc.sourceUrl,
        engineName,
        usedVoices,
      });
      creditsFile = path.join(req.outputDir, `${safeBaseName}_credits.txt`);
      await fs.writeFile(creditsFile, creditsText, 'utf-8');
    }

    onProgress({
      phase: 'done',
      current: doc.lines.length,
      total: doc.lines.length,
      cachedHits,
      message: 'オーディオブックの書き出しが完了しました！',
    });

    return {
      success: true,
      outputDir: req.outputDir,
      audioFiles,
      srtFile,
      creditsFile,
      totalDurationMs: cursorMs,
      cachedHits,
    };
  } finally {
    if (currentExportRun === runState) {
      currentExportRun = null;
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { MsEdgeTTS, OUTPUT_FORMAT, type Voice } from 'msedge-tts';
import type { SynthesizeRequest, SynthesizeResponse, TtsVoiceOption } from '../../src/shared/types';

const LOCALE_LABELS: Record<string, { label: string; priority: number }> = {
  'en-US': { label: '英語(米)', priority: 1 },
  'en-GB': { label: '英語(英)', priority: 2 },
  'ja-JP': { label: '日本語', priority: 3 },
  'zh-CN': { label: '中国語', priority: 4 },
  'ko-KR': { label: '韓国語', priority: 5 },
  'fr-FR': { label: 'フランス語', priority: 6 },
  'es-ES': { label: 'スペイン語', priority: 7 },
  'de-DE': { label: 'ドイツ語', priority: 8 },
  'it-IT': { label: 'イタリア語', priority: 9 },
  'pt-BR': { label: 'ポルトガル語', priority: 10 },
};

const FALLBACK_EDGE_VOICES: TtsVoiceOption[] = [
  { id: 'en-US-BrianMultilingualNeural', speakerName: 'Brian Multilingual', styleName: '英語(米) / Male', label: '[英語(米)] Brian Multilingual（Male）' },
  { id: 'en-US-AvaMultilingualNeural', speakerName: 'Ava Multilingual', styleName: '英語(米) / Female', label: '[英語(米)] Ava Multilingual（Female）' },
  { id: 'en-US-EmmaMultilingualNeural', speakerName: 'Emma Multilingual', styleName: '英語(米) / Female', label: '[英語(米)] Emma Multilingual（Female）' },
  { id: 'en-US-AndrewMultilingualNeural', speakerName: 'Andrew Multilingual', styleName: '英語(米) / Male', label: '[英語(米)] Andrew Multilingual（Male）' },
  { id: 'en-GB-SoniaNeural', speakerName: 'Sonia', styleName: '英語(英) / Female', label: '[英語(英)] Sonia（Female）' },
  { id: 'en-GB-RyanNeural', speakerName: 'Ryan', styleName: '英語(英) / Male', label: '[英語(英)] Ryan（Male）' },
  { id: 'ja-JP-NanamiNeural', speakerName: 'Nanami', styleName: '日本語 / Female', label: '[日本語] Nanami（Female）' },
  { id: 'ja-JP-KeitaNeural', speakerName: 'Keita', styleName: '日本語 / Male', label: '[日本語] Keita（Male）' },
  { id: 'zh-CN-XiaoxiaoNeural', speakerName: 'Xiaoxiao', styleName: '中国語 / Female', label: '[中国語] Xiaoxiao（Female）' },
  { id: 'zh-CN-YunxiNeural', speakerName: 'Yunxi', styleName: '中国語 / Male', label: '[中国語] Yunxi（Male）' },
  { id: 'ko-KR-SunHiNeural', speakerName: 'SunHi', styleName: '韓国語 / Female', label: '[韓国語] SunHi（Female）' },
  { id: 'fr-FR-DeniseNeural', speakerName: 'Denise', styleName: 'フランス語 / Female', label: '[フランス語] Denise（Female）' },
  { id: 'es-ES-ElviraNeural', speakerName: 'Elvira', styleName: 'スペイン語 / Female', label: '[スペイン語] Elvira（Female）' },
  { id: 'de-DE-KatjaNeural', speakerName: 'Katja', styleName: 'ドイツ語 / Female', label: '[ドイツ語] Katja（Female）' },
  { id: 'de-DE-ConradNeural', speakerName: 'Conrad', styleName: 'ドイツ語 / Male', label: '[ドイツ語] Conrad（Male）' },
  { id: 'it-IT-ElsaNeural', speakerName: 'Elsa', styleName: 'イタリア語 / Female', label: '[イタリア語] Elsa（Female）' },
  { id: 'pt-BR-FranciscaNeural', speakerName: 'Francisca', styleName: 'ポルトガル語 / Female', label: '[ポルトガル語] Francisca（Female）' },
];

export function escapeSsmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function speedScaleToEdgeRate(speedScale: number): string {
  const clamped = Math.max(0.5, Math.min(2.0, speedScale));
  const pct = Math.round((clamped - 1.0) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

export function pitchScaleToEdgePitch(pitchScale: number): string {
  // pitchScale (-0.15 ~ +0.15) を -30Hz ~ +30Hz にマッピング
  const hz = Math.round(Math.max(-0.15, Math.min(0.15, pitchScale)) * 200);
  return hz >= 0 ? `+${hz}Hz` : `${hz}Hz`;
}

export function formatEdgeVoices(rawVoices: Voice[]): TtsVoiceOption[] {
  const filtered = rawVoices.filter((v) => LOCALE_LABELS[v.Locale] !== undefined);
  filtered.sort((a, b) => {
    const pa = LOCALE_LABELS[a.Locale]?.priority ?? 99;
    const pb = LOCALE_LABELS[b.Locale]?.priority ?? 99;
    if (pa !== pb) return pa - pb;
    const aMulti = a.ShortName.includes('Multilingual') ? 0 : 1;
    const bMulti = b.ShortName.includes('Multilingual') ? 0 : 1;
    if (aMulti !== bMulti) return aMulti - bMulti;
    return a.ShortName.localeCompare(b.ShortName);
  });

  return filtered.map((v) => {
    const loc = LOCALE_LABELS[v.Locale]?.label ?? v.Locale;
    const shortDisplay = v.ShortName.replace(`${v.Locale}-`, '').replace(/Neural$/, '');
    return {
      id: v.ShortName,
      speakerName: shortDisplay,
      styleName: `${loc} / ${v.Gender}`,
      label: `[${loc}] ${shortDisplay}（${v.Gender}）`,
    };
  });
}

export function transcodeMp3BufferToWav(mp3Buf: Buffer): Promise<Buffer> {
  const bin = ffmpegPath ? ffmpegPath.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1') : null;
  if (!bin) {
    return Promise.reject(new Error('同梱FFmpegバイナリが見つかりませんでした。'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'mp3',
        '-i',
        'pipe:0',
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

    // ffmpeg が固まったまま終わらない場合に備えた見張り（kill すれば close で失敗になる）
    const watchdog = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // 無視
      }
    }, 60_000);
    child.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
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
        reject(new Error(`Edge TTS WAV変換に失敗しました (code ${code}): ${stderr.slice(-300)}`));
      }
    });

    // FFmpeg が先に終了しても、書き込みエラーでアプリが落ちないようにする（結果は close で判定）
    child.stdin.on('error', () => {});
    child.stdin.write(mp3Buf);
    child.stdin.end();
  });
}

let cachedVoices: TtsVoiceOption[] | null = null;

export async function getEdgeTtsVoices(): Promise<TtsVoiceOption[]> {
  if (cachedVoices && cachedVoices.length > 0) {
    return cachedVoices;
  }
  try {
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 8000 });
    const raw = await tts.getVoices();
    const formatted = formatEdgeVoices(raw);
    if (formatted.length > 0) {
      cachedVoices = formatted;
      return formatted;
    }
  } catch {
    // オフラインや一時エラー時は厳選フォールバックを返す
  }
  return FALLBACK_EDGE_VOICES;
}

export async function checkEdgeTts(): Promise<{ connected: boolean; version?: string; error?: string }> {
  try {
    // 予備の話者一覧に頼らず、実際に Microsoft のサーバーへ問い合わせて確かめる
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 8000 });
    const voices = formatEdgeVoices(await tts.getVoices());
    if (voices.length === 0) {
      return { connected: false, error: 'Edge TTS の話者一覧を取得できませんでした。' };
    }
    cachedVoices = voices;
    return {
      connected: true,
      version: `無料・${voices.length}話者`,
    };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// Microsoft の Edge TTS エンドポイントは、同時接続が多いと途中で接続を切ることがある
// （"Stream closed before the synthesis completed (no turn.end received)"）。
// 本文再生の先読み合成と単語読み上げなどが重なると起きやすいため、
// Edge TTS の合成は直列に実行し、接続が切れた場合は間をあけて再試行する。
let edgeSynthesisQueue: Promise<unknown> = Promise.resolve();

function enqueueEdgeSynthesis<T>(task: () => Promise<T>): Promise<T> {
  const run = edgeSynthesisQueue.then(task, task);
  // 失敗しても次の合成が止まらないよう、キューの尾は常に解決済みに保つ
  edgeSynthesisQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function isTransientEdgeTtsError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /stream closed|turn\.end|socket hang up|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|timed? ?out|空の音声/i.test(
    message,
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeEdgeTtsOnce(req: SynthesizeRequest): Promise<SynthesizeResponse> {
  const voiceName = req.voiceId || 'en-US-BrianMultilingualNeural';
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 12000,
    synthesisTimeoutMs: 45000,
  });

  try {
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeSsmlText(req.text), {
      rate: speedScaleToEdgeRate(req.speedScale),
      pitch: pitchScaleToEdgePitch(req.pitchScale),
    });

    const mp3Chunks: Buffer[] = [];
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (chunk: Buffer) => {
        mp3Chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => resolve());
      audioStream.on('error', (err) => reject(err));
    });

    const mp3Buf = Buffer.concat(mp3Chunks);
    if (mp3Buf.length === 0) {
      throw new Error('Edge TTS から空の音声が返されました。');
    }

    const wavBuf = await transcodeMp3BufferToWav(mp3Buf);
    return {
      audioBase64: wavBuf.toString('base64'),
      mimeType: 'audio/wav',
    };
  } finally {
    tts.close();
  }
}

export async function synthesizeEdgeTts(req: SynthesizeRequest): Promise<SynthesizeResponse> {
  return enqueueEdgeSynthesis(async () => {
    const retryDelaysMs = [600, 1500];
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
      try {
        return await synthesizeEdgeTtsOnce(req);
      } catch (err) {
        lastError = err;
        if (attempt >= retryDelaysMs.length || !isTransientEdgeTtsError(err)) {
          break;
        }
        await delay(retryDelaysMs[attempt]);
      }
    }
    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    if (isTransientEdgeTtsError(lastError)) {
      throw new Error(
        `Edge TTS の音声合成に失敗しました（サーバーとの接続が途中で切れました）。もう一度お試しください。: ${detail}`,
      );
    }
    throw lastError instanceof Error ? lastError : new Error(detail);
  });
}

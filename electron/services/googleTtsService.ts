import type { SynthesizeRequest, SynthesizeResponse, TtsVoiceOption } from '../../src/shared/types';
import { mp3BufferToWav } from './ffmpeg';

export const GOOGLE_TTS_VOICES: TtsVoiceOption[] = [
  { id: 'ja', speakerName: 'Google 日本語', styleName: '日本語 (JA)', label: '[日本語] Google 標準音声 (ja)' },
  { id: 'en-US', speakerName: 'Google English (US)', styleName: '英語(米)', label: '[英語(米)] Google Standard (en-US)' },
  { id: 'en-GB', speakerName: 'Google English (UK)', styleName: '英語(英)', label: '[英語(英)] Google Standard (en-GB)' },
  { id: 'zh-CN', speakerName: 'Google 简体中文', styleName: '中国語(簡体)', label: '[中国語] Google 简体中文 (zh-CN)' },
  { id: 'zh-TW', speakerName: 'Google 繁體中文', styleName: '中国語(繁体)', label: '[中国語] Google 繁體中文 (zh-TW)' },
  { id: 'ko', speakerName: 'Google 한국어', styleName: '韓国語', label: '[韓国語] Google 한국어 (ko)' },
  { id: 'fr', speakerName: 'Google Français', styleName: 'フランス語', label: '[フランス語] Google Français (fr)' },
  { id: 'es', speakerName: 'Google Español', styleName: 'スペイン語', label: '[スペイン語] Google Español (es)' },
  { id: 'de', speakerName: 'Google Deutsch', styleName: 'ドイツ語', label: '[ドイツ語] Google Deutsch (de)' },
  { id: 'it', speakerName: 'Google Italiano', styleName: 'イタリア語', label: '[イタリア語] Google Italiano (it)' },
  { id: 'pt-BR', speakerName: 'Google Português', styleName: 'ポルトガル語', label: '[ポルトガル語] Google Português (pt-BR)' },
];

/**
 * Google Translate TTS の約200文字制限に収まるよう、句読点・スペース優先で自然に分割する
 */
export function splitTextForGoogleTts(text: string, maxLen = 180): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const chunks: string[] = [];
  let rest = cleaned;
  while (rest.length > maxLen) {
    const minBreak = Math.floor(maxLen * 0.45);
    let breakAt = -1;
    // 区切り文字は maxLen の内側だけで探す（外側まで含めると、区切りが
    // ちょうど maxLen の位置にあるときに上限を1文字超えてしまう）
    for (let i = maxLen - 1; i >= minBreak; i--) {
      const ch = rest[i];
      if ('。、！？.!?,; 　'.includes(ch)) {
        breakAt = i + 1;
        break;
      }
    }
    if (breakAt === -1) {
      breakAt = maxLen;
      // サロゲートペア（非BMPの漢字・絵文字）の途中で割ると、その文字が
      // 両方の断片で化けるため、ペアごと次の断片に送る
      const before = rest.charCodeAt(breakAt - 1);
      const after = rest.charCodeAt(breakAt);
      if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) {
        breakAt -= 1;
      }
      if (breakAt < 1) breakAt = maxLen;
    }
    chunks.push(rest.slice(0, breakAt).trim());
    rest = rest.slice(breakAt).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

function buildGoogleTtsUrl(text: string, lang: string): string {
  const params = new URLSearchParams({
    ie: 'UTF-8',
    client: 'gtx',
    tl: lang || 'ja',
    q: text,
  });
  return `https://translate.googleapis.com/translate_tts?${params.toString()}`;
}

export async function checkGoogleTts(): Promise<{ connected: boolean; version?: string; error?: string }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(buildGoogleTtsUrl('あ', 'ja'), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        return { connected: false, error: `HTTP ${res.status}` };
      }
      return { connected: true, version: `無料・${GOOGLE_TTS_VOICES.length}言語` };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function getGoogleTtsVoices(): TtsVoiceOption[] {
  return GOOGLE_TTS_VOICES;
}

export async function synthesizeGoogleTts(req: SynthesizeRequest): Promise<SynthesizeResponse> {
  const lang = req.voiceId?.trim() || 'ja';
  const chunks = splitTextForGoogleTts(req.text, 180);
  if (chunks.length === 0) {
    throw new Error('読み上げるテキストが空です。');
  }

  const mp3Parts: Buffer[] = [];
  for (const part of chunks) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(buildGoogleTtsUrl(part, lang), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://translate.google.com/',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Google TTS 合成エラー (HTTP ${res.status})`);
      }
      mp3Parts.push(Buffer.from(await res.arrayBuffer()));
    } finally {
      clearTimeout(timer);
    }
  }

  const combinedMp3 = Buffer.concat(mp3Parts);
  const wavBuf = await mp3BufferToWav(combinedMp3, { speed: req.speedScale, label: 'Google TTS' });
  return {
    audioBase64: wavBuf.toString('base64'),
    mimeType: 'audio/wav',
  };
}

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_ENGINE_URLS, type TtsEngineId } from '../../src/shared/ttsEngines';
import type {
  AivisModelInstallResult,
  SynthesizeRequest,
  SynthesizeResponse,
  TtsEngineStatus,
  TtsVoiceOption,
} from '../../src/shared/types';

import { checkEdgeTts, getEdgeTtsVoices, synthesizeEdgeTts } from './edgeTtsService';
import { checkGoogleTts, getGoogleTtsVoices, synthesizeGoogleTts } from './googleTtsService';
import {
  ensureQwenServer,
  QWEN_SPEAKERS,
  synthesizeQwenLocal,
} from './qwenLocalService';

let qwenWorkDir = path.join(os.tmpdir(), 'mlx-audio-server');

export function setQwenWorkDir(dir: string): void {
  qwenWorkDir = dir;
}

const VOICEGER_FALLBACK_VOICES: TtsVoiceOption[] = [
  { id: 'gpt::ja', speakerName: 'Voiceger', styleName: '日本語 (ja)', label: '[日本語] Voiceger (ja)' },
  { id: 'gpt::en', speakerName: 'Voiceger', styleName: '英語 (en)', label: '[英語] Voiceger (en)' },
  { id: 'gpt::zh', speakerName: 'Voiceger', styleName: '中国語 (zh)', label: '[中国語] Voiceger (zh)' },
  { id: 'gpt::ko', speakerName: 'Voiceger', styleName: '韓国語 (ko)', label: '[韓国語] Voiceger (ko)' },
  { id: 'gpt::yue', speakerName: 'Voiceger', styleName: '広東語 (yue)', label: '[広東語] Voiceger (yue)' },
  { id: 'gpt::all_ja', speakerName: 'Voiceger', styleName: '日英混在 (all_ja)', label: '[日英混在] Voiceger (all_ja)' },
];

function normalizeBaseUrl(engine: TtsEngineId, baseUrl?: string): string {
  const url = (baseUrl || DEFAULT_ENGINE_URLS[engine]).trim();
  return url.replace(/\/+$/, '');
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    // 本文（音声データなど）を受け取り終わるまで時間切れの見張りを続ける。
    // 返事の途中でエンジンが止まっても、いつまでも待ち続けないようにするため。
    const body = await res.arrayBuffer();
    // 204 などの「本文なし」の応答に本文を付けると Response が作れないため null にする
    const nullBodyStatus = [101, 204, 205, 304].includes(res.status);
    return new Response(nullBodyStatus ? null : body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  } finally {
    clearTimeout(timer);
  }
}

function isVoicevoxCompatible(engine: TtsEngineId): boolean {
  return (
    engine === 'voicevox' ||
    engine === 'voicevox-nemo' ||
    engine === 'sharevox' ||
    engine === 'aivisspeech'
  );
}

// ============================================================
// AivisHub モデルURL / UUID 解決ユーティリティ
// ============================================================

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * AivisHubのページURL / UUID / 直接ダウンロードURL を AivisSpeech Engine が受け取るダウンロードURLに正規化する
 */
export function resolveAivisHubDownloadUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('AivisHub のモデルURL または モデルUUID を入力してください。');
  }

  // すでに api.aivis-project.com のダウンロードURLや .aivmx 直接URLならそのまま使用
  if (/\/download(\?|$)/i.test(trimmed) || /\.aivmx?(\?|$)/i.test(trimmed)) {
    return trimmed;
  }

  // UUID単体 または hub.aivis-project.com/aivm-models/<uuid> 等からUUIDを抽出
  const uuidMatch = trimmed.match(UUID_REGEX);
  if (uuidMatch) {
    const uuid = uuidMatch[0].toLowerCase();
    return `https://api.aivis-project.com/v1/aivm-models/${uuid}/download?model_type=AIVMX`;
  }

  // それ以外の http(s) URL ならそのまま試す
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  throw new Error('有効な AivisHub のURL または UUID（例: 47e53151-a378-...）を入力してください。');
}

// ============================================================
// VoiceId エンコード / デコード ユーティリティ
// ============================================================

export function encodeCoeiroinkVoiceId(speakerUuid: string, styleId: number): string {
  return `${speakerUuid}::${styleId}`;
}

export function decodeCoeiroinkVoiceId(voiceId: string): { speakerUuid: string; styleId: number } {
  const sep = voiceId.lastIndexOf('::');
  if (sep === -1) {
    throw new Error(`COEIROINK の voiceId 形式が不正です: ${voiceId}`);
  }
  const speakerUuid = voiceId.slice(0, sep);
  const styleId = Number(voiceId.slice(sep + 2));
  if (!speakerUuid || Number.isNaN(styleId)) {
    throw new Error(`COEIROINK の voiceId を解釈できません: ${voiceId}`);
  }
  return { speakerUuid, styleId };
}

export function encodeSbv2VoiceId(modelId: string, speakerId: number, styleName: string): string {
  return `${modelId}::${speakerId}::${styleName}`;
}

export function decodeSbv2VoiceId(voiceId: string): {
  modelId: string;
  speakerId: number;
  styleName: string;
} {
  const parts = voiceId.split('::');
  if (parts.length < 3) {
    return { modelId: '0', speakerId: 0, styleName: 'Neutral' };
  }
  const [modelId, speakerIdStr, ...styleRest] = parts;
  const speakerId = Number(speakerIdStr);
  return {
    modelId: modelId || '0',
    speakerId: Number.isNaN(speakerId) ? 0 : speakerId,
    styleName: styleRest.join('::') || 'Neutral',
  };
}

/**
 * Style-Bert-VITS2 は length が大きいほど遅くなるため、共通の speedScale から変換する
 */
export function speedScaleToSbv2Length(speedScale: number): number {
  const safeSpeed = Math.max(0.25, Math.min(3.0, speedScale));
  return Number((1 / safeSpeed).toFixed(3));
}

// ============================================================
// 話者一覧パーサー（単体テスト可能）
// ============================================================

interface VoicevoxSpeakerRaw {
  name: string;
  styles: Array<{ id: number; name: string }>;
}

interface CoeiroinkSpeakerRaw {
  speakerName?: string;
  name?: string;
  speakerUuid: string;
  styles: Array<{ styleName?: string; name?: string; styleId?: number; id?: number }>;
}

interface Sbv2ModelInfoRaw {
  model_path?: string;
  config_path?: string;
  spk2id?: Record<string, number>;
  id2spk?: Record<string, string>;
  style2id?: Record<string, number>;
}

export function parseVoicevoxSpeakers(raw: VoicevoxSpeakerRaw[]): TtsVoiceOption[] {
  return raw.flatMap((sp) =>
    (sp.styles ?? []).map((st) => ({
      id: String(st.id),
      speakerName: sp.name,
      styleName: st.name,
      label: `${sp.name}（${st.name}）`,
    })),
  );
}

export function parseCoeiroinkSpeakers(raw: CoeiroinkSpeakerRaw[]): TtsVoiceOption[] {
  return raw.flatMap((sp) => {
    const spName = sp.speakerName ?? sp.name ?? 'COEIROINK話者';
    return (sp.styles ?? []).map((st) => {
      const styleName = st.styleName ?? st.name ?? 'ノーマル';
      const styleId = st.styleId ?? st.id ?? 0;
      return {
        id: encodeCoeiroinkVoiceId(sp.speakerUuid, styleId),
        speakerName: spName,
        styleName,
        label: `${spName}（${styleName}）`,
      };
    });
  });
}

export function parseSbv2ModelsInfo(raw: Record<string, Sbv2ModelInfoRaw>): TtsVoiceOption[] {
  const options: TtsVoiceOption[] = [];
  for (const [modelId, info] of Object.entries(raw ?? {})) {
    const speakers: Array<{ name: string; id: number }> = [];
    if (info.spk2id && Object.keys(info.spk2id).length > 0) {
      for (const [name, id] of Object.entries(info.spk2id)) {
        speakers.push({ name, id: Number(id) });
      }
    } else if (info.id2spk && Object.keys(info.id2spk).length > 0) {
      for (const [id, name] of Object.entries(info.id2spk)) {
        speakers.push({ name, id: Number(id) });
      }
    } else {
      speakers.push({ name: `Model ${modelId}`, id: 0 });
    }

    const styles =
      info.style2id && Object.keys(info.style2id).length > 0
        ? Object.keys(info.style2id)
        : ['Neutral'];

    for (const sp of speakers) {
      for (const styleName of styles) {
        options.push({
          id: encodeSbv2VoiceId(modelId, sp.id, styleName),
          speakerName: sp.name,
          styleName,
          label: `${sp.name}（${styleName}）[Model ${modelId}]`,
        });
      }
    }
  }
  return options;
}

// ============================================================
// 公開サービス関数
// ============================================================

export interface TtsServiceAuth {
  openaiApiKey?: string;
}

const OPENAI_TTS_VOICES: Array<{ id: string; speakerName: string; styleName: string }> = [
  { id: 'tts-1::alloy', speakerName: 'Alloy', styleName: '標準 (tts-1)' },
  { id: 'tts-1::ash', speakerName: 'Ash', styleName: '標準 (tts-1)' },
  { id: 'tts-1::coral', speakerName: 'Coral', styleName: '標準 (tts-1)' },
  { id: 'tts-1::echo', speakerName: 'Echo', styleName: '標準 (tts-1)' },
  { id: 'tts-1::fable', speakerName: 'Fable', styleName: '標準 (tts-1)' },
  { id: 'tts-1::nova', speakerName: 'Nova', styleName: '標準 (tts-1)' },
  { id: 'tts-1::onyx', speakerName: 'Onyx', styleName: '標準 (tts-1)' },
  { id: 'tts-1::sage', speakerName: 'Sage', styleName: '標準 (tts-1)' },
  { id: 'tts-1::shimmer', speakerName: 'Shimmer', styleName: '標準 (tts-1)' },
  { id: 'tts-1-hd::nova', speakerName: 'Nova', styleName: '高音質 (tts-1-hd)' },
  { id: 'tts-1-hd::onyx', speakerName: 'Onyx', styleName: '高音質 (tts-1-hd)' },
  { id: 'tts-1-hd::fable', speakerName: 'Fable', styleName: '高音質 (tts-1-hd)' },
  { id: 'tts-1-hd::alloy', speakerName: 'Alloy', styleName: '高音質 (tts-1-hd)' },
];

const KOKORO_PREFIX_LABELS: Record<string, string> = {
  af: '英語(米) 女',
  am: '英語(米) 男',
  bf: '英語(英) 女',
  bm: '英語(英) 男',
  jf: '日本語 女',
  jm: '日本語 男',
  zf: '中国語 女',
  zm: '中国語 男',
  ef: 'スペイン語 女',
  em: 'スペイン語 男',
  ff: 'フランス語 女',
  fm: 'フランス語 男',
  if: 'イタリア語 女',
  im: 'イタリア語 男',
  pf: 'ポルトガル語 女',
  pm: 'ポルトガル語 男',
  hf: 'ヒンディー語 女',
  hm: 'ヒンディー語 男',
};

const KOKORO_FALLBACK_VOICES = [
  'af_heart',
  'af_bella',
  'af_sarah',
  'am_michael',
  'am_adam',
  'bf_emma',
  'bm_george',
  'jf_alpha',
  'zf_xiaobei',
  'ef_dora',
  'ff_siwis',
  'if_sara',
  'pf_dora',
];

export function normalizeKokoroV1Url(rawUrl?: string): string {
  const cleaned = (rawUrl || DEFAULT_ENGINE_URLS.kokoro).trim().replace(/\/+$/, '');
  return /\/v1$/i.test(cleaned) ? cleaned : `${cleaned}/v1`;
}

export function formatKokoroVoiceOption(voiceId: string): TtsVoiceOption {
  const match = voiceId.match(/^([a-z]{2})_(.+)$/i);
  if (match) {
    const prefix = match[1].toLowerCase();
    const rawName = match[2];
    const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    const groupLabel = KOKORO_PREFIX_LABELS[prefix] ?? prefix.toUpperCase();
    return {
      id: voiceId,
      speakerName: displayName,
      styleName: groupLabel,
      label: `[${groupLabel}] ${displayName}`,
    };
  }
  return {
    id: voiceId,
    speakerName: voiceId,
    styleName: 'Kokoro',
    label: voiceId,
  };
}

export async function checkTtsEngine(
  engine: TtsEngineId,
  baseUrl?: string,
  auth?: TtsServiceAuth,
): Promise<TtsEngineStatus> {
  const target = normalizeBaseUrl(engine, baseUrl);

  if (engine === 'kokoro') {
    const v1 = normalizeKokoroV1Url(baseUrl);
    try {
      const res = await fetchWithTimeout(
        `${v1}/audio/voices`,
        { headers: { 'ngrok-skip-browser-warning': 'true' } },
        4000,
      );
      if (res.ok) {
        const json = (await res.json()) as { voices?: string[] };
        const count = Array.isArray(json.voices) ? json.voices.length : 0;
        return {
          engine,
          connected: true,
          version: `${count}話者`,
          baseUrl: v1,
        };
      }
      // /v1/models でのヘルスチェックにフォールバック（汎用OpenAI互換TTS向け）
      const mRes = await fetchWithTimeout(
        `${v1}/models`,
        { headers: { 'ngrok-skip-browser-warning': 'true' } },
        4000,
      );
      if (mRes.ok) {
        return { engine, connected: true, version: 'OpenAI互換TTS', baseUrl: v1 };
      }
      return {
        engine,
        connected: false,
        baseUrl: v1,
        error: `HTTP ${res.status}: Kokoro TTS からの応答が異常です`,
      };
    } catch (err) {
      return {
        engine,
        connected: false,
        baseUrl: v1,
        error: `Kokoro TTS に接続できませんでした (${err instanceof Error ? err.message : String(err)})`,
      };
    }
  }

  if (engine === 'qwen-local') {
    const res = await ensureQwenServer(target, qwenWorkDir);
    if (res.ok) {
      return {
        engine,
        connected: true,
        version: 'Qwen3-TTS 1.7B (local)',
        baseUrl: target,
      };
    }
    return {
      engine,
      connected: false,
      baseUrl: target,
      error: res.error ?? 'Qwen3-TTS (local) サーバーに接続できませんでした。',
    };
  }

  if (engine === 'edge-tts') {
    const res = await checkEdgeTts();
    return {
      engine,
      connected: res.connected,
      version: res.version,
      baseUrl: target,
      error: res.error,
    };
  }

  if (engine === 'google-tts') {
    const res = await checkGoogleTts();
    return {
      engine,
      connected: res.connected,
      version: res.version,
      baseUrl: target,
      error: res.error,
    };
  }

  if (engine === 'voiceger') {
    try {
      // 1. VOICEVOX互換コネクター（/version または /speakers）を優先検出
      const vvRes = await fetchWithTimeout(`${target}/version`, {}, 2500).catch(() => null);
      if (vvRes && vvRes.ok) {
        const ver = (await vvRes.text()).replace(/^"|"$/g, '').trim();
        return { engine, connected: true, version: `互換API ${ver || 'OK'}`, baseUrl: target };
      }
      // 2. GPT-SoVITS / Voiceger ローカルAPIサーバー疎通確認
      const rootRes = await fetchWithTimeout(`${target}/`, {}, 2500).catch(() => null);
      if (rootRes && (rootRes.ok || rootRes.status === 404 || rootRes.status === 405)) {
        return { engine, connected: true, version: 'GPT-SoVITS /tts', baseUrl: target };
      }
      return {
        engine,
        connected: false,
        baseUrl: target,
        error: 'Voiceger ローカルサーバーに接続できませんでした。',
      };
    } catch (err) {
      return {
        engine,
        connected: false,
        baseUrl: target,
        error: `Voiceger 接続エラー: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (engine === 'openai-tts') {
    if (!auth?.openaiApiKey) {
      return {
        engine,
        connected: false,
        baseUrl: target,
        error: 'OpenAI APIキーが未設定です。「AI・配役」タブで設定してください。',
      };
    }
    return {
      engine,
      connected: true,
      version: '多言語対応',
      baseUrl: target,
    };
  }

  try {
    if (isVoicevoxCompatible(engine)) {
      const res = await fetchWithTimeout(`${target}/version`, {}, 3000);
      if (!res.ok) {
        return {
          engine,
          connected: false,
          baseUrl: target,
          error: `HTTP ${res.status}: エンジンからの応答が異常です`,
        };
      }
      const versionText = (await res.text()).replace(/^"|"$/g, '').trim();
      return { engine, connected: true, version: versionText, baseUrl: target };
    }

    if (engine === 'coeiroink') {
      const res = await fetchWithTimeout(`${target}/v1/speakers`, {}, 3000);
      if (!res.ok) {
        return {
          engine,
          connected: false,
          baseUrl: target,
          error: `HTTP ${res.status}: COEIROINK v2 からの応答が異常です`,
        };
      }
      const data = (await res.json()) as unknown[];
      return {
        engine,
        connected: true,
        version: `v2 (${Array.isArray(data) ? data.length : 0}話者)`,
        baseUrl: target,
      };
    }

    // Style-Bert-VITS2
    const res = await fetchWithTimeout(`${target}/models/info`, {}, 3000);
    if (!res.ok) {
      return {
        engine,
        connected: false,
        baseUrl: target,
        error: `HTTP ${res.status}: Style-Bert-VITS2 からの応答が異常です`,
      };
    }
    const models = (await res.json()) as Record<string, unknown>;
    const count = Object.keys(models ?? {}).length;
    return {
      engine,
      connected: true,
      version: `${count}モデル`,
      baseUrl: target,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      engine,
      connected: false,
      baseUrl: target,
      error: `接続できませんでした (${message})`,
    };
  }
}

export async function getTtsVoices(
  engine: TtsEngineId,
  baseUrl?: string,
  auth?: TtsServiceAuth,
): Promise<TtsVoiceOption[]> {
  const target = normalizeBaseUrl(engine, baseUrl);

  if (engine === 'kokoro') {
    const v1 = normalizeKokoroV1Url(baseUrl);
    try {
      const res = await fetchWithTimeout(
        `${v1}/audio/voices`,
        { headers: { 'ngrok-skip-browser-warning': 'true' } },
        6000,
      );
      if (res.ok) {
        const json = (await res.json()) as { voices?: string[] };
        if (Array.isArray(json.voices) && json.voices.length > 0) {
          return json.voices.map(formatKokoroVoiceOption);
        }
      }
    } catch {
      // フォールバック一覧を使用
    }
    return KOKORO_FALLBACK_VOICES.map(formatKokoroVoiceOption);
  }

  if (engine === 'qwen-local') {
    return QWEN_SPEAKERS;
  }

  if (engine === 'edge-tts') {
    return getEdgeTtsVoices();
  }

  if (engine === 'google-tts') {
    return getGoogleTtsVoices();
  }

  if (engine === 'voiceger') {
    try {
      const vvRes = await fetchWithTimeout(`${target}/speakers`, {}, 3000);
      if (vvRes.ok) {
        const raw = (await vvRes.json()) as VoicevoxSpeakerRaw[];
        const parsed = parseVoicevoxSpeakers(raw);
        if (parsed.length > 0) {
          return parsed.map((v) => ({ ...v, id: `vv::${v.id}` }));
        }
      }
    } catch {
      // GPT-SoVITS /tts モードのフォールバック話者を返す
    }
    return VOICEGER_FALLBACK_VOICES;
  }

  if (engine === 'openai-tts') {
    if (!auth?.openaiApiKey) return [];
    return OPENAI_TTS_VOICES.map((v) => ({
      id: v.id,
      speakerName: v.speakerName,
      styleName: v.styleName,
      label: `${v.speakerName}（${v.styleName}）`,
    }));
  }

  if (isVoicevoxCompatible(engine)) {
    const res = await fetchWithTimeout(`${target}/speakers`, {}, 6000);
    if (!res.ok) {
      throw new Error(`話者一覧の取得に失敗しました (HTTP ${res.status})`);
    }
    const raw = (await res.json()) as VoicevoxSpeakerRaw[];
    return parseVoicevoxSpeakers(raw);
  }

  if (engine === 'coeiroink') {
    const res = await fetchWithTimeout(`${target}/v1/speakers`, {}, 6000);
    if (!res.ok) {
      throw new Error(`COEIROINK話者一覧の取得に失敗しました (HTTP ${res.status})`);
    }
    const raw = (await res.json()) as CoeiroinkSpeakerRaw[];
    return parseCoeiroinkSpeakers(raw);
  }

  // Style-Bert-VITS2
  const res = await fetchWithTimeout(`${target}/models/info`, {}, 6000);
  if (!res.ok) {
    throw new Error(`Style-Bert-VITS2 モデル一覧の取得に失敗しました (HTTP ${res.status})`);
  }
  const raw = (await res.json()) as Record<string, Sbv2ModelInfoRaw>;
  return parseSbv2ModelsInfo(raw);
}

export async function synthesizeSpeech(
  req: SynthesizeRequest,
  auth?: TtsServiceAuth,
): Promise<SynthesizeResponse> {
  const target = normalizeBaseUrl(req.engine, req.baseUrl);

  if (req.engine === 'kokoro') {
    const v1 = normalizeKokoroV1Url(req.baseUrl);
    const voice = req.voiceId || 'af_heart';
    const speed = Math.max(0.25, Math.min(4.0, req.speedScale));

    const synthRes = await fetchWithTimeout(
      `${v1}/audio/speech`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify({
          model: 'kokoro',
          input: req.text,
          voice,
          speed,
          response_format: 'wav',
        }),
      },
      60000,
    );

    if (!synthRes.ok) {
      const errText = await synthRes.text().catch(() => '');
      throw new Error(`Kokoro TTS 合成失敗 (HTTP ${synthRes.status}): ${errText.slice(0, 300)}`);
    }

    const arrayBuffer = await synthRes.arrayBuffer();
    return {
      audioBase64: Buffer.from(arrayBuffer).toString('base64'),
      mimeType: 'audio/wav',
    };
  }

  if (req.engine === 'qwen-local') {
    return synthesizeQwenLocal(req, target, qwenWorkDir);
  }

  if (req.engine === 'edge-tts') {
    return synthesizeEdgeTts(req);
  }

  if (req.engine === 'google-tts') {
    return synthesizeGoogleTts(req);
  }

  if (req.engine === 'voiceger') {
    // VOICEVOX互換コネクター経由
    if (req.voiceId.startsWith('vv::')) {
      const speakerId = Number(req.voiceId.slice(4));
      const queryParams = new URLSearchParams({
        text: req.text,
        speaker: String(Number.isNaN(speakerId) ? 0 : speakerId),
      });
      const queryRes = await fetchWithTimeout(
        `${target}/audio_query?${queryParams.toString()}`,
        { method: 'POST' },
        15000,
      );
      if (!queryRes.ok) {
        throw new Error(`Voiceger互換 audio_query 失敗 (HTTP ${queryRes.status})`);
      }
      const audioQuery = (await queryRes.json()) as Record<string, unknown>;
      audioQuery.speedScale = req.speedScale;
      audioQuery.pitchScale = req.pitchScale;
      audioQuery.intonationScale = req.intonationScale;
      audioQuery.volumeScale = req.volumeScale;

      const synthRes = await fetchWithTimeout(
        `${target}/synthesis?speaker=${Number.isNaN(speakerId) ? 0 : speakerId}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'audio/wav' },
          body: JSON.stringify(audioQuery),
        },
        60000,
      );
      if (!synthRes.ok) {
        throw new Error(`Voiceger互換 synthesis 失敗 (HTTP ${synthRes.status})`);
      }
      return {
        audioBase64: Buffer.from(await synthRes.arrayBuffer()).toString('base64'),
        mimeType: 'audio/wav',
      };
    }

    // GPT-SoVITS / Voiceger ローカル API (POST /tts)
    const textLang = req.voiceId.startsWith('gpt::') ? req.voiceId.slice(5) : 'ja';
    const synthRes = await fetchWithTimeout(
      `${target}/tts`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'audio/wav' },
        body: JSON.stringify({
          text: req.text,
          text_lang: textLang,
          speed_factor: Math.max(0.5, Math.min(2.0, req.speedScale)),
          media_type: 'wav',
        }),
      },
      60000,
    );
    if (!synthRes.ok) {
      const errText = await synthRes.text().catch(() => '');
      throw new Error(`Voiceger /tts 合成失敗 (HTTP ${synthRes.status}): ${errText.slice(0, 300)}`);
    }
    return {
      audioBase64: Buffer.from(await synthRes.arrayBuffer()).toString('base64'),
      mimeType: 'audio/wav',
    };
  }

  if (req.engine === 'openai-tts') {
    if (!auth?.openaiApiKey) {
      throw new Error('OpenAI APIキーが設定されていません。「AI・配役」タブで登録してください。');
    }
    const [modelPart, voicePart] = (req.voiceId || 'tts-1::nova').split('::');
    const model = modelPart || 'tts-1';
    const voice = voicePart || 'nova';
    const speed = Math.max(0.25, Math.min(4.0, req.speedScale));

    const synthRes = await fetchWithTimeout(
      `${target}/audio/speech`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.openaiApiKey}`,
        },
        body: JSON.stringify({
          model,
          voice,
          input: req.text,
          speed,
          response_format: 'wav',
        }),
      },
      60000,
    );

    if (!synthRes.ok) {
      const errText = await synthRes.text().catch(() => '');
      throw new Error(`OpenAI TTS 合成失敗 (HTTP ${synthRes.status}): ${errText.slice(0, 300)}`);
    }

    const arrayBuffer = await synthRes.arrayBuffer();
    return {
      audioBase64: Buffer.from(arrayBuffer).toString('base64'),
      mimeType: 'audio/wav',
    };
  }

  if (isVoicevoxCompatible(req.engine)) {
    const speakerId = req.voiceId || '0';
    const queryParams = new URLSearchParams({
      text: req.text,
      speaker: speakerId,
    });

    const queryRes = await fetchWithTimeout(
      `${target}/audio_query?${queryParams.toString()}`,
      { method: 'POST' },
      25000,
    );
    if (!queryRes.ok) {
      const errText = await queryRes.text().catch(() => '');
      throw new Error(`audio_query 失敗 (HTTP ${queryRes.status}): ${errText}`);
    }

    const audioQuery = (await queryRes.json()) as Record<string, unknown>;
    audioQuery.speedScale = req.speedScale;
    audioQuery.pitchScale = req.pitchScale;
    audioQuery.intonationScale = req.intonationScale;
    audioQuery.volumeScale = req.volumeScale;

    const synthRes = await fetchWithTimeout(
      `${target}/synthesis?speaker=${encodeURIComponent(speakerId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'audio/wav',
        },
        body: JSON.stringify(audioQuery),
      },
      60000,
    );

    if (!synthRes.ok) {
      const errText = await synthRes.text().catch(() => '');
      throw new Error(`synthesis 失敗 (HTTP ${synthRes.status}): ${errText}`);
    }

    const arrayBuffer = await synthRes.arrayBuffer();
    return {
      audioBase64: Buffer.from(arrayBuffer).toString('base64'),
      mimeType: 'audio/wav',
    };
  }

  if (req.engine === 'coeiroink') {
    const { speakerUuid, styleId } = decodeCoeiroinkVoiceId(req.voiceId);
    const payload = {
      speakerUuid,
      styleId,
      text: req.text,
      speedScale: req.speedScale,
      volumeScale: req.volumeScale,
      pitchScale: req.pitchScale,
      intonationScale: req.intonationScale,
      prePhonemeLength: 0.1,
      postPhonemeLength: 0.1,
      outputSamplingRate: 24000,
      prosodyDetail: [],
    };

    const synthRes = await fetchWithTimeout(
      `${target}/v1/synthesis`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'audio/wav',
        },
        body: JSON.stringify(payload),
      },
      60000,
    );

    if (!synthRes.ok) {
      const errText = await synthRes.text().catch(() => '');
      throw new Error(`COEIROINK 合成失敗 (HTTP ${synthRes.status}): ${errText}`);
    }

    const arrayBuffer = await synthRes.arrayBuffer();
    return {
      audioBase64: Buffer.from(arrayBuffer).toString('base64'),
      mimeType: 'audio/wav',
    };
  }

  // Style-Bert-VITS2
  const { modelId, speakerId, styleName } = decodeSbv2VoiceId(req.voiceId);
  const params = new URLSearchParams({
    text: req.text,
    model_id: modelId,
    speaker_id: String(speakerId),
    style: styleName,
    style_weight: String(req.styleWeight ?? 5.0),
    length: String(speedScaleToSbv2Length(req.speedScale)),
    language: 'JP',
    auto_split: 'true',
  });

  const synthRes = await fetchWithTimeout(
    `${target}/voice?${params.toString()}`,
    {
      method: 'POST',
      headers: { Accept: 'audio/wav' },
    },
    60000,
  );

  if (!synthRes.ok) {
    const errText = await synthRes.text().catch(() => '');
    throw new Error(`Style-Bert-VITS2 合成失敗 (HTTP ${synthRes.status}): ${errText}`);
  }

  const arrayBuffer = await synthRes.arrayBuffer();
  return {
    audioBase64: Buffer.from(arrayBuffer).toString('base64'),
    mimeType: 'audio/wav',
  };
}

// ============================================================
// AivisHub 追加モデル インストール (AivisSpeech Engine)
// ============================================================

export async function installAivisHubModelByInput(
  rawInput: string,
  baseUrl?: string,
): Promise<AivisModelInstallResult> {
  const target = normalizeBaseUrl('aivisspeech', baseUrl);
  const downloadUrl = resolveAivisHubDownloadUrl(rawInput);

  const formData = new FormData();
  formData.append('url', downloadUrl);

  const res = await fetchWithTimeout(
    `${target}/aivm_models/install`,
    {
      method: 'POST',
      body: formData,
    },
    180000, // モデルダウンロードは数秒〜数十秒かかるため長めに設定
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`AivisHubモデルのインストールに失敗しました (HTTP ${res.status}): ${errText}`);
  }

  return {
    success: true,
    message: 'AivisHubモデルのインストールが完了しました。話者一覧を更新します。',
    source: downloadUrl,
  };
}

export async function installAivisLocalModelFile(
  filePath: string,
  baseUrl?: string,
): Promise<AivisModelInstallResult> {
  const target = normalizeBaseUrl('aivisspeech', baseUrl);
  const buf = await fs.readFile(filePath);
  const fileName = path.basename(filePath);

  const formData = new FormData();
  formData.append('file', new Blob([buf]), fileName);

  const res = await fetchWithTimeout(
    `${target}/aivm_models/install`,
    {
      method: 'POST',
      body: formData,
    },
    180000,
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `ローカルモデル（${fileName}）のインストールに失敗しました (HTTP ${res.status}): ${errText}`,
    );
  }

  return {
    success: true,
    message: `モデル「${fileName}」をインストールしました。話者一覧を更新します。`,
    source: fileName,
  };
}

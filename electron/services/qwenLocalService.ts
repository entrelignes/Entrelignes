import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SynthesizeRequest, SynthesizeResponse, TtsVoiceOption } from '../../src/shared/types';

export const QWEN_LOCAL_MODEL = 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit';

const QWEN_LANG_CODES: Record<string, string> = {
  ja: 'Japanese',
  en: 'English',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  zh: 'Chinese',
  ko: 'Korean',
  ru: 'Russian',
};

export function qwenLangCode(lang?: string): string | undefined {
  if (!lang) return undefined;
  const primary = lang.trim().toLowerCase().split(/[-_]/)[0];
  if (!primary) return undefined;
  return QWEN_LANG_CODES[primary];
}

interface QwenSpeakerDef {
  id: string;
  speakerName: string;
  gender: 'male' | 'female';
  origin: string;
}

const QWEN_SPEAKER_DEFS: QwenSpeakerDef[] = [
  { id: 'ryan', speakerName: 'Ryan', gender: 'male', origin: 'English-native' },
  { id: 'serena', speakerName: 'Serena', gender: 'female', origin: 'multilingual' },
  { id: 'vivian', speakerName: 'Vivian', gender: 'female', origin: 'multilingual' },
  { id: 'uncle_fu', speakerName: 'Uncle Fu', gender: 'male', origin: 'Chinese-native' },
  { id: 'aiden', speakerName: 'Aiden', gender: 'male', origin: 'multilingual' },
  { id: 'ono_anna', speakerName: 'Ono Anna', gender: 'female', origin: 'Japanese-native' },
  { id: 'sohee', speakerName: 'Sohee', gender: 'female', origin: 'Korean-native' },
  { id: 'eric', speakerName: 'Eric', gender: 'male', origin: 'multilingual' },
  { id: 'dylan', speakerName: 'Dylan', gender: 'male', origin: 'multilingual' },
];

export const QWEN_SPEAKERS: TtsVoiceOption[] = QWEN_SPEAKER_DEFS.map((def) => ({
  id: `qwen::${def.id}`,
  speakerName: def.speakerName,
  styleName: `${def.gender === 'male' ? 'Male' : 'Female'} · ${def.origin}`,
  label: `${def.speakerName} (${def.gender}, ${def.origin})`,
}));

let qwenChild: ChildProcess | null = null;
let qwenSpawnAttempted = false;
let qwenChildExited = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pingModels(baseUrl: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/v1/models`, { signal: controller.signal });
    try {
      await res.body?.cancel();
    } catch {
      // 応答本文を閉じられなくても接続判定には影響しない
    }
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  } catch {
    return false;
  }
}

function portFromBaseUrl(baseUrl: string): string {
  const url = new URL(baseUrl);
  if (url.port) return url.port;
  return url.protocol === 'https:' ? '443' : '80';
}

const QWEN_MISSING_BINARY_ERROR =
  "mlx-audio is not installed. Run: uv tool install 'mlx-audio[tts,server]'";

export async function ensureQwenServer(
  baseUrl: string,
  workDir: string,
): Promise<{ ok: boolean; started: boolean; error?: string }> {
  const base = (baseUrl || '').trim().replace(/\/+$/, '');
  if (await pingModels(base, 2000)) {
    return { ok: true, started: false };
  }

  if (!isLocalBaseUrl(base)) {
    return {
      ok: false,
      started: false,
      error: `Qwen3-TTS (local) サーバーに接続できませんでした (${base})`,
    };
  }

  const binaryPath = path.join(os.homedir(), '.local/bin/mlx_audio.server');
  try {
    await fs.access(binaryPath);
  } catch {
    return { ok: false, started: false, error: QWEN_MISSING_BINARY_ERROR };
  }

  if (!qwenSpawnAttempted) {
    qwenSpawnAttempted = true;
    qwenChildExited = false;
    await fs.mkdir(workDir, { recursive: true });
    const child = spawn(
      binaryPath,
      ['--host', '127.0.0.1', '--port', portFromBaseUrl(base)],
      { cwd: workDir, stdio: 'ignore' },
    );
    qwenChild = child;
    child.on('exit', () => {
      if (qwenChild === child) {
        qwenChild = null;
        qwenChildExited = true;
      }
    });
    child.on('error', () => {
      if (qwenChild === child) {
        qwenChild = null;
        qwenChildExited = true;
      }
    });
    child.unref();
  }

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await pingModels(base, 1500)) {
      return { ok: true, started: true };
    }
    if (qwenChildExited) {
      return { ok: false, started: false, error: 'mlx-audio サーバーの起動に失敗しました。' };
    }
    await sleep(500);
  }

  return {
    ok: false,
    started: false,
    error: 'mlx-audio サーバーの起動がタイムアウトしました（30秒）。',
  };
}

export function stopQwenServer(): void {
  if (qwenChild) {
    try {
      qwenChild.kill();
    } catch {
      // すでに終了している場合は無視
    }
    qwenChild = null;
  }
  qwenSpawnAttempted = false;
  qwenChildExited = false;
}

export async function synthesizeQwenLocal(
  req: SynthesizeRequest,
  baseUrl: string,
  workDir: string,
): Promise<SynthesizeResponse> {
  const base = (baseUrl || '').trim().replace(/\/+$/, '');
  const ensured = await ensureQwenServer(base, workDir);
  if (!ensured.ok) {
    throw new Error(ensured.error ?? 'Qwen3-TTS (local) サーバーを起動できませんでした。');
  }

  const rawVoiceId = (req.voiceId || '').trim();
  const speaker = (rawVoiceId.startsWith('qwen::') ? rawVoiceId.slice('qwen::'.length) : rawVoiceId) || 'ryan';
  const langCode = qwenLangCode(req.language);
  const speed = Math.max(
    0.5,
    Math.min(2.0, Number.isFinite(req.speedScale) ? req.speedScale : 1.0),
  );

  const payload: Record<string, unknown> = {
    model: QWEN_LOCAL_MODEL,
    input: req.text,
    voice: speaker,
  };
  if (langCode) payload.lang_code = langCode;
  payload.speed = speed;
  payload.response_format = 'wav';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180000);
  try {
    const res = await fetch(`${base}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Qwen3-TTS 合成失敗 (HTTP ${res.status}): ${errText.slice(0, 300)}`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      audioBase64: buffer.toString('base64'),
      mimeType: 'audio/wav',
    };
  } finally {
    clearTimeout(timer);
  }
}

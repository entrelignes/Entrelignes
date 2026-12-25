import os from 'node:os';
import type {
  AiProviderId,
  AiTaskProgressEvent,
  AozoraDocument,
  AutoCastResult,
  CastCharacter,
  LlmProviderId,
  LocalAiCheckResult,
  SuggestedReadingEntry,
  SuggestReadingsResult,
  TranslateDocumentMultiRequest,
  TranslateDocumentMultiResult,
  TranslateDocumentRequest,
  TranslateDocumentResult,
} from '../../src/shared/types';
import { paidHttpStatusMessage } from '../../src/shared/aiProviders';
import { orderFromStart } from '../../src/shared/preparation';
import {
  OLLAMA_CLOUD_FALLBACK_MODEL,
  resolveModelForProvider,
} from './aiKeysService';

export { orderFromStart } from '../../src/shared/preparation';
import type { ResolvedAiSecrets } from './settingsStore';
import { analyzeMorphemesBatch } from './morphemeService';
import { bookLanguage } from '../../src/shared/bookLanguage';
import {
  choosePlamoModel,
  glossaryFor,
  listPlamoModels,
  loadGlossaryEntries,
  translateLinePlamo,
} from './plamoService';

const LANG_NAMES: Record<string, string> = {
  ja: 'Japanese (日本語)',
  en: 'English',
  zh: 'Simplified Chinese (简体中文)',
  'zh-TW': 'Traditional Chinese (繁體中文)',
  ko: 'Korean (한국어)',
  fr: 'French (Français)',
  es: 'Spanish (Español)',
  de: 'German (Deutsch)',
  it: 'Italian (Italiano)',
  pt: 'Portuguese (Português)',
};

const DEEPL_LANG_CODES: Record<string, string> = {
  ja: 'JA',
  en: 'EN-US',
  zh: 'ZH-HANS',
  ko: 'KO',
  fr: 'FR',
  es: 'ES',
  de: 'DE',
  it: 'IT',
  pt: 'PT-BR',
};

const SOURCE_LANG_NAMES: Record<string, string> = {
  ja: 'Japanese',
  en: 'English',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  zh: 'Chinese',
  ko: 'Korean',
};

export function sourceLanguageName(sourceLang: string): string {
  return SOURCE_LANG_NAMES[sourceLang] ?? sourceLang;
}

export function buildTranslationSystemPrompt(sourceLang: string, targetLang: string): string {
  const langDisplay = LANG_NAMES[targetLang] ?? targetLang;

  if (sourceLang === 'ja') {
    return [
      `あなたはプロの文芸翻訳家です。日本の古典・近代小説を自然で美しい ${langDisplay} に翻訳してください。`,
      '朗読（オーディオブック）して聴き心地がよく、登場人物の口調や時代感が伝わる表現を選んでください。',
      '必ず以下のJSON形式のみで返答してください:',
      '{"translations":[{"index":0,"text":"Translated sentence."}]}',
      'ルール:',
      '- 渡された全ての行のindexに対して1対1で翻訳を返すこと',
      '- 日本語の原文や解説は含めず、翻訳文のみをtextに入れること',
    ].join('\n');
  }

  const rules = [
    '- Return exactly one translation for every given index',
    '- Do not include the original text, notes, or explanations; put only the translation in text',
  ];
  if (targetLang === 'ja') {
    rules.push(
      '- Write natural modern Japanese that a Japanese teenager can read easily; use standard kanji, no furigana/ruby notation, and no romaji; keep proper names in katakana',
    );
  }

  return [
    `You are a professional literary translator. Translate a classic ${sourceLanguageName(sourceLang)} literary text into natural, beautiful ${langDisplay}.`,
    "Choose language that sounds natural when read aloud as an audiobook and preserves each character's voice and the period feel.",
    'Return only the following JSON format:',
    '{"translations":[{"index":0,"text":"..."}]}',
    'Rules:',
    ...rules,
  ].join('\n');
}

/**
 * AIタスク1つ分のキャンセル状態。モジュール共有の単一フラグだと、別タスクの
 * 開始が実行中タスクのキャンセルを取り消したり、逆に巻き添えにしたりする
 */
export interface AiTaskState {
  cancelled: boolean;
}

let currentAiTask: AiTaskState | null = null;

/** 実行中の fetch の打ち切り用。キャンセル時にまとめて abort する */
const inFlightAiRequests = new Set<AbortController>();

function beginAiTask(): AiTaskState {
  const state: AiTaskState = { cancelled: false };
  currentAiTask = state;
  return state;
}

export function cancelActiveAiTask() {
  if (currentAiTask) {
    currentAiTask.cancelled = true;
  }
  // 応答待ちで固まっているリクエストは、その場で打ち切る
  for (const controller of inFlightAiRequests) {
    controller.abort();
  }
}

const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504, 524]);

async function sleepCancelable(ms: number, taskState?: AiTaskState): Promise<void> {
  const step = 200;
  let remaining = ms;
  while (remaining > 0) {
    if (taskState ? taskState.cancelled : currentAiTask?.cancelled) return;
    await new Promise((r) => setTimeout(r, Math.min(step, remaining)));
    remaining -= step;
  }
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  onRetry?: (attempt: number, maxRetries: number, delayMs: number, reason: string) => void;
  fetchImpl?: typeof fetch;
  /** キャンセル判定に使うタスク状態。省略時は現在のタスクを見る */
  taskState?: AiTaskState;
}

/** AI リクエスト1試行あたりの打ち切り（応答が返らないサーバーで固まらないため） */
const AI_FETCH_TIMEOUT_MS = 300_000;

/**
 * 503/429など一時エラー時に指数バックオフで自動リトライするfetchラッパー
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: RetryOptions = {},
): Promise<Response> {
  const maxRetries = options.maxRetries ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 2000;
  const fetchFn = options.fetchImpl ?? fetch;
  const taskState = options.taskState;
  const isCancelled = () => (taskState ? taskState.cancelled : (currentAiTask?.cancelled ?? false));

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (isCancelled()) {
      throw new Error('ユーザーにより処理が中断されました。');
    }

    // 応答が返らないまま固まらないよう、試行ごとに打ち切りを設ける。
    // キャンセル時は cancelActiveAiTask が全コントローラを abort する。
    // なおストリーミング応答では、この打ち切りはヘッダ受信までで終わり、
    // 本文の読み取りは readOpenAiSseStream 側の見張りが担う
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_FETCH_TIMEOUT_MS);
    inFlightAiRequests.add(controller);
    try {
      const res = await fetchFn(url, { ...init, signal: controller.signal });
      if (res.ok || !RETRYABLE_HTTP_STATUS.has(res.status) || attempt === maxRetries) {
        return res;
      }

      // Retry-After ヘッダがあれば尊重、なければ指数バックオフ (2s, 4s, 8s, 16s)
      const retryAfterHeader = res.headers.get('retry-after');
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const delayMs =
        !Number.isNaN(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 30000)
          : baseDelayMs * 2 ** attempt;

      const reason =
        res.status === 503
          ? 'サーバー混雑 (HTTP 503)'
          : res.status === 429
            ? 'レート制限 (HTTP 429)'
            : res.status === 524
              ? 'モデル読込・推論タイムアウト (HTTP 524)'
              : `一時エラー (HTTP ${res.status})`;

      options.onRetry?.(attempt + 1, maxRetries, delayMs, reason);
      await sleepCancelable(delayMs, taskState);
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || isCancelled()) {
        throw err;
      }
      const delayMs = baseDelayMs * 2 ** attempt;
      options.onRetry?.(attempt + 1, maxRetries, delayMs, 'ネットワーク一時エラー');
      await sleepCancelable(delayMs, taskState);
    } finally {
      clearTimeout(timer);
      inFlightAiRequests.delete(controller);
    }
  }

  throw lastError ?? new Error('APIリクエストに失敗しました。');
}

/**
 * LLM応答からJSONブロックを安全に抽出してパースする
 */
export function extractJsonFromText<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // 最初の { または [ から最後の } または ] までを切り出して再試行
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(candidate.slice(objStart, objEnd + 1)) as T;
    }
    const arrStart = candidate.indexOf('[');
    const arrEnd = candidate.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      return JSON.parse(candidate.slice(arrStart, arrEnd + 1)) as T;
    }
    throw new Error('AIからのJSON応答の解析に失敗しました。');
  }
}

async function callGeminiJson(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
        },
      }),
    },
    { onRetry, taskState },
  );

  if (!res.ok) {
    const mapped = paidHttpStatusMessage('gemini', res.status);
    if (mapped) throw new Error(mapped);
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini API から空の応答が返されました。');
  }
  return text;
}

async function callOpenAiJson(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const res = await fetchWithRetry(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
    { onRetry, taskState },
  );

  if (!res.ok) {
    const mapped = paidHttpStatusMessage('openai', res.status);
    if (mapped) throw new Error(mapped);
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI API エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('OpenAI API から空の応答が返されました。');
  }
  return text;
}

async function callOpenRouterJson(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const targetModel = await resolveModelForProvider('openrouter', model, apiKey);
  const res = await fetchWithRetry(
    'https://openrouter.ai/api/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: targetModel,
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
    { onRetry, taskState },
  );

  if (!res.ok) {
    const mapped = paidHttpStatusMessage('openrouter', res.status);
    if (mapped) throw new Error(mapped);
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenRouter API エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('OpenRouter API から空の応答が返されました。');
  }
  return text;
}

async function callOllamaCloudJson(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const endpoint = 'https://ollama.com/api/chat';
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };
  const send = async (targetModel: string) =>
    fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: targetModel,
          stream: false,
          think: false,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
          options: { temperature: 0.2 },
        }),
      },
      { onRetry, taskState },
    );

  let targetModel = await resolveModelForProvider('ollama-cloud', model, apiKey);
  let res = await send(targetModel);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const missingModel =
      res.status === 404 ||
      (/model/i.test(errText) &&
        /not found|not exist|does not exist|unknown|no such|pull/i.test(errText));
    if (missingModel && targetModel !== OLLAMA_CLOUD_FALLBACK_MODEL) {
      targetModel = OLLAMA_CLOUD_FALLBACK_MODEL;
      res = await send(targetModel);
      if (!res.ok) {
        const mapped = paidHttpStatusMessage('ollama-cloud', res.status);
        if (mapped) throw new Error(mapped);
        const retryText = await res.text().catch(() => '');
        throw new Error(
          `Ollama Cloud API エラー (HTTP ${res.status}): ${retryText.slice(0, 300)}`,
        );
      }
    } else {
      const mapped = paidHttpStatusMessage('ollama-cloud', res.status);
      if (mapped) throw new Error(mapped);
      throw new Error(`Ollama Cloud API エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
    }
  }

  const data = (await res.json()) as { message?: { content?: string } };
  const text = data.message?.content;
  if (!text) {
    throw new Error('Ollama Cloud API から空の応答が返されました。');
  }
  return text;
}

async function callAnthropicJson(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const targetModel = await resolveModelForProvider('anthropic', model, apiKey);
  const res = await fetchWithRetry(
    'https://api.anthropic.com/v1/messages',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: targetModel,
        max_tokens: 8192,
        system: systemInstruction,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    },
    { onRetry, taskState },
  );

  if (!res.ok) {
    const mapped = paidHttpStatusMessage('anthropic', res.status);
    if (mapped) throw new Error(mapped);
    const errText = await res.text().catch(() => '');
    throw new Error(`Claude API エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = (data.content ?? [])
    .filter((block) => block.type === 'text' || typeof block.text === 'string')
    .map((block) => block.text ?? '')
    .join('');
  if (!text.trim()) {
    throw new Error('Claude API から空の応答が返されました。');
  }
  return text;
}

/**
 * ローカル/Colab OpenAI互換URLを正規化する（末尾スラッシュ除去・/v1補完）
 */
export function normalizeLocalAiUrls(rawUrl: string): { v1Base: string; rootBase: string } {
  const cleaned = (rawUrl || 'http://127.0.0.1:11434/v1').trim().replace(/\/+$/, '');
  if (/\/v1$/i.test(cleaned)) {
    return { v1Base: cleaned, rootBase: cleaned.replace(/\/v1$/i, '') };
  }
  return { v1Base: `${cleaned}/v1`, rootBase: cleaned };
}

/**
 * Only attach the saved localApiKey when checking the same origin as the saved
 * localBaseUrl. Explicit user-entered keys (apiKeyOverride) are always passed
 * through so home-LAN http:// servers work with their entered key.
 */
export function resolveLocalCheckApiKey(
  targetUrl: string,
  savedBaseUrl: string | undefined,
  savedApiKey: string | undefined,
  apiKeyOverride?: string,
): string | undefined {
  if (apiKeyOverride !== undefined) {
    return apiKeyOverride;
  }
  if (!savedApiKey?.trim() || !savedBaseUrl?.trim() || !targetUrl?.trim()) {
    return undefined;
  }
  try {
    const targetOrigin = new URL(normalizeLocalAiUrls(targetUrl).rootBase).origin;
    const savedOrigin = new URL(normalizeLocalAiUrls(savedBaseUrl).rootBase).origin;
    return targetOrigin === savedOrigin ? savedApiKey : undefined;
  } catch {
    return undefined;
  }
}

function buildLocalAiHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
  };
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

/**
 * ローカル/Colab AIサーバーへの接続確認＆モデル一覧の自動取得
 */
export async function checkLocalAiServer(
  rawUrl: string,
  apiKey?: string,
): Promise<LocalAiCheckResult> {
  const { v1Base, rootBase } = normalizeLocalAiUrls(rawUrl);
  const headers = buildLocalAiHeaders(apiKey);

  // 1) OpenAI互換 GET /v1/models
  try {
    const res = await fetch(`${v1Base}/models`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      const models = (json.data ?? [])
        .map((m) => m.id?.trim() ?? '')
        .filter((id) => id.length > 0);
      return { connected: true, baseUrl: v1Base, models };
    }
  } catch {
    // 次のフォールバックを試す
  }

  // 2) Ollama ネイティブ GET /api/tags
  try {
    const res = await fetch(`${rootBase}/api/tags`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      const models = (json.models ?? [])
        .map((m) => m.name?.trim() ?? '')
        .filter((name) => name.length > 0);
      return { connected: true, baseUrl: v1Base, models };
    }
    return {
      connected: false,
      baseUrl: v1Base,
      models: [],
      error: `HTTP ${res.status}: サーバーからの応答が異常です`,
    };
  } catch (err) {
    return {
      connected: false,
      baseUrl: v1Base,
      models: [],
      error: `接続できませんでした (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

/**
 * OpenAI互換 SSE ストリームから delta.content を結合して取り出す（Cloudflare 524 回避用）
 */
/** SSE でデータがこの時間流れてこなければ、止まった接続とみなす */
const SSE_STALL_TIMEOUT_MS = 120_000;

export async function readOpenAiSseStream(
  res: Response,
  taskState?: AiTaskState,
): Promise<string> {
  if (!res.body) {
    const fallback = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return fallback.choices?.[0]?.message?.content ?? '';
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let content = '';
  const isCancelled = () => (taskState ? taskState.cancelled : (currentAiTask?.cancelled ?? false));

  // reader.read() はデータが来るまで解決しないため、キャンセルと停滞を
  // 別Promiseで見張って競合させる（そうしないと止まった応答を待ち続ける）
  let cancelWatch: ReturnType<typeof setInterval> | undefined;
  const cancelPromise = new Promise<never>((_resolve, reject) => {
    cancelWatch = setInterval(() => {
      if (isCancelled()) {
        reject(new Error('ユーザーにより処理が中断されました。'));
      }
    }, 500);
  });
  cancelPromise.catch(() => undefined);

  try {
    while (true) {
      if (isCancelled()) {
        await reader.cancel().catch(() => {});
        throw new Error('ユーザーにより処理が中断されました。');
      }
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      const stallPromise = new Promise<never>((_resolve, reject) => {
        stallTimer = setTimeout(() => {
          reject(new Error('AIサーバーからの応答が途絶えました。'));
        }, SSE_STALL_TIMEOUT_MS);
      });
      stallPromise.catch(() => undefined);
      let done: boolean;
      let value: Uint8Array | undefined;
      try {
        ({ done, value } = await Promise.race([reader.read(), cancelPromise, stallPromise]));
      } finally {
        if (stallTimer) clearTimeout(stallTimer);
      }
      if (done) break;
      if (!value) continue;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
          if (delta) content += delta;
        } catch {
          // 不完全な行は無視
        }
      }
    }
  } finally {
    if (cancelWatch) clearInterval(cancelWatch);
  }

  return content;
}

async function callLocalOpenAiJson(
  rawBaseUrl: string,
  model: string,
  apiKey: string | undefined,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const { v1Base } = normalizeLocalAiUrls(rawBaseUrl);
  const endpoint = `${v1Base}/chat/completions`;
  const headers = buildLocalAiHeaders(apiKey);

  let targetModel = model.trim();
  if (!targetModel) {
    const check = await checkLocalAiServer(v1Base, apiKey);
    if (!check.connected || check.models.length === 0) {
      throw new Error(
        'ローカル/Colab AI のモデル名が未設定です。「AI配役」タブで接続確認してモデルを選択してください。',
      );
    }
    targetModel = check.models[0];
  }

  const sendReq = async (useJsonFormat: boolean, withoutThinking: boolean) => {
    const body: Record<string, unknown> = {
      model: targetModel,
      temperature: 0.2,
      stream: true, // Cloudflare Tunnel の 100秒タイムアウト(HTTP 524)を防止
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
    };
    if (useJsonFormat) {
      body.response_format = { type: 'json_object' };
    }
    if (withoutThinking) {
      // Reasoning models otherwise think before every few lines (about ten times slower).
      body.reasoning_effort = 'none';
    }
    return fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      },
      { onRetry, maxRetries: 3, baseDelayMs: 3000, taskState },
    );
  };

  // Some servers refuse one of the two options: leave them out one after the other.
  let res = await sendReq(true, true);
  if (res.status === 400 || res.status === 422) {
    res = await sendReq(true, false);
  }
  if (res.status === 400 || res.status === 422) {
    res = await sendReq(false, false);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`ローカル/Colab AI エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  let text: string;
  if (contentType.includes('text/event-stream')) {
    text = await readOpenAiSseStream(res, taskState);
  } else {
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    text = data.choices?.[0]?.message?.content ?? '';
  }

  if (!text.trim()) {
    throw new Error('ローカル/Colab AI から空の応答が返されました。');
  }
  return text;
}

async function callLlmJson(
  secrets: ResolvedAiSecrets,
  systemInstruction: string,
  userPrompt: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string> {
  const provider: LlmProviderId = secrets.llmProvider;
  switch (provider) {
    case 'local':
      return callLocalOpenAiJson(
        secrets.localBaseUrl,
        secrets.localModel,
        secrets.localApiKey,
        systemInstruction,
        userPrompt,
        onRetry,
        taskState,
      );
    case 'openai': {
      if (!secrets.openaiApiKey) {
        throw new Error('OpenAI APIキーが設定されていません。「AI配役」タブで登録してください。');
      }
      return callOpenAiJson(
        secrets.openaiApiKey,
        secrets.openaiModel,
        systemInstruction,
        userPrompt,
        onRetry,
        taskState,
      );
    }
    case 'gemini': {
      if (!secrets.geminiApiKey) {
        throw new Error('Gemini APIキーが設定されていません。「AI配役」タブで登録してください。');
      }
      return callGeminiJson(
        secrets.geminiApiKey,
        secrets.geminiModel,
        systemInstruction,
        userPrompt,
        onRetry,
        taskState,
      );
    }
    case 'openrouter': {
      if (!secrets.openrouterApiKey) {
        throw new Error(
          'OpenRouter APIキーが設定されていません。「AI配役」タブで登録してください。',
        );
      }
      return callOpenRouterJson(
        secrets.openrouterApiKey,
        secrets.openrouterModel,
        systemInstruction,
        userPrompt,
        onRetry,
        taskState,
      );
    }
    case 'ollama-cloud': {
      if (!secrets.ollamaCloudApiKey) {
        throw new Error(
          'Ollama Cloud APIキーが設定されていません。「AI配役」タブで登録してください。',
        );
      }
      return callOllamaCloudJson(
        secrets.ollamaCloudApiKey,
        secrets.ollamaCloudModel,
        systemInstruction,
        userPrompt,
        onRetry,
        taskState,
      );
    }
    case 'anthropic': {
      if (!secrets.anthropicApiKey) {
        throw new Error('Claude APIキーが設定されていません。「AI配役」タブで登録してください。');
      }
      return callAnthropicJson(
        secrets.anthropicApiKey,
        secrets.anthropicModel,
        systemInstruction,
        userPrompt,
        onRetry,
        taskState,
      );
    }
    default: {
      const exhaustive: never = provider;
      throw new Error(`未対応の翻訳プロバイダーです: ${String(exhaustive)}`);
    }
  }
}

// ============================================================
// Phase 3: AI自動キャスティング（登場人物の話者推定）
// ============================================================

interface CastChunkResponse {
  characters?: Array<{
    name: string;
    en?: string;
    localized?: string;
    gender?: 'male' | 'female' | 'unknown';
    description?: string;
  }>;
  assignments?: Array<{
    index: number;
    character: string;
  }>;
}

async function fillCharacterRomajiNames(characters: CastCharacter[]): Promise<void> {
  const targets = characters.filter((c) => c.name && c.name !== 'ナレーター' && !c.romajiName);
  if (targets.length === 0) return;
  try {
    const analyzed = await analyzeMorphemesBatch(targets.map((c) => c.name));
    for (const ch of targets) {
      const tokens = analyzed[ch.name];
      if (!tokens || tokens.length === 0) continue;
      const romaji = tokens
        .map((t) => t.romaji.trim())
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')
        .trim();
      if (romaji) {
        ch.romajiName = romaji;
      }
    }
  } catch {
    // ローマ字生成に失敗してもキャスティング本体は継続
  }
}

export async function runAutoCast(
  doc: AozoraDocument,
  secrets: ResolvedAiSecrets,
  onProgressRaw: (ev: AiTaskProgressEvent) => void,
  targetLang?: string,
): Promise<AutoCastResult> {
  const onProgress = (ev: AiTaskProgressEvent) => onProgressRaw({ ...ev, bookId: doc.id });
  const taskState = beginAiTask();

  const dialogueIndices = doc.lines.filter((l) => l.type === 'dialogue').map((l) => l.index);
  if (dialogueIndices.length === 0) {
    return {
      characters: [
        {
          name: 'ナレーター',
          gender: 'unknown',
          lineCount: doc.lines.length,
          localizedNames: { en: 'Narrator' },
          romajiName: 'Narrator',
        },
      ],
      assignments: {},
    };
  }

  const CHUNK_SIZE = secrets.llmProvider === 'local' ? 20 : 45;
  const knownCharacters = new Map<string, CastCharacter>();
  const assignments: Record<number, string> = {};
  const extraLang =
    targetLang && targetLang !== 'ja' && targetLang !== 'en' ? targetLang : undefined;
  const extraLangName = extraLang ? (LANG_NAMES[extraLang] ?? extraLang) : undefined;

  const systemPrompt = [
    'あなたは日本語文学の朗読ディレクターです。',
    '与えられた小説の台本（行番号・種別・本文）を読み、typeが"dialogue"（セリフ）の各行について誰が話しているかを正確に推定してください。',
    '必ず以下のJSON形式のみで返答してください:',
    extraLang
      ? `{"characters":[{"name":"メロス","en":"Melos","localized":"(${extraLangName}での自然な役名)","gender":"male","description":"主人公の牧人"}],"assignments":[{"index":3,"character":"メロス"}]}`
      : '{"characters":[{"name":"メロス","en":"Melos","gender":"male","description":"主人公の牧人"}],"assignments":[{"index":3,"character":"メロス"}]}',
    'ルール:',
    '- 登場人物名は作品全体で表記を統一すること（例: 既知リストにある名前を優先使用）',
    '- 各登場人物には英語名 "en" を必ず付与すること（固有名詞は自然な英語表記、老爺→Old Man、下人→Servant、妹→Younger Sister など）',
    ...(extraLangName
      ? [`- 各登場人物には ${extraLangName} での自然な役名 "localized" も付与すること`]
      : []),
    '- 地の文（narration）や見出し（chapter）はassignmentsに含めないこと',
    '- 話者が特定できないモブは「群衆」「若い衆」「老人」など自然な役名にすること',
  ].join('\n');

  for (let start = 0; start < doc.lines.length; start += CHUNK_SIZE) {
    if (taskState.cancelled) {
      return {
        characters: Array.from(knownCharacters.values()),
        assignments,
        cancelled: true,
      };
    }

    const end = Math.min(start + CHUNK_SIZE, doc.lines.length);
    const chunkLines = doc.lines.slice(start, end);
    const hasDialogue = chunkLines.some((l) => l.type === 'dialogue');
    if (!hasDialogue) continue;

    // 文脈のために直前5行を参考として添付
    const contextLines = doc.lines.slice(Math.max(0, start - 5), start);
    const knownList = Array.from(knownCharacters.keys());

    onProgress({
      task: 'cast',
      current: start,
      total: doc.lines.length,
      message: `${start + 1}〜${end} 行目の登場人物を推定しています...`,
    });

    const userPrompt = JSON.stringify(
      {
        title: doc.title,
        author: doc.author,
        knownCharacters: knownList,
        previousContext: contextLines.map((l) => ({
          index: l.index,
          type: l.type,
          text: l.displayText,
        })),
        linesToAnalyze: chunkLines.map((l) => ({
          index: l.index,
          type: l.type,
          text: l.displayText,
        })),
      },
      null,
      2,
    );

    const raw = await callLlmJson(secrets, systemPrompt, userPrompt, (attempt, max, delayMs, reason) => {
      onProgress({
        task: 'cast',
        current: start,
        total: doc.lines.length,
        message: `${reason}のため ${Math.round(delayMs / 1000)}秒後に再試行します (${attempt}/${max})...`,
      });
    }, taskState);
    const parsed = extractJsonFromText<CastChunkResponse>(raw);

    for (const ch of parsed.characters ?? []) {
      const name = ch.name?.trim();
      if (!name || name === 'ナレーター') continue;
      const localizedNames: Record<string, string> = {};
      if (ch.en?.trim()) localizedNames.en = ch.en.trim();
      if (extraLang && ch.localized?.trim()) localizedNames[extraLang] = ch.localized.trim();

      const existing = knownCharacters.get(name);
      if (!existing) {
        knownCharacters.set(name, {
          name,
          gender: ch.gender === 'male' || ch.gender === 'female' ? ch.gender : 'unknown',
          description: ch.description,
          lineCount: 0,
          ...(Object.keys(localizedNames).length > 0 ? { localizedNames } : {}),
        });
      } else if (Object.keys(localizedNames).length > 0) {
        existing.localizedNames = { ...(existing.localizedNames ?? {}), ...localizedNames };
      }
    }

    // AI が今回渡した範囲の外の行番号を返した場合（番号の振り直しなど）は無視する
    const chunkIndexSet = new Set(chunkLines.map((l) => l.index));
    for (const a of parsed.assignments ?? []) {
      if (typeof a.index !== 'number' || !a.character?.trim()) continue;
      if (!chunkIndexSet.has(a.index)) continue;
      const line = doc.lines[a.index];
      if (!line || line.type !== 'dialogue') continue;
      const charName = a.character.trim();
      assignments[a.index] = charName;
      if (!knownCharacters.has(charName)) {
        knownCharacters.set(charName, { name: charName, gender: 'unknown', lineCount: 0 });
      }
    }
  }

  // セリフ行数を集計
  for (const idxStr of Object.keys(assignments)) {
    const name = assignments[Number(idxStr)];
    const entry = knownCharacters.get(name);
    if (entry) entry.lineCount += 1;
  }

  const sortedChars = Array.from(knownCharacters.values()).sort((a, b) => b.lineCount - a.lineCount);
  await fillCharacterRomajiNames(sortedChars);

  onProgress({
    task: 'cast',
    current: doc.lines.length,
    total: doc.lines.length,
    message: `自動キャスティング完了（${sortedChars.length}人の登場人物を検出）`,
  });

  return {
    characters: sortedChars,
    assignments,
  };
}

// ============================================================
// Phase 4: 高精度一括翻訳（Gemini / OpenAI / DeepL）
// ============================================================

async function translateBatchWithDeepL(
  apiKey: string,
  texts: string[],
  targetLang: string,
  sourceLang: string,
  onRetry?: RetryOptions['onRetry'],
  taskState?: AiTaskState,
): Promise<string[]> {
  const isFree = apiKey.trim().endsWith(':fx');
  const endpoint = isFree
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate';
  const deeplTarget = DEEPL_LANG_CODES[targetLang] ?? targetLang.toUpperCase();
  const deeplSource = sourceLang.toUpperCase();

  const res = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `DeepL-Auth-Key ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        text: texts,
        source_lang: deeplSource,
        target_lang: deeplTarget,
      }),
    },
    { onRetry, taskState },
  );

  if (!res.ok) {
    const mapped = paidHttpStatusMessage('deepl', res.status);
    if (mapped) throw new Error(mapped);
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepL API エラー (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as { translations?: Array<{ text: string }> };
  return (data.translations ?? []).map((t) => t.text);
}

interface TranslateChunkResponse {
  translations?: Array<{
    index: number;
    text: string;
  }>;
}

const PLAMO_MISSING_MODEL_ERROR =
  'No PLaMo model found in Ollama. Install one with: ollama pull hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M';

function primaryLangCode(lang: string): string {
  const trimmed = lang.trim().toLowerCase();
  return trimmed.split(/[-_]/)[0] || trimmed;
}

interface TranslateLangsOutcome {
  translations: Record<string, Record<number, string>>;
  cancelled?: boolean;
  partialError?: string;
}

function lineNeedsTranslation(
  line: AozoraDocument['lines'][number],
  lang: string,
  onlyMissing: boolean,
): boolean {
  return !onlyMissing || !line.translations?.[lang]?.trim();
}

function translationProviderToLlmProvider(provider: AiProviderId): LlmProviderId | null {
  switch (provider) {
    case 'gemini':
      return 'gemini';
    case 'openai':
      return 'openai';
    case 'openrouter':
      return 'openrouter';
    case 'ollama-cloud':
      return 'ollama-cloud';
    case 'anthropic':
      return 'anthropic';
    case 'local':
      return 'local';
    case 'deepl':
    case 'plamo':
      return null;
    default: {
      const exhaustive: never = provider;
      throw new Error(`未対応の翻訳プロバイダーです: ${String(exhaustive)}`);
    }
  }
}

async function runTranslateDocumentLangs(
  doc: AozoraDocument,
  targetLangs: string[],
  onlyMissing: boolean,
  startIndex: number | undefined,
  secrets: ResolvedAiSecrets,
  taskState: AiTaskState,
  onProgressRaw: (ev: AiTaskProgressEvent) => void,
  userDataDir?: string,
): Promise<TranslateLangsOutcome> {
  const onProgress = (ev: AiTaskProgressEvent) => onProgressRaw({ ...ev, bookId: doc.id });
  const translations: Record<string, Record<number, string>> = {};
  for (const lang of targetLangs) translations[lang] = {};
  if (targetLangs.length === 0) return { translations };

  const sourceLang = bookLanguage(doc);
  const ordered = orderFromStart(doc.lines.length, startIndex);
  const candidates = ordered
    .map((pos) => ({ pos, line: doc.lines[pos] }))
    .filter(
      (item): item is { pos: number; line: AozoraDocument['lines'][number] } =>
        Boolean(
          item.line &&
            item.line.displayText.trim() &&
            targetLangs.some((lang) => lineNeedsTranslation(item.line!, lang, onlyMissing)),
        ),
    );
  const totalDone = () =>
    targetLangs.reduce((sum, lang) => sum + Object.keys(translations[lang]).length, 0);

  if (candidates.length === 0) return { translations };

  if (secrets.translationProvider === 'plamo') {
    const baseUrl = secrets.plamoBaseUrl.trim() || 'http://127.0.0.1:11434';
    let model = secrets.plamoModel.trim();
    if (!model) {
      const listed = await listPlamoModels(baseUrl);
      if (listed.connected && listed.models.length > 0) {
        model = choosePlamoModel(listed.models, os.totalmem()) ?? '';
      }
    }
    if (!model) {
      throw new Error(PLAMO_MISSING_MODEL_ERROR);
    }

    const glossaryEntries = await loadGlossaryEntries(userDataDir);
    const plamoSourceLang = primaryLangCode(sourceLang);
    const total = candidates.length;

    for (let i = 0; i < total; i++) {
      if (taskState.cancelled) return { translations, cancelled: true };

      const { pos, line } = candidates[i];
      const langsForLine = targetLangs.filter((lang) =>
        lineNeedsTranslation(line, lang, onlyMissing),
      );
      const prevText = pos > 0 ? doc.lines[pos - 1]?.displayText.trim() ?? '' : '';
      const contextLines = [`Title: ${doc.title} — ${doc.author}`];
      if (prevText) contextLines.push(prevText);
      const context = contextLines.join('\n');

      for (const lang of langsForLine) {
        if (taskState.cancelled) return { translations, cancelled: true };

        onProgress({
          task: 'translate',
          current: i,
          total,
          message: `${i + 1} / ${total} 行目を翻訳しています...`,
          lang,
        });

        const plamoTargetLang = primaryLangCode(lang);
        const glossary = glossaryFor(
          glossaryEntries,
          plamoSourceLang,
          plamoTargetLang,
          line.displayText,
        );

        try {
          const controller = new AbortController();
          inFlightAiRequests.add(controller);
          let translated: string;
          try {
            translated = await translateLinePlamo(
              baseUrl,
              model,
              line.displayText,
              plamoSourceLang,
              plamoTargetLang,
              glossary,
              context,
              controller.signal,
            );
          } finally {
            inFlightAiRequests.delete(controller);
          }
          translations[lang][line.index] = translated;
          onProgress({
            task: 'translate',
            current: i,
            total,
            message: `${i + 1} / ${total} 行目を翻訳しました`,
            partial: { [line.index]: translated },
            lang,
          });
          if (taskState.cancelled) return { translations, cancelled: true };
        } catch (err) {
          if (taskState.cancelled) return { translations, cancelled: true };
          const errMsg = err instanceof Error ? err.message : String(err);
          if (totalDone() > 0) return { translations, partialError: errMsg };
          throw err;
        }
      }
    }

    onProgress({
      task: 'translate',
      current: total,
      total,
      message: `翻訳が完了しました（${totalDone()} 行）`,
    });

    return { translations };
  }

  const isDeepL = secrets.translationProvider === 'deepl';
  const isLocal = secrets.translationProvider === 'local';
  // JSON途切れ・レート制限を避けるためLLMは15行ずつ安全に処理（ローカルAIはクールダウン不要）
  const CHUNK_SIZE = isDeepL ? 35 : isLocal ? 12 : 15;
  const isNewCloudProvider =
    secrets.translationProvider === 'openrouter' ||
    secrets.translationProvider === 'ollama-cloud' ||
    secrets.translationProvider === 'anthropic';
  const CHUNK_COOLDOWN_MS = isLocal
    ? 0
    : isDeepL
      ? 300
      : isNewCloudProvider
        ? 200
        : 1200;

  const llmProvider = translationProviderToLlmProvider(secrets.translationProvider);
  if (!isDeepL && !llmProvider) {
    throw new Error(`未対応の翻訳プロバイダーです: ${String(secrets.translationProvider)}`);
  }
  const llmSecrets: ResolvedAiSecrets = {
    ...secrets,
    llmProvider: llmProvider ?? 'gemini',
  };

  const langConfigs: Record<string, { systemPrompt: string; langDisplay: string }> = {};
  for (const lang of targetLangs) {
    langConfigs[lang] = {
      systemPrompt: buildTranslationSystemPrompt(sourceLang, lang),
      langDisplay: LANG_NAMES[lang] ?? lang,
    };
  }

  const translateLlmChunkWithSplit = async (
    chunk: AozoraDocument['lines'],
    lang: string,
    progressCurrent: number,
    notifyRetry: RetryOptions['onRetry'],
  ): Promise<void> => {
    const config = langConfigs[lang];
    const userPrompt = JSON.stringify(
      {
        title: doc.title,
        author: doc.author,
        targetLanguage: config.langDisplay,
        ...(sourceLang !== 'ja' ? { sourceLanguage: sourceLanguageName(sourceLang) } : {}),
        lines: chunk.map((l) => ({
          index: l.index,
          type: l.type,
          character: l.character,
          text: l.displayText,
        })),
      },
      null,
      2,
    );

    const raw = await callLlmJson(
      llmSecrets,
      config.systemPrompt,
      userPrompt,
      notifyRetry,
      taskState,
    );
    try {
      const parsed = extractJsonFromText<TranslateChunkResponse>(raw);
      let added = 0;
      const addedMap: Record<number, string> = {};
      // AI が今回渡した範囲の外の行番号を返した場合（番号の振り直しなど）は、別の行を上書きしないよう無視する
      const chunkIndexSet = new Set(chunk.map((l) => l.index));
      for (const item of parsed.translations ?? []) {
        if (
          typeof item.index === 'number' &&
          chunkIndexSet.has(item.index) &&
          item.text?.trim()
        ) {
          const text = item.text.trim();
          translations[lang][item.index] = text;
          addedMap[item.index] = text;
          added++;
        }
      }
      if (added === 0 && chunk.length > 1) {
        throw new Error('翻訳結果が空でした');
      }
      if (added > 0) {
        onProgress({
          task: 'translate',
          current: progressCurrent,
          total: candidates.length,
          message: `${lang.toUpperCase()} の翻訳を進めています...`,
          partial: addedMap,
          lang,
        });
      }
    } catch (parseErr) {
      // JSONパース失敗・空応答時はチャンクを半分に割って自動復旧を試みる
      if (chunk.length > 1 && !taskState.cancelled) {
        const mid = Math.ceil(chunk.length / 2);
        await translateLlmChunkWithSplit(chunk.slice(0, mid), lang, progressCurrent, notifyRetry);
        if (!taskState.cancelled) {
          await translateLlmChunkWithSplit(chunk.slice(mid), lang, progressCurrent, notifyRetry);
        }
        return;
      }
      throw parseErr;
    }
  };

  const total = candidates.length;
  for (let i = 0; i < total; i += CHUNK_SIZE) {
    if (taskState.cancelled) return { translations, cancelled: true };

    const chunk = candidates.slice(i, i + CHUNK_SIZE).map((item) => item.line);

    for (const lang of targetLangs) {
      if (taskState.cancelled) return { translations, cancelled: true };

      const chunkForLang = chunk.filter((line) =>
        lineNeedsTranslation(line, lang, onlyMissing),
      );
      if (chunkForLang.length === 0) continue;

      onProgress({
        task: 'translate',
        current: i,
        total,
        message: `${i + 1}〜${Math.min(i + CHUNK_SIZE, total)} / ${total} 行目を翻訳しています... (${lang.toUpperCase()})`,
        lang,
      });

      const notifyRetry: RetryOptions['onRetry'] = (attempt, max, delayMs, reason) => {
        onProgress({
          task: 'translate',
          current: i,
          total,
          message: `${reason}のため ${Math.round(delayMs / 1000)}秒後に再試行します (${attempt}/${max})...`,
          lang,
        });
      };

      try {
        if (isDeepL) {
          if (!secrets.deeplApiKey) {
            throw new Error(
              'DeepL APIキーが設定されていません。「AI・配役」タブで登録してください。',
            );
          }
          const out = await translateBatchWithDeepL(
            secrets.deeplApiKey,
            chunkForLang.map((l) => l.displayText),
            lang,
            sourceLang,
            notifyRetry,
            taskState,
          );
          // DeepL が送った分より少ない訳文を返した場合、位置対応が信用できない。
          // 黙って欠けたまま成功扱いにせず、エラーとして部分保存・再開に倒す
          if (out.length !== chunkForLang.length) {
            throw new Error(
              `DeepL の応答件数が一致しませんでした（${out.length}/${chunkForLang.length}件）。`,
            );
          }
          const addedMap: Record<number, string> = {};
          chunkForLang.forEach((line, idx) => {
            if (out[idx]) {
              translations[lang][line.index] = out[idx];
              addedMap[line.index] = out[idx];
            }
          });
          if (Object.keys(addedMap).length > 0) {
            onProgress({
              task: 'translate',
              current: i,
              total,
              message: `${lang.toUpperCase()} の翻訳を進めています...`,
              partial: addedMap,
              lang,
            });
          }
        } else {
          await translateLlmChunkWithSplit(chunkForLang, lang, i, notifyRetry);
        }
      } catch (err) {
        if (taskState.cancelled) return { translations, cancelled: true };
        const errMsg = err instanceof Error ? err.message : String(err);
        if (totalDone() > 0) {
          // 途中まで翻訳できた分は失わずに返し、次回「未翻訳を翻訳」で続きから再開できるようにする
          return { translations, partialError: errMsg };
        }
        throw err;
      }
    }

    // 次のチャンクへ進む前に軽いクールダウンを挟み、レート制限・混雑エラーを予防
    if (i + CHUNK_SIZE < total && !taskState.cancelled) {
      await sleepCancelable(CHUNK_COOLDOWN_MS, taskState);
    }
  }

  onProgress({
    task: 'translate',
    current: total,
    total,
    message: `翻訳が完了しました（${totalDone()} 行）`,
  });

  return { translations };
}

export async function runTranslateDocument(
  req: TranslateDocumentRequest,
  secrets: ResolvedAiSecrets,
  onProgress: (ev: AiTaskProgressEvent) => void,
  userDataDir?: string,
): Promise<TranslateDocumentResult> {
  const taskState = beginAiTask();
  const { document: doc, targetLang, onlyMissing = true, startIndex } = req;
  const outcome = await runTranslateDocumentLangs(
    doc,
    [targetLang],
    onlyMissing,
    startIndex,
    secrets,
    taskState,
    onProgress,
    userDataDir,
  );
  const translations = outcome.translations[targetLang] ?? {};
  return {
    translations,
    targetLang,
    translatedCount: Object.keys(translations).length,
    ...(outcome.cancelled ? { cancelled: true } : {}),
    ...(outcome.partialError ? { partialError: outcome.partialError } : {}),
  };
}

export async function runTranslateDocumentMulti(
  req: TranslateDocumentMultiRequest,
  secrets: ResolvedAiSecrets,
  onProgress: (ev: AiTaskProgressEvent) => void,
  userDataDir?: string,
): Promise<TranslateDocumentMultiResult> {
  const taskState = beginAiTask();
  const { document: doc, targetLangs: rawTargetLangs, onlyMissing = true, startIndex } = req;
  const targetLangs = Array.from(new Set(rawTargetLangs.filter((lang) => Boolean(lang))));
  const outcome = await runTranslateDocumentLangs(
    doc,
    targetLangs,
    onlyMissing,
    startIndex,
    secrets,
    taskState,
    onProgress,
    userDataDir,
  );
  const translatedCounts: Record<string, number> = {};
  let translatedCount = 0;
  for (const lang of targetLangs) {
    const count = Object.keys(outcome.translations[lang] ?? {}).length;
    translatedCounts[lang] = count;
    translatedCount += count;
  }
  return {
    translations: outcome.translations,
    targetLangs,
    translatedCounts,
    translatedCount,
    ...(outcome.cancelled ? { cancelled: true } : {}),
    ...(outcome.partialError ? { partialError: outcome.partialError } : {}),
  };
}

// ============================================================
// Phase 5: AI難読語・固有名詞の読みチェック＆辞書候補提案
// ============================================================

interface SuggestReadingsChunkResponse {
  entries?: Array<{
    surface?: string;
    reading?: string;
    romaji?: string;
    reason?: string;
  }>;
}

export async function runSuggestReadings(
  doc: AozoraDocument,
  secrets: ResolvedAiSecrets,
  onProgressRaw: (ev: AiTaskProgressEvent) => void,
): Promise<SuggestReadingsResult> {
  const onProgress = (ev: AiTaskProgressEvent) => onProgressRaw({ ...ev, bookId: doc.id });
  const taskState = beginAiTask();

  const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ〇]/;
  const candidateLines = doc.lines.filter((l) => KANJI_RE.test(l.displayText));
  if (candidateLines.length === 0) {
    return { entries: [] };
  }

  // すでに原文ルビ（rubyHints）がある語は除外対象として把握
  const existingHintSurfaces = new Set<string>();
  for (const l of doc.lines) {
    for (const h of l.rubyHints ?? []) {
      existingHintSurfaces.add(h.surface);
    }
  }

  const CHUNK_SIZE = secrets.llmProvider === 'local' ? 25 : 70;
  const MAX_LINES = secrets.llmProvider === 'local' ? 250 : 700;
  const targetLines = candidateLines.slice(0, MAX_LINES);
  const foundMap = new Map<string, SuggestedReadingEntry>();

  const systemPrompt = [
    'あなたは日本語文学・青空文庫の校正者兼朗読ディレクターです。',
    '与えられた小説本文を読み、形態素解析器（Sudachi/kuromoji等）が読み間違えやすい「難読漢字・古語・人名・地名・当て字・文脈依存の読み（例: 御二人→おふたり、大人→うし/おとな、一時→いっとき、何卒→なにとぞ）」だけを厳選して抽出してください。',
    '必ず以下のJSON形式のみで返答してください:',
    '{"entries":[{"surface":"御二人","reading":"おふたり","romaji":"ofutari","reason":"敬語の特殊読み"}]}',
    'ルール:',
    '- 一般的な簡単な単語（私、今日、学校、歩く等）は絶対に返さないこと',
    '- reading は必ずひらがなのみにすること',
    '- romaji はヘボン式（固有名詞は先頭大文字可）にすること',
    '- 該当語がなければ {"entries":[]} を返すこと',
    '- 1チャンクあたり最大12語まで重要度が高い順に厳選すること',
  ].join('\n');

  for (let start = 0; start < targetLines.length; start += CHUNK_SIZE) {
    if (taskState.cancelled) {
      return { entries: Array.from(foundMap.values()), cancelled: true };
    }

    const end = Math.min(start + CHUNK_SIZE, targetLines.length);
    const chunk = targetLines.slice(start, end);

    onProgress({
      task: 'readings',
      current: start,
      total: targetLines.length,
      message: `${start + 1}〜${end} 行目の難読語・固有名詞をチェックしています...`,
    });

    const userPrompt = JSON.stringify(
      {
        title: doc.title,
        author: doc.author,
        alreadyFound: Array.from(foundMap.keys()).slice(0, 60),
        lines: chunk.map((l) => l.displayText),
      },
      null,
      2,
    );

    const raw = await callLlmJson(secrets, systemPrompt, userPrompt, (attempt, max, delayMs, reason) => {
      onProgress({
        task: 'readings',
        current: start,
        total: targetLines.length,
        message: `${reason}のため ${Math.round(delayMs / 1000)}秒後に再試行します (${attempt}/${max})...`,
      });
    }, taskState);

    const parsed = extractJsonFromText<SuggestReadingsChunkResponse>(raw);
    for (const item of parsed.entries ?? []) {
      const surface = item.surface?.trim() ?? '';
      const reading = item.reading?.trim() ?? '';
      const romaji = item.romaji?.trim() ?? '';
      const reason = item.reason?.trim() ?? '';
      if (!surface || !reading || surface === reading) continue;
      if (existingHintSurfaces.has(surface) || foundMap.has(surface)) continue;
      foundMap.set(surface, {
        surface,
        reading,
        ...(romaji ? { romaji } : {}),
        ...(reason ? { reason } : {}),
      });
    }
  }

  const entries = Array.from(foundMap.values());
  onProgress({
    task: 'readings',
    current: targetLines.length,
    total: targetLines.length,
    message: `難読語チェック完了（${entries.length}語の候補を検出）`,
  });

  return { entries };
}

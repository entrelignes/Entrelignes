import crypto from 'node:crypto';
import type {
  AiKeyTestResult,
  AiModelListResult,
  AiProviderId,
} from '../../src/shared/types';
import { paidHttpStatusMessage, providerDisplayName } from '../../src/shared/aiProviders';

export const OLLAMA_CLOUD_DEFAULT_MODEL = 'deepseek-v4.1-flash:1214';
export const OLLAMA_CLOUD_FALLBACK_MODEL = 'deepseek-v4.1-flash';
export const OPENROUTER_DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com';
const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
const OLLAMA_CLOUD_BASE = 'https://ollama.com';
const ANTHROPIC_BASE = 'https://api.anthropic.com';
const OPENAI_BASE = 'https://api.openai.com/v1';
const KEY_AND_MODEL_TIMEOUT_MS = 15_000;

const modelCache = new Map<string, string[]>();

function cacheKey(provider: AiProviderId, apiKey: string): string {
  const hash = crypto.createHash('sha256').update(apiKey).digest('hex');
  return `${provider}:${hash}`;
}

export function clearAiModelCache(provider?: AiProviderId): void {
  if (!provider) {
    modelCache.clear();
    return;
  }
  for (const key of Array.from(modelCache.keys())) {
    if (key.startsWith(`${provider}:`)) modelCache.delete(key);
  }
}

function failureReason(
  provider: AiProviderId,
  status: number,
  fallback: string,
): string {
  return paidHttpStatusMessage(provider, status) ?? `${providerDisplayName(provider)}: ${fallback}`;
}

async function readJsonSafe(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function extractModelNames(provider: AiProviderId, data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const record = data as Record<string, unknown>;
  if (provider === 'gemini') {
    const models = Array.isArray(record.models) ? record.models : [];
    return models
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const name = String((item as Record<string, unknown>).name ?? '');
        return name.replace(/^models\//, '').trim();
      })
      .filter(Boolean);
  }
  if (provider === 'ollama-cloud') {
    const models = Array.isArray(record.models) ? record.models : [];
    return models
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const obj = item as Record<string, unknown>;
        return String(obj.name ?? obj.model ?? '').trim();
      })
      .filter(Boolean);
  }
  const list = Array.isArray(record.data) ? record.data : [];
  return list
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      return String((item as Record<string, unknown>).id ?? '').trim();
    })
    .filter(Boolean);
}

export async function listAiModels(
  provider: AiProviderId,
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<AiModelListResult> {
  if (!apiKey?.trim()) {
    return { ok: false, models: [], reason: 'No key was provided.' };
  }
  const key = apiKey.trim();
  const cached = modelCache.get(cacheKey(provider, key));
  if (cached) return { ok: true, models: [...cached] };

  let url: string;
  let headers: Record<string, string> = {};
  switch (provider) {
    case 'gemini':
      url = `${GEMINI_BASE}/v1beta/models?pageSize=1000`;
      headers = { 'x-goog-api-key': key };
      break;
    case 'openrouter':
      url = `${OPENROUTER_BASE}/models`;
      headers = { Authorization: `Bearer ${key}` };
      break;
    case 'anthropic':
      url = `${ANTHROPIC_BASE}/v1/models`;
      headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
      break;
    case 'openai':
      url = `${OPENAI_BASE}/models`;
      headers = { Authorization: `Bearer ${key}` };
      break;
    case 'ollama-cloud':
      url = `${OLLAMA_CLOUD_BASE}/api/tags`;
      headers = { Authorization: `Bearer ${key}` };
      break;
    default:
      return { ok: false, models: [], reason: 'This service has no model list.' };
  }

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(KEY_AND_MODEL_TIMEOUT_MS),
    });
    if (!res.ok) {
      return {
        ok: false,
        models: [],
        reason: failureReason(
          provider,
          res.status,
          `could not list models (HTTP ${res.status})`,
        ),
      };
    }
    const data = await readJsonSafe(res);
    const models = Array.from(new Set(extractModelNames(provider, data)));
    if (models.length === 0) {
      return { ok: false, models: [], reason: 'No models were returned.' };
    }
    modelCache.set(cacheKey(provider, key), models);
    return { ok: true, models };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      models: [],
      reason: `${providerDisplayName(provider)}: ${msg}`,
    };
  }
}

export async function resolveModelForProvider(
  provider: AiProviderId,
  configuredModel: string,
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const trimmed = configuredModel.trim();
  if (provider === 'ollama-cloud') {
    return trimmed || OLLAMA_CLOUD_DEFAULT_MODEL;
  }
  if (trimmed) return trimmed;
  if (provider === 'openrouter') {
    const listed = await listAiModels('openrouter', apiKey, fetchImpl);
    if (listed.ok && listed.models.includes(OPENROUTER_DEFAULT_MODEL)) {
      return OPENROUTER_DEFAULT_MODEL;
    }
    throw new Error('Choose an OpenRouter model in Settings.');
  }
  if (provider === 'anthropic') {
    const listed = await listAiModels('anthropic', apiKey, fetchImpl);
    if (listed.ok && listed.models.length > 0) {
      const haiku = listed.models.find((id) => id.toLowerCase().includes('haiku'));
      return haiku ?? listed.models[0];
    }
    throw new Error('No Claude model could be listed for this key.');
  }
  return trimmed;
}

async function testOllamaCloudChat(
  apiKey: string,
  model: string,
  fetchImpl: typeof fetch,
): Promise<Response> {
  return fetchImpl(`${OLLAMA_CLOUD_BASE}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(KEY_AND_MODEL_TIMEOUT_MS),
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      messages: [{ role: 'user', content: 'Hi' }],
      options: { num_predict: 1 },
    }),
  });
}

export async function testAiKey(
  provider: AiProviderId,
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<AiKeyTestResult> {
  if (!apiKey?.trim()) {
    return { ok: false, reason: 'No key was provided.' };
  }
  const key = apiKey.trim();

  try {
    let res: Response;
    switch (provider) {
      case 'gemini':
        res = await fetchImpl(`${GEMINI_BASE}/v1beta/models`, {
          method: 'GET',
          headers: { 'x-goog-api-key': key },
          signal: AbortSignal.timeout(KEY_AND_MODEL_TIMEOUT_MS),
        });
        break;
      case 'openrouter':
        res = await fetchImpl(`${OPENROUTER_BASE}/key`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(KEY_AND_MODEL_TIMEOUT_MS),
        });
        break;
      case 'anthropic':
        res = await fetchImpl(`${ANTHROPIC_BASE}/v1/models`, {
          method: 'GET',
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(KEY_AND_MODEL_TIMEOUT_MS),
        });
        break;
      case 'openai':
        res = await fetchImpl(`${OPENAI_BASE}/models`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(KEY_AND_MODEL_TIMEOUT_MS),
        });
        break;
      case 'ollama-cloud': {
        res = await testOllamaCloudChat(key, OLLAMA_CLOUD_DEFAULT_MODEL, fetchImpl);
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const missingModel =
            res.status === 404 ||
            /model/i.test(text) && /not found|not exist|does not exist|unknown|pull/i.test(text);
          if (missingModel) {
            res = await testOllamaCloudChat(key, OLLAMA_CLOUD_FALLBACK_MODEL, fetchImpl);
          }
        }
        break;
      }
      default:
        return { ok: false, reason: 'This service does not use a key test.' };
    }

    if (res.ok) return { ok: true };
    return {
      ok: false,
      reason: failureReason(
        provider,
        // Gemini answers 400, not 401, to a key that does not exist.
        provider === 'gemini' && res.status === 400 ? 401 : res.status,
        `the key test failed (HTTP ${res.status})`,
      ),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `${providerDisplayName(provider)}: ${msg}` };
  }
}

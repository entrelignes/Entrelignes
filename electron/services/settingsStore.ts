import fs from 'node:fs/promises';
import path from 'node:path';
import { safeStorage } from 'electron';
import type {
  AiProviderId,
  AiSettingsPublic,
  LlmProviderId,
  SaveAiSettingsRequest,
} from '../../src/shared/types';

interface StoredSettingsFile {
  llmProvider: LlmProviderId;
  translationProvider: AiProviderId;
  geminiModel: string;
  openaiModel: string;
  openrouterModel: string;
  ollamaCloudModel: string;
  anthropicModel: string;
  localBaseUrl: string;
  localModel: string;
  plamoBaseUrl: string;
  plamoModel: string;
  encryptedKeys: {
    gemini?: string;
    openai?: string;
    openrouter?: string;
    ollamaCloud?: string;
    anthropic?: string;
    deepl?: string;
    local?: string;
  };
  /** safeStorage が利用不可な環境向けフォールバック */
  plainKeys?: {
    gemini?: string;
    openai?: string;
    openrouter?: string;
    ollamaCloud?: string;
    anthropic?: string;
    deepl?: string;
    local?: string;
  };
}

export interface ResolvedAiSecrets {
  llmProvider: LlmProviderId;
  translationProvider: AiProviderId;
  geminiModel: string;
  openaiModel: string;
  openrouterModel: string;
  ollamaCloudModel: string;
  anthropicModel: string;
  localBaseUrl: string;
  localModel: string;
  plamoBaseUrl: string;
  plamoModel: string;
  geminiApiKey?: string;
  openaiApiKey?: string;
  openrouterApiKey?: string;
  ollamaCloudApiKey?: string;
  anthropicApiKey?: string;
  deeplApiKey?: string;
  localApiKey?: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const DEFAULT_LOCAL_BASE_URL = 'http://127.0.0.1:11434/v1';
const DEFAULT_PLAMO_BASE_URL = 'http://127.0.0.1:11434';

const DEPRECATED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
]);

const DEFAULT_STORED: StoredSettingsFile = {
  llmProvider: 'gemini',
  translationProvider: 'gemini',
  geminiModel: DEFAULT_GEMINI_MODEL,
  openaiModel: 'gpt-4o-mini',
  openrouterModel: '',
  ollamaCloudModel: 'deepseek-v4.1-flash:1214',
  anthropicModel: '',
  localBaseUrl: DEFAULT_LOCAL_BASE_URL,
  localModel: '',
  plamoBaseUrl: DEFAULT_PLAMO_BASE_URL,
  plamoModel: '',
  encryptedKeys: {},
};

export const KEYCHAIN_UNAVAILABLE_CODE = 'KEYCHAIN_UNAVAILABLE';

function encryptSecret(value: string): { encrypted: string } {
  if (safeStorage.isEncryptionAvailable()) {
    return { encrypted: safeStorage.encryptString(value).toString('base64') };
  }
  throw new Error(
    `${KEYCHAIN_UNAVAILABLE_CODE}: OS secure storage is unavailable; refusing to store API keys in plaintext.`,
  );
}

function decryptSecret(encrypted?: string, plain?: string): string | undefined {
  if (encrypted) {
    if (safeStorage.isEncryptionAvailable()) {
      try {
        return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
      } catch {
        // キーリング側の変更などで復号できない。黙って「未設定」に見せると
        // 原因が追えないため、ログに残す
        console.warn('保存済みのAPIキーを復号できませんでした（キーリングの状態が変わった可能性があります）。');
        return undefined;
      }
    }
    // 暗号化済みのキーがあるのにこの環境では復号できない（ファイル上の
    // 暗号文は残っているので、復号できる環境に戻ればまた使える）
    console.warn('保存済みのAPIキーがありますが、この環境では復号できません（OSのキーリングが利用できません）。');
  }
  return plain;
}

class CorruptSettingsError extends Error {}

async function readStore(filePath: string): Promise<StoredSettingsFile> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch {
    // ファイルがまだ無い（初回起動など）
    return { ...DEFAULT_STORED, encryptedKeys: {}, plainKeys: {} };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredSettingsFile>;
    const rawGeminiModel = parsed.geminiModel?.trim();
    const geminiModel =
      !rawGeminiModel || DEPRECATED_GEMINI_MODELS.has(rawGeminiModel)
        ? DEFAULT_GEMINI_MODEL
        : rawGeminiModel;
    return {
      ...DEFAULT_STORED,
      ...parsed,
      geminiModel,
      openrouterModel: parsed.openrouterModel?.trim() ?? '',
      ollamaCloudModel:
        parsed.ollamaCloudModel?.trim() || DEFAULT_STORED.ollamaCloudModel,
      anthropicModel: parsed.anthropicModel?.trim() ?? '',
      localBaseUrl: parsed.localBaseUrl?.trim() || DEFAULT_LOCAL_BASE_URL,
      localModel: parsed.localModel?.trim() ?? '',
      plamoBaseUrl: parsed.plamoBaseUrl?.trim() || DEFAULT_PLAMO_BASE_URL,
      plamoModel: parsed.plamoModel?.trim() ?? '',
      encryptedKeys: { ...(parsed.encryptedKeys ?? {}) },
      plainKeys: { ...(parsed.plainKeys ?? {}) },
    };
  } catch {
    throw new CorruptSettingsError('AI 設定ファイルが壊れています。');
  }
}

/** 表示用の読み込み：壊れていれば初期設定として扱う（ファイル自体には触らない） */
async function readStoreForDisplay(filePath: string): Promise<StoredSettingsFile> {
  try {
    return await readStore(filePath);
  } catch (err) {
    if (!(err instanceof CorruptSettingsError)) throw err;
    return { ...DEFAULT_STORED, encryptedKeys: {}, plainKeys: {} };
  }
}

/** 書き込み途中で止まってもファイルが壊れないよう、一時ファイルに書いてから入れ替える */
async function writeStoreAtomic(filePath: string, stored: StoredSettingsFile): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tmpPath, JSON.stringify(stored, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    await fs.chmod(tmpPath, 0o600).catch(() => {});
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function getResolvedAiSecrets(userDataDir: string): Promise<ResolvedAiSecrets> {
  const filePath = path.join(userDataDir, 'ai-settings.json');
  const stored = await readStoreForDisplay(filePath);
  return {
    llmProvider: stored.llmProvider,
    translationProvider: stored.translationProvider,
    geminiModel: stored.geminiModel,
    openaiModel: stored.openaiModel,
    openrouterModel: stored.openrouterModel,
    ollamaCloudModel: stored.ollamaCloudModel,
    anthropicModel: stored.anthropicModel,
    localBaseUrl: stored.localBaseUrl,
    localModel: stored.localModel,
    plamoBaseUrl: stored.plamoBaseUrl,
    plamoModel: stored.plamoModel,
    geminiApiKey: decryptSecret(stored.encryptedKeys.gemini, stored.plainKeys?.gemini),
    openaiApiKey: decryptSecret(stored.encryptedKeys.openai, stored.plainKeys?.openai),
    openrouterApiKey: decryptSecret(
      stored.encryptedKeys.openrouter,
      stored.plainKeys?.openrouter,
    ),
    ollamaCloudApiKey: decryptSecret(
      stored.encryptedKeys.ollamaCloud,
      stored.plainKeys?.ollamaCloud,
    ),
    anthropicApiKey: decryptSecret(stored.encryptedKeys.anthropic, stored.plainKeys?.anthropic),
    deeplApiKey: decryptSecret(stored.encryptedKeys.deepl, stored.plainKeys?.deepl),
    localApiKey: decryptSecret(stored.encryptedKeys.local, stored.plainKeys?.local),
  };
}

export async function getPublicAiSettings(userDataDir: string): Promise<AiSettingsPublic> {
  const resolved = await getResolvedAiSecrets(userDataDir);
  return {
    llmProvider: resolved.llmProvider,
    translationProvider: resolved.translationProvider,
    geminiModel: resolved.geminiModel,
    openaiModel: resolved.openaiModel,
    openrouterModel: resolved.openrouterModel,
    ollamaCloudModel: resolved.ollamaCloudModel,
    anthropicModel: resolved.anthropicModel,
    localBaseUrl: resolved.localBaseUrl,
    localModel: resolved.localModel,
    plamoBaseUrl: resolved.plamoBaseUrl,
    plamoModel: resolved.plamoModel,
    hasGeminiKey: Boolean(resolved.geminiApiKey),
    hasOpenAiKey: Boolean(resolved.openaiApiKey),
    hasOpenRouterKey: Boolean(resolved.openrouterApiKey),
    hasOllamaCloudKey: Boolean(resolved.ollamaCloudApiKey),
    hasAnthropicKey: Boolean(resolved.anthropicApiKey),
    hasDeepLKey: Boolean(resolved.deeplApiKey),
    hasLocalApiKey: Boolean(resolved.localApiKey),
  };
}

// 保存を直列化する: 読み取り→変更→書き込みが2つ同時に走ると、tmp 名が
// 一意でも「後勝ち」で先の変更（キー更新など）が消えてしまうため
const saveQueues = new Map<string, Promise<unknown>>();

function serializeSave<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = saveQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  saveQueues.set(key, next);
  return next;
}

export function saveAiSettings(
  userDataDir: string,
  req: SaveAiSettingsRequest,
): Promise<AiSettingsPublic> {
  const filePath = path.join(userDataDir, 'ai-settings.json');
  return serializeSave(filePath, () => doSaveAiSettings(userDataDir, req));
}

async function doSaveAiSettings(
  userDataDir: string,
  req: SaveAiSettingsRequest,
): Promise<AiSettingsPublic> {
  const filePath = path.join(userDataDir, 'ai-settings.json');
  let stored: StoredSettingsFile;
  try {
    stored = await readStore(filePath);
  } catch (err) {
    if (!(err instanceof CorruptSettingsError)) throw err;
    // 壊れたファイルは上書きで失わないよう、別名で残してから新しく作り直す
    await fs.copyFile(filePath, `${filePath}.broken-${Date.now()}`).catch(() => {});
    stored = { ...DEFAULT_STORED, encryptedKeys: {}, plainKeys: {} };
  }

  if (req.llmProvider) stored.llmProvider = req.llmProvider;
  if (req.translationProvider) stored.translationProvider = req.translationProvider;
  if (req.geminiModel?.trim()) stored.geminiModel = req.geminiModel.trim();
  if (req.openaiModel?.trim()) stored.openaiModel = req.openaiModel.trim();
  if (req.openrouterModel !== undefined) stored.openrouterModel = req.openrouterModel.trim();
  if (req.ollamaCloudModel !== undefined) {
    stored.ollamaCloudModel =
      req.ollamaCloudModel.trim() || DEFAULT_STORED.ollamaCloudModel;
  }
  if (req.anthropicModel !== undefined) stored.anthropicModel = req.anthropicModel.trim();
  if (req.localBaseUrl !== undefined) {
    stored.localBaseUrl = req.localBaseUrl.trim() || DEFAULT_LOCAL_BASE_URL;
  }
  if (req.localModel !== undefined) {
    stored.localModel = req.localModel.trim();
  }
  if (req.plamoBaseUrl !== undefined) {
    stored.plamoBaseUrl = req.plamoBaseUrl.trim() || DEFAULT_PLAMO_BASE_URL;
  }
  if (req.plamoModel !== undefined) {
    stored.plamoModel = req.plamoModel.trim();
  }

  const updateKey = (
    slot:
      | 'gemini'
      | 'openai'
      | 'openrouter'
      | 'ollamaCloud'
      | 'anthropic'
      | 'deepl'
      | 'local',
    incoming: string | undefined,
  ) => {
    if (incoming === undefined) return;
    const trimmed = incoming.trim();
    if (!trimmed) {
      // 復号できない環境では、保存済みの暗号化キーが「未設定」に見えている
      // だけのことがある。その状態で空が送られてきてもキーを消さない
      // （復号できる環境に戻ればまた使える。新しいキーでの上書きは可能）
      if (stored.encryptedKeys[slot] && !safeStorage.isEncryptionAvailable()) {
        return;
      }
      delete stored.encryptedKeys[slot];
      if (stored.plainKeys) delete stored.plainKeys[slot];
      return;
    }
    const enc = encryptSecret(trimmed);
    stored.encryptedKeys[slot] = enc.encrypted;
    if (stored.plainKeys) delete stored.plainKeys[slot];
  };

  updateKey('gemini', req.geminiApiKey);
  updateKey('openai', req.openaiApiKey);
  updateKey('openrouter', req.openrouterApiKey);
  updateKey('ollamaCloud', req.ollamaCloudApiKey);
  updateKey('anthropic', req.anthropicApiKey);
  updateKey('deepl', req.deeplApiKey);
  updateKey('local', req.localApiKey);

  await fs.mkdir(userDataDir, { recursive: true });
  await writeStoreAtomic(filePath, stored);

  return getPublicAiSettings(userDataDir);
}

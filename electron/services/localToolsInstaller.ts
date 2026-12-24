import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_ENGINE_URLS } from '../../src/shared/ttsEngines';
import { QWEN_MODEL_SMALL, QWEN_MODELS, resolveQwenModel } from '../../src/shared/qwenModels';
import type {
  LocalToolInstallResult,
  LocalToolProgressEvent,
  LocalToolsStatus,
  PlamoSize,
  QwenModelId,
} from '../../src/shared/types';
import { ensureQwenServer, synthesizeQwenLocal } from './qwenLocalService';

export const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
export const OLLAMA_DOWNLOAD_URL = 'https://ollama.com/download';
export const OLLAMA_NOT_RUNNING_ERROR =
  'Ollama is not running. Open the Ollama app and try again.';

const PLAMO_MODEL_MARKER = 'plamo-3-translate';

export function plamoModelName(size: PlamoSize): string {
  return `hf.co/pfnet/plamo-3-translate-${size}-GGUF:Q4_K_M`;
}

export interface PullProgressMessage {
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
  percent?: number;
  error?: string;
}

export function parsePullProgressLine(line: string): PullProgressMessage | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const status = typeof obj.status === 'string' ? obj.status : undefined;
  const digest = typeof obj.digest === 'string' ? obj.digest : undefined;
  const total = typeof obj.total === 'number' && Number.isFinite(obj.total) ? obj.total : undefined;
  const completed =
    typeof obj.completed === 'number' && Number.isFinite(obj.completed) ? obj.completed : undefined;
  const error = typeof obj.error === 'string' ? obj.error : undefined;
  let percent: number | undefined;
  if (total !== undefined && total > 0 && completed !== undefined) {
    percent = Math.max(0, Math.min(100, Math.floor((completed / total) * 100)));
  }
  return { status, digest, total, completed, percent, error };
}

export interface NdjsonParser {
  push(chunk: string): void;
  flush(): void;
}

export function createNdjsonParser(
  onMessage: (message: PullProgressMessage) => void,
): NdjsonParser {
  let buffer = '';
  const emitLine = (line: string) => {
    const msg = parsePullProgressLine(line);
    if (msg) onMessage(msg);
  };
  return {
    push(chunk: string) {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        emitLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    },
    flush() {
      if (buffer.trim()) emitLine(buffer);
      buffer = '';
    },
  };
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fsp.access(target);
    return true;
  } catch {
    return false;
  }
}

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface LocalToolsStatusOptions {
  homeDir?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function getLocalToolsStatus(
  options: LocalToolsStatusOptions = {},
): Promise<LocalToolsStatus> {
  const home = options.homeDir ?? os.homedir();
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2500;

  const uv = await pathExists(path.join(home, '.local/bin/uv'));
  const mlxAudio = await pathExists(path.join(home, '.local/bin/mlx_audio.server'));

  const versionData = await fetchJson(`${OLLAMA_BASE_URL}/api/version`, fetchImpl, timeoutMs);
  const version =
    versionData && typeof versionData === 'object' && typeof (versionData as { version?: unknown }).version === 'string'
      ? (versionData as { version: string }).version
      : undefined;
  const running = versionData !== null;

  const appInSystem = await pathExists('/Applications/Ollama.app');
  const appInHome = await pathExists(path.join(home, 'Applications/Ollama.app'));
  const installed = appInSystem || appInHome || running;

  let plamoModels: string[] = [];
  if (running) {
    const tags = await fetchJson(`${OLLAMA_BASE_URL}/api/tags`, fetchImpl, timeoutMs);
    if (tags && typeof tags === 'object') {
      const models = (tags as { models?: unknown }).models;
      if (Array.isArray(models)) {
        plamoModels = Array.from(
          new Set(
            models
              .map((m) =>
                m && typeof m === 'object' && typeof (m as { name?: unknown }).name === 'string'
                  ? (m as { name: string }).name.trim()
                  : '',
              )
              .filter((name) => name.toLowerCase().includes(PLAMO_MODEL_MARKER)),
          ),
        );
      }
    }
  }

  let qwenModelsCached: QwenModelId[] = [];
  try {
    const entries = await fsp.readdir(path.join(home, '.cache/huggingface/hub'));
    qwenModelsCached = QWEN_MODELS.filter((model) =>
      entries.includes(`models--${model.replace('/', '--')}`),
    );
  } catch {
    qwenModelsCached = [];
  }
  const qwenModelCached = qwenModelsCached.length > 0 || false;

  return {
    ollama: { installed, running, ...(version ? { version } : {}) },
    plamoModels,
    uv,
    mlxAudio,
    qwenModelCached,
    qwenModelsCached,
  };
}

const activeControllers = new Set<AbortController>();
const activeChildren = new Set<ChildProcess>();

function registerController(controller: AbortController): () => void {
  activeControllers.add(controller);
  return () => activeControllers.delete(controller);
}

function registerChild(child: ChildProcess): () => void {
  activeChildren.add(child);
  return () => activeChildren.delete(child);
}

function terminateChildTree(child: ChildProcess): void {
  if (process.platform !== 'win32' && typeof child.pid === 'number' && child.pid > 0) {
    const pgid = -child.pid;
    try {
      process.kill(pgid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        // already exited
      }
    }
    const escalation = setTimeout(() => {
      try {
        process.kill(pgid, 'SIGKILL');
      } catch {
        // already exited
      }
    }, 1500);
    escalation.unref?.();
    return;
  }
  try {
    child.kill();
  } catch {
    // ignore
  }
}

export function cancelLocalToolInstall(): void {
  for (const controller of activeControllers) {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }
  activeControllers.clear();
  for (const child of activeChildren) {
    terminateChildTree(child);
  }
  activeChildren.clear();
}

function dateStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

interface LogFile {
  logPath: string;
  append(line: string): void;
  close(): void;
}

async function createLogFile(logDir: string | undefined, tool: string): Promise<LogFile> {
  if (!logDir) {
    return { logPath: '', append: () => {}, close: () => {} };
  }
  await fsp.mkdir(logDir, { recursive: true });
  const logPath = path.join(logDir, `${tool}-${dateStamp()}.log`);
  const stream = fs.createWriteStream(logPath, { flags: 'a' });
  const append = (line: string) => {
    try {
      stream.write(`${line}\n`);
    } catch {
      // ignore logging failures
    }
  };
  append(`[${new Date().toISOString()}] ${tool} install started`);
  return {
    logPath,
    append,
    close: () => {
      try {
        stream.end();
      } catch {
        // ignore
      }
    },
  };
}

function streamChildOutput(
  child: ChildProcess,
  log: LogFile,
  onLine?: (line: string) => void,
): void {
  const handle = (chunk: Buffer | string) => {
    const text = chunk.toString();
    log.append(text.replace(/\s+$/, ''));
    if (onLine) {
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) onLine(line.trim());
      }
    }
  };
  child.stdout?.on('data', handle);
  child.stderr?.on('data', handle);
}

export function runLoggedCommand(
  command: string,
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    log: LogFile;
    onLine?: (line: string) => void;
  },
): Promise<number> {
  return new Promise((resolve, reject) => {
    options.log.append(`$ ${command} ${args.join(' ')}`);
    let child: ChildProcess;
    try {
      child = spawn(command, args, {
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        ...(process.platform !== 'win32' ? { detached: true } : {}),
      });
    } catch (err) {
      reject(err);
      return;
    }
    const unregister = registerChild(child);
    streamChildOutput(child, options.log, options.onLine);
    child.on('error', (err) => {
      unregister();
      reject(err);
    });
    child.on('close', (code) => {
      unregister();
      options.log.append(`exit code: ${code ?? 'null'}`);
      resolve(code ?? 1);
    });
  });
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || /aborted|cancelled|canceled/i.test(err.message))
  );
}

export interface InstallOllamaOptions {
  openExternal: (url: string) => Promise<void>;
  onProgress?: (progress: LocalToolProgressEvent) => void;
}

export async function installOllama(
  options: InstallOllamaOptions,
): Promise<LocalToolInstallResult> {
  const emit = (progress: LocalToolProgressEvent) =>
    options.onProgress?.(progress);
  emit({
    step: 'ollama-open',
    message: 'Opening ollama.com/download in your browser…',
  });
  try {
    await options.openExternal(OLLAMA_DOWNLOAD_URL);
  } catch (err) {
    return {
      ok: false,
      error: `Could not open the browser: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  emit({
    step: 'ollama-waiting',
    message: 'Install Ollama, open it once, then click "I\'ve done it — check again".',
  });
  return { ok: true };
}

export interface InstallPlamoOptions {
  onProgress?: (progress: LocalToolProgressEvent) => void;
  logDir?: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export async function installPlamoModel(
  size: PlamoSize,
  options: InstallPlamoOptions = {},
): Promise<LocalToolInstallResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = (options.baseUrl ?? OLLAMA_BASE_URL).replace(/\/+$/, '');
  const emit = (progress: LocalToolProgressEvent) => options.onProgress?.(progress);
  const log = await createLogFile(options.logDir, 'plamo');
  const model = plamoModelName(size);
  log.append(`model: ${model}`);

  try {
    const version = await fetchJson(`${base}/api/version`, fetchImpl, 3000);
    if (version === null) {
      log.append(OLLAMA_NOT_RUNNING_ERROR);
      return { ok: false, error: OLLAMA_NOT_RUNNING_ERROR, ...(log.logPath ? { logPath: log.logPath } : {}) };
    }

    const controller = new AbortController();
    const unregister = registerController(controller);
    emit({
      step: 'plamo-download',
      percent: 0,
      message: `Downloading PLaMo ${size.toUpperCase()} (${model})…`,
      ...(log.logPath ? { logPath: log.logPath } : {}),
    });
    try {
      const res = await fetchImpl(`${base}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: true }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const message = `PLaMo download failed (HTTP ${res.status}): ${text.slice(0, 300)}`;
        log.append(message);
        return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
      }
      if (!res.body) {
        const message = 'PLaMo download failed: empty response from Ollama.';
        log.append(message);
        return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let lastPercent = -1;
      let streamError: string | null = null;
      const parser = createNdjsonParser((msg) => {
        if (msg.error) {
          streamError = msg.error;
          log.append(`ollama error: ${msg.error}`);
          return;
        }
        if (msg.percent !== undefined) {
          if (msg.percent !== lastPercent) {
            lastPercent = msg.percent;
            emit({
              step: 'plamo-download',
              percent: msg.percent,
              message: msg.status
                ? `PLaMo ${size.toUpperCase()}: ${msg.status}`
                : `Downloading PLaMo ${size.toUpperCase()}…`,
              ...(log.logPath ? { logPath: log.logPath } : {}),
            });
          }
        } else if (msg.status) {
          log.append(`status: ${msg.status}`);
        }
      });

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
      parser.push(decoder.decode());
      parser.flush();

      if (streamError) {
        return { ok: false, error: streamError, ...(log.logPath ? { logPath: log.logPath } : {}) };
      }
      emit({
        step: 'done',
        percent: 100,
        message: `PLaMo ${size.toUpperCase()} is ready.`,
        ...(log.logPath ? { logPath: log.logPath } : {}),
      });
      log.append('done');
      return { ok: true, ...(log.logPath ? { logPath: log.logPath } : {}) };
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        log.append('cancelled');
        return { ok: false, cancelled: true, error: 'Cancelled.' };
      }
      const message = err instanceof Error ? err.message : String(err);
      log.append(`error: ${message}`);
      return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
    } finally {
      unregister();
    }
  } finally {
    log.close();
  }
}

export interface InstallLocalVoiceOptions {
  onProgress?: (progress: LocalToolProgressEvent) => void;
  logDir?: string;
  homeDir?: string;
  baseUrl?: string;
  workDir?: string;
  qwenModel?: QwenModelId;
}

export async function installLocalVoice(
  options: InstallLocalVoiceOptions = {},
): Promise<LocalToolInstallResult> {
  const home = options.homeDir ?? os.homedir();
  const emit = (progress: LocalToolProgressEvent) => options.onProgress?.(progress);
  const baseUrl = options.baseUrl ?? DEFAULT_ENGINE_URLS['qwen-local'];
  const workDir = options.workDir ?? path.join(os.tmpdir(), 'mlx-audio-server');
  const qwenModel = resolveQwenModel(options.qwenModel);
  const modelSizeLabel = qwenModel === QWEN_MODEL_SMALL ? '1 GB' : '2.4 GB';
  const uvPath = path.join(home, '.local/bin/uv');
  const mlxServerPath = path.join(home, '.local/bin/mlx_audio.server');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    UV_NO_MODIFY_PATH: '1',
  };
  const controller = new AbortController();
  const unregister = registerController(controller);
  const cancelledResult = (logPath?: string): LocalToolInstallResult => ({
    ok: false,
    cancelled: true,
    error: 'Cancelled.',
    ...(logPath ? { logPath } : {}),
  });

  try {
    if (!(await pathExists(uvPath))) {
      const log = await createLogFile(options.logDir, 'uv');
      try {
        emit({
          step: 'uv-install',
          message: 'Installing uv (no admin password needed)…',
          ...(log.logPath ? { logPath: log.logPath } : {}),
        });
        const code = await runLoggedCommand(
          'sh',
          ['-c', 'curl -LsSf https://astral.sh/uv/install.sh | sh'],
          { env, log },
        );
        if (controller.signal.aborted) {
          log.append('cancelled');
          return cancelledResult(log.logPath || undefined);
        }
        if (code !== 0 || !(await pathExists(uvPath))) {
          const message = `uv installation failed (exit code ${code}).`;
          log.append(message);
          return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
        }
        log.append('uv installed');
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          log.append('cancelled');
          return cancelledResult(log.logPath || undefined);
        }
        const message = `uv installation failed: ${err instanceof Error ? err.message : String(err)}`;
        log.append(message);
        return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
      } finally {
        log.close();
      }
    }

    if (!(await pathExists(mlxServerPath))) {
      const log = await createLogFile(options.logDir, 'mlx-audio');
      try {
        emit({
          step: 'mlx-audio-install',
          message: 'Installing the local voice engine (mlx-audio)…',
          ...(log.logPath ? { logPath: log.logPath } : {}),
        });
        const code = await runLoggedCommand(
          uvPath,
          ['tool', 'install', 'mlx-audio[tts,server]'],
          { env, log },
        );
        if (controller.signal.aborted) {
          log.append('cancelled');
          return cancelledResult(log.logPath || undefined);
        }
        if (code !== 0 || !(await pathExists(mlxServerPath))) {
          const message = `mlx-audio installation failed (exit code ${code}).`;
          log.append(message);
          return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
        }
        log.append('mlx-audio installed');
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          log.append('cancelled');
          return cancelledResult(log.logPath || undefined);
        }
        const message = `mlx-audio installation failed: ${err instanceof Error ? err.message : String(err)}`;
        log.append(message);
        return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
      } finally {
        log.close();
      }
    }

    const log = await createLogFile(options.logDir, 'qwen-voice');
    try {
      emit({
        step: 'qwen-server',
        message: 'Starting the local voice server…',
        ...(log.logPath ? { logPath: log.logPath } : {}),
      });
      const ensured = await ensureQwenServer(baseUrl, workDir, {
        signal: controller.signal,
        log: (line) => log.append(line),
      });
      if (!ensured.ok) {
        const message = ensured.error ?? 'Could not start the local voice server.';
        log.append(message);
        if (controller.signal.aborted) {
          return cancelledResult(log.logPath || undefined);
        }
        return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
      }

      emit({
        step: 'qwen-download',
        message: `Downloading the voice model (${modelSizeLabel})…`,
        ...(log.logPath ? { logPath: log.logPath } : {}),
      });
      await synthesizeQwenLocal(
        {
          engine: 'qwen-local',
          baseUrl,
          language: 'en',
          text: 'Hello, this is a short test.',
          voiceId: 'qwen::ryan',
          speedScale: 1,
          pitchScale: 0,
          intonationScale: 1,
          volumeScale: 1,
          qwenModel,
        },
        baseUrl,
        workDir,
        controller.signal,
      );

      emit({
        step: 'done',
        percent: 100,
        message: 'Local voice is ready.',
        ...(log.logPath ? { logPath: log.logPath } : {}),
      });
      log.append('done');
      return { ok: true, ...(log.logPath ? { logPath: log.logPath } : {}) };
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        log.append('cancelled');
        return cancelledResult(log.logPath || undefined);
      }
      const message = err instanceof Error ? err.message : String(err);
      log.append(`error: ${message}`);
      return { ok: false, error: message, ...(log.logPath ? { logPath: log.logPath } : {}) };
    } finally {
      log.close();
    }
  } finally {
    unregister();
  }
}

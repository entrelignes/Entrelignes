import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { QWEN_MODEL_SMALL } from '../../src/shared/qwenModels';
import {
  cancelLocalToolInstall,
  createNdjsonParser,
  getLocalToolsStatus,
  installPlamoModel,
  parsePullProgressLine,
  plamoModelName,
  runLoggedCommand,
  type PullProgressMessage,
} from './localToolsInstaller';

describe('parsePullProgressLine', () => {
  it('parses NDJSON progress and computes a clamped integer percent', () => {
    expect(
      parsePullProgressLine(
        '{"status":"pulling manifest","total":1000,"completed":425,"digest":"sha256:abc"}',
      ),
    ).toEqual({
      status: 'pulling manifest',
      digest: 'sha256:abc',
      total: 1000,
      completed: 425,
      percent: 42,
      error: undefined,
    });
    expect(parsePullProgressLine('{"total":10,"completed":20}')?.percent).toBe(100);
    expect(parsePullProgressLine('{"total":10,"completed":-5}')?.percent).toBe(0);
  });

  it('ignores blank lines and invalid JSON', () => {
    expect(parsePullProgressLine('')).toBeNull();
    expect(parsePullProgressLine('   ')).toBeNull();
    expect(parsePullProgressLine('not json')).toBeNull();
    expect(parsePullProgressLine('[]')).toBeNull();
    expect(parsePullProgressLine('null')).toBeNull();
  });

  it('omits percent when total is missing or zero', () => {
    expect(parsePullProgressLine('{"status":"success"}')).toEqual({
      status: 'success',
      digest: undefined,
      total: undefined,
      completed: undefined,
      percent: undefined,
      error: undefined,
    });
    expect(parsePullProgressLine('{"total":0,"completed":0}')?.percent).toBeUndefined();
  });
});

describe('createNdjsonParser', () => {
  it('reassembles lines split across chunks and flushes a final line', () => {
    const messages: PullProgressMessage[] = [];
    const parser = createNdjsonParser((message) => messages.push(message));

    parser.push('{"status":"one","total":100,"compl');
    parser.push('eted":25}\n{"status":"two"}\n{"status":"three"');
    parser.push('}');
    parser.flush();

    expect(messages.map((message) => message.status)).toEqual(['one', 'two', 'three']);
    expect(messages[0]?.percent).toBe(25);
  });

  it('skips blank and malformed lines without stopping', () => {
    const messages: PullProgressMessage[] = [];
    const parser = createNdjsonParser((message) => messages.push(message));

    parser.push('\nbroken json\n{"status":"ok"}\n');
    parser.flush();

    expect(messages).toEqual([
      {
        status: 'ok',
        digest: undefined,
        total: undefined,
        completed: undefined,
        percent: undefined,
        error: undefined,
      },
    ]);
  });
});

describe('plamoModelName', () => {
  it('builds the Ollama model name for each size', () => {
    expect(plamoModelName('2b')).toBe('hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M');
    expect(plamoModelName('8b')).toBe('hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M');
    expect(plamoModelName('31b')).toBe('hf.co/pfnet/plamo-3-translate-31b-GGUF:Q4_K_M');
  });
});

describe('installPlamoModel', () => {
  it('posts a streaming pull request and forwards progress percentages', async () => {
    const fetchMock = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        const target = String(url);
        if (target.endsWith('/api/version')) {
          return new Response(JSON.stringify({ version: '0.6.0' }), { status: 200 });
        }
        if (target.endsWith('/api/pull')) {
          return new Response(
            '{"status":"pulling manifest","total":100,"completed":20}\n' +
              '{"status":"pulling manifest","total":100,"completed":100}\n',
            { status: 200 },
          );
        }
        throw new Error(`unexpected fetch: ${target}`);
      },
    );
    const progress: Array<{ step: string; percent?: number; message: string }> = [];

    const result = await installPlamoModel('8b', {
      fetchImpl: fetchMock as unknown as typeof fetch,
      onProgress: (event) => progress.push(event),
    });

    expect(result.ok).toBe(true);
    const pullCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/pull'));
    expect(pullCall).toBeDefined();
    const [pullUrl, init] = pullCall as [string, RequestInit];
    expect(String(pullUrl)).toBe('http://127.0.0.1:11434/api/pull');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
      stream: true,
    });
    expect(progress.map((event) => event.percent)).toEqual([0, 20, 100, 100]);
  });

  it('fails clearly when Ollama is not running', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('connection refused');
    });

    const result = await installPlamoModel('2b', {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Ollama is not running/i);
  });

  it('surfaces an error object from the pull stream', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/api/version')) {
        return new Response(JSON.stringify({ version: '0.6.0' }), { status: 200 });
      }
      return new Response('{"error":"model not found"}\n', { status: 200 });
    });

    const result = await installPlamoModel('31b', {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('model not found');
  });
});

describe('getLocalToolsStatus', () => {
  it('reports which Qwen voice models are cached', async () => {
    const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'local-tools-status-'));
    try {
      const cacheDir = path.join(home, '.cache/huggingface/hub');
      await fsp.mkdir(
        path.join(cacheDir, 'models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit'),
        { recursive: true },
      );
      const fetchMock = vi.fn(async () => {
        throw new Error('offline');
      });
      const status = await getLocalToolsStatus({
        homeDir: home,
        fetchImpl: fetchMock as unknown as typeof fetch,
        timeoutMs: 10,
      });

      expect(status.qwenModelsCached).toEqual([QWEN_MODEL_SMALL]);
      expect(status.qwenModelCached).toBe(true);
    } finally {
      await fsp.rm(home, { recursive: true, force: true });
    }
  });

  it('reports no cached Qwen models for a fresh home', async () => {
    const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'local-tools-status-'));
    try {
      const fetchMock = vi.fn(async () => {
        throw new Error('offline');
      });
      const status = await getLocalToolsStatus({
        homeDir: home,
        fetchImpl: fetchMock as unknown as typeof fetch,
        timeoutMs: 10,
      });

      expect(status.qwenModelsCached).toEqual([]);
      expect(status.qwenModelCached).toBe(false);
    } finally {
      await fsp.rm(home, { recursive: true, force: true });
    }
  });
});

describe('cancelLocalToolInstall process-group cleanup (#24)', () => {
  it('terminates piped child processes inside sh -c when cancelled', async () => {
    if (process.platform === 'win32') return;

    let grandchildPid: number | null = null;
    let resolvePid!: () => void;
    const pidReady = new Promise<void>((resolve) => {
      resolvePid = resolve;
    });

    const nodeBin = JSON.stringify(process.execPath);
    const script = `${nodeBin} -e "console.log(process.pid); setTimeout(() => {}, 30000)" | cat`;

    const cmdPromise = runLoggedCommand('sh', ['-c', script], {
      log: { logPath: '', append: () => {}, close: () => {} },
      onLine: (line) => {
        const parsed = Number.parseInt(line.trim(), 10);
        if (Number.isFinite(parsed) && parsed > 0 && grandchildPid === null) {
          grandchildPid = parsed;
          resolvePid();
        }
      },
    });

    try {
      await pidReady;
      expect(grandchildPid).not.toBeNull();

      cancelLocalToolInstall();
      await Promise.race([
        cmdPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 1000)),
      ]);
      // Give the OS a moment to reap SIGTERM'd children
      await new Promise<void>((resolve) => setTimeout(resolve, 150));

      let stillAlive = false;
      try {
        process.kill(grandchildPid!, 0);
        stillAlive = true;
      } catch {
        stillAlive = false;
      }
      expect(stillAlive).toBe(false);
    } finally {
      if (grandchildPid !== null) {
        try {
          process.kill(grandchildPid, 'SIGKILL');
        } catch {
          // already terminated
        }
      }
      await cmdPromise.catch(() => {});
    }
  });
});

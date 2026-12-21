import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { SudachiDownloadProgress, SudachiStatus } from '../../src/shared/types';

export const SUDACHI_FULL_DICT_URL =
  'https://d2ej7fkh96fzlu.cloudfront.net/sudachidict/sudachi-dictionary-latest-full.zip';

export interface SudachiRawToken {
  surface: string;
  pos: string;
  posDetail: string[];
  normalizedForm: string;
  dictionaryForm: string;
  reading: string;
  dictionaryId: number;
}

/**
 * `sudachi -m C -a` の標準出力（EOS区切りTSV）をパースする
 * 列構成: surface \t pos1,pos2,... \t normalized \t dictForm \t reading \t dictId \t synonyms
 */
export function parseSudachiOutput(output: string): SudachiRawToken[] {
  const tokens: SudachiRawToken[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line === 'EOS') continue;

    const cols = line.split('\t');
    if (cols.length < 2) continue;

    const surface = cols[0];
    const posParts = (cols[1] ?? '').split(',');
    const pos = posParts[0] || 'その他';
    const normalizedForm = cols[2] ?? surface;
    const dictionaryForm = cols[3] ?? surface;
    const reading = cols[4] ?? '';
    const dictionaryId = Number.parseInt(cols[5] ?? '0', 10);

    tokens.push({
      surface,
      pos,
      posDetail: posParts,
      normalizedForm,
      dictionaryForm,
      reading,
      dictionaryId: Number.isFinite(dictionaryId) ? dictionaryId : 0,
    });
  }
  return tokens;
}

interface PendingRequest {
  payload: string;
  expectedCount: number;
  collected: SudachiRawToken[][];
  resolve: (results: SudachiRawToken[][]) => void;
  reject: (err: Error) => void;
}

export interface SudachiSpawnSpec {
  command: string;
  args: string[];
  cwd?: string;
}

/**
 * Rust版 sudachi-cli を常駐子プロセスとして管理するクラス
 * - 同時リクエストを直列キューで処理し、EOS区切りで混線を防止
 * - プロセス異常終了時に自動再起動（連続クラッシュ時はフォールバック）
 * - アプリ終了時に確実にプロセスを破棄
 */
export class SudachiProcessManager {
  private spec: SudachiSpawnSpec | null = null;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private queue: PendingRequest[] = [];
  private active: PendingRequest | null = null;
  private stdoutBuffer = '';
  private stderrTail = '';
  private consecutiveCrashes = 0;
  private shuttingDown = false;
  private activeTimer: NodeJS.Timeout | null = null;
  private readonly requestTimeoutMs: number;
  private readonly maxConsecutiveCrashes = 3;

  constructor(requestTimeoutMs = 15000) {
    this.requestTimeoutMs = requestTimeoutMs;
  }

  configure(spec: SudachiSpawnSpec | null) {
    const changed =
      JSON.stringify(this.spec) !== JSON.stringify(spec);
    this.spec = spec;
    this.consecutiveCrashes = 0;
    if (changed) {
      this.shutdown();
      this.shuttingDown = false;
    }
  }

  isRunning(): boolean {
    return this.proc !== null && !this.proc.killed && this.proc.exitCode === null;
  }

  isConfigured(): boolean {
    return this.spec !== null;
  }

  analyze(text: string): Promise<SudachiRawToken[]> {
    return this.analyzeBatch([text]).then((results) => results[0] ?? []);
  }

  analyzeBatch(texts: string[]): Promise<SudachiRawToken[][]> {
    if (!this.spec) {
      return Promise.reject(new Error('Sudachi is not configured.'));
    }
    if (this.consecutiveCrashes >= this.maxConsecutiveCrashes) {
      return Promise.reject(new Error('Sudachi crashed repeatedly; falling back.'));
    }
    if (texts.length === 0) {
      return Promise.resolve([]);
    }

    // sudachi-cli は1行単位で EOS を返すため、各文の改行はスペースに正規化し、空行は送信対象から除外
    const normalized = texts.map((t) => t.replace(/\r?\n/g, ' ').trim());
    const nonEmptyIndices: number[] = [];
    const nonEmptyLines: string[] = [];
    for (let i = 0; i < normalized.length; i++) {
      if (normalized[i].length > 0) {
        nonEmptyIndices.push(i);
        nonEmptyLines.push(normalized[i]);
      }
    }

    if (nonEmptyLines.length === 0) {
      return Promise.resolve(texts.map(() => []));
    }

    return new Promise((resolve, reject) => {
      this.queue.push({
        payload: nonEmptyLines.join('\n'),
        expectedCount: nonEmptyLines.length,
        collected: [],
        resolve: (batchResults) => {
          const out: SudachiRawToken[][] = texts.map(() => []);
          for (let i = 0; i < nonEmptyIndices.length; i++) {
            out[nonEmptyIndices[i]] = batchResults[i] ?? [];
          }
          resolve(out);
        },
        reject,
      });
      this.pump();
    });
  }

  private ensureProcess(): boolean {
    if (this.isRunning()) return true;
    if (!this.spec || this.shuttingDown) return false;

    const child = spawn(this.spec.command, this.spec.args, {
      cwd: this.spec.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.proc = child;
    this.stdoutBuffer = '';
    this.stderrTail = '';

    child.stdout.setEncoding('utf8');
    // 書き込み中にプロセスが終了したときのエラーは、終了通知の側で扱う
    child.stdin.on('error', () => {});
    child.stderr.setEncoding('utf8');

    // 時間切れなどで止めた古いプロセスからの出力・終了通知は無視する
    // （新しいプロセスで処理中の要求を巻き込んで失敗させたり、結果が混ざったりしないように）
    child.stdout.on('data', (chunk: string) => {
      if (this.proc !== child) return;
      this.handleStdoutChunk(chunk);
    });

    child.stderr.on('data', (chunk: string) => {
      if (this.proc !== child) return;
      this.stderrTail = (this.stderrTail + chunk).slice(-600);
    });

    child.on('error', (err) => {
      if (this.proc !== child) return;
      // 起動失敗も故障として数え、参照を外して後続の exit で二重に数えない
      this.proc = null;
      this.consecutiveCrashes += 1;
      this.handleProcessFailure(new Error(`Sudachi spawn error: ${err.message}`));
    });

    child.on('exit', (code, signal) => {
      if (this.proc !== child) return;
      this.proc = null;
      if (this.shuttingDown) return;
      this.consecutiveCrashes += 1;
      const reason = `Sudachi exited unexpectedly (code=${code}, signal=${signal})${
        this.stderrTail ? `: ${this.stderrTail.trim()}` : ''
      }`;
      this.handleProcessFailure(new Error(reason));
    });

    return true;
  }

  private handleStdoutChunk(chunk: string) {
    this.stdoutBuffer += chunk;
    // EOS 行を検出するたびに現在のアクティブ要求へ結果を追加し、規定数に達したら完了する
    while (this.active) {
      const match = /(?:^|\r?\n)EOS\r?\n/.exec(this.stdoutBuffer);
      if (!match) break;

      const blockEnd = match.index + match[0].length;
      const block = this.stdoutBuffer.slice(0, blockEnd);
      this.stdoutBuffer = this.stdoutBuffer.slice(blockEnd);

      this.active.collected.push(parseSudachiOutput(block));
      if (this.active.collected.length < this.active.expectedCount) {
        continue;
      }

      const req = this.active;
      this.active = null;
      if (this.activeTimer) {
        clearTimeout(this.activeTimer);
        this.activeTimer = null;
      }

      this.consecutiveCrashes = 0;
      req.resolve(req.collected);
      this.pump();
    }
  }

  private handleProcessFailure(err: Error) {
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.active) {
      const failed = this.active;
      this.active = null;
      failed.reject(err);
    }

    if (this.consecutiveCrashes >= this.maxConsecutiveCrashes) {
      while (this.queue.length > 0) {
        this.queue.shift()?.reject(err);
      }
      return;
    }

    // 残りのキューがあれば自動再起動して続行
    if (this.queue.length > 0 && !this.shuttingDown) {
      this.pump();
    }
  }

  private pump() {
    if (this.active || this.queue.length === 0) return;
    if (!this.ensureProcess() || !this.proc) {
      const req = this.queue.shift();
      req?.reject(new Error('Failed to start Sudachi process.'));
      return;
    }

    const next = this.queue.shift()!;
    this.active = next;
    const timeoutMs = Math.max(this.requestTimeoutMs, next.expectedCount * 150);
    this.activeTimer = setTimeout(() => {
      if (this.active !== next) return;
      // タイムアウトも故障として数える。数えないと、固まるタイプの故障では
      // kill したプロセスの exit が参照不一致で捨てられ、上限に永遠に届かず
      // 再起動と時間切れを繰り返してフォールバックが効かない
      this.consecutiveCrashes += 1;
      // タイムアウト時はプロセスを強制再起動
      try {
        this.proc?.kill();
      } catch {
        // 無視
      }
      this.proc = null;
      this.handleProcessFailure(new Error('Sudachi analysis timed out.'));
    }, timeoutMs);

    try {
      this.proc.stdin.write(`${next.payload}\n`, 'utf8');
    } catch (err) {
      this.handleProcessFailure(
        err instanceof Error ? err : new Error(String(err)),
      );
    }
  }

  shutdown() {
    this.shuttingDown = true;
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.active) {
      this.active.reject(new Error('Sudachi process shut down.'));
      this.active = null;
    }
    while (this.queue.length > 0) {
      this.queue.shift()?.reject(new Error('Sudachi process shut down.'));
    }
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try {
        p.stdin.end();
      } catch {
        // 無視
      }
      try {
        p.kill();
      } catch {
        // 無視
      }
    }
  }
}

// ============================================================
// バイナリ・辞書解決・初回ダウンロード（SudachiDict full）
// ============================================================

const manager = new SudachiProcessManager();
let configuredUserDataDir: string | null = null;
let configuredResourcesDir: string | null = null;
let activeDownloadAbort: AbortController | null = null;

function getSudachiBinaryName(): string {
  return process.platform === 'win32' ? 'sudachi.exe' : 'sudachi';
}

function resolveSudachiBinary(userDataDir: string | null, resourcesDir: string | null): string | null {
  const binName = getSudachiBinaryName();
  const candidates: string[] = [];

  if (resourcesDir) {
    candidates.push(path.join(resourcesDir, 'sudachi', binName));
  }
  candidates.push(path.join(process.cwd(), 'resources', 'sudachi', binName));
  if (userDataDir) {
    candidates.push(path.join(userDataDir, 'sudachi', binName));
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return null;
}

function resolveSudachiDictionary(
  userDataDir: string | null,
  resourcesDir: string | null,
): { path: string; edition: 'full' | 'core' | 'custom' } | null {
  const dirs: string[] = [];
  if (userDataDir) dirs.push(path.join(userDataDir, 'sudachi'));
  if (resourcesDir) dirs.push(path.join(resourcesDir, 'sudachi'));
  dirs.push(path.join(process.cwd(), 'resources', 'sudachi'));

  const fileOrder: Array<{ file: string; edition: 'full' | 'core' | 'custom' }> = [
    { file: 'system_full.dic', edition: 'full' },
    { file: 'system_core.dic', edition: 'core' },
    { file: 'system.dic', edition: 'custom' },
  ];

  for (const dir of dirs) {
    for (const entry of fileOrder) {
      const p = path.join(dir, entry.file);
      if (fs.existsSync(p)) {
        return { path: p, edition: entry.edition };
      }
    }
  }
  return null;
}

function ensureSudachiConfigJson(
  userDataDir: string,
  dictPath: string,
  resourcesDir: string | null,
): string {
  const sudachiDir = path.join(userDataDir, 'sudachi');
  fs.mkdirSync(sudachiDir, { recursive: true });

  // sudachi.rs 同梱の char.def 等があれば参照パスとして利用
  const charDefCandidates = [
    path.join(sudachiDir, 'char.def'),
    ...(resourcesDir ? [path.join(resourcesDir, 'sudachi', 'char.def')] : []),
    path.join(process.cwd(), 'resources', 'sudachi', 'char.def'),
  ];
  const charDefPath = charDefCandidates.find((p) => fs.existsSync(p));

  const configObj: Record<string, unknown> = {
    systemDict: dictPath,
    ...(charDefPath ? { characterDefinitionFile: charDefPath } : {}),
    inputTextPlugin: [{ class: 'com.worksap.nlp.sudachi.DefaultInputTextPlugin' }],
    oovProviderPlugin: [
      {
        class: 'com.worksap.nlp.sudachi.SimpleOovProviderPlugin',
        oovPOS: ['名詞', '普通名詞', '一般', '*', '*', '*'],
        leftId: 5968,
        rightId: 5968,
        cost: 3857,
      },
    ],
  };

  const configPath = path.join(sudachiDir, 'sudachi.json');
  fs.writeFileSync(configPath, JSON.stringify(configObj, null, 2), 'utf8');
  return configPath;
}

export function initSudachiPaths(userDataDir: string, resourcesDir?: string) {
  configuredUserDataDir = userDataDir;
  configuredResourcesDir = resourcesDir ?? null;
  refreshSudachiConfiguration();
}

export function refreshSudachiConfiguration() {
  const binPath = resolveSudachiBinary(configuredUserDataDir, configuredResourcesDir);
  const dict = resolveSudachiDictionary(configuredUserDataDir, configuredResourcesDir);

  if (binPath && dict && configuredUserDataDir) {
    const configPath = ensureSudachiConfigJson(
      configuredUserDataDir,
      dict.path,
      configuredResourcesDir,
    );
    manager.configure({
      command: binPath,
      args: ['-m', 'C', '-a', '-r', configPath],
      cwd: path.dirname(configPath),
    });
  } else {
    manager.configure(null);
  }
}

export function getSudachiStatus(): SudachiStatus {
  const binPath = resolveSudachiBinary(configuredUserDataDir, configuredResourcesDir);
  const dict = resolveSudachiDictionary(configuredUserDataDir, configuredResourcesDir);
  const ready = Boolean(binPath && dict);
  return {
    available: ready,
    running: manager.isRunning(),
    hasBinary: Boolean(binPath),
    hasDictionary: Boolean(dict),
    dictionaryEdition: dict?.edition,
    binaryPath: binPath ?? undefined,
    dictionaryPath: dict?.path,
    activeEngine: ready ? 'sudachi' : 'kuromoji',
  };
}

export async function analyzeWithSudachi(text: string): Promise<SudachiRawToken[] | null> {
  if (!manager.isConfigured()) {
    return null;
  }
  try {
    return await manager.analyze(text);
  } catch {
    return null;
  }
}

export async function analyzeBatchWithSudachi(
  texts: string[],
): Promise<SudachiRawToken[][] | null> {
  if (!manager.isConfigured()) {
    return null;
  }
  try {
    return await manager.analyzeBatch(texts);
  } catch {
    return null;
  }
}

export async function warmupSudachi(): Promise<void> {
  if (!manager.isConfigured() || manager.isRunning()) {
    return;
  }
  try {
    await manager.analyze('あ');
  } catch {
    // ウォームアップ失敗時はフォールバックに任せて無視
  }
}

export function shutdownSudachi() {
  activeDownloadAbort?.abort();
  manager.shutdown();
}

/**
 * SudachiDict full（公式ZIP 約121MB）を userData/sudachi へダウンロード＆展開する
 */
export async function downloadSudachiFullDictionary(
  userDataDir: string,
  onProgress?: (progress: SudachiDownloadProgress) => void,
): Promise<SudachiStatus> {
  if (activeDownloadAbort) {
    throw new Error('SudachiDict full のダウンロードはすでに進行中です。');
  }

  const sudachiDir = path.join(userDataDir, 'sudachi');
  await fsp.mkdir(sudachiDir, { recursive: true });
  const tempZipPath = path.join(sudachiDir, 'sudachi-full.zip.part');

  const controller = new AbortController();
  activeDownloadAbort = controller;

  try {
    onProgress?.({
      phase: 'downloading',
      receivedBytes: 0,
      totalBytes: 0,
      percent: 0,
      message: 'SudachiDict full をダウンロード中...',
    });

    const res = await fetch(SUDACHI_FULL_DICT_URL, {
      headers: { 'User-Agent': 'Entrelignes/1.1 (+https://github.com/benoitcollins/Entrelignes)' },
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`SudachiDict full のダウンロードに失敗しました (HTTP ${res.status})`);
    }

    const totalBytes = Number.parseInt(res.headers.get('content-length') ?? '0', 10) || 0;
    const reader = res.body.getReader();
    const fileHandle = await fsp.open(tempZipPath, 'w');
    let receivedBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          await fileHandle.write(value);
          receivedBytes += value.byteLength;
          const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
          onProgress?.({
            phase: 'downloading',
            receivedBytes,
            totalBytes,
            percent,
            message: `SudachiDict full をダウンロード中... (${Math.round(receivedBytes / 1024 / 1024)} MB)`,
          });
        }
      }
    } finally {
      await fileHandle.close();
    }
    if (totalBytes > 0 && receivedBytes < totalBytes) {
      throw new Error('SudachiDict full のダウンロードが途中で切れました。もう一度お試しください。');
    }

    onProgress?.({
      phase: 'extracting',
      receivedBytes,
      totalBytes,
      percent: 99,
      message: 'SudachiDict full (system_full.dic) を展開中...',
    });

    const zip = new AdmZip(tempZipPath);
    let extractedDic = false;

    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      const base = path.basename(entry.entryName);
      if (base.endsWith('.dic')) {
        // 書き込み途中で止まっても壊れた辞書が「導入済み」と判断されないよう、一時ファイル経由で置き換える
        const dest = path.join(sudachiDir, 'system_full.dic');
        const tmpDest = `${dest}.partial`;
        await fsp.writeFile(tmpDest, entry.getData());
        await fsp.rename(tmpDest, dest);
        extractedDic = true;
      } else if (base === 'LEGAL' || base === 'LICENSE-2.0.txt') {
        await fsp.writeFile(path.join(sudachiDir, base), entry.getData());
      }
    }

    if (!extractedDic) {
      throw new Error('ダウンロードしたアーカイブ内に system_full.dic が見つかりませんでした。');
    }

    refreshSudachiConfiguration();
    const status = getSudachiStatus();

    onProgress?.({
      phase: 'done',
      receivedBytes,
      totalBytes,
      percent: 100,
      message: 'SudachiDict full の導入が完了しました！',
    });

    return status;
  } finally {
    activeDownloadAbort = null;
    await fsp.rm(tempZipPath, { force: true }).catch(() => {});
  }
}

export function cancelSudachiDownload() {
  activeDownloadAbort?.abort();
}

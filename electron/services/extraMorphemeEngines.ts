import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { assertSha256 } from './verifiedDownload';
import type {
  MorphemeDownloadProgress,
  MorphemeEngineStatusItem,
} from '../../src/shared/types';

export const VIBRATO_UNIDIC_CWJ_URL =
  'https://github.com/daac-tools/vibrato/releases/download/v0.5.0/unidic-cwj-3_1_1+compact-dual.tar.xz';

export const LINDERA_VERSION = '7.3.0';
export const LINDERA_UNIDIC_CWJ_URL = `https://github.com/lindera/lindera/releases/download/v${LINDERA_VERSION}/lindera-unidic-cwj-${LINDERA_VERSION}.zip`;

/** Published by GitHub for the release files ("digest"). To update with LINDERA_VERSION. */
const LINDERA_SHA256: Record<string, string> = {
  'lindera-aarch64-apple-darwin': '1918a7b756cd091d5485472da00a59f48a2b5f26c52c3cbb43d2d3baaab9b6b8',
  'lindera-x86_64-apple-darwin': '01f2834afe6892a853ab3e6283252f324b2ed35a912aa918c96e4a28607c086a',
  'lindera-aarch64-pc-windows-msvc': '486eda03d98df6fba699ef79aa107f4354b737476bb9958777aa1bf7188f132c',
  'lindera-x86_64-pc-windows-msvc': '629701e9720fe972792bc264ee2ff9821e62c943fb52ecab29a205e1b467814b',
  'lindera-aarch64-unknown-linux-gnu': '59001b18eab49bf9b7b20602b421f36ec594a09241a87b66134c34b2df695ce7',
  'lindera-x86_64-unknown-linux-gnu': 'ebc67d933a4b870a2818de5cd602f3b60b97b7b00eb567367d8120859169afc9',
  'lindera-unidic-cwj': 'e11af9ea9a92dd64209d365d3c6ecb45a899c5dbe599f2b7b720ff89f5204c97',
};

export function linderaSha256(url: string): string {
  const name = path.posix.basename(url).replace(`-${LINDERA_VERSION}.zip`, '');
  const sha256 = LINDERA_SHA256[name];
  if (!sha256) throw new Error(`No checksum is known for ${name}.`);
  return sha256;
}

export function getLinderaBinaryDownloadUrl(): string | null {
  if (process.platform === 'win32') {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    return `https://github.com/lindera/lindera/releases/download/v${LINDERA_VERSION}/lindera-${arch}-pc-windows-msvc-${LINDERA_VERSION}.zip`;
  }
  if (process.platform === 'darwin') {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    return `https://github.com/lindera/lindera/releases/download/v${LINDERA_VERSION}/lindera-${arch}-apple-darwin-${LINDERA_VERSION}.zip`;
  }
  if (process.platform === 'linux') {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    return `https://github.com/lindera/lindera/releases/download/v${LINDERA_VERSION}/lindera-${arch}-unknown-linux-gnu-${LINDERA_VERSION}.zip`;
  }
  return null;
}

export interface GenericRawToken {
  surface: string;
  pos: string;
  reading: string;
  pronunciation?: string;
  /** 辞書形（活用語の見出し形）。エンジンの出力に含まれる場合のみ */
  baseForm?: string;
  /** 辞書形の読み（カタカナ）。UniDic の語彙素読みなど、取得できる場合のみ */
  baseReading?: string;
}

// ============================================================
// 各エンジンの出力パーサー
// ============================================================

function parseCsvFields(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuote = !inQuote;
      }
    } else if (ch === ',' && !inQuote) {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

/**
 * Vibrato / Lindera の MeCab 形式出力（surface\tfeature1,feature2,... + EOS）をパースする。
 * UniDic (10列以上: col6=kana, col9=pron) と IPADic (8-9列: col7=reading, col8=pron) の両方に自動対応。
 */
export function parseMecabLikeOutput(output: string): GenericRawToken[] {
  const tokens: GenericRawToken[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line === 'EOS') continue;

    const tabIdx = line.indexOf('\t');
    if (tabIdx === -1) continue;
    const surface = line.slice(0, tabIdx);
    const featureStr = line.slice(tabIdx + 1);
    const cols = parseCsvFields(featureStr);
    const pos = cols[0] || 'その他';

    let reading = '';
    let pronunciation = '';
    let baseForm = '';
    let baseReading = '';

    if (cols.length >= 10) {
      // UniDic (CWJ 3.1.1 / 2.1.2):
      // 0:pos1 1:pos2 2:pos3 3:pos4 4:cType 5:cForm 6:lForm(語彙素読み=基本形)
      // 7:lemma 8:orth 9:pron(出現形発音) ... 17:kana(出現形仮名, CWJ 3.1.1)
      // 活用語が基本形読みになるのを防ぐため、出現形 (col17 -> col9) を優先し、無い場合のみ col6 を使用
      const surfaceKana = cols[17] && cols[17] !== '*' ? cols[17] : '';
      const pron = cols[9] && cols[9] !== '*' ? cols[9] : '';
      const lForm = cols[6] && cols[6] !== '*' ? cols[6] : '';
      reading = surfaceKana || pron || lForm;
      pronunciation = pron || surfaceKana || lForm;
      // 語彙素（lemma）が辞書形で、語彙素読み（lForm）がその読み
      baseForm = cols[7] && cols[7] !== '*' ? cols[7] : '';
      baseReading = baseForm ? lForm : '';
    } else if (cols.length >= 8) {
      // IPADic: 6:原形（辞書形）, 7:reading, 8:pronunciation
      const r = cols[7] && cols[7] !== '*' ? cols[7] : '';
      const p = cols[8] && cols[8] !== '*' ? cols[8] : '';
      reading = r || p;
      pronunciation = p || r;
      baseForm = cols[6] && cols[6] !== '*' ? cols[6] : '';
    }

    tokens.push({
      surface,
      pos,
      reading,
      pronunciation: pronunciation || undefined,
      ...(baseForm ? { baseForm } : {}),
      ...(baseReading ? { baseReading } : {}),
    });
  }
  return tokens;
}

/**
 * Juman++ 標準出力（スペース区切り + EOS、@行は曖昧候補のためスキップ）をパースする
 */
export function parseJumanppOutput(output: string): GenericRawToken[] {
  const tokens: GenericRawToken[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === 'EOS' || line.startsWith('@ ') || line.startsWith('#')) continue;

    const parts = line.split(' ');
    if (parts.length < 4) continue;
    const surface = parts[0];
    const reading = parts[1] === '*' ? '' : parts[1];
    // Juman++ の3列目は原形（辞書形）
    const baseForm = parts[2] && parts[2] !== '*' ? parts[2] : '';
    const pos = parts[3] === '*' ? 'その他' : parts[3];

    tokens.push({
      surface,
      pos,
      reading,
      ...(baseForm ? { baseForm } : {}),
    });
  }
  return tokens;
}

// ============================================================
// 常駐子プロセスマネージャー（EOS区切り / JSON行区切り両対応）
// ============================================================

interface SpawnSpec {
  command: string;
  args: string[];
  cwd?: string;
}

interface BatchPending {
  payload: string;
  expectedCount: number;
  collected: GenericRawToken[][];
  resolve: (results: GenericRawToken[][]) => void;
  reject: (err: Error) => void;
}

class ResidentLineProcessManager {
  private spec: SpawnSpec | null = null;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private queue: BatchPending[] = [];
  private active: BatchPending | null = null;
  private stdoutBuffer = '';
  private stderrTail = '';
  private consecutiveCrashes = 0;
  private shuttingDown = false;
  private activeTimer: NodeJS.Timeout | null = null;
  private readonly mode: 'eos' | 'json-line';
  private readonly parser: (block: string) => GenericRawToken[];
  private readonly readyBanner?: string;
  private ready = false;
  private readonly requestTimeoutMs: number;

  constructor(options: {
    mode: 'eos' | 'json-line';
    parser: (block: string) => GenericRawToken[];
    readyBanner?: string;
    requestTimeoutMs?: number;
  }) {
    this.mode = options.mode;
    this.parser = options.parser;
    this.readyBanner = options.readyBanner;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 20000;
  }

  configure(spec: SpawnSpec | null) {
    const changed = JSON.stringify(this.spec) !== JSON.stringify(spec);
    this.spec = spec;
    this.consecutiveCrashes = 0;
    if (changed) {
      this.shutdown();
      this.shuttingDown = false;
    }
  }

  isConfigured(): boolean {
    return this.spec !== null;
  }

  isRunning(): boolean {
    return this.proc !== null && !this.proc.killed && this.proc.exitCode === null;
  }

  analyzeBatch(texts: string[]): Promise<GenericRawToken[][]> {
    if (!this.spec) {
      return Promise.reject(new Error('Morphological engine is not configured.'));
    }
    if (this.consecutiveCrashes >= 3) {
      return Promise.reject(new Error('Morphological engine crashed repeatedly.'));
    }
    if (texts.length === 0) {
      return Promise.resolve([]);
    }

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
          const out: GenericRawToken[][] = texts.map(() => []);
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
      env: {
        ...process.env,
        PYTHONUTF8: '1',
        PYTHONIOENCODING: 'utf-8',
        HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
      },
    });

    this.proc = child;
    this.stdoutBuffer = '';
    this.stderrTail = '';
    this.ready = !this.readyBanner;

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    // 書き込み中にプロセスが終了したときのエラーは、終了通知の側で扱う（ここでは握りつぶすだけ）
    child.stdin.on('error', () => {});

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
      this.handleFailure(new Error(`Spawn error: ${err.message}`));
    });
    child.on('exit', (code, signal) => {
      if (this.proc !== child) return;
      this.proc = null;
      if (this.shuttingDown) return;
      this.consecutiveCrashes += 1;
      this.handleFailure(
        new Error(
          `Process exited (code=${code}, signal=${signal})${
            this.stderrTail ? `: ${this.stderrTail.trim()}` : ''
          }`,
        ),
      );
    });
    return true;
  }

  private handleStdoutChunk(chunk: string) {
    this.stdoutBuffer += chunk;

    if (!this.ready && this.readyBanner) {
      const idx = this.stdoutBuffer.indexOf(this.readyBanner);
      if (idx === -1) return;
      const lineEnd = this.stdoutBuffer.indexOf('\n', idx);
      if (lineEnd === -1) return;
      this.stdoutBuffer = this.stdoutBuffer.slice(lineEnd + 1);
      this.ready = true;
      if (this.activeTimer) {
        clearTimeout(this.activeTimer);
        this.activeTimer = null;
      }
      this.pump();
    }

    while (this.active) {
      try {
        if (this.mode === 'eos') {
          const match = /(?:^|\r?\n)EOS\r?\n/.exec(this.stdoutBuffer);
          if (!match) break;
          const blockEnd = match.index + match[0].length;
          const block = this.stdoutBuffer.slice(0, blockEnd);
          this.stdoutBuffer = this.stdoutBuffer.slice(blockEnd);
          this.active.collected.push(this.parser(block));
        } else {
          const nlIdx = this.stdoutBuffer.indexOf('\n');
          if (nlIdx === -1) break;
          const line = this.stdoutBuffer.slice(0, nlIdx).trim();
          this.stdoutBuffer = this.stdoutBuffer.slice(nlIdx + 1);
          this.active.collected.push(this.parser(line));
        }
      } catch (err) {
        // パーサが落ちたプロセスは出力の対応が信用できないため、再起動して
        // この要求は失敗として返す（残りの出力が次の要求に混ざらないように）
        try {
          this.proc?.kill();
        } catch {
          // 無視
        }
        this.proc = null;
        this.consecutiveCrashes += 1;
        this.handleFailure(err instanceof Error ? err : new Error(String(err)));
        return;
      }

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

  private handleFailure(err: Error) {
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.active) {
      const failed = this.active;
      this.active = null;
      failed.reject(err);
    }
    if (this.consecutiveCrashes >= 3) {
      while (this.queue.length > 0) {
        this.queue.shift()?.reject(err);
      }
      return;
    }
    if (this.queue.length > 0 && !this.shuttingDown) {
      this.pump();
    }
  }

  private pump() {
    if (this.active || this.queue.length === 0) return;
    if (!this.ensureProcess() || !this.proc) {
      // 起動できないときは、待っている要求をすべてエラーで返す（取り残さない）
      const err = new Error('Failed to start process.');
      while (this.queue.length > 0) {
        this.queue.shift()?.reject(err);
      }
      return;
    }
    if (!this.ready) {
      // バナー待ちの間もタイムアウトを設定
      if (!this.activeTimer) {
        this.activeTimer = setTimeout(() => {
          this.activeTimer = null;
          if (!this.ready) {
            try {
              this.proc?.kill();
            } catch {
              // 無視
            }
            this.proc = null;
            // 起動に失敗したことを数え、待っていた要求をエラーで返す。
            // そうしないと、要求が返事を待ったまま起動のやり直しを延々と繰り返してしまう。
            this.consecutiveCrashes += 1;
            const err = new Error('Engine startup timed out.');
            this.queue.shift()?.reject(err);
            this.handleFailure(err);
          }
        }, 60000);
      }
      return;
    }

    const next = this.queue.shift()!;
    this.active = next;
    const timeoutMs = Math.max(this.requestTimeoutMs, next.expectedCount * 300);
    this.activeTimer = setTimeout(() => {
      if (this.active !== next) return;
      // タイムアウトも故障として数える。数えないと、固まるタイプの故障では
      // kill したプロセスの exit が参照不一致で捨てられ、上限に永遠に届かず
      // 再起動と時間切れを繰り返してフォールバックが効かない
      this.consecutiveCrashes += 1;
      try {
        this.proc?.kill();
      } catch {
        // 無視
      }
      this.proc = null;
      this.handleFailure(new Error('Analysis timed out.'));
    }, timeoutMs);

    try {
      this.proc.stdin.write(`${next.payload}\n`, 'utf8');
    } catch (err) {
      this.handleFailure(err instanceof Error ? err : new Error(String(err)));
    }
  }

  shutdown() {
    this.shuttingDown = true;
    this.ready = false;
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.active) {
      this.active.reject(new Error('Process shut down.'));
      this.active = null;
    }
    while (this.queue.length > 0) {
      this.queue.shift()?.reject(new Error('Process shut down.'));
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
// 4エンジンのインスタンス・パス解決・導入処理
// ============================================================

const GINZA_BRIDGE_SCRIPT = [
  'import sys, json, spacy',
  'try:',
  '    sys.stdin.reconfigure(encoding="utf-8", errors="replace")',
  '    sys.stdout.reconfigure(encoding="utf-8")',
  'except Exception:',
  '    pass',
  'try:',
  '    nlp = spacy.load("ja_ginza_electra", exclude=["parser", "ner", "bunsetu_recognizer"])',
  'except Exception:',
  '    nlp = spacy.load("ja_ginza", exclude=["parser", "ner", "bunsetu_recognizer"])',
  'sys.stdout.write("__GINZA_READY__\\n")',
  'sys.stdout.flush()',
  'for raw in sys.stdin:',
  '    text = raw.rstrip("\\r\\n")',
  '    if not text:',
  '        sys.stdout.write("[]\\n")',
  '        sys.stdout.flush()',
  '        continue',
  '    doc = nlp(text)',
  '    out = []',
  '    for t in doc:',
  '        r = t.morph.get("Reading")',
  '        reading = r[0] if r else ""',
  '        pos = t.tag_.split("-")[0] if t.tag_ else t.pos_',
  '        out.append({"surface": t.text, "pos": pos, "reading": reading, "baseForm": t.lemma_})',
  '    sys.stdout.write(json.dumps(out, ensure_ascii=False) + "\\n")',
  '    sys.stdout.flush()',
].join('\n');

const vibratoManager = new ResidentLineProcessManager({
  mode: 'eos',
  parser: parseMecabLikeOutput,
});

const linderaManager = new ResidentLineProcessManager({
  mode: 'eos',
  parser: parseMecabLikeOutput,
});

const ginzaManager = new ResidentLineProcessManager({
  mode: 'json-line',
  readyBanner: '__GINZA_READY__',
  requestTimeoutMs: 60000,
  parser: (line) => {
    // パースできない行を「空の結果」として飲み込むと、行単位プロトコルの
    // 対応がずれて以降の全行に別行の解析結果が付いてしまう。例外にして
    // プロセス再起動＋フォールバックに倒す（マネージャ側で処理される）
    const arr = JSON.parse(line) as GenericRawToken[];
    if (!Array.isArray(arr)) {
      throw new Error('GiNZA bridge returned a non-array result.');
    }
    return arr;
  },
});

let configuredUserDataDir: string | null = null;
let configuredResourcesDir: string | null = null;
let activeInstallAbort: AbortController | null = null;
let activeInstallChild: ChildProcessWithoutNullStreams | null = null;
let cachedPythonCmd: { command: string; prefixArgs: string[] } | null | undefined;
let cachedGinzaModel: 'ja_ginza_electra' | 'ja_ginza' | null | undefined;

function findFileRecursive(dir: string, predicate: (filePath: string) => boolean, maxDepth = 4): string | null {
  if (!fs.existsSync(dir) || maxDepth < 0) return null;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && predicate(full)) return full;
    }
    if (maxDepth > 0) {
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const found = findFileRecursive(path.join(dir, entry.name), predicate, maxDepth - 1);
          if (found) return found;
        }
      }
    }
  } catch {
    // 無視
  }
  return null;
}

function getGinzaVenvDir(): string | null {
  return configuredUserDataDir ? path.join(configuredUserDataDir, 'ginza-venv') : null;
}

function getGinzaVenvPython(): string | null {
  const venvDir = getGinzaVenvDir();
  if (!venvDir) return null;
  const p =
    process.platform === 'win32'
      ? path.join(venvDir, 'Scripts', 'python.exe')
      : path.join(venvDir, 'bin', 'python');
  return fs.existsSync(p) ? p : null;
}

/** GiNZA 実行用 Python：アプリ専用の仮想環境を優先し、無ければ既存の Python（以前の導入分）を使う */
function resolveGinzaPython(): { command: string; prefixArgs: string[] } | null {
  const venvPy = getGinzaVenvPython();
  if (venvPy) return { command: venvPy, prefixArgs: [] };
  return resolvePythonCommand();
}

function resolveTarCommand(): string {
  if (process.platform === 'win32' && process.env.SystemRoot) {
    const sysTar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
    if (fs.existsSync(sysTar)) return sysTar;
  }
  return 'tar';
}

/** 外部コマンドを非同期で実行（UI を固めない） */
function runCommandAsync(command: string, args: string[]): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    activeInstallChild = child;
    let logTail = '';
    const collect = (buf: Buffer) => {
      logTail = (logTail + buf.toString('utf8')).slice(-600);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (err) => {
      if (activeInstallChild === child) activeInstallChild = null;
      reject(err);
    });
    child.on('exit', (code) => {
      if (activeInstallChild === child) activeInstallChild = null;
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} が失敗しました (code=${code}): ${logTail.slice(-240)}`));
    });
  });
}

/**
 * 一時フォルダに展開してから本来の場所へ移す。
 * 途中で失敗・中断しても、本来の場所に「中途半端なファイル」が残らないようにする。
 */
async function extractViaStaging(
  finalDir: string,
  extract: (stagingDir: string) => Promise<void>,
): Promise<void> {
  if (!configuredUserDataDir) throw new Error('userData ディレクトリが初期化されていません。');
  const stagingRoot = path.join(configuredUserDataDir, 'morpheme-staging');
  const stagingDir = path.join(stagingRoot, `${path.basename(finalDir)}-${Date.now()}`);
  await fsp.mkdir(stagingDir, { recursive: true });
  try {
    await extract(stagingDir);
    await fsp.mkdir(finalDir, { recursive: true });
    const entries = await fsp.readdir(stagingDir);
    for (const name of entries) {
      const target = path.join(finalDir, name);
      await fsp.rm(target, { recursive: true, force: true });
      await fsp.rename(path.join(stagingDir, name), target);
    }
  } finally {
    await fsp.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  }
}

function resolveExecutableOnPath(names: string[]): string | null {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  for (const name of names) {
    try {
      const res = spawnSync(checker, [name], { encoding: 'utf8', windowsHide: true, timeout: 2500 });
      if (res.status === 0 && res.stdout) {
        const first = res.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (first && fs.existsSync(first)) return first;
      }
    } catch {
      // 無視
    }
  }
  return null;
}

function resolveVibratoBinary(): string | null {
  const binNames = process.platform === 'win32' ? ['tokenize.exe', 'vibrato.exe'] : ['tokenize', 'vibrato'];
  const dirs = [
    configuredResourcesDir ? path.join(configuredResourcesDir, 'vibrato') : null,
    path.join(process.cwd(), 'resources', 'vibrato'),
    configuredUserDataDir ? path.join(configuredUserDataDir, 'vibrato') : null,
  ].filter(Boolean) as string[];

  for (const d of dirs) {
    for (const name of binNames) {
      const p = path.join(d, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return resolveExecutableOnPath(binNames);
}

function resolveVibratoDict(): string | null {
  const dirs = [
    configuredUserDataDir ? path.join(configuredUserDataDir, 'vibrato') : null,
    configuredResourcesDir ? path.join(configuredResourcesDir, 'vibrato') : null,
    path.join(process.cwd(), 'resources', 'vibrato'),
  ].filter(Boolean) as string[];

  for (const d of dirs) {
    const found = findFileRecursive(d, (p) => /\.dic(\.zst)?$/i.test(path.basename(p)), 3);
    if (found) return found;
  }
  return null;
}

function resolveLinderaBinary(): string | null {
  const binName = process.platform === 'win32' ? 'lindera.exe' : 'lindera';
  const dirs = [
    configuredUserDataDir ? path.join(configuredUserDataDir, 'lindera') : null,
    configuredResourcesDir ? path.join(configuredResourcesDir, 'lindera') : null,
    path.join(process.cwd(), 'resources', 'lindera'),
  ].filter(Boolean) as string[];

  for (const d of dirs) {
    const found = findFileRecursive(d, (p) => path.basename(p).toLowerCase() === binName, 3);
    if (found) return found;
  }
  return resolveExecutableOnPath([binName]);
}

function resolveLinderaDictDir(): string | null {
  const dirs = [
    configuredUserDataDir ? path.join(configuredUserDataDir, 'lindera', 'dict') : null,
    configuredUserDataDir ? path.join(configuredUserDataDir, 'lindera') : null,
    configuredResourcesDir ? path.join(configuredResourcesDir, 'lindera', 'dict') : null,
    path.join(process.cwd(), 'resources', 'lindera', 'dict'),
  ].filter(Boolean) as string[];

  for (const d of dirs) {
    // Lindera 辞書ディレクトリは dict.da / dict.vals / metadata.json 等を含む
    const marker = findFileRecursive(
      d,
      (p) => {
        const base = path.basename(p).toLowerCase();
        return base === 'dict.da' || base === 'metadata.json';
      },
      3,
    );
    if (marker) return path.dirname(marker);
  }
  return null;
}

function resolvePythonCommand(): { command: string; prefixArgs: string[] } | null {
  if (cachedPythonCmd !== undefined) return cachedPythonCmd;
  // GiNZA / spaCy / SudachiPy のビルド済み wheel が揃っている Python 3.10〜3.12 を優先検出
  const candidates: Array<{ command: string; prefixArgs: string[] }> =
    process.platform === 'win32'
      ? [
          { command: 'py', prefixArgs: ['-3.12'] },
          { command: 'py', prefixArgs: ['-3.11'] },
          { command: 'py', prefixArgs: ['-3.10'] },
          { command: 'py', prefixArgs: ['-3.13'] },
          { command: 'py', prefixArgs: ['-3'] },
          { command: 'python', prefixArgs: [] },
          { command: 'python3', prefixArgs: [] },
        ]
      : [
          { command: 'python3.12', prefixArgs: [] },
          { command: 'python3.11', prefixArgs: [] },
          { command: 'python3.10', prefixArgs: [] },
          { command: 'python3.13', prefixArgs: [] },
          { command: 'python3', prefixArgs: [] },
          { command: 'python', prefixArgs: [] },
        ];

  for (const cand of candidates) {
    try {
      const res = spawnSync(cand.command, [...cand.prefixArgs, '--version'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 2500,
      });
      if (res.status === 0) {
        cachedPythonCmd = cand;
        return cand;
      }
    } catch {
      // 無視
    }
  }
  // 「見つからなかった」はキャッシュしない。アプリ起動後に Python を
  // インストールした場合に、再起動なしでは二度と検出できなくなるため
  return null;
}

function detectGinzaModel(forceRecheck = false): 'ja_ginza_electra' | 'ja_ginza' | null {
  if (!forceRecheck && cachedGinzaModel !== undefined) return cachedGinzaModel;
  const py = resolveGinzaPython();
  if (!py) {
    cachedGinzaModel = null;
    return null;
  }
  try {
    const checkCode = [
      'import importlib.util',
      'if importlib.util.find_spec("ja_ginza_electra"):',
      '    print("ja_ginza_electra")',
      'elif importlib.util.find_spec("ja_ginza"):',
      '    print("ja_ginza")',
    ].join('\n');
    const res = spawnSync(py.command, [...py.prefixArgs, '-c', checkCode], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    const out = (res.stdout ?? '').trim();
    if (out === 'ja_ginza_electra' || out === 'ja_ginza') {
      cachedGinzaModel = out;
      return out;
    }
  } catch {
    // 無視
  }
  cachedGinzaModel = null;
  return null;
}

export function initExtraMorphemeEngines(userDataDir: string, resourcesDir?: string) {
  configuredUserDataDir = userDataDir;
  configuredResourcesDir = resourcesDir ?? null;
  refreshExtraMorphemeConfigurations();
}

export function refreshExtraMorphemeConfigurations(forceRecheckPython = false) {
  // Vibrato
  const vibBin = resolveVibratoBinary();
  const vibDict = resolveVibratoDict();
  if (vibBin && vibDict) {
    vibratoManager.configure({
      command: vibBin,
      args: ['-i', vibDict],
      cwd: path.dirname(vibDict),
    });
  } else {
    vibratoManager.configure(null);
  }

  // Lindera
  const linBin = resolveLinderaBinary();
  const linDict = resolveLinderaDictDir();
  if (linBin && linDict) {
    linderaManager.configure({
      command: linBin,
      args: ['tokenize', '-d', linDict],
      cwd: linDict,
    });
  } else {
    linderaManager.configure(null);
  }

  // GiNZA
  const py = resolveGinzaPython();
  const ginzaModel = detectGinzaModel(forceRecheckPython);
  if (py && ginzaModel) {
    ginzaManager.configure({
      command: py.command,
      args: [...py.prefixArgs, '-u', '-c', GINZA_BRIDGE_SCRIPT],
    });
  } else {
    ginzaManager.configure(null);
  }
}

export function getExtraMorphemeEngineStatuses(): Record<
  'vibrato' | 'lindera' | 'ginza',
  MorphemeEngineStatusItem
> {
  const vibBin = resolveVibratoBinary();
  const vibDict = resolveVibratoDict();
  const linBin = resolveLinderaBinary();
  const linDict = resolveLinderaDictDir();
  const py = resolveGinzaPython();
  const ginzaModel = detectGinzaModel(false);

  return {
    vibrato: {
      id: 'vibrato',
      available: Boolean(vibBin && vibDict),
      running: vibratoManager.isRunning(),
      hasBinary: Boolean(vibBin),
      hasDictionary: Boolean(vibDict),
      canDownload: !vibDict,
      dictionaryLabel: 'UniDic-CWJ 3.1.1',
      detailNote:
        vibDict && !vibBin
          ? 'UniDic 辞書は導入済みですが Vibrato バイナリ（tokenize）が見つかりません（リリース版には自動同梱）。'
          : undefined,
    },
    lindera: {
      id: 'lindera',
      available: Boolean(linBin && linDict),
      running: linderaManager.isRunning(),
      hasBinary: Boolean(linBin),
      hasDictionary: Boolean(linDict),
      canDownload: !(linBin && linDict),
      dictionaryLabel: `UniDic-CWJ (v${LINDERA_VERSION})`,
    },
    ginza: {
      id: 'ginza',
      available: Boolean(py && ginzaModel),
      running: ginzaManager.isRunning(),
      hasBinary: Boolean(py),
      hasDictionary: Boolean(ginzaModel),
      canDownload: Boolean(py) && !ginzaModel,
      dictionaryLabel: ginzaModel ?? 'ja_ginza_electra',
      detailNote: !py
        ? 'Python 3 が見つかりません。Python 3.10+ を導入すると GiNZA (ELECTRA) を利用できます。'
        : undefined,
    },
  };
}

export async function analyzeBatchWithExtraEngine(
  engine: 'vibrato' | 'lindera' | 'ginza',
  texts: string[],
): Promise<GenericRawToken[][] | null> {
  const mgr =
    engine === 'vibrato'
      ? vibratoManager
      : engine === 'lindera'
        ? linderaManager
        : ginzaManager;
  if (!mgr.isConfigured()) return null;
  try {
    return await mgr.analyzeBatch(texts);
  } catch {
    return null;
  }
}

export async function warmupExtraMorphemeEngine(
  engine: 'vibrato' | 'lindera',
): Promise<void> {
  const mgr = engine === 'vibrato' ? vibratoManager : linderaManager;
  if (!mgr.isConfigured() || mgr.isRunning()) return;
  try {
    await mgr.analyzeBatch(['あ']);
  } catch {
    // ウォームアップ失敗時は無視
  }
}

export function shutdownExtraMorphemeEngines() {
  vibratoManager.shutdown();
  linderaManager.shutdown();
  ginzaManager.shutdown();
}

// ============================================================
// アプリ内ダウンロード＆インストール
// ============================================================

async function downloadFileWithProgress(
  url: string,
  destPath: string,
  engine: 'vibrato' | 'lindera',
  label: string,
  signal: AbortSignal,
  onProgress?: (p: MorphemeDownloadProgress) => void,
  percentRange: [number, number] = [0, 90],
): Promise<void> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) {
    throw new Error(`ダウンロードに失敗しました (HTTP ${res.status}): ${url}`);
  }
  const totalBytes = Number(res.headers.get('content-length') ?? '0');
  const reader = res.body.getReader();
  const fileHandle = await fsp.open(destPath, 'w');
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await fileHandle.write(value);
      received += value.byteLength;
      const ratio = totalBytes > 0 ? Math.min(1, received / totalBytes) : 0;
      const percent = Math.round(percentRange[0] + (percentRange[1] - percentRange[0]) * ratio);
      onProgress?.({
        engine,
        phase: 'downloading',
        percent,
        message: `${label} をダウンロード中... (${Math.round(received / 1024 / 1024)} MB)`,
      });
    }
  } finally {
    await fileHandle.close();
  }
  if (totalBytes > 0 && received < totalBytes) {
    await fsp.rm(destPath, { force: true }).catch(() => {});
    throw new Error(`${label} のダウンロードが途中で切れました。もう一度お試しください。`);
  }
}

export async function installExtraMorphemeEngine(
  engine: 'vibrato' | 'lindera' | 'ginza',
  onProgress?: (p: MorphemeDownloadProgress) => void,
): Promise<void> {
  if (!configuredUserDataDir) {
    throw new Error('userData ディレクトリが初期化されていません。');
  }
  if (activeInstallAbort || activeInstallChild) {
    throw new Error('他のエンジンをダウンロード／インストール中です。');
  }

  const abort = new AbortController();
  activeInstallAbort = abort;

  try {
    if (engine === 'vibrato') {
      const vibDir = path.join(configuredUserDataDir, 'vibrato');
      const downloadDir = path.join(configuredUserDataDir, 'morpheme-staging');
      await fsp.mkdir(downloadDir, { recursive: true });
      const archivePath = path.join(downloadDir, 'unidic-cwj-3_1_1.tar.xz');
      try {
        await downloadFileWithProgress(
          VIBRATO_UNIDIC_CWJ_URL,
          archivePath,
          'vibrato',
          'Vibrato UniDic-CWJ 3.1.1',
          abort.signal,
          onProgress,
          [0, 88],
        );
        onProgress?.({
          engine: 'vibrato',
          phase: 'extracting',
          percent: 92,
          message: 'UniDic-CWJ 3.1.1 辞書を展開中...',
        });
        await extractViaStaging(vibDir, (stagingDir) =>
          runCommandAsync(resolveTarCommand(), ['-xf', archivePath, '-C', stagingDir]),
        );
      } finally {
        await fsp.rm(archivePath, { force: true }).catch(() => {});
      }
      refreshExtraMorphemeConfigurations();
      onProgress?.({
        engine: 'vibrato',
        phase: 'done',
        percent: 100,
        message: 'Vibrato + UniDic-CWJ 3.1.1 の導入が完了しました！',
      });
      return;
    }

    if (engine === 'lindera') {
      const linDir = path.join(configuredUserDataDir, 'lindera');
      const dictDir = path.join(linDir, 'dict');
      await fsp.mkdir(dictDir, { recursive: true });

      // 1. Lindera 公式バイナリをダウンロード（未導入時）
      if (!resolveLinderaBinary()) {
        const binUrl = getLinderaBinaryDownloadUrl();
        if (!binUrl) {
          throw new Error(`現在のOS (${process.platform}/${process.arch}) 向け Lindera バイナリURLがありません。`);
        }
        const binZip = path.join(linDir, 'lindera-bin.zip');
        try {
          await downloadFileWithProgress(
            binUrl,
            binZip,
            'lindera',
            `Lindera CLI v${LINDERA_VERSION}`,
            abort.signal,
            onProgress,
            [0, 25],
          );
          await assertSha256(binZip, linderaSha256(binUrl), 'Lindera');
          onProgress?.({
            engine: 'lindera',
            phase: 'extracting',
            percent: 28,
            message: 'Lindera バイナリを展開中...',
          });
          await extractViaStaging(linDir, async (stagingDir) => {
            const zip = new AdmZip(binZip);
            zip.extractAllTo(stagingDir, true);
          });
          if (process.platform !== 'win32') {
            const bin = resolveLinderaBinary();
            if (bin) await fsp.chmod(bin, 0o755).catch(() => {});
          }
        } finally {
          await fsp.rm(binZip, { force: true }).catch(() => {});
        }
      }

      // 2. Lindera UniDic-CWJ 辞書をダウンロード（未導入時）
      if (!resolveLinderaDictDir()) {
        const dictZip = path.join(linDir, 'lindera-unidic-cwj.zip');
        try {
          await downloadFileWithProgress(
            LINDERA_UNIDIC_CWJ_URL,
            dictZip,
            'lindera',
            'Lindera UniDic-CWJ 辞書',
            abort.signal,
            onProgress,
            [30, 90],
          );
          await assertSha256(dictZip, linderaSha256(LINDERA_UNIDIC_CWJ_URL), 'Lindera UniDic-CWJ');
          onProgress?.({
            engine: 'lindera',
            phase: 'extracting',
            percent: 94,
            message: 'Lindera UniDic-CWJ 辞書を展開中...',
          });
          await extractViaStaging(dictDir, async (stagingDir) => {
            const zip = new AdmZip(dictZip);
            zip.extractAllTo(stagingDir, true);
          });
        } finally {
          await fsp.rm(dictZip, { force: true }).catch(() => {});
        }
      }

      refreshExtraMorphemeConfigurations();
      onProgress?.({
        engine: 'lindera',
        phase: 'done',
        percent: 100,
        message: 'Lindera + UniDic-CWJ の導入が完了しました！',
      });
      return;
    }

    if (engine === 'ginza') {
      const sysPy = resolvePythonCommand();
      const venvDir = getGinzaVenvDir();
      if (!venvDir) throw new Error('userData ディレクトリが初期化されていません。');
      if (!getGinzaVenvPython()) {
        if (!sysPy) {
          throw new Error('Python 3 が見つかりません。Python 3.10+ をインストールしてください。');
        }
        onProgress?.({
          engine: 'ginza',
          phase: 'installing',
          percent: 8,
          message: 'GiNZA 専用の Python 環境を作成中...',
        });
        await fsp.rm(venvDir, { recursive: true, force: true }).catch(() => {});
        await runCommandAsync(sysPy.command, [...sysPy.prefixArgs, '-m', 'venv', venvDir]);
      }
      const venvPy = getGinzaVenvPython();
      if (!venvPy) throw new Error('GiNZA 専用の Python 環境を作成できませんでした。');
      const py = { command: venvPy, prefixArgs: [] as string[] };
      onProgress?.({
        engine: 'ginza',
        phase: 'installing',
        percent: 15,
        message: 'pip で ginza + ja-ginza-electra（最上位モデル）をインストール中...',
      });
      await new Promise<void>((resolve, reject) => {
        const child = spawn(
          py.command,
          [...py.prefixArgs, '-m', 'pip', 'install', 'ginza==5.3.1', 'ja-ginza-electra==5.3.1'],
          { windowsHide: true },
        );
        activeInstallChild = child;
        let logTail = '';
        let step = 20;
        const handleChunk = (buf: Buffer) => {
          const text = buf.toString('utf8');
          logTail = (logTail + text).slice(-600);
          step = Math.min(92, step + 3);
          const lastLine = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop();
          if (lastLine) {
            onProgress?.({
              engine: 'ginza',
              phase: 'installing',
              percent: step,
              message: lastLine.slice(0, 72),
            });
          }
        };
        child.stdout.on('data', handleChunk);
        child.stderr.on('data', handleChunk);
        child.on('error', (err) => {
          activeInstallChild = null;
          reject(err);
        });
        child.on('exit', (code) => {
          activeInstallChild = null;
          if (code === 0) resolve();
          else reject(new Error(`pip install 失敗 (code=${code}): ${logTail.slice(-240)}`));
        });
      });

      refreshExtraMorphemeConfigurations(true);
      onProgress?.({
        engine: 'ginza',
        phase: 'done',
        percent: 100,
        message: 'GiNZA (ja_ginza_electra) のインストールが完了しました！',
      });
    }
  } finally {
    activeInstallAbort = null;
    activeInstallChild = null;
  }
}

export function cancelExtraMorphemeInstall() {
  activeInstallAbort?.abort();
  try {
    activeInstallChild?.kill();
  } catch {
    // 無視
  }
}

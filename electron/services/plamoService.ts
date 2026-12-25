import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PlamoModelsResult } from '../../src/shared/types';

export const DEFAULT_PLAMO_BASE_URL = 'http://127.0.0.1:11434';
const PLAMO_MODEL_MARKER = 'plamo-3-translate';
const GB = 1024 ** 3;

export interface GlossaryEntry {
  sourceLang: string;
  targetLang: string;
  source: string;
  target: string;
}

export function normalizePlamoBaseUrl(raw: string | undefined): string {
  const cleaned = (raw || DEFAULT_PLAMO_BASE_URL).trim().replace(/\/+$/, '');
  return cleaned.replace(/\/v1$/i, '');
}

export async function listPlamoModels(baseUrl: string): Promise<PlamoModelsResult> {
  const base = normalizePlamoBaseUrl(baseUrl);
  try {
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      return {
        connected: false,
        models: [],
        error: `HTTP ${res.status}: ${res.statusText || 'Ollama error'}`,
      };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = Array.from(
      new Set(
        (data.models ?? [])
          .map((m) => (typeof m.name === 'string' ? m.name.trim() : ''))
          .filter((name) => name.toLowerCase().includes(PLAMO_MODEL_MARKER)),
      ),
    );
    return { connected: true, models };
  } catch (err) {
    return {
      connected: false,
      models: [],
      error: `Could not connect to Ollama (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

function detectPlamoSize(modelName: string): number | null {
  const lower = modelName.toLowerCase();
  const specific = lower.match(/plamo-3-translate-(\d+)b/);
  if (specific) return Number(specific[1]);
  const generic = lower.match(/(?:^|[-_:])(\d+)b(?:[-_:]|$)/);
  return generic ? Number(generic[1]) : null;
}

function sizeFitsRam(size: number, totalMemBytes: number): boolean {
  if (size >= 31) return totalMemBytes >= 64 * GB;
  if (size >= 8) return totalMemBytes >= 12 * GB;
  return size <= 2;
}

export function choosePlamoModel(available: string[], totalMemBytes: number): string | null {
  const bySize = new Map<number, string>();
  for (const name of available) {
    if (!name.toLowerCase().includes(PLAMO_MODEL_MARKER)) continue;
    const size = detectPlamoSize(name);
    if (size !== null && !bySize.has(size)) {
      bySize.set(size, name);
    }
  }

  if (bySize.has(31) && totalMemBytes >= 64 * GB) return bySize.get(31)!;
  if (bySize.has(8) && totalMemBytes >= 12 * GB) return bySize.get(8)!;
  if (bySize.has(2)) return bySize.get(2)!;

  const fittingSizes = Array.from(bySize.keys())
    .filter((size) => sizeFitsRam(size, totalMemBytes))
    .sort((a, b) => b - a);
  return fittingSizes.length > 0 ? bySize.get(fittingSizes[0])! : null;
}

export function buildPlamoSystemBlock(
  sourceLang: string,
  targetLang: string,
  glossary: Array<[string, string]>,
  context?: string,
): string {
  const lines = [
    '[plamo-translate]',
    `target_lang=${targetLang}`,
    `source_lang=${sourceLang}`,
  ];
  for (const [src, dst] of glossary) {
    lines.push(`glossary=${src} => ${dst}`);
  }
  lines.push('---');
  const ctx = (context ?? '').trim();
  if (ctx) lines.push(ctx);
  return lines.join('\n');
}

export function parseGlossary(text: string): GlossaryEntry[] {
  const entries: GlossaryEntry[] = [];
  let sourceLang = '*';
  let targetLang = '*';

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const header = line.match(/^\[([^\]]*)\]$/);
    if (header) {
      const inner = header[1].trim();
      const gt = inner.indexOf('>');
      if (gt === -1) {
        sourceLang = inner || '*';
        targetLang = '*';
      } else {
        sourceLang = inner.slice(0, gt).trim() || '*';
        targetLang = inner.slice(gt + 1).trim() || '*';
      }
      continue;
    }

    const arrow = line.indexOf('=>');
    if (arrow <= 0) continue;
    const source = line.slice(0, arrow).trim();
    const target = line.slice(arrow + 2).trim();
    if (!source || !target) continue;
    entries.push({ sourceLang, targetLang, source, target });
  }

  return entries;
}

function sectionMatches(sectionLang: string, lang: string): boolean {
  return sectionLang === '*' || sectionLang.toLowerCase() === lang.toLowerCase();
}

export function glossaryFor(
  entries: GlossaryEntry[],
  sourceLang: string,
  targetLang: string,
  lineText: string,
): Array<[string, string]> {
  return entries
    .filter(
      (e) =>
        sectionMatches(e.sourceLang, sourceLang) &&
        sectionMatches(e.targetLang, targetLang) &&
        lineText.includes(e.source),
    )
    .sort((a, b) => b.source.length - a.source.length)
    .map((e) => [e.source, e.target] as [string, string]);
}

export function entrelignesGlossaryPath(userDataDir?: string): string {
  const baseDir =
    userDataDir?.trim() ||
    path.join(os.homedir(), 'Library', 'Application Support', 'entrelignes');
  return path.join(baseDir, 'glossary.txt');
}

export function localTranslateGlossaryPath(): string {
  return path.join(
    os.homedir(),
    'Library',
    'Application Support',
    'LocalTranslate',
    'glossary.txt',
  );
}

export async function loadGlossaryFile(filePath = entrelignesGlossaryPath()): Promise<GlossaryEntry[]> {
  try {
    const text = await fs.readFile(filePath, 'utf-8');
    return parseGlossary(text);
  } catch {
    return [];
  }
}

export async function loadGlossaryEntries(
  userDataDir?: string,
  legacyFilePath = localTranslateGlossaryPath(),
): Promise<GlossaryEntry[]> {
  const primary = await loadGlossaryFile(entrelignesGlossaryPath(userDataDir));
  const legacy = legacyFilePath ? await loadGlossaryFile(legacyFilePath) : [];
  if (legacy.length === 0) return primary;
  if (primary.length === 0) return legacy;
  const seen = new Set(
    primary.map(
      (e) => `${e.sourceLang.toLowerCase()}\0${e.targetLang.toLowerCase()}\0${e.source}`,
    ),
  );
  const merged = [...primary];
  for (const entry of legacy) {
    const key = `${entry.sourceLang.toLowerCase()}\0${entry.targetLang.toLowerCase()}\0${entry.source}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(entry);
    }
  }
  return merged;
}

function cleanPlamoAnswer(raw: string): string {
  return raw
    .trim()
    .replace(/(?:\s*<\|plamo:[^|>]*\|>)+\s*$/g, '')
    .trim();
}

export async function translateLinePlamo(
  baseUrl: string,
  model: string,
  text: string,
  sourceLang: string,
  targetLang: string,
  glossary: Array<[string, string]>,
  context?: string,
  signal?: AbortSignal,
): Promise<string> {
  const base = normalizePlamoBaseUrl(baseUrl);
  const systemBlock = buildPlamoSystemBlock(sourceLang, targetLang, glossary, context);
  const payload = {
    model,
    stream: false,
    keep_alive: '15m',
    options: {
      temperature: 0,
      stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
    },
    messages: [
      { role: 'system', content: systemBlock },
      { role: 'user', content: text },
    ],
  };

  const send = () =>
    fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

  let res: Response;
  try {
    res = await send();
  } catch (err) {
    if (signal?.aborted) throw err;
    res = await send();
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`PLaMo request failed (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as { message?: { content?: string } };
  const answer = cleanPlamoAnswer(data.message?.content ?? '');
  if (!answer) {
    throw new Error('PLaMo returned an empty translation.');
  }
  return answer;
}

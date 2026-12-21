import type { ScriptLine } from './types';

export function orderFromStart(total: number, startIndex?: number): number[] {
  const count = Math.max(0, Math.floor(total));
  if (count === 0) return [];
  const rawStart =
    typeof startIndex === 'number' && Number.isFinite(startIndex) ? Math.floor(startIndex) : 0;
  if (rawStart <= 0 || rawStart >= count) {
    return Array.from({ length: count }, (_, index) => index);
  }
  const out: number[] = [];
  for (let index = rawStart; index < count; index += 1) out.push(index);
  for (let index = 0; index < rawStart; index += 1) out.push(index);
  return out;
}

export function isAudioLineReady(
  line: ScriptLine | undefined,
  speechSource: 'original' | 'translation',
  translationLang: string,
): boolean {
  if (!line) return false;
  if (speechSource !== 'translation') return true;
  return Boolean(line.translations?.[translationLang]?.trim());
}

export type AudioScheduleStep =
  | { action: 'process'; position: number }
  | { action: 'wait' }
  | { action: 'skip'; positions: number[] };

export function nextAudioScheduleStep(params: {
  pending: number[];
  lines: ScriptLine[];
  speechSource: 'original' | 'translation';
  translationLang: string;
  translationRunning: boolean;
}): AudioScheduleStep {
  const { pending, lines, speechSource, translationLang, translationRunning } = params;
  if (pending.length === 0) return { action: 'skip', positions: [] };
  for (const position of pending) {
    if (isAudioLineReady(lines[position], speechSource, translationLang)) {
      return { action: 'process', position };
    }
  }
  if (translationRunning) return { action: 'wait' };
  return { action: 'skip', positions: [...pending] };
}

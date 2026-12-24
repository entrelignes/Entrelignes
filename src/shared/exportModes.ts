import type { BookExportContentMode, SubtitleMode } from './types';

export function resolveBookContentMode(
  mode: BookExportContentMode,
  translationLangs: readonly string[],
): BookExportContentMode {
  if (mode !== 'original' && translationLangs.length === 0) {
    return 'original';
  }
  return mode;
}

export function resolveSrtMode(
  mode: SubtitleMode,
  translationLangs: readonly string[],
): SubtitleMode {
  if (mode !== 'original' && translationLangs.length === 0) {
    return 'original';
  }
  return mode;
}

export function lookupOwnRecord<T>(
  record: Record<string, T> | undefined | null,
  key: string,
): T | undefined {
  if (!record) return undefined;
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

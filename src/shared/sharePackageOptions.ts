import type { BookAudioEstimate } from './types';

export interface SharePackageOptionsInput {
  languages: string[];
  includeAudio: boolean;
  audioEstimate: BookAudioEstimate | null;
  includeNotes: boolean;
  includeBookmarks: boolean;
  bookmarkCount: number;
}

export interface ResolvedSharePackageOptions {
  languages: string[];
  includeAudio: boolean;
  includeNotes: boolean;
  includeBookmarks: boolean;
}

export function resolveSharePackageOptions(
  input: SharePackageOptionsInput,
): ResolvedSharePackageOptions {
  return {
    languages: input.languages,
    includeAudio: input.includeAudio && input.audioEstimate?.files !== 0,
    includeNotes: input.includeNotes,
    includeBookmarks: input.includeBookmarks && input.bookmarkCount > 0,
  };
}

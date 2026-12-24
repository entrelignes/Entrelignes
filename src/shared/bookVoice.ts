import type { SavedBookProject, TtsVoiceSettings } from './types';

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export function isPlaybackSpeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2;
}

/**
 * The narrator of a book that is being opened. Its prepared recordings only match the voice they
 * were made with, so the book's own voice comes back, not the one used in the previous book.
 * A book that still has the factory voice never had one chosen: the present voice stays.
 */
export function voiceSettingsForBook(
  prev: TtsVoiceSettings,
  project: Pick<
    SavedBookProject,
    'engine' | 'voiceId' | 'dialogueVoiceId' | 'characterVoiceMap' | 'speedScale'
  >,
  isKnownEngine: (engine: string) => boolean,
  factory: Pick<TtsVoiceSettings, 'engine' | 'voiceId'>,
): TtsVoiceSettings {
  const hasOwnVoice =
    Boolean(project.engine) &&
    isKnownEngine(project.engine) &&
    Boolean(project.voiceId) &&
    !(project.engine === factory.engine && project.voiceId === factory.voiceId);
  if (!hasOwnVoice) {
    return {
      ...prev,
      speedScale: 1,
      characterVoiceMap:
        !project.engine || project.engine === prev.engine ? (project.characterVoiceMap ?? {}) : {},
    };
  }
  return {
    ...prev,
    engine: project.engine,
    voiceId: project.voiceId,
    dialogueVoiceId: project.dialogueVoiceId ?? null,
    speedScale: isPlaybackSpeed(project.speedScale) ? project.speedScale : 1,
    characterVoiceMap: project.characterVoiceMap ?? {},
  };
}

type BookVoiceFields = Pick<
  SavedBookProject,
  'engine' | 'voiceId' | 'dialogueVoiceId' | 'characterVoiceMap' | 'speedScale'
>;

export function bookVoiceChanged(a: BookVoiceFields, b: BookVoiceFields): boolean {
  if (a.engine !== b.engine) return true;
  if (a.voiceId !== b.voiceId) return true;
  if ((a.dialogueVoiceId ?? null) !== (b.dialogueVoiceId ?? null)) return true;
  if ((a.speedScale ?? 1) !== (b.speedScale ?? 1)) return true;
  const mapA = a.characterVoiceMap ?? {};
  const mapB = b.characterVoiceMap ?? {};
  const keysA = Object.keys(mapA);
  const keysB = Object.keys(mapB);
  if (keysA.length !== keysB.length) return true;
  return keysA.some((key) => mapA[key] !== mapB[key]);
}

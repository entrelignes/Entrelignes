import fs from 'node:fs/promises';
import os from 'node:os';
import type {
  MachineInfo,
  RecommendedTranslation,
  RecommendedVoice,
  SetupRecommendation,
} from '../../src/shared/types';

export type { MachineInfo, RecommendedTranslation, RecommendedVoice, SetupRecommendation };

export const QWEN_VOICE_GB = 2.4;
export const QWEN_TOOLS_GB = 0.6;
export const QWEN_SMALL_VOICE_GB = 1.0;
export const PLAMO_MODEL_GB = {
  '2b': 1.8,
  '8b': 5.3,
  '31b': 19,
} as const;
export const OLLAMA_APP_GB = 0.5;

export const SETUP_NOTE_KEYS = {
  notArm64: 'welcome.note.notArm64',
  lowMem: 'welcome.note.lowMem',
  dontMultitask: 'welcome.note.dontMultitask',
  lowDisk: 'welcome.note.lowDisk',
} as const;

const GIB = 1024 ** 3;
const SAFETY_MARGIN_GB = 5;

export function macosVersionFromRelease(release: string): string {
  const major = Number(String(release).split('.')[0]);
  if (!Number.isFinite(major)) return release;
  const marketing: Record<number, string> = {
    18: '10.14',
    19: '10.15',
    20: '11',
    21: '12',
    22: '13',
    23: '14',
    24: '15',
    25: '26',
  };
  return marketing[major] ?? release;
}

export async function getMachineInfo(): Promise<MachineInfo> {
  const cpus = os.cpus();
  const chip = cpus[0]?.model?.trim() || (os.arch() === 'arm64' ? 'Apple Silicon' : os.arch());
  const totalMemGB = Math.round(os.totalmem() / GIB);
  let freeDiskGB = 0;
  try {
    const stats = await fs.statfs(os.homedir());
    freeDiskGB = Math.round(((stats.bavail * stats.bsize) / GIB) * 10) / 10;
  } catch {
    freeDiskGB = 0;
  }
  return {
    arch: os.arch(),
    chip,
    totalMemGB,
    freeDiskGB,
    macosVersion: macosVersionFromRelease(os.release()),
  };
}

function voiceNeededGB(voice: RecommendedVoice): number {
  if (voice === 'qwen') return QWEN_VOICE_GB + QWEN_TOOLS_GB;
  if (voice === 'qwen-small') return QWEN_SMALL_VOICE_GB + QWEN_TOOLS_GB;
  return 0;
}

function translationNeededGB(translation: RecommendedTranslation): number {
  if (translation === 'online') return 0;
  const size = translation.slice('plamo-'.length) as keyof typeof PLAMO_MODEL_GB;
  return PLAMO_MODEL_GB[size] + OLLAMA_APP_GB;
}

const VOICE_DOWNGRADE: Record<RecommendedVoice, RecommendedVoice> = {
  qwen: 'qwen-small',
  'qwen-small': 'online',
  online: 'online',
};

const TRANSLATION_DOWNGRADE: Record<RecommendedTranslation, RecommendedTranslation> = {
  'plamo-31b': 'plamo-8b',
  'plamo-8b': 'plamo-2b',
  'plamo-2b': 'online',
  online: 'online',
};

export function recommendSetup(info: MachineInfo): SetupRecommendation {
  if (info.arch !== 'arm64') {
    return {
      voice: 'online',
      translation: 'online',
      notes: [SETUP_NOTE_KEYS.notArm64],
    };
  }

  const notes: string[] = [];
  let voice: RecommendedVoice;
  let translation: RecommendedTranslation;

  if (info.totalMemGB <= 8) {
    voice = 'online';
    translation = 'online';
    notes.push(SETUP_NOTE_KEYS.lowMem);
  } else if (info.totalMemGB <= 23) {
    voice = 'qwen';
    translation = 'plamo-8b';
    notes.push(SETUP_NOTE_KEYS.dontMultitask);
  } else if (info.totalMemGB <= 63) {
    voice = 'qwen';
    translation = 'plamo-8b';
  } else {
    voice = 'qwen';
    translation = 'plamo-31b';
  }

  const needed = () => voiceNeededGB(voice) + translationNeededGB(translation);
  if (needed() > 0 && info.freeDiskGB < needed() + SAFETY_MARGIN_GB) {
    let downgraded = false;
    while (needed() > 0 && info.freeDiskGB < needed() + SAFETY_MARGIN_GB) {
      if (translation !== 'online') {
        translation = TRANSLATION_DOWNGRADE[translation];
        downgraded = true;
      } else if (voice !== 'online') {
        voice = VOICE_DOWNGRADE[voice];
        downgraded = true;
      } else {
        break;
      }
    }
    if (downgraded) notes.push(SETUP_NOTE_KEYS.lowDisk);
  }

  return { voice, translation, notes };
}

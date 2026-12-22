import type { PracticeMode } from './types';

/** Number of times each sentence is played in "Repeat after me" mode (0 = off). */
export function practiceRepeats(mode: PracticeMode): number {
  return mode === 'gap3' ? 3 : mode === 'gap2' ? 2 : mode === 'gap1' ? 1 : 0;
}

/** Pause after a spoken line: about 1.1 x its duration + 0.3 s, at least 1 s. */
export function repeatPauseMs(durationSeconds: number, playbackRate = 1): number {
  const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const duration =
    Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  const spokenMs = (duration * 1000) / rate;
  return Math.max(1000, Math.round(spokenMs * 1.1) + 300);
}

export type RepeatPhase = 'after-line' | 'after-pause';
export type RepeatStep = 'pause' | 'playAgain' | 'nextLine' | 'stop';

export interface RepeatStepInput {
  /** Number of times the current sentence should be played (0 = normal playback). */
  repeatCount: number;
  /** The pass that was just completed (1-based). */
  pass: number;
  continuous: boolean;
  hasNext: boolean;
  /** False for chapter headings and lines without speakable text. */
  practiceable: boolean;
  phase: RepeatPhase;
}

/**
 * Decides what comes next after a line or after the "your turn" pause:
 * pause for the reader, play the line again, advance to the next line, or stop.
 */
export function nextRepeatStep(input: RepeatStepInput): RepeatStep {
  const { repeatCount, pass, continuous, hasNext, practiceable, phase } = input;
  const active = practiceable && repeatCount > 0;
  if (!active) {
    return continuous && hasNext ? 'nextLine' : 'stop';
  }
  if (phase === 'after-line') return 'pause';
  if (pass < repeatCount) return 'playAgain';
  return continuous && hasNext ? 'nextLine' : 'stop';
}

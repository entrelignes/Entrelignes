import { describe, expect, it } from 'vitest';
import { nextRepeatStep, practiceRepeats, repeatPauseMs } from './repeatPractice';

describe('practiceRepeats', () => {
  it('maps the setting to the number of passes', () => {
    expect(practiceRepeats('off')).toBe(0);
    expect(practiceRepeats('gap1')).toBe(1);
    expect(practiceRepeats('gap2')).toBe(2);
    expect(practiceRepeats('gap3')).toBe(3);
  });
});

describe('repeatPauseMs', () => {
  it('waits 1.1 x the spoken line plus 0.3 s, with a 1 s minimum', () => {
    expect(repeatPauseMs(2)).toBe(2500);
    expect(repeatPauseMs(0.1)).toBe(1000);
    expect(repeatPauseMs(0)).toBe(1000);
  });

  it('takes the playback speed into account', () => {
    expect(repeatPauseMs(2, 2)).toBe(1400);
    expect(repeatPauseMs(2, 0.5)).toBe(4700);
    expect(repeatPauseMs(2, 0)).toBe(2500);
  });
});

describe('nextRepeatStep', () => {
  it('plays a sentence again after the pause until N passes are done', () => {
    expect(
      nextRepeatStep({
        repeatCount: 3,
        pass: 1,
        continuous: true,
        hasNext: true,
        practiceable: true,
        phase: 'after-line',
      }),
    ).toBe('pause');
    expect(
      nextRepeatStep({
        repeatCount: 3,
        pass: 1,
        continuous: true,
        hasNext: true,
        practiceable: true,
        phase: 'after-pause',
      }),
    ).toBe('playAgain');
    expect(
      nextRepeatStep({
        repeatCount: 3,
        pass: 3,
        continuous: true,
        hasNext: true,
        practiceable: true,
        phase: 'after-pause',
      }),
    ).toBe('nextLine');
  });

  it('stops after the last pause for a single-line repeat or at the end of the book', () => {
    expect(
      nextRepeatStep({
        repeatCount: 2,
        pass: 2,
        continuous: false,
        hasNext: true,
        practiceable: true,
        phase: 'after-pause',
      }),
    ).toBe('stop');
    expect(
      nextRepeatStep({
        repeatCount: 2,
        pass: 2,
        continuous: true,
        hasNext: false,
        practiceable: true,
        phase: 'after-pause',
      }),
    ).toBe('stop');
  });

  it('never pauses for normal playback, chapter headings or unspeakable lines', () => {
    expect(
      nextRepeatStep({
        repeatCount: 0,
        pass: 1,
        continuous: true,
        hasNext: true,
        practiceable: true,
        phase: 'after-line',
      }),
    ).toBe('nextLine');
    expect(
      nextRepeatStep({
        repeatCount: 3,
        pass: 1,
        continuous: true,
        hasNext: true,
        practiceable: false,
        phase: 'after-line',
      }),
    ).toBe('nextLine');
    expect(
      nextRepeatStep({
        repeatCount: 0,
        pass: 1,
        continuous: true,
        hasNext: false,
        practiceable: true,
        phase: 'after-line',
      }),
    ).toBe('stop');
    expect(
      nextRepeatStep({
        repeatCount: 2,
        pass: 1,
        continuous: false,
        hasNext: true,
        practiceable: true,
        phase: 'after-line',
      }),
    ).toBe('pause');
  });
});

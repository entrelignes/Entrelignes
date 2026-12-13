import { describe, expect, it } from 'vitest';
import {
  lookupLearnerPitchForToken,
  lookupLearnerWord,
  pitchHeights,
} from './learnerDict';

describe('lookupLearnerWord の読みだけ照合', () => {
  it('漢字の語は読みだけで別語に当てない（佐藤→砂糖）', () => {
    expect(lookupLearnerWord('佐藤', 'さとう')).toBeNull();
    expect(lookupLearnerWord('大谷', 'おおや')).toBeNull();
  });

  it('かな表記の語は読みで引ける', () => {
    expect(lookupLearnerWord('さとう', 'さとう')?.gloss).toContain('sugar');
  });

  it('表記+読みの一致を優先する（心 こころ／しん）', () => {
    expect(lookupLearnerWord('心', 'こころ')?.pitch).toBe(3);
    expect(lookupLearnerWord('心', 'しん')?.pitch).toBe(1);
  });
});

describe('lookupLearnerPitchForToken', () => {
  it('表記+読みが完全一致すればアクセントを返す', () => {
    expect(lookupLearnerPitchForToken({ surface: '心', hiragana: 'こころ' })).toEqual({
      surface: '心',
      reading: 'こころ',
      pitch: 3,
    });
    expect(lookupLearnerPitchForToken({ surface: '橋', hiragana: 'はし' })?.pitch).toBe(2);
  });

  it('人名など辞書に無い語には付けない（読みだけでは引かない）', () => {
    expect(lookupLearnerPitchForToken({ surface: '佐藤', hiragana: 'さとう' })).toBeNull();
    expect(lookupLearnerPitchForToken({ surface: '邪智暴虐', hiragana: 'じゃちぼうぎゃく' })).toBeNull();
  });

  it('完全一致した行にアクセントが無ければ読み違いの行で代用しない（今日 こんじつ）', () => {
    expect(lookupLearnerPitchForToken({ surface: '今日', hiragana: 'こんじつ' })).toBeNull();
    expect(lookupLearnerPitchForToken({ surface: '今日', hiragana: 'きょう' })?.pitch).toBe(1);
  });

  it('活用形は辞書形で引く（渡って→渡る、baseReading なしでも語幹が合えば可）', () => {
    expect(
      lookupLearnerPitchForToken({ surface: '渡っ', hiragana: 'わたっ', baseForm: '渡る' }),
    ).toEqual({ surface: '渡る', reading: 'わたる', pitch: 0 });
    expect(
      lookupLearnerPitchForToken({
        surface: '美しかっ',
        hiragana: 'うつくしかっ',
        baseForm: '美しい',
        baseReading: 'うつくしい',
      })?.pitch,
    ).toBe(4);
  });

  it('読み違いの辞書形には付けない（行か ゆか→行く いく）', () => {
    expect(
      lookupLearnerPitchForToken({ surface: '行か', hiragana: 'ゆか', baseForm: '行く' }),
    ).toBeNull();
    expect(
      lookupLearnerPitchForToken({ surface: '行っ', hiragana: 'いっ', baseForm: '行く' })?.pitch,
    ).toBe(0);
  });
});

describe('pitchHeights', () => {
  it('平板・頭高・中高の高低', () => {
    expect(pitchHeights('わたる', 0)).toEqual([false, true, true]);
    expect(pitchHeights('きょう', 1)).toEqual([true, false]);
    expect(pitchHeights('こころ', 3)).toEqual([false, true, true]);
    expect(pitchHeights('はし', 2)).toEqual([false, true]);
  });
});

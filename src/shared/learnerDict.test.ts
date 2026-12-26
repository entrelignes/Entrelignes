import { describe, expect, it } from 'vitest';
import {
  dictionaryFormLabel,
  lookupLearnerPitchForToken,
  lookupLearnerWord,
  lookupLearnerWordForToken,
  lookupMeaningForToken,
  pitchHeights,
  setMoreJapaneseWords,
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

describe('lookupLearnerWordForToken', () => {
  it('助動詞・助詞は文法グロスを返す（た → past tense）', () => {
    expect(
      lookupLearnerWordForToken({ surface: 'た', hiragana: 'た', pos: '助動詞' })?.gloss,
    ).toBe('past tense');
  });

  it('動詞の活用形は辞書形を優先して引く（い → いる、胃 ではない）', () => {
    const info = lookupLearnerWordForToken({
      surface: 'い',
      hiragana: 'い',
      baseForm: 'いる',
      pos: '動詞',
    });
    expect(info?.gloss).not.toContain('stomach');
    expect(info?.gloss).toContain('be');
  });

  it('進ん → 進む（advance）と辞書形ラベル', () => {
    const token = { surface: '進ん', hiragana: 'すすん', baseForm: '進む', pos: '動詞' };
    expect(lookupLearnerWordForToken(token)?.gloss).toContain('advance');
    expect(dictionaryFormLabel(token)).toBe('進む（すすむ）');
  });

  it('まし → ます は polite verb ending', () => {
    expect(
      lookupLearnerWordForToken({ surface: 'まし', hiragana: 'まし', baseForm: 'ます', pos: '助動詞' })
        ?.gloss,
    ).toBe('polite verb ending');
  });

  it('未知の助詞は null（一般辞書に落ちない）', () => {
    expect(lookupLearnerWordForToken({ surface: 'がな', hiragana: 'がな', pos: '助詞' })).toBeNull();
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

describe('words written in kana, and the longer list', () => {
  it('finds a verb written in kana by its dictionary form', () => {
    expect(lookupLearnerWordForToken({ surface: 'かつい', hiragana: 'かつい', baseForm: 'かつぐ', pos: '動詞' })?.key).toBe('担ぐ【かつぐ】');
    expect(lookupLearnerWordForToken({ surface: 'まわっ', hiragana: 'まわっ', baseForm: 'まわる', pos: '動詞' })?.key).toContain('【まわる】');
  });
  it('finds a word written half in kana', () => {
    expect(lookupLearnerWordForToken({ surface: '黄いろ', hiragana: 'きいろ', pos: '名詞' })?.key).toBe('黄色【きいろ】');
  });
  it('uses the longer list only for meanings, and not for a single character read otherwise', () => {
    const bear = { surface: '白熊', hiragana: 'しろくま', pos: '名詞' };
    expect(lookupMeaningForToken(bear)).toBeNull();
    setMoreJapaneseWords({
      '白熊【しろくま】': 'polar bear',
      '切り上げる【きりあげる】': 'to cut short',
      '入牢【にゅうろう】': 'imprisonment',
      '居【きょ】': 'residence',
    });
    expect(lookupMeaningForToken(bear)?.gloss).toBe('polar bear');
    expect(lookupLearnerWordForToken(bear)).toBeNull();
    expect(lookupMeaningForToken({ surface: '切りあげよ', hiragana: 'きりあげよ', baseForm: '切りあげる', pos: '動詞' })?.gloss).toBe('to cut short');
    expect(lookupMeaningForToken({ surface: '入ろう', hiragana: 'にゅうろう', pos: '動詞' })?.gloss).not.toBe('imprisonment');
    expect(lookupMeaningForToken({ surface: '居', hiragana: 'い', pos: '名詞' })).toBeNull();
    setMoreJapaneseWords({});
  });
});

import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from './types';
import {
  buildDictionaryShareUrl,
  exportDictionaryToCsv,
  exportDictionaryToJson,
  parseImportedDictionary,
} from './dictionaryIO';

describe('dictionaryIO', () => {
  const sample: DictionaryEntry[] = [
    { id: '1', surface: '吾輩', reading: 'わがはい' },
    { id: '2', surface: 'メロス', reading: '', romaji: 'Melos' },
    { id: '3', surface: '夏目漱石', reading: 'なつめそうせき', romaji: 'Natsume Soseki' },
  ];

  it('CSV へエクスポートしてそのままインポート復元できる', () => {
    const csv = exportDictionaryToCsv(sample);
    expect(csv.startsWith('\uFEFFsurface,reading,romaji')).toBe(true);
    const parsed = parseImportedDictionary(csv);
    expect(parsed).toEqual([
      { surface: '吾輩', reading: 'わがはい' },
      { surface: 'メロス', reading: '', romaji: 'Melos' },
      { surface: '夏目漱石', reading: 'なつめそうせき', romaji: 'Natsume Soseki' },
    ]);
  });

  it('JSON へエクスポートしてそのままインポート復元できる', () => {
    const json = exportDictionaryToJson(sample);
    const parsed = parseImportedDictionary(json);
    expect(parsed).toEqual([
      { surface: '吾輩', reading: 'わがはい' },
      { surface: 'メロス', reading: '', romaji: 'Melos' },
      { surface: '夏目漱石', reading: 'なつめそうせき', romaji: 'Natsume Soseki' },
    ]);
  });

  it('TSV 形式・コメント行・日本語ヘッダーも正しくパースできる', () => {
    const tsv = [
      '# 青空文庫 読み辞書',
      '表記\t読み\tローマ字',
      '羅生門\tらしょうもん\tRashomon',
      '下人\tげにん',
    ].join('\n');
    const parsed = parseImportedDictionary(tsv);
    expect(parsed).toEqual([
      { surface: '羅生門', reading: 'らしょうもん', romaji: 'Rashomon' },
      { surface: '下人', reading: 'げにん' },
    ]);
  });

  it('GitHub投稿のMarkdownコードブロック付きテキストから辞書を抽出し、投稿URLも正しく生成できる', () => {
    const share = buildDictionaryShareUrl(sample, { bookTitle: '走れメロス', locale: 'ja' });
    expect(share.truncated).toBe(false);
    expect(share.url).toContain('Entrelignes/issues/new?');

    const urlObj = new URL(share.url);
    expect(urlObj.searchParams.get('title')).toBe('[Dictionary] 【走れメロス】ユーザー辞書（3語）');
    const body = urlObj.searchParams.get('body') ?? '';
    const parsed = parseImportedDictionary(body);
    expect(parsed).toHaveLength(3);
    expect(parsed[1]).toEqual({ surface: 'メロス', reading: '', romaji: 'Melos' });
  });

  it('「#」で始まる言葉やタブを含む言葉も、書き出し→取り込みで失われない', () => {
    const entries: DictionaryEntry[] = [
      { id: '1', surface: '#1', reading: 'いち' },
      { id: '2', surface: 'a	b', reading: 'えーびー' },
      { id: '3', surface: '吾輩', reading: 'わがはい' },
    ];
    const parsed = parseImportedDictionary(exportDictionaryToCsv(entries));
    expect(parsed).toEqual([
      { surface: '#1', reading: 'いち' },
      { surface: 'a	b', reading: 'えーびー' },
      { surface: '吾輩', reading: 'わがはい' },
    ]);
  });
});

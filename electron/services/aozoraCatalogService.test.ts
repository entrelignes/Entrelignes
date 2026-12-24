import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  browseAuthorsItems,
  browseWorksItems,
  getKanaInitial,
  getWorksByAuthorItems,
  parseAozoraCatalogCsv,
  parseCsvRows,
  searchCatalogItems,
  syncAozoraCatalog,
} from './aozoraCatalogService';

const SAMPLE_CSV = `作品ID,作品名,作品名読み,ソート用読み,副題,副題読み,原題,初出,分類番号,文字遣い種別,作品著作権フラグ,公開日,最終更新日,図書カードURL,人物ID,姓,名,姓読み,名読み,姓読みソート用,名読みソート用,姓ローマ字,名ローマ字,役割フラグ,生年月日,没年月日,人物著作権フラグ,底本名1,底本出版社名1,底本初版発行年1,入力に使用した版1,校正に使用した版1,底本の親本名1,底本の親本出版社名1,底本の親本初版発行年1,底本名2,底本出版社名2,底本初版発行年2,入力に使用した版2,校正に使用した版2,底本の親本名2,底本の親本出版社名2,底本の親本初版発行年2,入力者,校正者,テキストファイルURL,テキストファイル最終更新日,テキストファイル符号化方式,テキストファイル文字集合,テキストファイル修正回数,XHTML/HTMLファイルURL,XHTML/HTMLファイル最終更新日,XHTML/HTMLファイル符号化方式,XHTML/HTMLファイル文字集合,XHTML/HTMLファイル修正回数
001567,走れメロス,はしれめろす,はしれめろす,,,,,,新字新仮名,なし,2000-01-01,2010-01-01,https://www.aozora.gr.jp/cards/000035/card1567.html,000035,太宰,治,だざい,おさむ,たさい,おさむ,Dazai,Osamu,著者,,,,,,,,,,,,,,,,,,,,,,https://www.aozora.gr.jp/cards/000035/files/1567_ruby_4948.zip,,,,,https://www.aozora.gr.jp/cards/000035/files/1567_14913.html,,,,
000127,羅生門,らしょうもん,らしようもん,,,,,,旧字旧仮名,なし,2000-01-01,2010-01-01,https://www.aozora.gr.jp/cards/000879/card127.html,000879,芥川,竜之介,あくたがわ,りゅうのすけ,あくたかわ,りゆうのすけ,Akutagawa,Ryunosuke,著者,,,,,,,,,,,,,,,,,,,,,,https://www.aozora.gr.jp/cards/000879/files/127_ruby_150.zip,,,,,https://www.aozora.gr.jp/cards/000879/files/127_15260.html,,,,
000566,黒猫,くろねこ,くろねこ,,,The Black Cat,,,新字新仮名,なし,2000-01-01,2010-01-01,https://www.aozora.gr.jp/cards/000094/card566.html,000094,ポー,エドガー・アラン,ぽー,えどがーあらん,ほお,えとかああらん,Poe,Edgar Allan,著者,,,,,,,,,,,,,,,,,,,,,,,,,,,https://www.aozora.gr.jp/cards/000094/files/566_14900.html,,,,
099999,著作権あり作品,ちょさくけんあり,,,,,,,新字新仮名,あり,2000-01-01,2010-01-01,https://www.aozora.gr.jp/cards/999999/card999999.html,999999,現代,作家,げんだい,さっか,けんたい,さつか,Gendai,Sakka,著者,,,,,,,,,,,,,,,,,,,,,,,,,,,https://www.aozora.gr.jp/cards/999999/files/999999.html,,,,
`;

describe('aozoraCatalogService', () => {
  it('ダブルクォートを含むCSV行を正しくパースできる', () => {
    const rows = parseCsvRows('a,"b,c","d""e"\n1,2,3');
    expect(rows).toEqual([
      ['a', 'b,c', 'd"e'],
      ['1', '2', '3'],
    ]);
  });

  it('青空文庫CSVをパースして作品メタデータ・公式ローマ字・原題を抽出できる', () => {
    const items = parseAozoraCatalogCsv(SAMPLE_CSV);
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      workId: '001567',
      title: '走れメロス',
      titleRomaji: 'Hashiremerosu',
      author: '太宰 治',
      authorRomaji: 'Dazai Osamu',
      orthography: '新字新仮名',
      copyrighted: false,
      xhtmlUrl: 'https://www.aozora.gr.jp/cards/000035/files/1567_14913.html',
    });
    // 外国人作家は公式CSVの原語スペルと原題をそのまま保持
    expect(items[2]).toMatchObject({
      workId: '000566',
      title: '黒猫',
      titleRomaji: 'The Black Cat',
      author: 'ポー エドガー・アラン',
      authorRomaji: 'Poe Edgar Allan',
    });
  });

  it('読み仮名・カタカナ・ローマ字検索と著作権/新字新仮名フィルタが正しく動く', () => {
    const items = parseAozoraCatalogCsv(SAMPLE_CSV);

    // ひらがな読みで著者検索
    const byAuthor = searchCatalogItems(items, { keyword: 'だざい' });
    expect(byAuthor.items.map((i) => i.title)).toEqual(['走れメロス']);

    // ローマ字で日本人作家・外国人作家・原題検索
    expect(searchCatalogItems(items, { keyword: 'dazai' }).items.map((i) => i.title)).toEqual([
      '走れメロス',
    ]);
    expect(searchCatalogItems(items, { keyword: 'poe' }).items.map((i) => i.title)).toEqual([
      '黒猫',
    ]);
    expect(searchCatalogItems(items, { keyword: 'black cat' }).items.map((i) => i.title)).toEqual([
      '黒猫',
    ]);

    // カタカナで作品検索
    const byKana = searchCatalogItems(items, { keyword: 'ラショウモン' });
    expect(byKana.items.map((i) => i.title)).toEqual(['羅生門']);

    // デフォルトで著作権あり作品は除外
    const allPublic = searchCatalogItems(items, { keyword: '' });
    expect(allPublic.totalMatched).toBe(3);

    // 新字新仮名フィルタ
    const modernOnly = searchCatalogItems(items, { keyword: '', onlyModernKana: true });
    expect(modernOnly.items.map((i) => i.title)).toEqual(['走れメロス', '黒猫']);
  });

  it('50音インデックス（濁音正規化・作家別・作品別）が正しく機能する', () => {
    expect(getKanaInitial('だざいおさむ')).toBe('た');
    expect(getKanaInitial('パンドラ')).toBe('は');
    expect(getKanaInitial('ABC')).toBe('その他');

    const items = parseAozoraCatalogCsv(SAMPLE_CSV);
    const authorsTa = browseAuthorsItems(items, { initial: 'た' });
    expect(authorsTa).toHaveLength(1);
    expect(authorsTa[0].author).toBe('太宰 治');

    const dazaiWorks = getWorksByAuthorItems(items, { author: '太宰 治' });
    expect(dazaiWorks.map((w) => w.title)).toEqual(['走れメロス']);

    const worksHa = browseWorksItems(items, { initial: 'は' });
    expect(worksHa.total).toBe(1);
    expect(worksHa.items[0].title).toBe('走れメロス');
  });

  it('aborts oversized streamed catalog ZIP without buffering the full body', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aozora-catalog-test-'));
    try {
      let chunksServed = 0;
      const chunk = new Uint8Array(1024 * 1024); // 1 MB
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksServed += 1;
          if (chunksServed > 160) {
            controller.close();
            return;
          }
          controller.enqueue(chunk);
        },
      });
      vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, { status: 200 })));
      await expect(
        syncAozoraCatalog(dir, true, { lookup: async () => ['93.184.216.34'] }),
      ).rejects.toThrow(/大きすぎ/);
      expect(chunksServed).toBeLessThan(145);
    } finally {
      vi.restoreAllMocks();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

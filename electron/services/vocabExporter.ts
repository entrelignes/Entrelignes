import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  VocabAnkiExportRequest,
  VocabAnkiExportResult,
  VocabEntry,
} from '../../src/shared/types';
import { synthesizeSpeech, type TtsServiceAuth } from './ttsService';

const TSV_FILE_NAME = 'Entrelignes_vocab.tsv';
const MEDIA_DIR_NAME = 'Entrelignes_vocab_media';

/** TSV の1マスに入れる文字列: タブ・改行は区切りを壊すので空白にする */
function tsvField(value: string | undefined): string {
  return (value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
}

/** 音声ファイル名に使えるよう、ID から英数字以外を取り除く */
function audioFileName(entry: VocabEntry): string {
  const safeId = entry.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || 'entry';
  return `entrelignes_${safeId}.wav`;
}

/**
 * Anki に読み込める TSV（ヘッダ付き）と、例文の読み上げ音声を書き出す。
 * 列: 語 / 読み / 意味 / 例文 / 翻訳 / 音声 / 出典
 * 音声は [sound:ファイル名] の形で入れる。音声ファイルは Anki の collection.media へコピーして使う。
 */
export async function exportVocabForAnki(
  req: VocabAnkiExportRequest,
  auth?: TtsServiceAuth,
  onProgress?: (done: number, total: number) => void,
): Promise<VocabAnkiExportResult> {
  if (!Array.isArray(req.entries) || req.entries.length === 0) {
    throw new Error('単語帳が空です。');
  }
  await fs.mkdir(req.outputDir, { recursive: true });

  const mediaDir = req.audio ? path.join(req.outputDir, MEDIA_DIR_NAME) : null;
  if (mediaDir) await fs.mkdir(mediaDir, { recursive: true });

  let audioCount = 0;
  let audioFailed = 0;
  const rows: string[] = [];
  const total = req.entries.length;

  for (let i = 0; i < total; i++) {
    const entry = req.entries[i];
    let soundField = '';
    const speech = (entry.sentenceSpeech || entry.sentence || '').trim();
    if (mediaDir && req.audio && speech) {
      const fileName = audioFileName(entry);
      try {
        const res = await synthesizeSpeech({ ...req.audio, text: speech }, auth);
        await fs.writeFile(path.join(mediaDir, fileName), Buffer.from(res.audioBase64, 'base64'));
        soundField = `[sound:${fileName}]`;
        audioCount++;
      } catch {
        // 1件の失敗で全体を止めない（音声なしのカードとして書き出す）
        audioFailed++;
      }
    }
    const source = entry.bookAuthor
      ? `${entry.bookTitle}（${entry.bookAuthor}）`
      : entry.bookTitle;
    rows.push(
      [
        tsvField(entry.surface),
        tsvField(entry.reading),
        tsvField(entry.meaning),
        tsvField(entry.sentence),
        tsvField(entry.translation),
        soundField,
        tsvField(source),
      ].join('\t'),
    );
    onProgress?.(i + 1, total);
  }

  const header = [
    '#separator:tab',
    '#html:false',
    '#columns:語\t読み\t意味\t例文\t翻訳\t音声\t出典',
  ];
  const tsvFile = path.join(req.outputDir, TSV_FILE_NAME);
  const tmp = `${tsvFile}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${[...header, ...rows].join('\n')}\n`, 'utf-8');
  await fs.rename(tmp, tsvFile);

  return { tsvFile, mediaDir, audioCount, audioFailed };
}

import React, { useState } from 'react';
import { BookMarked, Download, Loader2, Trash2, Volume2, X } from 'lucide-react';
import type { VocabEntry } from '@shared/types';
import { lookupLearnerWord } from '@shared/learnerDict';
import { PitchAccentView } from './PitchAccentView';
import { useI18n } from '../i18n';
import { usePersistedState } from '../persistedState';
import { displayedAuthor } from '../authorDisplay';

interface VocabModalProps {
  open: boolean;
  onClose: () => void;
  entries: VocabEntry[];
  onUpdateEntry: (id: string, patch: Partial<Pick<VocabEntry, 'reading' | 'meaning' | 'pitch' | 'jlpt'>>) => void;
  onRemoveEntry: (id: string) => void;
  onClearAll: () => void;
  onPlaySentence: (entry: VocabEntry) => Promise<void>;
  onExportAnki: (withAudio: boolean) => Promise<string | null>;
}

/**
 * 学習者向けの単語帳。本文の右クリック「単語帳に追加」で集めた語を見直し、
 * 意味を書き込み、Anki（暗記カードのアプリ）に取り込める形で書き出す。
 */
export const VocabModal: React.FC<VocabModalProps> = ({
  open,
  onClose,
  entries,
  onUpdateEntry,
  onRemoveEntry,
  onClearAll,
  onPlaySentence,
  onExportAnki,
}) => {
  const { locale, t } = useI18n();
  const tl = (ja: string, en: string) => (locale === 'ja' ? ja : en);
  const [withAudio, setWithAudio] = usePersistedState('aozora-voice:vocab-export-audio', true);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  if (!open) return null;

  const handleExport = async () => {
    setExporting(true);
    setExportMessage(null);
    try {
      const message = await onExportAnki(withAudio);
      if (message) setExportMessage(message);
    } finally {
      setExporting(false);
    }
  };

  const handlePlay = async (entry: VocabEntry) => {
    setPlayingId(entry.id);
    try {
      await onPlaySentence(entry);
    } finally {
      setPlayingId(null);
    }
  };

  const handleClearAll = () => {
    if (
      window.confirm(
        tl(
          `単語帳の${entries.length}語をすべて削除しますか？（元に戻せません）`,
          `Delete all ${entries.length} words from the list? This cannot be undone.`,
        ),
      )
    ) {
      onClearAll();
    }
  };

  // 読みを直し終えたら、意味がまだ空のときだけ学習者辞書で意味・アクセント・JLPT を補う
  // （自分で書いた意味は上書きしない）
  // アクセント・JLPT は読みに合わせて引き直す（読みを直したのに古い図が残らないように）
  const handleReadingBlur = (entry: VocabEntry) => {
    const info = lookupLearnerWord(entry.surface, entry.reading || undefined);
    const patch: Partial<Pick<VocabEntry, 'meaning' | 'pitch' | 'jlpt'>> = {
      pitch: info?.pitch ?? null,
      jlpt: info?.jlpt ?? null,
    };
    if (info && !entry.meaning.trim()) patch.meaning = info.gloss;
    if (
      patch.pitch === (entry.pitch ?? null) &&
      patch.jlpt === (entry.jlpt ?? null) &&
      patch.meaning === undefined
    ) {
      return;
    }
    onUpdateEntry(entry.id, patch);
  };

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
              <BookMarked className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {tl('単語帳', 'Vocabulary list')}
              </h3>
              <p className="text-[11px] text-slate-400">
                {tl(
                  `${entries.length}語 ・ 本文の語を選んで右クリック →「単語帳に追加」で増やせます`,
                  `${entries.length} words · Select text and right-click → "Add to vocabulary list"`,
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4 text-xs">
          {entries.length === 0 ? (
            <p className="py-8 text-center leading-relaxed text-slate-400">
              {tl(
                'まだ単語がありません。本文で覚えたい語を選び、右クリックして「単語帳に追加」を押してください。',
                'No words yet. Select a word in the text, right-click and choose "Add to vocabulary list".',
              )}
            </p>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-slate-100">{entry.surface}</span>
                  <input
                    type="text"
                    value={entry.reading}
                    onChange={(e) => onUpdateEntry(entry.id, { reading: e.target.value })}
                    onBlur={() => handleReadingBlur(entry)}
                    placeholder={tl('読み', 'Reading')}
                    className="w-40 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-indigo-200 focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      disabled={playingId !== null}
                      onClick={() => void handlePlay(entry)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-40"
                      title={tl('例文を読み上げる', 'Play the sentence')}
                    >
                      {playingId === entry.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveEntry(entry.id)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                      title={tl('削除', 'Delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {(entry.jlpt != null || (entry.pitch != null && entry.reading)) && (
                  <div className="flex flex-wrap items-end gap-2">
                    {entry.jlpt != null && (
                      <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                        {t('vocab.jlptLabel')} N{entry.jlpt}
                      </span>
                    )}
                    {entry.pitch != null && entry.reading && (
                      <span className="inline-flex items-end gap-1.5">
                        <PitchAccentView reading={entry.reading} pitch={entry.pitch} className="text-[10px]" />
                        <span className="text-[10px] text-slate-500">
                          {t('vocab.pitchLabel')} {entry.pitch}
                        </span>
                      </span>
                    )}
                  </div>
                )}
                <input
                  type="text"
                  value={entry.meaning}
                  onChange={(e) => onUpdateEntry(entry.id, { meaning: e.target.value })}
                  placeholder={tl('意味・メモ（自分で書けます）', 'Meaning / notes')}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <p className="leading-relaxed text-slate-300">{entry.sentence}</p>
                {entry.translation && (
                  <p className="leading-relaxed text-sky-300/80">{entry.translation}</p>
                )}
                <p className="text-[10px] text-slate-500">
                  {entry.bookTitle}
                  {entry.bookAuthor ? `（${displayedAuthor(entry.bookAuthor, t)}）` : ''}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="space-y-2 border-t border-slate-800 bg-slate-950/50 px-5 py-3.5 text-xs">
          <p className="leading-relaxed text-slate-400">
            {tl(
              'Anki 用の書き出し: 選んだフォルダに Entrelignes_vocab.tsv を作ります。Anki の「ファイル → 読み込む」で読み込めます。例文の音声は Entrelignes_vocab_media フォルダに入るので、中身を Anki の collection.media フォルダにコピーしてください。',
              'Anki export creates Entrelignes_vocab.tsv in the chosen folder (Anki: File → Import). Sentence audio goes to the Entrelignes_vocab_media folder; copy its contents into Anki’s collection.media folder.',
            )}
          </p>
          {exportMessage && <p className="text-emerald-300">{exportMessage}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={withAudio}
                disabled={exporting}
                onChange={(e) => setWithAudio(e.target.checked)}
                className="accent-emerald-500"
              />
              {tl('例文の音声も書き出す（今の声で読み上げます）', 'Include sentence audio (current voice)')}
            </label>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                disabled={exporting || entries.length === 0}
                onClick={handleClearAll}
                className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 disabled:opacity-50"
              >
                {tl('すべて削除', 'Delete all')}
              </button>
              <button
                type="button"
                disabled={exporting || entries.length === 0}
                onClick={() => void handleExport()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {tl('Anki 用に書き出す', 'Export for Anki')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

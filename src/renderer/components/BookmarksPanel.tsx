import React, { useMemo, useState } from 'react';
import { Bookmark as BookmarkIcon, Check, Pencil, Trash2, X } from 'lucide-react';
import {
  BOOKMARK_COLORS,
  BOOKMARK_COLOR_HEX,
  BOOKMARK_NOTE_MAX,
  displayMachineName,
  resolveBookmarkLine,
  type Bookmark,
  type BookmarkColor,
  type ReadingPosition,
} from '@shared/bookmarks';
import type { AozoraDocument } from '@shared/types';
import { useI18n, type MessageKey } from '../i18n';

const COLOR_LABEL_KEYS: Record<BookmarkColor, MessageKey> = {
  red: 'bookmarks.colorRed',
  orange: 'bookmarks.colorOrange',
  green: 'bookmarks.colorGreen',
  blue: 'bookmarks.colorBlue',
  purple: 'bookmarks.colorPurple',
};

interface BookmarksPanelProps {
  document: AozoraDocument;
  bookmarks: Bookmark[];
  positions: ReadingPosition[];
  onClose: () => void;
  onGoToLine: (lineIndex: number) => void;
  onSaveBookmark: (bookmark: Bookmark) => Promise<Bookmark> | void;
  onDeleteBookmark: (id: string) => void;
}

export const BookmarksPanel: React.FC<BookmarksPanelProps> = ({
  document,
  bookmarks,
  positions,
  onClose,
  onGoToLine,
  onSaveBookmark,
  onDeleteBookmark,
}) => {
  const { locale, t } = useI18n();
  const [colorFilter, setColorFilter] = useState<'all' | BookmarkColor>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNote, setEditNote] = useState('');
  const [editColor, setEditColor] = useState<BookmarkColor>('red');
  const [savingId, setSavingId] = useState<string | null>(null);

  const activeBookmarks = useMemo(
    () =>
      bookmarks
        .filter((bookmark) => !bookmark.deleted && bookmark.bookId === document.id)
        .map((bookmark) => ({
          bookmark,
          lineIndex: resolveBookmarkLine(bookmark, document.lines),
        }))
        .sort(
          (a, b) =>
            a.lineIndex - b.lineIndex ||
            a.bookmark.createdAt.localeCompare(b.bookmark.createdAt),
        ),
    [bookmarks, document],
  );

  const usedColors = useMemo(
    () => new Set(activeBookmarks.map(({ bookmark }) => bookmark.color)),
    [activeBookmarks],
  );

  const visibleBookmarks =
    colorFilter === 'all'
      ? activeBookmarks
      : activeBookmarks.filter(({ bookmark }) => bookmark.color === colorFilter);

  const startEditing = (bookmark: Bookmark) => {
    setEditingId(bookmark.id);
    setEditNote(bookmark.note ?? '');
    setEditColor(bookmark.color);
  };

  const saveEdit = async (bookmark: Bookmark) => {
    setSavingId(bookmark.id);
    try {
      await onSaveBookmark({
        ...bookmark,
        color: editColor,
        note: editNote.trim() ? editNote.trim() : undefined,
      });
      setEditingId(null);
    } catch {
      // App reports the error in its banner.
    } finally {
      setSavingId(null);
    }
  };

  return (
    <aside
      className="reading-notes-panel border-l border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)]"
      aria-label={t('bookmarks.title')}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] px-3">
        <BookmarkIcon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t('bookmarks.title')}</h2>
        <button
          type="button"
          onClick={onClose}
          title={t('bookmarks.close')}
          aria-label={t('bookmarks.close')}
          className="theme-icon-button h-8 w-8 justify-center !px-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {positions.length > 0 && (
          <section className="mb-5">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('bookmarks.lastPositions')}
            </h3>
            <div className="space-y-1">
              {positions.map((position) => (
                <button
                  key={`${position.machine}-${position.updatedAt}`}
                  type="button"
                  onClick={() => onGoToLine(position.lastLineIndex)}
                  className="theme-field flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:brightness-110"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-[var(--text)]">
                      {displayMachineName(position.machine)}
                      {position.isThisMac && (
                        <span className="ml-1.5 rounded bg-[var(--accent-soft)] px-1 py-0.5 text-[9px] font-semibold text-[var(--accent)]">
                          {t('bookmarks.thisMac')}
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-[10px] text-[var(--text-muted)]">
                      {new Date(position.updatedAt).toLocaleString(locale)}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                    {t('bookmarks.line', { line: position.lastLineIndex + 1 })}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {usedColors.size > 1 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5" aria-label={t('bookmarks.filterColor')}>
            <button
              type="button"
              onClick={() => setColorFilter('all')}
              aria-pressed={colorFilter === 'all'}
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                colorFilter === 'all'
                  ? 'theme-accent-bg'
                  : 'theme-field opacity-75 hover:opacity-100'
              }`}
            >
              {t('bookmarks.allColors')}
            </button>
            {BOOKMARK_COLORS.filter((color) => usedColors.has(color)).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setColorFilter(color)}
                aria-pressed={colorFilter === color}
                aria-label={t(COLOR_LABEL_KEYS[color])}
                title={t(COLOR_LABEL_KEYS[color])}
                className={`flex h-5 w-5 items-center justify-center rounded-full border transition ${
                  colorFilter === color
                    ? 'border-[var(--text)]'
                    : 'border-transparent opacity-75 hover:opacity-100'
                }`}
              >
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ backgroundColor: BOOKMARK_COLOR_HEX[color] }}
                />
              </button>
            ))}
          </div>
        )}

        {visibleBookmarks.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-muted)]">{t('bookmarks.empty')}</p>
        ) : (
          <div className="space-y-2">
            {visibleBookmarks.map(({ bookmark, lineIndex }) => {
              const editing = editingId === bookmark.id;
              const hex = BOOKMARK_COLOR_HEX[bookmark.color];
              return (
                <div
                  key={bookmark.id}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5"
                >
                  {editing ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        {BOOKMARK_COLORS.map((color) => (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setEditColor(color)}
                            aria-label={t(COLOR_LABEL_KEYS[color])}
                            title={t(COLOR_LABEL_KEYS[color])}
                            className={`flex h-6 w-6 items-center justify-center rounded-full border transition ${
                              editColor === color
                                ? 'border-[var(--text)]'
                                : 'border-transparent opacity-75 hover:opacity-100'
                            }`}
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-full"
                              style={{ backgroundColor: BOOKMARK_COLOR_HEX[color] }}
                            />
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={editNote}
                        maxLength={BOOKMARK_NOTE_MAX}
                        onChange={(event) => setEditNote(event.target.value)}
                        placeholder={t('bookmarks.notePlaceholder')}
                        className="theme-field w-full rounded-md px-2 py-1.5 text-xs outline-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          disabled={savingId === bookmark.id}
                          className="theme-field rounded-md px-2 py-1 text-[11px] disabled:opacity-50"
                        >
                          {t('notes.cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveEdit(bookmark)}
                          disabled={savingId === bookmark.id}
                          className="theme-accent-bg inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium disabled:opacity-50"
                        >
                          <Check className="h-3 w-3" />
                          {t('notes.save')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => onGoToLine(lineIndex)}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left"
                        >
                          <BookmarkIcon
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            style={{ color: hex }}
                            fill={hex}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                              {t('bookmarks.line', { line: lineIndex + 1 })}
                            </span>
                            <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-[var(--text)]">
                              {bookmark.excerpt || '—'}
                            </span>
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => startEditing(bookmark)}
                            title={t('notes.edit')}
                            aria-label={t('notes.edit')}
                            className="theme-icon-button h-6 w-6 justify-center !px-0"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBookmark(bookmark.id)}
                            title={t('bookmarks.remove')}
                            aria-label={t('bookmarks.remove')}
                            className="theme-icon-button h-6 w-6 justify-center !px-0 text-rose-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      {bookmark.note && (
                        <p className="mt-1.5 whitespace-pre-wrap break-words border-l-2 border-[var(--border)] pl-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {bookmark.note}
                        </p>
                      )}
                      <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                        <span className="truncate">{displayMachineName(bookmark.machine)}</span>
                        <span className="shrink-0">
                          {new Date(bookmark.updatedAt).toLocaleDateString(locale)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};

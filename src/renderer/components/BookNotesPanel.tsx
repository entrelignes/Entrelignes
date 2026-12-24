import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Loader2,
  NotebookText,
  Pencil,
  Plus,
  Save,
  X,
} from 'lucide-react';
import { buildNotesPrompt, buildNotesTemplate } from '@shared/bookNotesTemplate';
import type { PendingNoteDraft } from '@shared/noteDraft';
import { useI18n } from '../i18n';
import { MiniMarkdown } from './MiniMarkdown';
import { displayedAuthor } from '../authorDisplay';

export interface BookNotesPanelProps {
  bookId: string;
  title: string;
  author: string;
  language: string;
  translationLanguages: string[];
  notes: Record<string, string>;
  conflictFiles?: string[];
  loading: boolean;
  onSave: (lang: string, text: string) => Promise<void>;
  onPendingDraftChange?: (draft: PendingNoteDraft | null) => void;
  onClose: () => void;
  onOpenExternalUrl?: (url: string) => void;
}

function normalizeLang(code: string | undefined | null): string {
  const base = String(code ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  return /^[a-z]{2,3}$/.test(base) ? base : '';
}

export const BookNotesPanel: React.FC<BookNotesPanelProps> = ({
  bookId,
  title,
  author,
  language,
  translationLanguages,
  notes,
  conflictFiles = [],
  loading,
  onSave,
  onPendingDraftChange,
  onClose,
  onOpenExternalUrl,
}) => {
  const { locale, t } = useI18n();
  const bookLang = normalizeLang(language) || 'en';
  const [activeLang, setActiveLang] = useState<string>(() => {
    const keys = Object.keys(notes);
    if (keys.includes(bookLang)) return bookLang;
    if (keys.length > 0) return keys[0];
    return bookLang;
  });
  const [addedLangs, setAddedLangs] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; message: string } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const addWrapRef = useRef<HTMLDivElement | null>(null);

  const candidates = useMemo(() => {
    const list: string[] = [];
    for (const code of [bookLang, ...translationLanguages.map(normalizeLang)]) {
      if (code && !list.includes(code)) list.push(code);
    }
    return list;
  }, [bookLang, translationLanguages]);

  const tabLangs = useMemo(() => {
    const set = new Set<string>();
    for (const key of Object.keys(notes)) {
      if (normalizeLang(key)) set.add(key);
    }
    for (const lang of addedLangs) set.add(lang);
    return [...set].sort((a, b) => {
      if (a === bookLang && b !== bookLang) return -1;
      if (b === bookLang && a !== bookLang) return 1;
      return a.localeCompare(b);
    });
  }, [notes, addedLangs, bookLang]);

  const addable = useMemo(
    () => candidates.filter((code) => !tabLangs.includes(code)),
    [candidates, tabLangs],
  );

  const activeNote = notes[activeLang] ?? '';

  useEffect(() => {
    if (editing) return;
    if (tabLangs.includes(activeLang)) return;
    if (tabLangs.length === 0) {
      if (activeLang !== bookLang) setActiveLang(bookLang);
      return;
    }
    const preferred = tabLangs.includes(bookLang) ? bookLang : tabLangs[0];
    setActiveLang(preferred);
  }, [tabLangs, activeLang, bookLang, editing]);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (!addOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!addWrapRef.current?.contains(event.target as Node)) setAddOpen(false);
    };
    window.document.addEventListener('pointerdown', onPointerDown);
    return () => window.document.removeEventListener('pointerdown', onPointerDown);
  }, [addOpen]);

  useEffect(() => {
    if (editing) {
      textareaRef.current?.focus();
    }
  }, [editing, activeLang]);

  const languageName = (code: string) => {
    try {
      const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
      if (name) return name;
    } catch {
      // fall through
    }
    return code.toUpperCase();
  };

  const isDirty = editing && draft !== activeNote;

  useEffect(() => {
    if (!onPendingDraftChange) return;
    if (isDirty) {
      onPendingDraftChange({ bookId, lang: activeLang, text: draft, savedText: activeNote });
    } else {
      onPendingDraftChange(null);
    }
  }, [onPendingDraftChange, isDirty, bookId, activeLang, draft, activeNote]);

  useEffect(
    () => () => {
      onPendingDraftChange?.(null);
    },
    [onPendingDraftChange],
  );

  const removeAddedLangIfEmpty = (lang: string, hasNote: boolean) => {
    if (!hasNote) {
      setAddedLangs((prev) => prev.filter((item) => item !== lang));
    }
  };

  const startEdit = (lang: string, initial: string) => {
    setAddedLangs((prev) => (prev.includes(lang) ? prev : [...prev, lang]));
    setActiveLang(lang);
    setDraft(initial);
    setEditing(true);
  };

  const beginWriting = () => {
    startEdit(activeLang || bookLang, activeNote || buildNotesTemplate(activeLang || bookLang));
  };

  const selectLang = (lang: string) => {
    if (lang === activeLang) return;
    if (isDirty && !window.confirm(t('notes.unsavedConfirm'))) return;
    if (editing) {
      removeAddedLangIfEmpty(activeLang, Boolean(notes[activeLang]));
    }
    setEditing(false);
    setDraft('');
    setActiveLang(lang);
  };

  const addLanguage = (lang: string) => {
    setAddOpen(false);
    startEdit(lang, notes[lang] || buildNotesTemplate(lang));
  };

  const cancelEdit = () => {
    if (isDirty && !window.confirm(t('notes.unsavedConfirm'))) return;
    removeAddedLangIfEmpty(activeLang, Boolean(notes[activeLang]));
    setEditing(false);
    setDraft('');
  };

  const save = async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    try {
      const text = draft;
      await onSave(activeLang, text);
      setEditing(false);
      if (!text.trim()) {
        removeAddedLangIfEmpty(activeLang, false);
      }
      setDraft('');
      return true;
    } catch {
      setStatus({ kind: 'error', message: t('notes.saveFailed') });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const requestClose = () => {
    if (!isDirty) {
      onClose();
      return;
    }
    void (async () => {
      const ok = await save();
      if (ok) onClose();
    })();
  };

  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      if (window.document.querySelector('[data-modal="true"]')) return;
      requestCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const copyPrompt = async () => {
    const prompt = buildNotesPrompt({
      title,
      author: displayedAuthor(author, t),
      language: bookLang,
      targetLanguage: activeLang || bookLang,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus({ kind: 'ok', message: t('notes.copied') });
    } catch {
      setStatus({ kind: 'error', message: t('notes.copyFailed') });
    }
  };

  const pasteNotes = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setStatus({ kind: 'error', message: t('notes.pasteEmpty') });
        return;
      }
      startEdit(activeLang || bookLang, text);
    } catch {
      setStatus({ kind: 'error', message: t('notes.pasteEmpty') });
    }
  };

  const writeButton = (
    <button
      type="button"
      onClick={beginWriting}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-[var(--on-accent)] transition hover:opacity-90"
    >
      <Pencil className="h-4 w-4" />
      {t('notes.write')}
    </button>
  );

  return (
    <aside
      className="reading-notes-panel border-l border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text)]"
      aria-label={t('notes.title')}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] px-3">
        <NotebookText className="h-4 w-4 shrink-0 text-[var(--accent)]" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t('notes.title')}</h2>
        <button
          type="button"
          onClick={beginWriting}
          title={t('notes.edit')}
          aria-label={t('notes.edit')}
          disabled={editing}
          className="theme-icon-button h-8 w-8 justify-center !px-0 disabled:opacity-40"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={requestClose}
          title={t('notes.close')}
          aria-label={t('notes.close')}
          className="theme-icon-button h-8 w-8 justify-center !px-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-[var(--border)] px-3 py-2">
        {tabLangs.map((lang) => (
          <button
            key={lang}
            type="button"
            onClick={() => selectLang(lang)}
            aria-pressed={lang === activeLang}
            title={languageName(lang)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              lang === activeLang ? 'theme-accent-bg' : 'theme-field opacity-75 hover:opacity-100'
            }`}
          >
            {languageName(lang)}
          </button>
        ))}
        {addable.length > 0 && (
          <div ref={addWrapRef} className="relative">
            <button
              type="button"
              onClick={() => setAddOpen((prev) => !prev)}
              title={t('notes.addLanguage')}
              aria-label={t('notes.addLanguage')}
              aria-expanded={addOpen}
              className="theme-field inline-flex h-6 w-6 items-center justify-center rounded-full opacity-80 hover:opacity-100"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            {addOpen && (
              <div className="theme-popover absolute left-0 top-full z-50 mt-1 min-w-[140px] space-y-1 p-1 text-xs shadow-2xl">
                {addable.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => addLanguage(lang)}
                    className="theme-popover-item flex w-full items-center gap-2 px-2 py-1.5 text-left"
                  >
                    {languageName(lang)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {conflictFiles.length > 0 && (
        <div
          className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300"
          role="status"
        >
          {t('notes.conflictFiles', { files: conflictFiles.join(', ') })}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {editing ? (
          <div className="flex h-full min-h-0 flex-col gap-2">
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              aria-label={t('notes.title')}
              className="theme-field min-h-[240px] flex-1 resize-none rounded-lg p-3 font-mono text-[13px] leading-relaxed outline-none"
            />
            <div className="shrink-0 text-[11px] text-[var(--text-muted)]">
              {t('notes.editorHint')}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)] transition hover:opacity-90 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {t('notes.save')}
              </button>
              <button
                type="button"
                onClick={cancelEdit}
                disabled={saving}
                className="theme-field rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                {t('notes.cancel')}
              </button>
            </div>
          </div>
        ) : activeNote.trim() ? (
          <MiniMarkdown
            source={activeNote}
            onOpenExternalUrl={onOpenExternalUrl}
            className="reading-notes-content"
          />
        ) : loading && tabLangs.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('notes.loading')}
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {t('notes.empty')}
            </p>
            {writeButton}
            <button
              type="button"
              onClick={copyPrompt}
              className="theme-field inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium"
            >
              <Copy className="h-4 w-4" />
              {t('notes.copyPrompt')}
            </button>
            <button
              type="button"
              onClick={pasteNotes}
              className="theme-field inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium"
            >
              <ClipboardPaste className="h-4 w-4" />
              {t('notes.paste')}
            </button>
          </div>
        )}
      </div>

      {status && (
        <div
          className={`shrink-0 border-t border-[var(--border)] px-4 py-2 text-[11px] ${
            status.kind === 'error' ? 'text-rose-500' : 'text-[var(--text-muted)]'
          }`}
          role="status"
        >
          {status.message}
        </div>
      )}
    </aside>
  );
};

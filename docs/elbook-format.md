# The `.elbook` package format

An `.elbook` file is a ZIP archive that carries one book, its translations, its
optional reading notes and its prepared audio. It is what Entrelignes writes
when you share a book and what the web reader opens. Everything inside is
plain files; nothing is executable and no server is involved.

```
book.elbook
├── manifest.json        (required) package metadata
├── book.json            (required) the saved book project
├── audio/<key>.mp3      (optional) prepared speech, one MP3 per line key
├── notes/<lang>.md      (optional) reading notes, one Markdown file per language
└── positions/           never exported; read only from a library folder
```

## `manifest.json`

A small JSON object describing the package:

```json
{
  "format": "entrelignes-book-package",
  "version": 1,
  "createdAt": "2026-01-01T00:00:00.000Z",
  "appVersion": "1.4.1",
  "title": "Book title",
  "author": "Author",
  "language": "ja",
  "translatedLangs": ["en", "fr"],
  "voice": {
    "engine": "voicevox",
    "voiceId": "voice-default",
    "speedScale": 1,
    "pitchScale": 0,
    "intonationScale": 1,
    "volumeScale": 1,
    "styleWeight": 1
  },
  "audio": [
    { "lineIndex": 0, "key": "speech-key", "file": "audio/speech-key.mp3" }
  ]
}
```

Older packages use the legacy format name `aozoravoice-book-package`; they are
still accepted. `version` is `1`.

## `book.json`

The saved book project: `id`, `savedAt`, `document` (title, author, language,
source, chapters and the lines with their readings and translations),
`characters`, `characterVoiceMap`, `dictionary`, `engine`, `voiceId` and
optionally `dialogueVoiceId` and `lastLineIndex`.

## `audio/`

One `audio/<key>.mp3` file per entry listed in `manifest.json` `audio`, where
`<key>` is a safe identifier of letters, digits, `_` and `-`. Missing audio
entries are skipped on import; already cached audio is not downloaded again.

## `notes/`

Short companion texts about the book: about the author, the context, useful
facts, main characters, how the story starts without spoilers, and sources.
They are **plain Markdown**, not interlinear text, and stay outside
`book.json` so that an external program can add or rewrite them without
touching the book, and so that autosaving the book can never overwrite them.

- Files live at `notes/<lang>.md`, with `<lang>` two or three lowercase letters
  (`notes/es.md`, `notes/fr.md`, `notes/ja.md`). Both in a `.elbook` zip and in
  a library book folder the path is the same.
- Text is UTF-8 Markdown: headings (`#`, `##`, `###`), paragraphs, bullet and
  numbered lists, blockquotes, bold, italic, links (only `http://` and
  `https://` are active) and horizontal rules. Raw HTML and images are not
  rendered; they appear as plain text.
- Each file is at most 200 KB and there are at most 6 files. Anything else
  (wrong name, other extension, oversized, extra language) is ignored.
- When a book is stored inside the app instead of a library folder, its notes
  live in `<userData>/library-notes/<sanitizeId(id)>/<lang>.md`.

Reading notes are optional: packages and books without notes keep working
normally.

## `positions/`

Inside a library folder (not in an exported package) each Mac may store its
own reading position in `positions/<machine>.json` as
`{ "lastLineIndex": 12, "updatedAt": "…" }`. The app reads the most recently
updated position. This directory is never written to an `.elbook` file.

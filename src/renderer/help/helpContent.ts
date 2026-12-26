export type HelpLocale = 'en' | 'fr' | 'ja';

export interface HelpSection {
  heading?: string;
  paragraphs: string[];
  steps?: string[];
  code?: string[];
}

export interface HelpTopic {
  id: string;
  title: string;
  sections: HelpSection[];
}

export const HELP_TOPIC_IDS = [
  'getting-started',
  'finding-books',
  'preparing-a-book',
  'translations',
  'keys',
  'listening',
  'hover-dictionary',
  'reading-notes',
  'bookmarks',
  'library',
  'sharing',
  'local-tools',
  'shortcuts',
  'troubleshooting',
  'privacy',
  'credits',
] as const;

export type HelpTopicId = (typeof HELP_TOPIC_IDS)[number];

export function helpLocaleFor(locale: string): HelpLocale {
  if (locale === 'ja') return 'ja';
  if (locale === 'fr') return 'fr';
  return 'en';
}

export function getHelpTopics(locale: string): HelpTopic[] {
  return HELP_CONTENT[helpLocaleFor(locale)];
}

export function searchHelpTopics(topics: HelpTopic[], query: string): HelpTopic[] {
  const q = query.trim().toLowerCase();
  if (!q) return topics;
  return topics.filter((topic) => {
    const haystack = [
      topic.title,
      ...topic.sections.flatMap((section) => [
        section.heading ?? '',
        ...section.paragraphs,
        ...(section.steps ?? []),
        ...(section.code ?? []),
      ]),
    ]
      .join('\n')
      .toLowerCase();
    return haystack.includes(q);
  });
}

const EN_TOPICS: HelpTopic[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    sections: [
      {
        paragraphs: [
          'Entrelignes is a reading and listening app for books in many languages. You can read a book on screen, show a translation under each line, listen to it with natural voices, and look up words as you read.',
          'It works with Aozora Bunko, Project Gutenberg and your own EPUB or text files. Everything you read stays on your Mac unless you choose to share it.',
        ],
      },
      {
        heading: 'The three-step flow',
        paragraphs: ['Every book follows the same simple path:'],
        steps: [
          'Find a book: open the Books tab, search Aozora Bunko or Project Gutenberg, or open a file from your Mac.',
          'Prepare it: the book wizard helps you pick the language, a translation, and a voice. You can also change these later in Book settings.',
          'Read or listen: click any line to play it, press Play for continuous listening, and show or hide the translation.',
        ],
      },
      {
        heading: 'Saving your work',
        paragraphs: [
          'Press Cmd+S (Ctrl+S on other systems) or click Save to Library to keep readings, translations, cast and dictionary entries. Saved books appear under My Library in the Books tab.',
        ],
      },
      {
        heading: 'Running the welcome guide again',
        paragraphs: [
          'You can run the welcome guide again at any time from this Help window, from the top of Settings → Appearance, from Settings → Local tools, or from the app menu (Entrelignes → Welcome Guide…). Your current choices are shown preselected, and nothing changes unless you pick something.',
        ],
      },
    ],
  },
  {
    id: 'finding-books',
    title: 'Finding books',
    sections: [
      {
        heading: 'Aozora Bunko',
        paragraphs: [
          'Use the Aozora Catalog Search to search Japanese titles and authors in kanji or kana. The first search downloads the official catalogue (about 17,700 works), and later searches are instant and offline. You can filter to modern kana and public-domain works only.',
          'The 50-on index lets you browse authors or works by Japanese syllabary. Clicking a work loads its text, ruby and notes automatically.',
        ],
      },
      {
        heading: 'Project Gutenberg',
        paragraphs: [
          'The Gutenberg search in the Books tab finds English and other western classics (for example Austen, Tolstoy or Goethe in translation). Results open directly as editable lines.',
        ],
      },
      {
        heading: 'Your own files',
        paragraphs: [
          'In the Library screen, click Add a book… and choose a .elbook, .avbook, .epub, .txt, .html, .htm, .xhtml or .zip file, or drop the file on the Library window. Entrelignes detects whether it is a prepared book package or a text/EPUB document and opens it the right way. Text encoding (UTF-8 and Shift_JIS) is detected automatically. DRM-protected EPUB files are not supported.',
        ],
      },
      {
        heading: 'From the web',
        paragraphs: [
          'On the Library screen, choose From the web… and paste either a link to a web page or the text itself. A single line starting with http:// or https:// is loaded as a page; anything else is kept as pasted text. Paragraphs follow the line breaks, and a first line shorter than 80 characters becomes the title. Pictures on a web page are downloaded with the text.',
          'Some pages are private or refuse to be opened. In that case copy the text in your browser and paste it into the same box. Google Docs links are converted automatically; if the Google Doc is private, choose File → Download → EPUB in Google Docs and add that file here with Add a book…',
          'Many texts are protected by copyright: fine for your own reading, check before sharing.',
          'Pictures in EPUB files and web pages appear between the lines; click a picture to see it larger. Use the Pictures switch in the Aa display popover to hide or show them.',
        ],
      },
      {
        heading: 'Public domain',
        paragraphs: [
          'Project Gutenberg and public-domain works can be read and shared freely. Aozora Bunko also includes works still under copyright: you may read them and make copies for private use, but redistribution beyond private use needs the rights holder’s permission. For translations, the translator’s copyright may still be in force even when the original author’s has expired.',
        ],
      },
    ],
  },
  {
    id: 'preparing-a-book',
    title: 'Preparing a book',
    sections: [
      {
        heading: 'The book wizard',
        paragraphs: [
          'After you load a book, the Prepare this book wizard opens. It asks for the book language (detected automatically), whether to show one or two translation languages, the translation engine, and the voice engine and voice. You can translate immediately, prepare all audio immediately, or only save the book for later.',
          'The summary step estimates the time based on the number of lines and the engines you chose.',
        ],
      },
      {
        heading: 'Book settings',
        paragraphs: [
          'Open Book settings at any time from the editor toolbar. There you can add or remove translation languages, redo a translation or audio with a different engine or voice, keep the previous version as an older version, or prepare all audio now.',
        ],
      },
      {
        heading: 'Very long books, title and author',
        paragraphs: [
          'When a book has more than 6,000 lines, Entrelignes offers to split it into volumes, cutting between chapters where possible. A saved book of more than 1,000 lines can also be split from the book menu (⚙) with Split into volumes…; the complete book stays in your library. Translations and prepared audio are kept, and reading notes go to the first volume.',
          'To change the title or author, open Book settings: the Title and author section at the top lets you edit and save both.',
        ],
      },
      {
        heading: 'Translating and preparing audio',
        paragraphs: [
          'Translation sends the book’s lines to the selected engine. Progress is shown and can be cancelled; already translated lines are kept. Audio preparation synthesises every line and stores it in a local cache, so playback is instant and works offline afterwards.',
        ],
      },
      {
        heading: 'How long it takes',
        paragraphs: [
          'A short story usually takes seconds to a few minutes with online engines; a full novel takes longer. A local engine is slower on the very first sentence because the model has to load into memory. On a 16 GB Mac, avoid translating and preparing audio at the same time.',
        ],
      },
    ],
  },
  {
    id: 'translations',
    title: 'Translations',
    sections: [
      {
        heading: 'Engines compared',
        paragraphs: [
          'Gemini (online, free tier with your own key): good literary quality and context; create a key at https://aistudio.google.com/apikey.',
          'OpenAI (online, paid key): strong quality and broad language support.',
          'DeepL (online, free or paid key): fast and accurate, more literal than Gemini for literature.',
          'PLaMo on this Mac (free, private, via Ollama): no internet needed after the model is downloaded; good for privacy.',
          'Ollama or another AI server: any OpenAI-compatible server such as Ollama, LM Studio or a Google Colab tunnel. The app shows the name of the model and where it runs: Ollama models whose name ends in “cloud” run on Ollama’s servers, so the text leaves your Mac. Choose the server and the model in Settings → Translation & AI → API Keys & AI Settings, after picking this engine there.',
        ],
      },
      {
        heading: 'Any number of languages',
        paragraphs: [
          'In Book settings, add as many translation languages as you like; the checkboxes exclude the book’s own language. Each language is translated and stored separately, line by line, with no limit on the number of languages.',
          'In the Aa display popover, switch each translation language on or off and use the up and down arrows to set its order under each line. Add a language… there opens Book settings. PLaMo is at its best to and from Japanese and English; for another pair, compare a chapter with Gemini.',
        ],
      },
      {
        heading: 'Redo and keep older versions',
        paragraphs: [
          'When you redo a translation in Book settings, the app asks whether to keep the current translation as an older version. Kept versions stay available and can be switched back at any time. The same works for voices and prepared audio.',
        ],
      },
      {
        heading: 'Glossary file',
        paragraphs: [
          'PLaMo and local translation can use a glossary file. Put it at ~/Library/Application Support/entrelignes/glossary.txt. Lines starting with # are comments, [ja>en] starts a language-pair section, and each entry is source => translation.',
          'Example:',
        ],
        code: [
          '# My glossary',
          '[ja>en]',
          '猫耳 => cat ears',
          '先輩 => senpai',
        ],
      },
    ],
  },
  {
    id: 'keys',
    title: 'Online services and keys',
    sections: [
      {
        heading: 'What each service can do',
        paragraphs: [
          'Gemini: translation and voice. Create a key at https://aistudio.google.com/apikey.',
          'OpenRouter: translation and voice. Create a key at https://openrouter.ai/keys.',
          'Ollama Cloud: translation only. Create a key at https://ollama.com/settings/keys.',
          'Claude (Anthropic): translation only. Create a key at https://platform.claude.com/settings/keys.',
          'OpenAI: translation only in this version; its voice service ends on 6 January 2027. Create a key at https://platform.openai.com/api-keys.',
        ],
      },
      {
        heading: 'What is sent',
        paragraphs: [
          'When you translate or prepare audio with an online service, the app sends the text of the book lines to that provider. Nothing is sent unless you run one of these actions.',
        ],
      },
      {
        heading: 'Who pays',
        paragraphs: [
          'Each online service is billed to the owner of the key you entered. The app shows the number of lines and characters before a paid action, but does not estimate a price. Free online voices (Microsoft Edge and Google) need no key and cost nothing.',
        ],
      },
      {
        heading: 'Removing a key',
        paragraphs: [
          'Open Settings → AI services, open the provider row and click Remove key. The key is erased from this Mac; you can also revoke it on the provider’s website.',
        ],
      },
    ],
  },
  {
    id: 'listening',
    title: 'Listening',
    sections: [
      {
        heading: 'Voices',
        paragraphs: [
          'Choose a voice engine in the Voice tab. Online voices (Microsoft Edge TTS and Google TTS) are free and need no installation, but need internet. OpenAI TTS uses your OpenAI key. Local voices include VOICEVOX, AivisSpeech, SHAREVOX, COEIROINK, Style-Bert-VITS2, Kokoro and the Qwen local voice; they work offline once installed.',
          'The same tab lets you choose the narrator voice, the dialogue voice, and a different voice for each character.',
        ],
      },
      {
        heading: 'Text read aloud',
        paragraphs: [
          'Playback, the line play button, prepared audio and continuous listening always read the original book text in the book’s language. Translations are shown under each line; to listen to a translation, choose it in the Export window when creating an audiobook.',
        ],
      },
      {
        heading: 'Repeat after me',
        paragraphs: [
          'Use Repeat after me (Off / 1× / 2× / 3×) to make Play repeat each sentence: after each reading the narration pauses for about as long as the sentence so that you can say it aloud. With 2× or 3× it plays the sentence that many times before moving on. The small repeat button beside each line does the same for that line and then stops. Chapter headings and lines without speakable text play once without a pause. Changing the setting during playback applies from the next sentence.',
        ],
      },
      {
        heading: 'Offline listening',
        paragraphs: [
          'Prepared audio is cached on this Mac and plays without internet. Local engines need internet only to download their models. Free online voices need internet on every playback unless the audio was prepared beforehand.',
        ],
      },
    ],
  },
  {
    id: 'hover-dictionary',
    title: 'Hover dictionary',
    sections: [
      {
        paragraphs: [
          'Hover over a word while reading to see its reading and meaning without leaving the page. The dictionaries are bundled with the app, so lookups work offline and send nothing anywhere.',
        ],
      },
      {
        heading: 'Languages',
        paragraphs: [
          'Japanese books use a built-in learner dictionary with meanings in English or French, JLPT level (N5–N1), pitch accent and grammar glosses for particles and auxiliaries. Inflected words show their dictionary form. Words written in kana are explained too, without an underline.',
          'Words of English books are explained in Japanese or French, words of German and Spanish books in English, Japanese or French, words of French books in English or Japanese, or by simple French definitions. The meanings follow the first translation shown, or the language you choose under Aa → Word meanings. Words that the learner dictionary does not have are looked up in the full JMdict, in English when no French meaning exists. The first dictionaries come from JMdict (Japanese→English), EJDict (English→Japanese) and Wiktionary (French, German, Spanish→English); the others were made from them by AI, so expect an occasional mistake. A word missing in one language is shown in another.',
        ],
      },
      {
        heading: 'Japanese readings',
        paragraphs: [
          'In Japanese books you can show furigana or romaji ruby above words, and the hover popup shows the reading of the word under the cursor. Right-click a word to add it to the reading dictionary or to your vocabulary book.',
        ],
      },
    ],
  },
  {
    id: 'reading-notes',
    title: 'Reading notes',
    sections: [
      {
        paragraphs: [
          'Reading notes (Fiche de lecture) are optional Markdown notes you keep for a book, one file per language. They sit beside your reading and are never mixed into the book text.',
        ],
      },
      {
        heading: 'Opening and writing notes',
        paragraphs: [
          'Click the notebook icon in the reading toolbar (between Aa and the book menu) or press Cmd/Ctrl+I. The panel opens on the right; in a narrow window it slides over the page. Click Write notes to start from a short template, or click the pencil to edit. Save with the Save button; saving an empty note deletes it. The notebook icon shows a small dot when the book has notes.',
          'The panel uses a small, safe subset of Markdown: headings, paragraphs, lists, blockquotes, bold, italic and http/https links. Images and HTML are shown as plain text.',
        ],
      },
      {
        heading: 'Languages',
        paragraphs: [
          'Each note has a language tab. Use + to add one of the languages of the book or of its translations. Notes are stored as notes/<lang>.md next to the book, and are included when you share an .elbook package.',
        ],
      },
      {
        heading: 'Asking an AI for help',
        paragraphs: [
          'Copy a request for your AI copies a prompt with the title, author, language and section list. Paste it into any AI assistant, then paste the answer back with Paste notes. The prompt asks the AI not to spoil the plot, but AI text can contain mistakes: check names, dates and facts before relying on them.',
        ],
      },
    ],
  },
  {
    id: 'bookmarks',
    title: 'Bookmarks, line numbers and reading positions',
    sections: [
      {
        paragraphs: [
          'Each book remembers where you stopped reading on every Mac. When you open a library book it goes to the newest position; if another Mac was more than ten lines further, a small bar offers to take you there.',
          'Line numbers are shown in the left margin of the horizontal reader. Choose On hover, Always or Off under Reading aids in the Aa menu.',
        ],
      },
      {
        heading: 'Adding and using bookmarks',
        paragraphs: [
          'Hover a line and click the ribbon beside the play button, or press Cmd/Ctrl+D, to bookmark the current line. Pick one of five colours and add a one-line note in the small popover. Click a ribbon again to edit or remove it. The bookmark icon in the toolbar lists this book’s bookmarks and the last position on each Mac.',
          'Use Cmd/Ctrl+L or click the line counter in the player bar to jump to a line. Bookmarks are stored per Mac in the library folder and can be included when sharing an .elbook package.',
        ],
      },
    ],
  },
  {
    id: 'library',
    title: 'Your library and several Macs',
    sections: [
      {
        paragraphs: [
          'Books are kept inside the app by default. This is the simplest option and needs no setup.',
        ],
      },
      {
        heading: 'Choosing a shared folder',
        paragraphs: [
          'In the welcome guide, or in the Your library section of this Help, choose In a folder I choose and pick a folder. Every book then lives in its own subfolder with its text, translations and prepared audio as MP3 files. You can copy existing books into the folder when you change.',
        ],
      },
      {
        heading: 'Shelves',
        paragraphs: [
          'When your books are in a folder of your choice, you can sort them on shelves, for example To prepare, For the children, Reading, Read. In the Library, choose … → Move to a shelf on a book and pick a shelf or type the name of a new one; the shelves then appear as buttons above the books. A shelf is an ordinary subfolder: you can also make, rename or delete subfolders and move book folders in the Finder. Other Macs that share the folder need version 1.5.2 or later; older versions do not show the books on shelves.',
        ],
      },
      {
        heading: 'Syncthing or iCloud Drive',
        paragraphs: [
          'Pick a folder that Syncthing or iCloud Drive already synchronises between your Macs. A book prepared on one Mac then appears on the others, and audio is imported into each Mac’s local cache automatically.',
        ],
      },
      {
        heading: 'Reading positions',
        paragraphs: [
          'Entrelignes remembers the line you are listening to or, when you read without sound, the line at the top of the page. Each Mac keeps its own reading position in a positions file inside the book folder. When you open a book, Entrelignes uses the most recent position from any Mac, so you can continue where you stopped on another machine.',
        ],
      },
    ],
  },
  {
    id: 'sharing',
    title: 'Sharing and iPad / Android',
    sections: [
      {
        heading: 'Share this book… (.elbook)',
        paragraphs: [
          'Save the book to your library, then choose Share this book… from the book menu. A small dialog lets you tick which languages to include, and whether to include the audio (with an approximate size) and reading notes. Unticked languages are left out of the exported copy only; the book in your library is never changed. Entrelignes then writes one .elbook file containing the text, translations, prepared audio as MP3 and notes. You can send it by email, AirDrop or a USB drive. Nothing is uploaded to a server.',
        ],
      },
      {
        heading: 'Share or export?',
        paragraphs: [
          'Share this book… creates one .elbook file with text, translations, audio and notes for Entrelignes or its iPad reader.',
          'Export as audiobook or document… creates MP3, M4B, subtitles, HTML or Markdown for other apps. In that window, Original names the book’s real language and the translation choices list every language the book has.',
        ],
      },
      {
        heading: 'The web reader',
        paragraphs: [
          'The project includes a small offline web reader (the web-reader folder). It runs in any modern browser on iPad, Android or a computer and works offline after the first load when served over HTTPS or from a local server.',
        ],
      },
      {
        heading: 'Opening an .elbook on iPad or Android',
        paragraphs: [
          'Open the web reader in Safari or Chrome, tap Open a book (.elbook) and choose the file. The book is stored only in the browser on that device and can then be read and listened to without a network connection.',
        ],
      },
    ],
  },
  {
    id: 'local-tools',
    title: 'Local tools (Ollama, PLaMo, Qwen voice)',
    sections: [
      {
        heading: 'What they are and sizes',
        paragraphs: [
          'Ollama is a small free app (about 0.5 GB) that runs local AI models on your Mac. PLaMo 3 Translate runs inside Ollama for private translation. Sizes are PLaMo 2B (1.8 GB), 8B (5.3 GB) and 31B (19 GB). 2B suits 8 GB Macs (slowly, one task at a time), 8B suits 16–48 GB Macs, and 31B needs 64 GB or more.',
          'The Qwen local voice runs through the mlx-audio server and gives the best offline voice quality. The 1.7B model is about 2.4 GB plus 0.6 GB of tools; the small 0.6B model is about 1 GB and suits 8 GB Macs. Local tools need an Apple Silicon Mac (macOS 14 or later).',
        ],
      },
      {
        heading: 'Installing with the welcome guide',
        paragraphs: [
          'Run the welcome guide again from this Help window, from the top of Settings → Appearance, from Settings → Local tools, or from the app menu (Entrelignes → Welcome Guide…). On the Voices and Translation steps, each model size has its own Install button: the app shows the size first and asks before installing anything. You can also add or change PLaMo and Qwen models at any time in Settings → Local tools and Settings → Translation. Ollama itself is installed by downloading it from https://ollama.com/download and dragging it to Applications.',
        ],
      },
      {
        heading: 'Installing yourself',
        paragraphs: [
          'Open Terminal and run the commands below. For PLaMo, first install Ollama from ollama.com/download and open it once, then pull a model (change 8b to 2b or 31b if you prefer).',
        ],
        code: [
          'curl -LsSf https://astral.sh/uv/install.sh | sh',
          "~/.local/bin/uv tool install 'mlx-audio[tts,server]'",
          'ollama pull hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
        ],
      },
      {
        heading: 'How to remove them',
        paragraphs: [
          'To remove a PLaMo model, run ollama rm with the model name (for example ollama rm hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M), then quit and delete the Ollama app if you no longer need it.',
          'To remove the local voice, run ~/.local/bin/uv tool uninstall mlx-audio. You can also delete the model caches in ~/.cache/huggingface/hub/models--mlx-community--Qwen3-TTS-* and the Ollama models folder ~/.ollama to recover disk space.',
        ],
      },
    ],
  },
  {
    id: 'shortcuts',
    title: 'Keyboard shortcuts',
    sections: [
      {
        paragraphs: ['These shortcuts exist in the app. On a Mac use Cmd; on other systems use Ctrl.'],
        steps: [
          'Cmd/Ctrl+S: save the current book to My Library.',
          'Cmd/Ctrl+F: open Find in the book; Enter moves to the next match, Shift+Enter to the previous match, Escape closes the find bar.',
          'Cmd/Ctrl+I: open or close the reading notes panel.',
          'Space: start reading from the bookmark, or pause and resume while playing.',
          'Arrow Up / Arrow Down: play the previous or next line.',
          'R: repeat the current line from the bookmarked or playing position.',
          'Escape: close the Prepare this book wizard, the find bar, or the volume slider popup.',
          'Media keys (Play/Pause, Next, Previous): control playback while a book is being read aloud.',
        ],
      },
    ],
  },
  {
    id: 'troubleshooting',
    title: 'Troubleshooting',
    sections: [
      {
        heading: 'No sound or a voice error with online voices',
        paragraphs: [
          'The free online voices are unofficial services and can change or stop working. Open the Voice tab, press Retry, and try another voice. If the error continues, switch to another online engine or install a local voice.',
        ],
      },
      {
        heading: 'Ollama not running',
        paragraphs: [
          'Open the Ollama app from Applications (or the menu bar) and wait until its icon is active, then press Retry or check again. PLaMo translation and installation need Ollama to be open.',
        ],
      },
      {
        heading: 'Translation key errors',
        paragraphs: [
          'Check that your API key was pasted completely in the AI Cast tab and saved. Gemini keys come from https://aistudio.google.com/apikey. For OpenAI or DeepL, check your account quota and billing. You can always choose another translation engine in the wizard or Book settings.',
        ],
      },
      {
        heading: 'The first local voice line is slow',
        paragraphs: [
          'The first sentence loads the voice model into memory, which can take a while. Later lines are much faster. On Macs with 16 GB of memory, avoid running translation and audio preparation at the same time.',
        ],
      },
      {
        heading: 'Diagnostic logs',
        paragraphs: [
          'If you need to report a problem, the main diagnostic log is at ~/Library/Application Support/entrelignes/app-diagnostic.log. Local tool installation logs are in ~/Library/Application Support/entrelignes/install-logs/. You can open them with the Show log button after a failed install.',
        ],
      },
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy',
    sections: [
      {
        paragraphs: [
          'What leaves your Mac depends on the engine you choose.',
          'Online translation (Gemini, OpenAI, DeepL) sends the book’s text lines to that provider for translation. Online voices (Edge TTS, Google TTS, OpenAI TTS) send the text being spoken to that service. Nothing else is sent.',
          'Local engines send nothing: PLaMo via Ollama, the Qwen local voice, other local TTS servers, the hover dictionary and the web reader all run on your device. The app only uses the internet to download models or catalogues when you ask it to.',
        ],
      },
      {
        heading: 'API keys and data storage',
        paragraphs: [
          'API keys are stored encrypted on this Mac using the operating system’s secure storage (Keychain on macOS). Books, translations, audio and logs stay in your library folder or in the app’s local data folder.',
        ],
      },
    ],
  },
  {
    id: 'credits',
    title: 'Credits and licences',
    sections: [
      {
        paragraphs: [
          'Entrelignes is based on AozoraVoice by sukesan666 (MIT licence): https://github.com/sukesan666/AozoraVoice.',
          'Hover dictionaries: Japanese learner data uses JMdict (EDRDG), kanjium pitch accents and OpenJLPT; English→Japanese glosses come from EJDict (CC0); French, German and Spanish glosses are derived from Wiktionary content via kaikki.org (CC BY-SA 4.0).',
          'Books come from Project Gutenberg and Aozora Bunko. Aozora Bunko is sustained by volunteers — please consider supporting them through the Hon no Mirai Fund.',
          'Local AI: PLaMo 3 Translate is used under the PLaMo Community License (free for non-commercial use); Qwen3-TTS is used under the Apache 2.0 licence. Other bundled tools include Sudachi, kuromoji, FFmpeg, Electron and React.',
        ],
      },
    ],
  },
];

const FR_TOPICS: HelpTopic[] = [
  {
    id: 'getting-started',
    title: 'Premiers pas',
    sections: [
      {
        paragraphs: [
          'Entrelignes est une application de lecture et d’écoute de livres en plusieurs langues. Vous pouvez lire un livre à l’écran, afficher une traduction sous chaque ligne, l’écouter avec des voix naturelles et consulter des mots au passage.',
          'Elle fonctionne avec Aozora Bunko, Project Gutenberg et vos propres fichiers EPUB ou texte. Tout reste sur votre Mac sauf si vous choisissez de partager.',
        ],
      },
      {
        heading: 'Le parcours en trois étapes',
        paragraphs: ['Chaque livre suit le même chemin simple :'],
        steps: [
          'Trouver un livre : ouvrez l’onglet Livres, cherchez dans Aozora Bunko ou Project Gutenberg, ou ouvrez un fichier de votre Mac.',
          'Le préparer : l’assistant choisit la langue, une traduction et une voix. Vous pourrez tout modifier plus tard dans Réglages du livre.',
          'Lire ou écouter : cliquez sur une ligne pour la jouer, lancez la lecture continue et affichez ou masquez la traduction.',
        ],
      },
      {
        heading: 'Enregistrer votre travail',
        paragraphs: [
          'Appuyez sur Cmd+S (Ctrl+S ailleurs) ou cliquez sur Enregistrer dans la bibliothèque pour conserver lectures, traductions, distribution et dictionnaire. Les livres enregistrés apparaissent dans Ma bibliothèque.',
        ],
      },
      {
        heading: 'Relancer le guide de bienvenue',
        paragraphs: [
          'Vous pouvez relancer le guide de bienvenue à tout moment depuis cette fenêtre d’aide, en haut de Réglages → Apparence, dans Réglages → Outils locaux, ou depuis le menu de l’application (Entrelignes → Guide de bienvenue…). Vos choix actuels sont présélectionnés et rien ne change tant que vous ne choisissez rien.',
        ],
      },
    ],
  },
  {
    id: 'finding-books',
    title: 'Trouver des livres',
    sections: [
      {
        heading: 'Aozora Bunko',
        paragraphs: [
          'La recherche du catalogue Aozora cherche les titres et auteurs japonais en kanji ou kana. La première recherche télécharge le catalogue officiel (environ 17 700 œuvres), puis les recherches sont instantanées et hors ligne. Vous pouvez filtrer les œuvres en kana moderne et du domaine public.',
          'L’index 50-on permet de parcourir les auteurs ou les œuvres par syllabaire japonais. Un clic charge le texte, les ruby et les notes automatiquement.',
        ],
      },
      {
        heading: 'Project Gutenberg',
        paragraphs: [
          'La recherche Gutenberg de l’onglet Livres trouve les classiques anglais et occidentaux. Les résultats s’ouvrent directement en lignes modifiables.',
        ],
      },
      {
        heading: 'Vos propres fichiers',
        paragraphs: [
          'Dans l’écran Bibliothèque, cliquez sur Ajouter un livre… et choisissez un fichier .elbook, .avbook, .epub, .txt, .html, .htm, .xhtml ou .zip, ou déposez-le sur la fenêtre Bibliothèque. Entrelignes repère s’il s’agit d’un paquet de livre préparé ou d’un document texte/EPUB et l’ouvre comme il faut. L’encodage (UTF-8 et Shift_JIS) est détecté automatiquement. Les EPUB protégés par DRM ne sont pas pris en charge.',
        ],
      },
      {
        heading: 'Depuis le web',
        paragraphs: [
          'Dans l’écran Bibliothèque, choisissez Depuis le web… et collez soit un lien vers une page web, soit le texte lui-même. Une ligne unique commençant par http:// ou https:// est chargée comme page ; tout le reste est conservé comme texte collé. Les paragraphes suivent les retours à la ligne, et une première ligne de moins de 80 caractères devient le titre. Les images d’une page web sont téléchargées avec le texte.',
          'Certaines pages sont privées ou refusent de s’ouvrir. Dans ce cas, copiez le texte dans votre navigateur et collez-le dans la même boîte. Les liens Google Docs sont convertis automatiquement ; si le Google Doc est privé, choisissez Fichier → Télécharger → EPUB dans Google Docs, puis ajoutez ce fichier ici avec Ajouter un livre…',
          'De nombreux textes sont protégés par le droit d’auteur : pour votre lecture personnelle, vérifiez avant de partager.',
          'Les images des fichiers EPUB et des pages web s’affichent entre les lignes ; cliquez sur une image pour l’agrandir. Utilisez le bouton Images dans la fenêtre Aa pour les masquer ou les afficher.',
        ],
      },
      {
        heading: 'Domaine public',
        paragraphs: [
          'Les œuvres du domaine public et de Project Gutenberg se lisent et se partagent librement. Aozora Bunko contient aussi des œuvres encore protégées : vous pouvez les lire et en faire des copies pour un usage privé, mais toute redistribution au-delà de l’usage privé demande l’autorisation des ayants droit. Pour une traduction, le droit du traducteur peut encore être en vigueur même si celui de l’auteur original a expiré.',
        ],
      },
    ],
  },
  {
    id: 'preparing-a-book',
    title: 'Préparer un livre',
    sections: [
      {
        heading: 'L’assistant de préparation',
        paragraphs: [
          'Après le chargement d’un livre, l’assistant « Préparer ce livre » s’ouvre. Il demande la langue du livre (détectée automatiquement), une ou deux langues de traduction, le moteur de traduction et le moteur et la voix audio. Vous pouvez traduire tout de suite, préparer l’audio tout de suite ou seulement enregistrer le livre.',
          'L’étape de résumé estime le temps selon le nombre de lignes et les moteurs choisis.',
        ],
      },
      {
        heading: 'Réglages du livre',
        paragraphs: [
          'Ouvrez Réglages du livre à tout moment depuis la barre d’outils. Vous pouvez ajouter ou retirer des langues, refaire une traduction ou l’audio avec un autre moteur ou une autre voix, conserver l’ancienne version, ou préparer tout l’audio maintenant.',
        ],
      },
      {
        heading: 'Livres très longs, titre et auteur',
        paragraphs: [
          'Quand un livre dépasse 6 000 lignes, Entrelignes propose de le diviser en volumes, en coupant entre les chapitres quand c’est possible. Un livre enregistré de plus de 1 000 lignes peut aussi être divisé depuis le menu du livre (⚙) avec Diviser en volumes… ; le livre complet reste dans votre bibliothèque. Les traductions et l’audio préparé sont conservés, et la fiche de lecture va dans le premier volume.',
          'Pour modifier le titre ou l’auteur, ouvrez Réglages du livre : la section Titre et auteur en haut permet de les modifier et de les enregistrer.',
        ],
      },
      {
        heading: 'Traduction et préparation audio',
        paragraphs: [
          'La traduction envoie les lignes du livre au moteur choisi. La progression s’affiche et peut être annulée ; les lignes déjà traduites sont conservées. La préparation audio synthétise chaque ligne dans un cache local : la lecture est ensuite instantanée et fonctionne hors ligne.',
        ],
      },
      {
        heading: 'Combien de temps cela prend',
        paragraphs: [
          'Une nouvelle prend de quelques secondes à quelques minutes avec un moteur en ligne ; un roman complet prend plus longtemps. Un moteur local est plus lent sur la première phrase car le modèle doit se charger en mémoire. Sur un Mac de 16 Go, évitez de traduire et de préparer l’audio en même temps.',
        ],
      },
    ],
  },
  {
    id: 'translations',
    title: 'Traductions',
    sections: [
      {
        heading: 'Comparaison des moteurs',
        paragraphs: [
          'Gemini (en ligne, offre gratuite avec votre clé) : bonne qualité littéraire et bon contexte ; créez une clé sur https://aistudio.google.com/apikey.',
          'OpenAI (en ligne, clé payante) : très bonne qualité et nombreuses langues.',
          'DeepL (en ligne, clé gratuite ou payante) : rapide et précis, plus littéral que Gemini pour la littérature.',
          'PLaMo sur ce Mac (gratuit, privé, via Ollama) : aucun réseau nécessaire une fois le modèle téléchargé ; idéal pour la confidentialité.',
          'Ollama ou autre serveur IA : tout serveur compatible OpenAI comme Ollama, LM Studio ou un tunnel Google Colab. L’application affiche le nom du modèle et l’endroit où il tourne : les modèles Ollama dont le nom finit par « cloud » tournent sur les serveurs d’Ollama, et le texte quitte donc votre Mac. Le serveur et le modèle se choisissent dans les réglages de traduction et d’IA, après avoir sélectionné ce moteur.',
        ],
      },
      {
        heading: 'Autant de langues que vous voulez',
        paragraphs: [
          'Dans Réglages du livre, ajoutez autant de langues de traduction que vous le souhaitez ; les cases à cocher excluent la langue du livre. Chaque langue est traduite et enregistrée séparément, ligne par ligne, sans limite.',
          'Dans le panneau d’affichage Aa, activez ou masquez chaque langue de traduction et utilisez les flèches haut et bas pour choisir leur ordre sous chaque ligne. Ajouter une langue… y ouvre Réglages du livre. PLaMo est à son meilleur entre le japonais et l’anglais ; pour une autre paire, comparez un chapitre avec Gemini.',
        ],
      },
      {
        heading: 'Refaire et conserver d’anciennes versions',
        paragraphs: [
          'Quand vous refaites une traduction dans Réglages du livre, l’application demande si vous voulez conserver la traduction actuelle comme ancienne version. Les versions conservées restent disponibles et réversibles. C’est aussi vrai pour les voix et l’audio préparé.',
        ],
      },
      {
        heading: 'Fichier de glossaire',
        paragraphs: [
          'PLaMo et la traduction locale peuvent utiliser un fichier de glossaire. Placez-le dans ~/Library/Application Support/entrelignes/glossary.txt. Les lignes commençant par # sont des commentaires, [ja>en] ouvre une section pour une paire de langues, et chaque entrée s’écrit source => traduction.',
          'Exemple :',
        ],
        code: ['# Mon glossaire', '[ja>en]', '猫耳 => oreilles de chat', '先輩 => senpai'],
      },
    ],
  },
  {
    id: 'keys',
    title: 'Services en ligne et clés',
    sections: [
      {
        heading: 'Ce que chaque service permet',
        paragraphs: [
          'Gemini : traduction et voix. Créez une clé sur https://aistudio.google.com/apikey.',
          'OpenRouter : traduction et voix. Créez une clé sur https://openrouter.ai/keys.',
          'Ollama Cloud : traduction uniquement. Créez une clé sur https://ollama.com/settings/keys.',
          'Claude (Anthropic) : traduction uniquement. Créez une clé sur https://platform.claude.com/settings/keys.',
          'OpenAI : traduction uniquement dans cette version ; son service de voix s’arrête le 6 janvier 2027. Créez une clé sur https://platform.openai.com/api-keys.',
        ],
      },
      {
        heading: 'Ce qui est envoyé',
        paragraphs: [
          'Quand vous traduisez ou préparez l’audio avec un service en ligne, l’application envoie le texte des lignes du livre à ce fournisseur. Rien n’est envoyé tant que vous ne lancez pas cette action.',
        ],
      },
      {
        heading: 'Qui paie',
        paragraphs: [
          'Chaque service en ligne est facturé au propriétaire de la clé que vous avez saisie. L’application affiche le nombre de lignes et de caractères avant une action payante, sans estimer de prix. Les voix en ligne gratuites (Microsoft Edge et Google) ne demandent aucune clé et ne coûtent rien.',
        ],
      },
      {
        heading: 'Supprimer une clé',
        paragraphs: [
          'Ouvrez Réglages → Services IA, ouvrez la ligne du fournisseur puis cliquez sur Supprimer la clé. La clé est effacée de ce Mac ; vous pouvez aussi la révoquer sur le site du fournisseur.',
        ],
      },
    ],
  },
  {
    id: 'listening',
    title: 'Écoute',
    sections: [
      {
        heading: 'Voix',
        paragraphs: [
          'Choisissez le moteur vocal dans l’onglet Voix. Les voix en ligne (Microsoft Edge TTS et Google TTS) sont gratuites et ne demandent aucune installation, mais nécessitent Internet. OpenAI TTS utilise votre clé OpenAI. Les voix locales incluent VOICEVOX, AivisSpeech, SHAREVOX, COEIROINK, Style-Bert-VITS2, Kokoro et la voix locale Qwen ; elles fonctionnent hors ligne une fois installées.',
          'Le même onglet permet de choisir la voix du narrateur, la voix des dialogues et une voix par personnage.',
        ],
      },
      {
        heading: 'Texte lu à voix haute',
        paragraphs: [
          'La lecture, le bouton de lecture d’une ligne, l’audio préparé et la lecture continue lisent toujours le texte original du livre, dans la langue du livre. Les traductions s’affichent sous chaque ligne ; pour écouter une traduction, choisissez-la dans la fenêtre d’export lors de la création d’un livre audio.',
        ],
      },
      {
        heading: 'Répéter après moi',
        paragraphs: [
          'Utilisez « Répétez après moi » (Désactivé / 1× / 2× / 3×) pour que la lecture répète chaque phrase : après chaque lecture, la narration marque une pause environ aussi longue que la phrase pour que vous puissiez la dire à voix haute. Avec 2× ou 3×, elle lit la phrase autant de fois avant de passer à la suivante. Le petit bouton de répétition de chaque ligne fait de même pour cette ligne, puis s’arrête. Les titres de chapitre et les lignes sans texte prononçable sont lus une fois sans pause. Modifier le réglage pendant la lecture s’applique à partir de la phrase suivante.',
        ],
      },
      {
        heading: 'Écoute hors ligne',
        paragraphs: [
          'L’audio préparé est mis en cache sur ce Mac et se lit sans Internet. Les moteurs locaux n’ont besoin d’Internet que pour télécharger leurs modèles. Les voix gratuites en ligne nécessitent Internet à chaque lecture, sauf si l’audio a été préparé avant.',
        ],
      },
    ],
  },
  {
    id: 'hover-dictionary',
    title: 'Dictionnaire au survol',
    sections: [
      {
        paragraphs: [
          'Survolez un mot en lisant pour voir sa lecture et son sens sans quitter la page. Les dictionnaires sont fournis avec l’application : les recherches fonctionnent hors ligne et rien n’est envoyé.',
        ],
      },
      {
        heading: 'Langues',
        paragraphs: [
          'Les livres japonais utilisent un dictionnaire d’apprenant intégré avec sens en anglais ou en français, niveau JLPT (N5–N1), accent de hauteur et explications grammaticales des particules et auxiliaires. Les mots fléchis affichent leur forme dictionnaire.',
          'Les mots des livres anglais sont expliqués en japonais ou en français, ceux des livres allemands et espagnols en anglais, en japonais ou en français, ceux des livres français en anglais, en japonais ou par des définitions simples en français. Le sens suit la première traduction affichée, ou la langue choisie dans Aa → Sens des mots. Les premiers dictionnaires viennent de JMdict (japonais→anglais), d’EJDict (anglais→japonais) et de Wiktionary (français, allemand, espagnol→anglais) ; les autres en ont été tirés par une IA et peuvent contenir des erreurs. Un mot absent dans une langue est expliqué dans une autre.',
        ],
      },
      {
        heading: 'Lectures japonaises',
        paragraphs: [
          'Dans les livres japonais, vous pouvez afficher furigana ou ruby romaji au-dessus des mots, et l’infobulle de survol montre la lecture du mot sous le curseur. Faites un clic droit sur un mot pour l’ajouter au dictionnaire de lecture ou à votre carnet de vocabulaire.',
        ],
      },
    ],
  },
  {
    id: 'reading-notes',
    title: 'Fiche de lecture',
    sections: [
      {
        paragraphs: [
          'La fiche de lecture est un ensemble de notes Markdown facultatives pour un livre, un fichier par langue. Elle reste à côté de votre lecture et n’est jamais mélangée au texte du livre.',
        ],
      },
      {
        heading: 'Ouvrir et écrire une fiche',
        paragraphs: [
          'Cliquez sur l’icône de carnet dans la barre de lecture (entre Aa et le menu du livre) ou appuyez sur Cmd/Ctrl+I. Le panneau s’ouvre à droite ; dans une fenêtre étroite, il glisse par-dessus la page. Cliquez sur Écrire une fiche pour partir d’un court modèle, ou sur le crayon pour modifier. Enregistrez avec le bouton Enregistrer ; enregistrer une fiche vide la supprime. L’icône de carnet affiche un petit point quand le livre a des notes.',
          'Le panneau utilise un petit sous-ensemble sûr de Markdown : titres, paragraphes, listes, citations, gras, italique et liens http/https. Les images et le HTML sont affichés comme du texte brut.',
        ],
      },
      {
        heading: 'Langues',
        paragraphs: [
          'Chaque fiche a un onglet de langue. Utilisez + pour ajouter une langue du livre ou de ses traductions. Les notes sont enregistrées dans notes/<lang>.md à côté du livre et sont incluses dans le paquet .elbook partagé.',
        ],
      },
      {
        heading: 'Demander de l’aide à une IA',
        paragraphs: [
          'Copier une demande pour votre IA copie un prompt avec le titre, l’auteur, la langue et la liste des sections. Collez-le dans n’importe quel assistant IA, puis collez la réponse avec Coller une fiche. Le prompt demande à l’IA de ne pas dévoiler l’intrigue, mais un texte d’IA peut contenir des erreurs : vérifiez les noms, les dates et les faits avant de vous y fier.',
        ],
      },
    ],
  },
  {
    id: 'bookmarks',
    title: 'Signets, numéros de ligne et positions de lecture',
    sections: [
      {
        paragraphs: [
          'Chaque livre retient où vous vous êtes arrêté sur chaque Mac. À l’ouverture d’un livre de la bibliothèque, le lecteur reprend à la position la plus récente ; si un autre Mac était plus de dix lignes plus loin, une petite barre propose d’y aller.',
          'Les numéros de ligne apparaissent dans la marge gauche du lecteur horizontal. Choisissez Au survol, Toujours ou Masquer dans Aides à la lecture du menu Aa.',
        ],
      },
      {
        heading: 'Ajouter et utiliser des signets',
        paragraphs: [
          'Survolez une ligne puis cliquez sur le ruban à côté du bouton de lecture, ou appuyez sur Cmd/Ctrl+D, pour ajouter un signet à la ligne courante. Choisissez une des cinq couleurs et ajoutez une note sur une ligne dans la petite fenêtre. Cliquez de nouveau sur un ruban pour le modifier ou le retirer. L’icône de signet dans la barre d’outils liste les signets de ce livre et la dernière position sur chaque Mac.',
          'Utilisez Cmd/Ctrl+L ou cliquez sur le compteur de lignes de la barre de lecture pour aller à une ligne. Les signets sont enregistrés par Mac dans le dossier de la bibliothèque et peuvent être inclus dans un paquet .elbook partagé.',
        ],
      },
    ],
  },
  {
    id: 'library',
    title: 'Votre bibliothèque et plusieurs Mac',
    sections: [
      {
        paragraphs: [
          'Par défaut, les livres sont conservés dans l’application. C’est l’option la plus simple et elle ne demande aucun réglage.',
        ],
      },
      {
        heading: 'Choisir un dossier partagé',
        paragraphs: [
          'Dans le guide de bienvenue ou dans la section Votre bibliothèque de cette aide, choisissez « Dans un dossier que je choisis » et sélectionnez un dossier. Chaque livre vit alors dans son propre sous-dossier avec son texte, ses traductions et son audio préparé en MP3. Vous pouvez copier les livres existants dans ce dossier lors du changement.',
        ],
      },
      {
        heading: 'Étagères',
        paragraphs: [
          'Quand vos livres sont dans un dossier de votre choix, vous pouvez les ranger sur des étagères, par exemple À préparer, Pour les enfants, En cours, Lus. Dans la bibliothèque, choisissez … → Ranger sur une étagère sur un livre, puis une étagère ou le nom d’une nouvelle ; les étagères apparaissent ensuite comme des boutons au-dessus des livres. Une étagère est un sous-dossier ordinaire : vous pouvez aussi créer, renommer ou supprimer des sous-dossiers et déplacer les dossiers des livres dans le Finder. Les autres Mac qui partagent le dossier ont besoin de la version 1.5.2 ou plus récente ; les versions plus anciennes n’affichent pas les livres rangés sur les étagères.',
        ],
      },
      {
        heading: 'Syncthing ou iCloud Drive',
        paragraphs: [
          'Choisissez un dossier déjà synchronisé entre vos Mac par Syncthing ou iCloud Drive. Un livre préparé sur un Mac apparaît alors sur les autres, et l’audio est importé automatiquement dans le cache local de chaque Mac.',
        ],
      },
      {
        heading: 'Positions de lecture',
        paragraphs: [
          'Entrelignes retient la ligne que vous écoutez ou, quand vous lisez sans le son, la ligne en haut de la page. Chaque Mac garde sa propre position de lecture dans un fichier positions du dossier du livre. À l’ouverture, Entrelignes utilise la position la plus récente de tous les Mac, ce qui permet de reprendre là où vous vous êtes arrêté sur une autre machine.',
        ],
      },
    ],
  },
  {
    id: 'sharing',
    title: 'Partage et iPad / Android',
    sections: [
      {
        heading: 'Partager ce livre… (.elbook)',
        paragraphs: [
          'Enregistrez le livre dans votre bibliothèque, puis choisissez Partager ce livre… dans le menu du livre. Une petite fenêtre permet de cocher les langues à inclure, ainsi que l’audio (avec une taille approximative) et les notes de lecture. Les langues non cochées sont omises uniquement de la copie exportée ; le livre de votre bibliothèque n’est jamais modifié. Entrelignes crée ensuite un fichier .elbook contenant le texte, les traductions, l’audio préparé en MP3 et les notes. Vous pouvez l’envoyer par e-mail, AirDrop ou clé USB. Rien n’est envoyé sur un serveur.',
        ],
      },
      {
        heading: 'Partager ou exporter ?',
        paragraphs: [
          'Partager ce livre… crée un seul fichier .elbook avec le texte, les traductions, l’audio et les notes pour Entrelignes ou son lecteur iPad.',
          'Exporter comme livre audio ou document… crée des MP3, M4B, sous-titres, HTML ou Markdown pour d’autres applications. Dans cette fenêtre, Original indique la vraie langue du livre et les choix de traduction listent toutes les langues du livre.',
        ],
      },
      {
        heading: 'Le lecteur web',
        paragraphs: [
          'Le projet contient un petit lecteur web hors ligne (le dossier web-reader). Il fonctionne dans tout navigateur moderne sur iPad, Android ou ordinateur et reste disponible hors ligne après le premier chargement, servi en HTTPS ou depuis un serveur local.',
        ],
      },
      {
        heading: 'Ouvrir un .elbook sur iPad ou Android',
        paragraphs: [
          'Ouvrez le lecteur web dans Safari ou Chrome, appuyez sur « Ouvrir un livre (.elbook) » et choisissez le fichier. Le livre est stocké uniquement dans le navigateur de cet appareil et se lit ensuite sans connexion.',
        ],
      },
    ],
  },
  {
    id: 'local-tools',
    title: 'Outils locaux (Ollama, PLaMo, voix Qwen)',
    sections: [
      {
        heading: 'Présentation et tailles',
        paragraphs: [
          'Ollama est une petite application gratuite (environ 0,5 Go) qui fait tourner des modèles d’IA locaux sur votre Mac. PLaMo 3 Translate tourne dans Ollama pour une traduction privée. Tailles : PLaMo 2B (1,8 Go), 8B (5,3 Go) et 31B (19 Go). 2B convient aux Mac de 8 Go (lentement, une tâche à la fois), 8B aux Mac de 16–48 Go, et 31B demande 64 Go ou plus.',
          'La voix locale Qwen passe par le serveur mlx-audio et offre la meilleure qualité hors ligne. Le modèle 1.7B fait environ 2,4 Go plus 0,6 Go d’outils ; le petit modèle 0.6B fait environ 1 Go et convient aux Mac de 8 Go. Les outils locaux exigent un Mac Apple Silicon (macOS 14 ou plus récent).',
        ],
      },
      {
        heading: 'Installer avec le guide de bienvenue',
        paragraphs: [
          'Relancez le guide de bienvenue depuis cette fenêtre d’aide, en haut de Réglages → Apparence, dans Réglages → Outils locaux, ou depuis le menu de l’application (Entrelignes → Guide de bienvenue…). Aux étapes Voix et Traduction, chaque taille de modèle a son propre bouton Installer : l’application affiche la taille et demande confirmation avant toute installation. Vous pouvez aussi ajouter ou changer les modèles PLaMo et Qwen à tout moment dans Réglages → Outils locaux et Réglages → Traduction. Ollama s’installe en le téléchargeant sur https://ollama.com/download puis en le glissant dans Applications.',
        ],
      },
      {
        heading: 'Installer soi-même',
        paragraphs: [
          'Ouvrez le Terminal et exécutez les commandes ci-dessous. Pour PLaMo, installez d’abord Ollama depuis ollama.com/download, ouvrez-le une fois, puis téléchargez un modèle (remplacez 8b par 2b ou 31b selon votre Mac).',
        ],
        code: [
          'curl -LsSf https://astral.sh/uv/install.sh | sh',
          "~/.local/bin/uv tool install 'mlx-audio[tts,server]'",
          'ollama pull hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
        ],
      },
      {
        heading: 'Comment les supprimer',
        paragraphs: [
          'Pour supprimer un modèle PLaMo, exécutez ollama rm avec son nom (par exemple ollama rm hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M), puis quittez et supprimez l’application Ollama si vous n’en avez plus besoin.',
          'Pour supprimer la voix locale, exécutez ~/.local/bin/uv tool uninstall mlx-audio. Vous pouvez aussi supprimer les caches de modèles dans ~/.cache/huggingface/hub/models--mlx-community--Qwen3-TTS-* et le dossier des modèles Ollama ~/.ollama pour libérer de l’espace.',
        ],
      },
    ],
  },
  {
    id: 'shortcuts',
    title: 'Raccourcis clavier',
    sections: [
      {
        paragraphs: ['Ces raccourcis existent dans l’application. Sur Mac utilisez Cmd ; ailleurs Ctrl.'],
        steps: [
          'Cmd/Ctrl+S : enregistrer le livre en cours dans Ma bibliothèque.',
          'Cmd/Ctrl+F : ouvrir la recherche dans le livre ; Entrée va au résultat suivant, Maj+Entrée au précédent, Échap ferme la barre.',
          'Cmd/Ctrl+I : ouvrir ou fermer le panneau de fiche de lecture.',
          'Espace : lancer la lecture depuis le marque-page, ou mettre en pause et reprendre.',
          'Flèche haut / bas : jouer la ligne précédente ou suivante.',
          'R : répéter la ligne courante depuis la position du marque-page ou de lecture.',
          'Échap : fermer l’assistant de préparation, la barre de recherche ou le réglage du volume.',
          'Touches multimédia (Lecture/Pause, Suivant, Précédent) : contrôler la lecture pendant l’écoute.',
        ],
      },
    ],
  },
  {
    id: 'troubleshooting',
    title: 'Dépannage',
    sections: [
      {
        heading: 'Pas de son ou erreur de voix en ligne',
        paragraphs: [
          'Les voix gratuites en ligne sont des services non officiels et peuvent changer ou cesser de fonctionner. Ouvrez l’onglet Voix, appuyez sur Réessayer et essayez une autre voix. Si l’erreur persiste, passez à un autre moteur en ligne ou installez une voix locale.',
        ],
      },
      {
        heading: 'Ollama ne fonctionne pas',
        paragraphs: [
          'Ouvrez l’application Ollama depuis Applications (ou la barre des menus), attendez que son icône soit active, puis réessayez. La traduction et l’installation de PLaMo nécessitent Ollama ouvert.',
        ],
      },
      {
        heading: 'Erreurs de clé de traduction',
        paragraphs: [
          'Vérifiez que votre clé API a été collée entièrement dans l’onglet Casting IA et enregistrée. Les clés Gemini s’obtiennent sur https://aistudio.google.com/apikey. Pour OpenAI ou DeepL, vérifiez votre quota et facturation. Vous pouvez toujours choisir un autre moteur de traduction.',
        ],
      },
      {
        heading: 'La première phrase locale est lente',
        paragraphs: [
          'La première phrase charge le modèle vocal en mémoire, ce qui peut prendre du temps. Les lignes suivantes sont beaucoup plus rapides. Sur un Mac de 16 Go, évitez de traduire et de préparer l’audio en même temps.',
        ],
      },
      {
        heading: 'Journaux de diagnostic',
        paragraphs: [
          'Le journal principal se trouve dans ~/Library/Application Support/entrelignes/app-diagnostic.log. Les journaux d’installation des outils locaux sont dans ~/Library/Application Support/entrelignes/install-logs/. Le bouton Afficher le journal permet de les ouvrir après un échec.',
        ],
      },
    ],
  },
  {
    id: 'privacy',
    title: 'Confidentialité',
    sections: [
      {
        paragraphs: [
          'Ce qui quitte votre Mac dépend du moteur choisi.',
          'La traduction en ligne (Gemini, OpenAI, DeepL) envoie les lignes du livre au fournisseur choisi. Les voix en ligne (Edge TTS, Google TTS, OpenAI TTS) envoient le texte lu à ce service. Rien d’autre n’est envoyé.',
          'Les moteurs locaux n’envoient rien : PLaMo via Ollama, la voix locale Qwen, les autres serveurs TTS locaux, le dictionnaire au survol et le lecteur web fonctionnent sur votre appareil. L’application n’utilise Internet que pour télécharger des modèles ou des catalogues à votre demande.',
        ],
      },
      {
        heading: 'Clés API et stockage',
        paragraphs: [
          'Les clés API sont stockées chiffrées sur ce Mac avec le stockage sécurisé du système (Trousseau sur macOS). Livres, traductions, audio et journaux restent dans votre dossier de bibliothèque ou dans les données locales de l’application.',
        ],
      },
    ],
  },
  {
    id: 'credits',
    title: 'Crédits et licences',
    sections: [
      {
        paragraphs: [
          'Entrelignes est basé sur AozoraVoice de sukesan666 (licence MIT) : https://github.com/sukesan666/AozoraVoice.',
          'Dictionnaires au survol : les données japonaises utilisent JMdict (EDRDG), les accents kanjium et OpenJLPT ; les glossaires anglais→japonais viennent d’EJDict (CC0) ; les glossaires français, allemands et espagnols dérivent de Wiktionary via kaikki.org (CC BY-SA 4.0).',
          'Les livres viennent de Project Gutenberg et d’Aozora Bunko. Aozora Bunko est porté par des bénévoles : vous pouvez les soutenir via le Hon no Mirai Fund.',
          'IA locale : PLaMo 3 Translate est utilisé sous licence PLaMo Community License (usage non commercial gratuit) ; Qwen3-TTS sous licence Apache 2.0. Les autres outils intégrés incluent Sudachi, kuromoji, FFmpeg, Electron et React.',
        ],
      },
    ],
  },
];

const JA_TOPICS: HelpTopic[] = [
  {
    id: 'getting-started',
    title: 'はじめかた',
    sections: [
      {
        paragraphs: [
          'Entrelignes は、いろいろな言語の本を読んだり聞いたりするためのアプリです。画面で本を読み、行の下に翻訳を表示し、自然な声で聞き、わからない単語を調べられます。',
          '青空文庫、Project Gutenberg、手元の EPUB やテキストファイルに対応しています。共有を選ばない限り、読む内容はこのMacの中に残ります。',
        ],
      },
      {
        heading: '3つのステップ',
        paragraphs: ['どの本も同じ流れで使えます:'],
        steps: [
          '本を探す: 「作品」タブで青空文庫や Project Gutenberg を検索するか、Macのファイルを開きます。',
          '準備する: 本のウィザードで言語、翻訳、声を選びます。あとから「本の設定」で変更できます。',
          '読む・聞く: 行をクリックして再生したり、連続再生したり、翻訳の表示を切り替えたりできます。',
        ],
      },
      {
        heading: '保存',
        paragraphs: [
          'Cmd+S（ほかのOSでは Ctrl+S）か「マイライブラリに保存」を押すと、読み修正・翻訳・配役・辞書を保存できます。保存した本は「作品」タブのマイライブラリに表示されます。',
        ],
      },
      {
        heading: 'ウェルカムガイドをもう一度実行する',
        paragraphs: [
          'ウェルカムガイドは、このヘルプ、設定 → 外観の上部、設定 → ローカルツール、アプリのメニュー（Entrelignes → ウェルカムガイド…）からいつでも再実行できます。現在の設定が選択済みで表示され、何かを選ばない限り設定は変わりません。',
        ],
      },
    ],
  },
  {
    id: 'finding-books',
    title: '本を探す',
    sections: [
      {
        heading: '青空文庫',
        paragraphs: [
          '青空文庫カタログ検索では、作品名や著者名を漢字・かなで検索できます。初回検索で公式カタログ（約17,700作品）をダウンロードし、以後はオフラインでもすぐ検索できます。新字新仮名や著作権なしの作品だけに絞り込めます。',
          '50音インデックスでは、作家別・作品別に五十音から探せます。作品をクリックすると、本文・ルビ・注記を自動で処理して読み込みます。',
        ],
      },
      {
        heading: 'Project Gutenberg',
        paragraphs: [
          '「作品」タブの Gutenberg 検索では、英語などの西洋古典を探せます。結果はそのまま編集できる行として開きます。',
        ],
      },
      {
        heading: '手元のファイル',
        paragraphs: [
          '「ライブラリ」画面で「本を追加…」をクリックし、.elbook / .avbook / .epub / .txt / .html / .htm / .xhtml / .zip ファイルを選ぶか、ライブラリ画面にドロップします。準備済みの本のパッケージか、テキスト/EPUB の文書かを自動で判別して開きます。文字コード（UTF-8・Shift_JIS）は自動判定します。DRM付きの EPUB は開けません。',
        ],
      },
      {
        heading: 'ウェブから読み込む',
        paragraphs: [
          '「ライブラリ」画面で「ウェブから…」を選び、ウェブページのリンクかテキストそのものを貼り付けます。http:// または https:// で始まる1行だけの場合はページとして読み込み、それ以外は貼り付けたテキストとして扱います。段落は改行で区切られ、80文字未満の最初の行はタイトルになります。ウェブページの画像もテキストと一緒にダウンロードされます。',
          '非公開のページや開けないページもあります。その場合はブラウザでテキストをコピーし、同じ欄に貼り付けてください。Google ドキュメントのリンクは自動で変換されます。Google Doc が非公開の場合は、Google ドキュメントで「ファイル」→「ダウンロード」→「EPUB」を選び、「本を追加…」からそのファイルを追加してください。',
          '多くのテキストは著作権で保護されています。個人的な読書には問題ありませんが、共有する前には確認してください。',
          'EPUB ファイルやウェブページの画像は行の間にはさまれます。画像をクリックすると拡大表示できます。表示を切り替えるには、Aa ポップオーバーの「画像」スイッチを使います。',
        ],
      },
      {
        heading: '著作権について',
        paragraphs: [
          'Project Gutenberg や著作権の切れた作品は自由に読んだり共有したりできます。青空文庫には著作権が存続する作品も含まれており、読むことや私的使用の範囲での複製はできますが、それを超える再配布には権利者の許諾が必要です。翻訳作品では、原作者の権利が切れていても訳者の権利が残っている場合があります。',
        ],
      },
    ],
  },
  {
    id: 'preparing-a-book',
    title: '本を準備する',
    sections: [
      {
        heading: '本のウィザード',
        paragraphs: [
          '本を読み込むと「この本を準備する」ウィザードが開きます。本の言語（自動判定）、翻訳を1つか2つ表示するか、翻訳エンジン、音声エンジンと声を選びます。今すぐ翻訳する、今すぐ全音声を準備する、あとでまとめて保存する、から選べます。',
          '確認画面には、行数と選んだエンジンから見積もった所要時間が表示されます。',
        ],
      },
      {
        heading: '本の設定',
        paragraphs: [
          '編集画面のツールバーから、いつでも「本の設定」を開けます。翻訳言語の追加・削除、別のエンジンや声でのやり直し、前の版を残す、今すぐ全音声を準備する、などができます。',
        ],
      },
      {
        heading: 'とても長い本、書名と著者',
        paragraphs: [
          '本が 6,000 行を超えると、Entrelignes はいくつかの巻に分割するか提案します。できるだけ章の区切りで切ります。1,000 行を超える保存済みの本も、本のメニュー（⚙）の「巻に分割…」から分割できます。元の完全な本はライブラリに残ります。翻訳と準備済みの音声は残り、読書ノートは最初の巻に入ります。',
          '書名や著者を変えるには「本の設定」を開き、一番上の「書名と著者」で編集して保存します。',
        ],
      },
      {
        heading: '翻訳と音声準備',
        paragraphs: [
          '翻訳は本の行を選んだエンジンに送ります。進捗が表示され、中止もできます。翻訳済みの行は保持されます。音声準備は各行を合成してローカルキャッシュに保存するので、再生はすぐで、あとからオフラインでも聞けます。',
        ],
      },
      {
        heading: '所要時間の目安',
        paragraphs: [
          '短編ならオンラインエンジンで数秒〜数分、長編はそれ以上かかります。ローカルエンジンは最初の1文でモデルをメモリに読み込むため遅くなります。メモリ16 GBのMacでは、翻訳と音声準備を同時に進めないでください。',
        ],
      },
    ],
  },
  {
    id: 'translations',
    title: '翻訳',
    sections: [
      {
        heading: 'エンジンの比較',
        paragraphs: [
          'Gemini（オンライン・自分のキーで無料枠あり）: 文学的品質と文脈の保持が良好。https://aistudio.google.com/apikey でキーを作れます。',
          'OpenAI（オンライン・有料キー）: 高品質で対応言語も多い。',
          'DeepL（オンライン・無料/有料キー）: 速く正確。文学では Gemini より直訳寄り。',
          'このMac上の PLaMo（無料・プライベート・Ollama経由）: モデルをダウンロードすればネット不要。プライバシー向き。',
          'Ollama などの AI サーバー: Ollama、LM Studio、Google Colab トンネルなど OpenAI 互換サーバー。モデル名と動く場所がアプリに表示されます。名前が「cloud」で終わる Ollama のモデルは Ollama のサーバーで動くため、テキストは Mac の外に送られます。サーバーとモデルは「設定」→「翻訳とAI」でこのエンジンを選んだあとに変更できます。',
        ],
      },
      {
        heading: '言語はいくつでも',
        paragraphs: [
          '「本の設定」では、翻訳言語をいくつでも追加できます（チェックボックスに本の言語は出ません）。各言語は行ごとに別々に翻訳・保存され、言語数の上限はありません。',
          'Aa の表示パネルでは、各翻訳言語の表示・非表示を切り替え、上下の矢印で各行の下に表示する順番を並べ替えられます。「言語を追加…」からは「本の設定」が開きます。PLaMo は日本語と英語の間の翻訳がいちばん得意です。ほかの言語ペアは、1章だけでも Gemini と比べてみてください。',
        ],
      },
      {
        heading: 'やり直しと過去の版',
        paragraphs: [
          '「本の設定」で翻訳をやり直すとき、今の翻訳を過去の版として残すか確認されます。残した版はいつでも切り替えて使えます。声や準備済み音声でも同じです。',
        ],
      },
      {
        heading: '用語集ファイル',
        paragraphs: [
          'PLaMo とローカル翻訳では用語集ファイルを使えます。~/Library/Application Support/entrelignes/glossary.txt に置きます。# で始まる行はコメント、[ja>en] で言語ペアの区切り、各項目は 元の語 => 訳語 と書きます。',
          '例:',
        ],
        code: ['# 用語集', '[ja>en]', '猫耳 => cat ears', '先輩 => senpai'],
      },
    ],
  },
  {
    id: 'keys',
    title: 'オンラインサービスとキー',
    sections: [
      {
        heading: '各サービスのできること',
        paragraphs: [
          'Gemini: 翻訳と音声。https://aistudio.google.com/apikey でキーを作れます。',
          'OpenRouter: 翻訳と音声。https://openrouter.ai/keys でキーを作れます。',
          'Ollama Cloud: 翻訳のみ。https://ollama.com/settings/keys でキーを作れます。',
          'Claude（Anthropic）: 翻訳のみ。https://platform.claude.com/settings/keys でキーを作れます。',
          'OpenAI: このバージョンでは翻訳のみで、音声サービスは2027年1月6日に終了します。https://platform.openai.com/api-keys でキーを作れます。',
        ],
      },
      {
        heading: '送信されるもの',
        paragraphs: [
          'オンラインサービスで翻訳や音声準備を行うと、本の各行のテキストがそのプロバイダーに送信されます。これらの操作を実行しない限り、何も送信されません。',
        ],
      },
      {
        heading: '誰に請求されるか',
        paragraphs: [
          'オンラインサービスの料金は、入力したキーの持ち主に請求されます。アプリは有料の操作の前に「行数」と「文字数」を表示しますが、金額の見積もりはしません。無料のオンライン音声（Microsoft Edge・Google）はキー不要で料金もかかりません。',
        ],
      },
      {
        heading: 'キーの削除',
        paragraphs: [
          '「設定」→「AI サービス」を開き、プロバイダーの行を開いて「キーを削除」をクリックします。キーはこのMacから消去されます。プロバイダーのサイトで無効化することもできます。',
        ],
      },
    ],
  },
  {
    id: 'listening',
    title: '聞く',
    sections: [
      {
        heading: '声',
        paragraphs: [
          '「声」タブで音声エンジンを選びます。オンライン音声（Microsoft Edge TTS・Google TTS）は無料でインストール不要ですが、インターネットが必要です。OpenAI TTS は OpenAI キーを使います。ローカル音声には VOICEVOX、AivisSpeech、SHAREVOX、COEIROINK、Style-Bert-VITS2、Kokoro、Qwen ローカル音声があり、導入後はオフラインで動きます。',
          '同じタブでナレーターの声、セリフの声、登場人物ごとの声を選べます。',
        ],
      },
      {
        heading: '読み上げるテキスト',
        paragraphs: [
          '再生、行の再生ボタン、準備済みの音声、連続再生は、常に本の言語で原文を読み上げます。翻訳は各行の下に表示されます。翻訳を聞くには、音声ブックの書き出しウィンドウで翻訳言語を選んでください。',
        ],
      },
      {
        heading: 'リピート練習',
        paragraphs: [
          '「リピート練習」（オフ / 1× / 2× / 3×）をオンにすると、連続再生で1文を読み終えるたびに、自分で声に出して言えるよう文と同じくらいの長さの間をあけます。2×・3×では、その文を指定回数くり返してから次の文へ進みます。各行の小さなリピートボタンは、その1行だけ同じようにくり返してから止まります。章見出しと読み上げるテキストのない行は、間をあけず1回だけ再生します。再生中に設定を変えると、次の文から反映されます。',
        ],
      },
      {
        heading: 'オフラインで聞く',
        paragraphs: [
          '準備済みの音声はこのMacにキャッシュされ、インターネットなしで再生できます。ローカルエンジンはモデルのダウンロード時だけネットを使います。無料のオンライン音声は、事前に音声を準備していない限り再生のたびにネットが必要です。',
        ],
      },
    ],
  },
  {
    id: 'hover-dictionary',
    title: 'ホバー辞書',
    sections: [
      {
        paragraphs: [
          '読んでいるときに単語へマウスを乗せると、ページを離れずに読みや意味を確認できます。辞書はアプリに同梱されているので、オフラインで調べられ、どこにも送信しません。',
        ],
      },
      {
        heading: '対応言語',
        paragraphs: [
          '日本語の本は、内蔵の学習者辞書で英語またはフランス語の意味、JLPT レベル（N5〜N1）、ピッチアクセント、助詞・助動詞の文法説明を表示します。活用した語は辞書形も表示します。',
          '英語の本の語は日本語かフランス語で、ドイツ語・スペイン語の本の語は英語・日本語・フランス語で、フランス語の本の語は英語・日本語、またはやさしいフランス語の定義で説明します。最初に表示している訳の言語に合わせますが、「Aa」の「語の意味」で選ぶこともできます。元の辞書は JMdict（日本語→英語）、EJDict（英語→日本語）、Wiktionary（フランス語・ドイツ語・スペイン語→英語）です。ほかの辞書はそれをもとに AI で作ったものなので、まれに誤りがあります。ある言語に意味がない語は、別の言語で表示します。',
        ],
      },
      {
        heading: '日本語の読み',
        paragraphs: [
          '日本語の本では、語の上にふりがなやローマ字ルビを表示でき、ホバーの吹き出しにカーソル下の語の読みが出ます。単語を右クリックして読み辞書や単語帳に追加できます。',
        ],
      },
    ],
  },
  {
    id: 'reading-notes',
    title: '読書ノート',
    sections: [
      {
        paragraphs: [
          '読書ノートは、本ごとに言語別のファイルで残せる Markdown のメモです（任意）。本文とは分けて保存され、本文に混ざることはありません。',
        ],
      },
      {
        heading: '開く・書く',
        paragraphs: [
          '読書画面のツールバーにあるノートのアイコン（Aa と本のメニューの間）をクリックするか、Cmd/Ctrl+I を押します。パネルは右側に開き、狭いウィンドウではページの上に重なって表示されます。「ノートを書く」で短いテンプレートから書き始め、鉛筆ボタンで編集できます。保存ボタンで保存し、空のノートを保存すると削除されます。ノートがある本では、アイコンに小さな点が表示されます。',
          'パネルでは安全な Markdown の一部だけを使えます：見出し、段落、リスト、引用、太字、斜体、http/https のリンク。画像や HTML はそのまま文字として表示されます。',
        ],
      },
      {
        heading: '言語',
        paragraphs: [
          'ノートは言語ごとにタブで切り替えます。＋ボタンで、本の言語や翻訳の言語から追加できます。ノートは本の隣の notes/<lang>.md に保存され、.elbook パッケージを共有するときにも含まれます。',
        ],
      },
      {
        heading: 'AI に手伝ってもらう',
        paragraphs: [
          '「AI に書いてもらう」を押すと、書名・著者・言語・見出しの一覧を含む依頼文がクリップボードにコピーされます。AI アシスタントに貼り付けて、返ってきた答えを「貼り付け」で取り込めます。依頼文にはネタバレを避けるよう書いてありますが、AI の文章には誤りが含まれることがあります。人名・年号・事実は確認してから使ってください。',
        ],
      },
    ],
  },
  {
    id: 'bookmarks',
    title: 'ブックマーク・行番号・読書位置',
    sections: [
      {
        paragraphs: [
          '本ごとに、Mac ごとの読書位置が保存されます。ライブラリの本を開くと、いちばん新しい位置から始まります。ほかの Mac の位置が 10 行以上先だった場合は、そこへ移動する小さなバーが表示されます。',
          '横書きの読書画面では、左の余白に行番号を表示します。Aa メニューの「読書補助」で「ホバー時」「常に表示」「非表示」を選べます。',
        ],
      },
      {
        heading: 'ブックマークを追加・利用する',
        paragraphs: [
          '行にマウスを乗せて再生ボタンの横のリボンをクリックするか、Cmd/Ctrl+D を押すと、現在の行をブックマークできます。小さなポップアップで 5 色から選び、一行メモを追加できます。リボンをもう一度クリックすると編集・削除できます。ツールバーのブックマークアイコンから、この本のブックマークと各 Mac の最近の読書位置を確認できます。',
          'Cmd/Ctrl+L を押すか、プレイヤーバーの行数表示をクリックすると、指定した行へ移動できます。ブックマークはライブラリフォルダ内に Mac ごとに保存され、.elbook パッケージを共有するときに含めることもできます。',
        ],
      },
    ],
  },
  {
    id: 'library',
    title: 'ライブラリと複数のMac',
    sections: [
      {
        paragraphs: ['本は既定でアプリの中に保存されます。いちばん簡単で、設定は不要です。'],
      },
      {
        heading: '共有フォルダを選ぶ',
        paragraphs: [
          'ウェルカムガイド、またはこのヘルプの「ライブラリの保存先」で「自分で選んだフォルダ」を選び、フォルダを指定します。各本は専用のサブフォルダに、本文・翻訳・準備済み音声（MP3）として保存されます。変更時に既存の本をコピーすることもできます。',
        ],
      },
      {
        heading: '本棚',
        paragraphs: [
          '本を自分で選んだフォルダに保存している場合は、「準備する本」「子ども用」「読書中」「読んだ本」などの棚に分けられます。ライブラリで本の「…」→「棚に移す」を選び、棚を選ぶか新しい名前を入力してください。棚は本の一覧の上にボタンとして表示されます。棚は普通のサブフォルダなので、Finder でサブフォルダの作成・名前の変更・削除や、本のフォルダの移動もできます。フォルダを共有しているほかの Mac にも 1.5.2 以降が必要です（古い版では棚の本が表示されません）。',
        ],
      },
      {
        heading: 'Syncthing や iCloud Drive',
        paragraphs: [
          'Syncthing や iCloud Drive でMac間を同期しているフォルダを選びます。あるMacで準備した本がほかのMacにも現れ、音声は各Macのローカルキャッシュに自動で取り込まれます。',
        ],
      },
      {
        heading: '読書位置',
        paragraphs: [
          '聞いている行、または音声なしで読んでいるときは画面のいちばん上の行を記憶します。各Macは本フォルダ内の位置ファイルに自分の読書位置を記憶します。本を開くと、どのMacの位置でも最も新しいものが使われるので、別のMacで止めた場所から続けられます。',
        ],
      },
    ],
  },
  {
    id: 'sharing',
    title: '共有と iPad / Android',
    sections: [
      {
        heading: 'この本を共有…（.elbook）',
        paragraphs: [
          '本をライブラリに保存してから、本のメニューの「この本を共有…」を押します。小さなダイアログで、含める言語、音声を含めるか（おおよそのサイズ表示）、読書ノートを含めるかを選べます。チェックを外した言語は書き出すコピーから除かれるだけで、ライブラリの本は変更されません。Entrelignes は本文・翻訳・準備済み音声（MP3）・ノートをまとめた .elbook ファイルを1つ作ります。メール、AirDrop、USBメモリで渡せます。サーバーには何もアップロードしません。',
        ],
      },
      {
        heading: '共有と書き出しの違い',
        paragraphs: [
          '「この本を共有…」は、Entrelignes や iPad 用リーダーで読めるよう、本文・翻訳・音声・ノートをまとめた .elbook ファイルを1つ作ります。',
          '「音声ブックや文書として書き出し…」は、ほかのアプリ向けに MP3・M4B・字幕・HTML・Markdown を作ります。この画面では「原文」に本の実際の言語が表示され、翻訳の選択肢には本が持つすべての言語が並びます。',
        ],
      },
      {
        heading: 'Web リーダー',
        paragraphs: [
          'プロジェクトには小さなオフライン Web リーダー（web-reader フォルダ）が含まれています。iPad、Android、パソコンのモダンブラウザで動き、HTTPS かローカルサーバーで配信すれば初回読み込み後はオフラインでも使えます。',
        ],
      },
      {
        heading: 'iPad / Android で .elbook を開く',
        paragraphs: [
          'Safari や Chrome で Web リーダーを開き、「本を開く（.elbook）」をタップしてファイルを選びます。本はその端末のブラウザ内だけに保存され、ネット接続なしで読んだり聞いたりできます。',
        ],
      },
    ],
  },
  {
    id: 'local-tools',
    title: 'ローカルツール（Ollama・PLaMo・Qwen 音声）',
    sections: [
      {
        heading: '概要とサイズ',
        paragraphs: [
          'Ollama は Mac 上でローカル AI モデルを動かす無料の小さなアプリ（約0.5 GB）です。PLaMo 3 Translate は Ollama の中で動き、プライベートな翻訳をします。サイズは PLaMo 2B（1.8 GB）、8B（5.3 GB）、31B（19 GB）。2B はメモリ8 GB向け（遅いので1つずつ）、8B は16〜48 GB向け、31B は64 GB以上が必要です。',
          'Qwen ローカル音声は mlx-audio サーバーで動き、オフラインで最高品質の声を出します。1.7B モデルは約2.4 GB＋ツール0.6 GB、小さい 0.6B モデルは約1 GBでメモリ8 GB向けです。ローカルツールには Apple Silicon のMac（macOS 14以上）が必要です。',
        ],
      },
      {
        heading: 'ウェルカムガイドでインストール',
        paragraphs: [
          'ウェルカムガイドは、このヘルプ、設定 → 外観の上部、設定 → ローカルツール、アプリのメニュー（Entrelignes → ウェルカムガイド…）からもう一度実行できます。「声」と「翻訳」のステップではモデルのサイズごとにインストールボタンがあり、サイズを表示して確認してからインストールします。PLaMo と Qwen のモデルは、設定 → ローカルツールや設定 → 翻訳からいつでも追加・変更できます。Ollama 本体は https://ollama.com/download からダウンロードして Applications にドラッグします。',
        ],
      },
      {
        heading: '自分でインストールする',
        paragraphs: [
          'ターミナルを開いて下のコマンドを実行します。PLaMo の場合は先に ollama.com/download から Ollama をインストールして一度起動し、モデルを取得します（8b は 2b や 31b に置き換え可）。',
        ],
        code: [
          'curl -LsSf https://astral.sh/uv/install.sh | sh',
          "~/.local/bin/uv tool install 'mlx-audio[tts,server]'",
          'ollama pull hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M',
        ],
      },
      {
        heading: '削除するには',
        paragraphs: [
          'PLaMo モデルは ollama rm で削除します（例: ollama rm hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M）。不要なら Ollama アプリを終了して削除します。',
          'ローカル音声は ~/.local/bin/uv tool uninstall mlx-audio で削除します。空き容量を戻すには ~/.cache/huggingface/hub/models--mlx-community--Qwen3-TTS-* と Ollama のモデルフォルダ ~/.ollama も削除できます。',
        ],
      },
    ],
  },
  {
    id: 'shortcuts',
    title: 'キーボードショートカット',
    sections: [
      {
        paragraphs: ['アプリに実際にあるショートカットです。Mac では Cmd、ほかでは Ctrl を使います。'],
        steps: [
          'Cmd/Ctrl+S: 開いている本をマイライブラリに保存。',
          'Cmd/Ctrl+F: 本の中を検索。Enter で次の一致、Shift+Enter で前の一致、Escape で検索バーを閉じる。',
          'Cmd/Ctrl+I: 読書ノートのパネルを開く・閉じる。',
          'Space: しおり位置から再生、または再生中は一時停止・再開。',
          '↑ / ↓: 前の行・次の行を再生。',
          'R: しおり位置または再生中の行をくり返す。',
          'Escape: 「この本を準備する」ウィザード、検索バー、音量スライダーを閉じる。',
          'メディアキー（再生/一時停止・次へ・前へ）: 読み上げ中の再生操作。',
        ],
      },
    ],
  },
  {
    id: 'troubleshooting',
    title: '困ったとき',
    sections: [
      {
        heading: '音が出ない・オンライン音声でエラー',
        paragraphs: [
          '無料のオンライン音声は非公式のため、仕様変更で使えなくなることがあります。「声」タブで「再確認」を押し、別の声を試してください。直らない場合は別のオンラインエンジンにするか、ローカル音声をインストールします。',
        ],
      },
      {
        heading: 'Ollama not running（Ollama が起動していない）',
        paragraphs: [
          'Applications（またはメニューバー）から Ollama アプリを開き、アイコンが有効になるまで待ってから再確認してください。PLaMo の翻訳とインストールには Ollama の起動が必要です。',
        ],
      },
      {
        heading: '翻訳キーのエラー',
        paragraphs: [
          '「AI配役」タブで API キーを最後まで貼り付けて保存したか確認してください。Gemini のキーは https://aistudio.google.com/apikey で作れます。OpenAI や DeepL は利用枠と請求を確認してください。ウィザードや「本の設定」で別の翻訳エンジンも選べます。',
        ],
      },
      {
        heading: '最初のローカル音声が遅い',
        paragraphs: [
          '最初の1文で声のモデルをメモリに読み込むため、時間がかかることがあります。2文目以降は速くなります。メモリ16 GBのMacでは、翻訳と音声準備を同時に進めないでください。',
        ],
      },
      {
        heading: '診断ログ',
        paragraphs: [
          '問題を報告するときのメイン診断ログは ~/Library/Application Support/entrelignes/app-diagnostic.log です。ローカルツールのインストールログは ~/Library/Application Support/entrelignes/install-logs/ にあります。インストール失敗後は「ログを表示」で開けます。',
        ],
      },
    ],
  },
  {
    id: 'privacy',
    title: 'プライバシー',
    sections: [
      {
        paragraphs: [
          'Macの外に何が出るかは選んだエンジンによります。',
          'オンライン翻訳（Gemini・OpenAI・DeepL）は本の行をその提供元に送ります。オンライン音声（Edge TTS・Google TTS・OpenAI TTS）は読み上げるテキストをそのサービスに送ります。それ以外は送りません。',
          'ローカルエンジンは何も送りません。Ollama 経由の PLaMo、Qwen ローカル音声、その他のローカル TTS サーバー、ホバー辞書、Web リーダーはすべて端末内で動きます。インターネットを使うのは、モデルやカタログをあなたが頼んだときにダウンロードするときだけです。',
        ],
      },
      {
        heading: 'API キーとデータの保存',
        paragraphs: [
          'API キーは OS の安全な保管場所（macOS ではキーチェーン）を使って、このMacに暗号化して保存されます。本・翻訳・音声・ログは、ライブラリフォルダかアプリのローカルデータフォルダに残ります。',
        ],
      },
    ],
  },
  {
    id: 'credits',
    title: 'クレジットとライセンス',
    sections: [
      {
        paragraphs: [
          'Entrelignes は sukesan666 氏の AozoraVoice（MIT ライセンス）をもとにしています: https://github.com/sukesan666/AozoraVoice',
          'ホバー辞書: 日本語の学習者データは JMdict（EDRDG）、kanjium のアクセント、OpenJLPT を使用。英語→日本語は EJDict（CC0）、フランス語・ドイツ語・スペイン語は kaikki.org 経由の Wiktionary（CC BY-SA 4.0）由来です。',
          '本は Project Gutenberg と青空文庫から。青空文庫はボランティアに支えられています。ぜひ「本の未来基金」での支援をご検討ください。',
          'ローカル AI: PLaMo 3 Translate は PLaMo Community License（非商用は無料）、Qwen3-TTS は Apache 2.0 ライセンスで使用しています。ほかに Sudachi、kuromoji、FFmpeg、Electron、React などを使っています。',
        ],
      },
    ],
  },
];

export const HELP_CONTENT: Record<HelpLocale, HelpTopic[]> = {
  en: EN_TOPICS,
  fr: FR_TOPICS,
  ja: JA_TOPICS,
};

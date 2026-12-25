<div align="center">
  <img src="build/icon.png" alt="Entrelignes icon" width="112" height="112" />
  <h1>Entrelignes</h1>
  <p><strong>Read and listen to books in another language, with a translation under each line.</strong></p>
</div>

Many people know a foreign language a little, but not enough to enjoy its literature. Entrelignes is for them. It shows the original text, puts a translation under each line, reads the text aloud, and explains a word when you point at it.

It is a free, open-source app for Macs with an Apple chip (M1 or later). Website and download: **[entrelignes.github.io](https://entrelignes.github.io/)**

> **This is a hobby project.** It was built and audited with the help of several frontier AI models. It comes with no promise: no guarantee that it works for you, no fixed schedule, and replies may be slow.

## What it does

- **Finds books.** Search Project Gutenberg and Aozora Bunko (Japanese classics) from the app, open your own EPUB, text or HTML files, or paste a web page.
- **Translates under each line.** Show one or several languages at once, and hide them when you want to try without help.
- **Reads aloud.** Natural voices, continuous listening, adjustable speed, and a "Repeat after me" mode that leaves you time to say each sentence.
- **Explains words.** Point at a word to see its meaning, without internet. Books in Japanese, English, French, German and Spanish are covered. Japanese books also show furigana, pitch accent and JLPT level.
- **Keeps your place.** Bookmarks, notes and vocabulary, with export to Anki.
- **Shares a prepared book.** One `.elbook` file holds the text, translations and sound. It opens in Entrelignes, or in the [web reader](web-reader/README.md) on an iPad or Android device.
- **Exports** audiobooks (MP3, M4B, FLAC, WAV), subtitles, and bilingual books (HTML, Markdown, text).

The app is available in ten languages. The built-in help is in English, French and Japanese.

## Install

1. Download [Entrelignes.dmg](https://github.com/entrelignes/Entrelignes/releases/latest/download/Entrelignes.dmg). Older versions are on the [Releases page](https://github.com/entrelignes/Entrelignes/releases).
2. Open it and drag Entrelignes into Applications.
3. Open Entrelignes. macOS will refuse the first time, because the app is not signed with a paid Apple developer account.
4. Go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**. You do this once for each new version.

A welcome guide then helps you choose a voice, a translation service, and a folder for your books.

## Translation and voices

You can start without paying or creating an account: the default online voices need no key, and the dictionaries are included. To translate a book, choose one of these:

| | Runs | Cost | Notes |
| --- | --- | --- | --- |
| PLaMo, through [Ollama](https://ollama.com) | on your Mac | free | best between Japanese and English |
| Gemini | online | free tier, with your own key | good for literature in most languages |
| Claude, OpenAI, DeepL, OpenRouter, Ollama Cloud | online | depends on your account | with your own key |
| Any OpenAI-compatible server | your choice | your choice | for example LM Studio |

The default voices come from unofficial Microsoft Edge and Google addresses, so they may stop working one day. Voices that run on your Mac are also supported: Qwen, VOICEVOX, AivisSpeech, Kokoro and others.

## Privacy

Entrelignes has no account and no usage tracking, and your books stay on your computer. The app uses the internet to search and download books, to check for new versions, and for the online services you choose. When you use an online voice or translation, the text of those lines is sent to that service. Your keys are stored encrypted on your Mac.

## Copyright

Please check that you have the right to share a book before sending it to someone. An old book may be in the public domain while its translation is not. Aozora Bunko also carries some works that are still under copyright.

## Build it yourself

You need an Apple-chip Mac, git, and Node.js 20 or later.

```sh
git clone https://github.com/entrelignes/Entrelignes.git
cd Entrelignes
./scripts/install-mac.sh
```

For development:

```sh
npm install
npm run dev         # start the app
npm run test        # run the tests
npm run typecheck   # check the types
```

`./scripts/make-dmg.sh` makes the installer. The `.elbook` format is described in [docs/elbook-format.md](docs/elbook-format.md).

The code inherited from AozoraVoice also supports Windows and Linux, but Entrelignes has not been tested there.

## Origin and thanks

Entrelignes is based on [**AozoraVoice**](https://github.com/sukesan666/AozoraVoice) by [sukesan666](https://github.com/sukesan666), an app that turns Aozora Bunko's Japanese classics into audiobooks. About half of the code comes from it. Thank you for making it, and for sharing it under an open licence.

Entrelignes is a hobby project directed by Benoit Collins. Most of the new code was written by AI models. The code was then audited for bugs and security problems, also with AI models from more than one company, and the problems found were fixed or noted. This is not the same as a review by a professional security firm. If you find a problem, please [open an issue](https://github.com/entrelignes/Entrelignes/issues).

Thanks also to:

- the volunteers of [Aozora Bunko](https://www.aozora.gr.jp/) and [Project Gutenberg](https://www.gutenberg.org/). You can support Aozora Bunko through the [Hon no Mirai Fund](https://honnomirai.net/);
- the dictionaries JMdict (EDRDG), EJDict, Wiktionary, kanjium and OpenJLPT. Some dictionary entries were written by an AI model and may contain mistakes. See [the dictionary credits](resources/dictionaries/ATTRIBUTION.md);
- [Sudachi](https://github.com/WorksApplications/sudachi.rs), [SudachiDict](https://github.com/WorksApplications/SudachiDict) and [kuromoji.js](https://github.com/takuyaa/kuromoji.js) for the analysis of Japanese;
- [FFmpeg](https://ffmpeg.org/), [Electron](https://www.electronjs.org/), [React](https://react.dev/), [msedge-tts](https://github.com/Migushthe2nd/MsEdgeTTS), [cheerio](https://cheerio.js.org/), [adm-zip](https://github.com/cthackers/adm-zip) and [iconv-lite](https://github.com/ashtuchkin/iconv-lite).

## Licence

The code is under the [MIT licence](LICENSE). The dictionaries, FFmpeg and other included parts keep their own licences. If you publish sound made with a voice, follow the terms of that voice.

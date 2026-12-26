# Dictionary attribution

The dictionaries of Entrelignes are derived from open data. The versions distributed with the app are
shared under the licence of the data they come from. "CC BY-SA 4.0" is the Creative Commons
Attribution-ShareAlike 4.0 International licence: https://creativecommons.org/licenses/by-sa/4.0/

## Japanese learner dictionary (learnerDict.json, inside the app)

- Meanings: **JMdict**, property of the Electronic Dictionary Research and Development Group (EDRDG),
  used in conformance with the Group's licence (CC BY-SA 4.0).
  https://www.edrdg.org/ and https://www.edrdg.org/edrdg/licence.html
- Pitch accents: **kanjium**, Creative Commons Attribution-ShareAlike.
  https://github.com/mifunetoshiro/kanjium
- JLPT levels: **OpenJLPT**, based on the word lists of Jonathan Waller, CC BY-SA 4.0.
- Changes: the three sources were combined and shortened to one line for each word. The result is
  shared under CC BY-SA 4.0.

## ja-en.json.gz

Words that the learner dictionary does not have, from **JMdict** (file of 26 December 2026), property of the
Electronic Dictionary Research and Development Group, used in conformance with the Group's licence.
- https://www.edrdg.org/ and https://www.edrdg.org/edrdg/licence.html (CC BY-SA 4.0)
- Changes: shortened to one line for each word (scripts/build_ja_more.py). Shared under CC BY-SA 4.0.

## en-ja.json.gz

Derived from **EJDict** (English-Japanese dictionary), released under CC0 1.0 Universal.
- Source: https://github.com/kujirahand/EJDict
- Licence: https://creativecommons.org/publicdomain/zero/1.0/

## fr-en.json.gz, de-en.json.gz, es-en.json.gz

Derived from **Wiktionary** (https://en.wiktionary.org/), written by its contributors, through the
extracted data of **kaikki.org** (https://kaikki.org).
- Licence: CC BY-SA 4.0 (Wiktionary content is also available under the GFDL).
- Changes: entries were reduced to short glosses, inflected forms were extracted, and the data was
  converted to a compact JSON format. The result is shared under CC BY-SA 4.0.

## fr-ja, de-ja, es-ja, fr-fr, ja-fr, en-fr, de-fr, es-fr (those present)

Made by an AI model (DeepSeek V4.1 Flash) with scripts/build_ai_glosses.py from the meanings of the
dictionaries above; ja-fr comes from the Japanese learner dictionary and from ja-en (JMdict). Not checked by hand.
- Licence: CC BY-SA 4.0, as the data they derive from.

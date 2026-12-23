# Dictionary attribution

This directory contains compact offline hover dictionaries derived from open data.

## en-ja.json.gz

Derived from **EJDict** (English-Japanese dictionary), released under CC0 1.0 Universal.
- Source: https://github.com/kujirahand/EJDict
- License: CC0 1.0 Universal

## fr-en.json.gz, de-en.json.gz, es-en.json.gz

Derived from Wiktionary content via **kaikki.org**.
- Source: https://kaikki.org
- License: CC BY-SA 4.0 (Wiktionary content is also available under GFDL)
- The derived data in this directory is shared under CC BY-SA 4.0.

## fr-ja, de-ja, es-ja, fr-fr, ja-fr, en-fr, de-fr, es-fr (those present)

Made by an AI model (DeepSeek V4.1 Flash) with scripts/build_ai_glosses.py from the meanings of the dictionaries above, and for ja-fr from the learner dictionary of the app (JMdict, © Electronic Dictionary Research and Development Group, CC BY-SA). Not checked by hand.
- License: CC BY-SA 4.0, as the data they derive from.

Changes were made to the Wiktionary data: entries were reduced to short glosses, inflected forms were extracted, and the data was converted to a compact JSON format.

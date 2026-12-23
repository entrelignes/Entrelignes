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

## fr-ja.json.gz, de-ja.json.gz, es-ja.json.gz (those present)

Japanese translations of the meanings in the dictionaries above, made by an AI model (DeepSeek V4.1 Flash) with scripts/build_ai_glosses.py and not checked by hand.
- License: CC BY-SA 4.0, as the Wiktionary content they derive from.

Changes were made to the Wiktionary data: entries were reduced to short glosses, inflected forms were extracted, and the data was converted to a compact JSON format.

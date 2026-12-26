#!/usr/bin/env python3
"""Japanese words that the built-in learner dictionary does not have, from the full JMdict.

  python3 scripts/build_ja_more.py path/to/JMdict_e.gz     write resources/dictionaries/ja-en.json.gz

Source: https://www.edrdg.org/pub/Nihongo/JMdict_e.gz (EDRDG, CC BY-SA 4.0).
Keys look like the ones of ja-fr.json.gz: "白熊【しろくま】".
"""
import gzip, json, os, re, sys
import xml.etree.ElementTree as ET

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'resources', 'dictionaries', 'ja-en.json.gz')

raw = gzip.open(sys.argv[1], 'rt', encoding='utf-8').read()
raw = re.sub(r'<!ENTITY (\S+) "[^"]*">', r'<!ENTITY \1 "\1">', raw)  # keep the short codes
root = ET.fromstring(raw)
with open(os.path.join(ROOT, 'src', 'shared', 'learnerDict.json'), encoding='utf-8') as f:
    have = {(r[0], r[1]) for r in json.load(f)}


def hira(text):
    return re.sub('[ァ-ヶ]', lambda m: chr(ord(m.group()) - 0x60), text)


def gloss(entry):
    senses = []
    for sense in entry.findall('sense'):
        words = [g.text for g in sense.findall('gloss') if g.text and not g.get('g_type')]
        if words:
            senses.append(', '.join(words[:3]))
        if len(senses) == 3:
            break
    text = '; '.join(senses)
    return text if len(text) <= 160 else text[:157].rsplit(' ', 1)[0].rstrip(',;') + '…'


entries = {}
for entry in root.iter('entry'):
    senses = entry.findall('sense')
    pos = {p.text for s in senses for p in s.findall('pos')}
    technical = all(s.find('field') is not None for s in senses)
    limit = 4 if technical else 7 if 'exp' in pos else 8
    meaning = gloss(entry)
    if not meaning:
        continue
    kanji = [k.find('keb').text for k in entry.findall('k_ele')
             if not {i.text for i in k.findall('ke_inf')} & {'sK', 'iK'}]
    readings = []
    for r in entry.findall('r_ele'):
        if {i.text for i in r.findall('re_inf')} & {'sk', 'ik'}:
            continue
        readings.append((r.find('reb').text, [x.text for x in r.findall('re_restr')],
                         r.find('re_nokanji') is not None))
    usually_kana = any(m.text == 'uk' for s in senses for m in s.findall('misc'))
    pairs = []
    for k in kanji:
        # One reading is enough: a lookup by the written form alone finds it too.
        first = next((r for r, only, none in readings if not none and (not only or k in only)), None)
        if first:
            pairs.append((k, first))
    if not kanji or usually_kana:
        pairs += [(r, r) for r, _, _ in readings[:2]]
    for word, reading in pairs:
        katakana = re.fullmatch('[ァ-ヶー・]+', word)
        if len(word) > (10 if katakana and not technical else limit) or (word, hira(reading)) in have:
            continue
        entries.setdefault(f'{word}【{hira(reading)}】', [['', meaning]])

data = {'v': 1, 'src': 'ja', 'gloss': 'en', 'entries': entries}
blob = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
with open(OUT, 'wb') as f:
    f.write(gzip.compress(blob, 9, mtime=0))
print(len(entries), 'words', round(len(blob) / 1e6, 1), 'MB,', round(os.path.getsize(OUT) / 1e6, 1), 'MB compressed')

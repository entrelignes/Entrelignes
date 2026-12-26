#!/usr/bin/env python3
"""Make a hover dictionary in another language from an existing one, with an AI model.

  python3 scripts/build_ai_glosses.py fr-ja [--store ./dict-sources/ai] [--more list.json]   ask the model, can be stopped and restarted
  python3 scripts/build_ai_glosses.py fr-ja --pack                        write resources/dictionaries/fr-ja.json.gz

Pairs: fr-ja de-ja es-ja, fr-fr (simple definitions), ja-fr en-fr de-fr es-fr.
Each word goes to the model with its part of speech and the senses of the dictionary it comes from
(Wiktionary, EJDict or JMdict), so the result is a translation of those senses.
Answers are kept in --store (or GLOSS_STORE / DICT_SOURCES_DIR/ai, default ./dict-sources/ai).
"""
import concurrent.futures as cf, glob, gzip, json, os, re, sys, threading, time, urllib.request

MODEL = os.environ.get('GLOSS_MODEL', 'deepseek-v4.1-flash:1214-cloud')
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DICTS = os.path.join(ROOT, 'resources', 'dictionaries')
DEFAULT_STORE = os.environ.get(
    'GLOSS_STORE',
    os.path.join(os.environ.get('DICT_SOURCES_DIR', './dict-sources'), 'ai'),
)
STORE = os.path.expanduser(
    sys.argv[sys.argv.index('--store') + 1] if '--store' in sys.argv else DEFAULT_STORE
)
NAMES = {'fr': 'French', 'de': 'German', 'es': 'Spanish', 'en': 'English', 'ja': 'Japanese'}
BATCH, WORKERS = 60, 8
src, target = sys.argv[1].split('-')
lang = NAMES[src]
base = 'ja' if src == 'en' else 'en'  # language of the senses we start from
answers = os.path.join(STORE, f'{src}-{target}.jsonl')
os.makedirs(STORE, exist_ok=True)

COMMON = f'''Input: a JSON array; each item is [id, {lang} headword, [[part of speech, {NAMES[base]} glosses], ...]].
Output: ONLY a JSON object whose keys are the ids and whose values are arrays, like {{"0": ["..."], "1": ["...", "..."]}}: for every item, exactly one string per row, in the same order. Use the {lang} word itself to resolve ambiguous glosses.'''
if target == 'ja':
    SYSTEM = f'''You write a {lang}-Japanese dictionary for Japanese-speaking readers of {lang} literature.
{COMMON}
Each string: the usual Japanese equivalents a {lang}-Japanese dictionary gives for that part of speech, most common sense first, senses separated by "；", near-synonyms by "、". At most 40 characters. Dictionary form for verbs. For grammatical words give a short function, e.g. （部分冠詞）いくらかの. Japanese characters only, never simplified Chinese. No romaji, no English, no explanations.'''
elif src == target:
    SYSTEM = f'''You write a small French dictionary for a 15-year-old who reads classical French literature.
{COMMON}
Each string: a short definition in simple modern French, or everyday synonyms, for that part of speech; most common sense first, senses separated by " ; ". At most 110 characters. Never use the headword itself or a word of its family as the only explanation. Mark old or literary words with (vieux) or (littéraire). For grammatical words give their function. French only, no English.'''
else:
    SYSTEM = f'''You write a {lang}-French dictionary for French-speaking readers of {lang} literature.
{COMMON}
Each string: the usual French equivalents a {lang}-French dictionary gives for that part of speech, most common sense first, senses separated by " ; ", near-synonyms by ", ". At most 80 characters. Infinitive for verbs, masculine singular for adjectives. For grammatical words give a short function in French. French only, no English, no explanations.'''

if src == 'ja':  # the learner dictionary of the app: [written form, reading, meaning, …]
    with open(os.path.join(ROOT, 'src', 'shared', 'learnerDict.json'), encoding='utf-8') as f:
        entries = {f'{r[0]}【{r[1]}】': [['', r[2]]] for r in reversed(json.load(f)) if r[2]}
    words = list(reversed(entries))
    # The longer list of build_ja_more.py: only the words of --more (JSON array of keys) are asked.
    with gzip.open(os.path.join(DICTS, 'ja-en.json.gz')) as f:
        for w, rows in json.load(f)['entries'].items():
            entries.setdefault(w, rows)
    if '--more' in sys.argv:
        words += [w for w in json.load(open(sys.argv[sys.argv.index('--more') + 1])) if w in entries]
else:
    with gzip.open(os.path.join(DICTS, f'{src}-{base}.json.gz')) as f:
        entries = json.load(f)['entries']
    # The reader looks up single words; names keep the line of the other dictionary.
    words = [w for w in entries if ' ' not in w and any(r[0] not in ('name', 'character') for r in entries[w])]


def good(rows, value):
    if not isinstance(value, list) or len(value) != len(rows):
        return False
    for text in value:
        if not isinstance(text, str) or not text.strip():
            return False
        if target != 'ja':
            if len(text) > 200 or not re.search(r'[A-Za-zÀ-ÿ]', text) or re.search(r'[ぁ-ヶ一-龠]', text):
                return False
            continue
        if len(text) > 90 or not re.search(r'[ぁ-んァ-ヶ一-龠々]', text):
            return False
        try:  # characters that Japanese does not use (simplified Chinese, Hangul…)
            text.encode('euc_jis_2004')
        except UnicodeEncodeError:
            return False
    return True


def load():
    done = {}
    if os.path.exists(answers):
        for line in open(answers, encoding='utf-8'):
            try:
                word, value = json.loads(line)
            except ValueError:
                continue
            if word in entries and good(entries[word], value):
                done[word] = value
    return done


def ask(batch):
    items = [[i, w, entries[w]] for i, w in enumerate(batch)]
    body = {'model': MODEL, 'stream': False, 'think': False, 'format': 'json', 'options': {'temperature': 0},
            'messages': [{'role': 'system', 'content': SYSTEM},
                         {'role': 'user', 'content': json.dumps(items, ensure_ascii=False)}]}
    req = urllib.request.Request('http://localhost:11434/api/chat', json.dumps(body).encode(),
                                 {'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=240) as res:
        text = json.load(res)['message']['content']
    out = {}
    # One badly written item must not lose the others: read them one by one.
    for key, value in re.findall(r'"(\d+)"\s*:\s*(\[[^\[\]]*\])', text):
        try:
            out[key] = json.loads(value)
        except ValueError:
            pass
    if not out:
        raise ValueError('unreadable answer: ' + text[:80])
    return {w: out.get(str(i)) for i, w in enumerate(batch) if good(entries[w], out.get(str(i)))}


def without_headword(word, text):
    """A definition that repeats the word explains nothing: drop that part when another remains."""
    senses = [[p for p in sense.split(', ') if not re.search(rf'(?<!\w){re.escape(word)}(?!\w)', p, re.I)]
              for sense in re.split(r'\s*;\s*', text)]
    kept = ' ; '.join(', '.join(parts) for parts in senses if parts)
    return kept or text


def pack(done):
    if src == target:
        done = {w: [without_headword(w, t) for t in v] for w, v in done.items()}
    data = {'v': 1, 'src': src, 'gloss': target, 'formsFrom': base,
            'entries': {w: [[r[0], t] for r, t in zip(entries[w], v)] for w, v in done.items()}}
    raw = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()
    path = os.path.join(DICTS, f'{src}-{target}.json.gz')
    with open(path, 'wb') as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    print(f'{src}-{target}: {len(done)} words of {len(words)}, {os.path.getsize(path) / 1e6:.1f} MB')


done = load()
if '--pack' in sys.argv:
    pack(done)
    sys.exit()

# Words of a list given with --first (JSON array) are asked before the others.
first = []
if '--first' in sys.argv:
    first = [w for w in json.load(open(sys.argv[sys.argv.index('--first') + 1])) if w in entries]
order = list(dict.fromkeys([w for w in first if ' ' not in w] + words))
lock, failures = threading.Lock(), 0


def work(batch):
    global failures
    for attempt in range(4):
        try:
            got = ask(batch)
            break
        except Exception as err:  # network, quota, unreadable answer
            print('retry', attempt, str(err)[:120], flush=True)
            time.sleep(5 * 3 ** attempt)
    else:
        with lock:
            failures += 1
        return
    with lock:
        failures = 0
        done.update(got)
        with open(answers, 'a', encoding='utf-8') as f:
            for w, v in got.items():
                f.write(json.dumps([w, v], ensure_ascii=False) + '\n')


for turn, size in enumerate((BATCH, 25, 8)):  # what failed is asked again in smaller groups
    todo = [w for w in order if w not in done]
    print(f'turn {turn + 1}: {len(todo)} words to ask', flush=True)
    start = time.time()
    batches = [todo[i:i + size] for i in range(0, len(todo), size)]
    with cf.ThreadPoolExecutor(WORKERS) as pool:
        for n, _ in enumerate(pool.map(work, batches), 1):
            if n % 50 == 0:
                print(f'{len(done)} words, {(time.time() - start) / 60:.1f} min', flush=True)
            if failures >= 6:
                print('STOPPED: the model does not answer', flush=True)
                pool.shutdown(cancel_futures=True)
                sys.exit(1)
pack(done)
print('FINISHED', sys.argv[1], flush=True)

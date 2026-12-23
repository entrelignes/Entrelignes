import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listDictionaries, lookupWord, setDictionaryDirs } from './wordDictService';

let dir = '';

function writeDict(name: string, payload: unknown) {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
  fs.writeFileSync(path.join(dir, `${name}.json.gz`), gz);
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'word-dict-test-'));
  writeDict('fr-en', {
    v: 1,
    src: 'fr',
    gloss: 'en',
    entries: {
      aller: [['verb', 'to go']],
      cheval: [['noun', 'horse']],
      beau: [['adj', 'beautiful']],
      homme: [['noun', 'man']],
      'l’homme': [['noun', 'wrong key']],
    },
    forms: {
      allait: ['aller'],
      chevaux: ['cheval'],
      belle: ['beau'],
    },
  });
  writeDict('en-ja', {
    v: 1,
    src: 'en',
    gloss: 'ja',
    entries: {
      go: [['verb', '行く']],
      stop: [['verb', '止まる']],
      child: [['noun', '子供']],
    },
    forms: {
      went: ['go'],
      children: ['child'],
    },
  });
  writeDict('de-en', {
    v: 1,
    src: 'de',
    gloss: 'en',
    entries: {
      Haus: [['noun', 'house']],
      gehen: [['verb', 'to go']],
    },
    forms: {
      ging: ['gehen'],
    },
  });
  writeDict('es-en', {
    v: 1,
    src: 'es',
    gloss: 'en',
    entries: {
      casa: [['noun', 'house']],
    },
    forms: {},
  });
  setDictionaryDirs([dir]);
});

afterAll(() => {
  setDictionaryDirs([]);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('wordDictService', () => {
  it('lists dictionaries discovered from file names', async () => {
    const list = await listDictionaries();
    expect(list).toEqual(
      expect.arrayContaining([
        { src: 'en', gloss: 'ja' },
        { src: 'fr', gloss: 'en' },
        { src: 'de', gloss: 'en' },
        { src: 'es', gloss: 'en' },
      ]),
    );
  });

  it('returns a direct hit', async () => {
    const res = await lookupWord('fr', 'aller');
    expect(res).toMatchObject({
      query: 'aller',
      lemma: 'aller',
      gloss: 'en',
      rows: [['verb', 'to go']],
    });
    expect(res?.viaForm).toBeUndefined();
  });

  it('resolves inflected forms with viaForm', async () => {
    const res = await lookupWord('fr', 'allait');
    expect(res).toMatchObject({
      lemma: 'aller',
      viaForm: 'allait',
      gloss: 'en',
      rows: [['verb', 'to go']],
    });
  });

  it('strips French elision', async () => {
    const res = await lookupWord('fr', "l'homme");
    expect(res).toMatchObject({ lemma: 'homme', rows: [['noun', 'man']] });

    const curly = await lookupWord('fr', 'l’homme');
    expect(curly).toMatchObject({ lemma: 'homme', rows: [['noun', 'man']] });
  });

  it('finds capitalized German nouns from a lowercase query', async () => {
    const res = await lookupWord('de', 'haus');
    expect(res).toMatchObject({
      lemma: 'Haus',
      gloss: 'en',
      rows: [['noun', 'house']],
    });
  });

  it('applies English rule-based fallbacks for regular inflection', async () => {
    const res = await lookupWord('en', 'stopped');
    expect(res).toMatchObject({ lemma: 'stop', rows: [['verb', '止まる']] });

    const going = await lookupWord('en', 'stops');
    expect(going?.lemma).toBe('stop');
  });

  it('resolves English irregular forms via the forms map', async () => {
    const res = await lookupWord('en', 'children');
    expect(res).toMatchObject({
      lemma: 'child',
      viaForm: 'children',
      gloss: 'ja',
      rows: [['noun', '子供']],
    });
  });

  it('returns null for unknown words', async () => {
    expect(await lookupWord('fr', 'zzzzunknown')).toBeNull();
    expect(await lookupWord('xx', 'aller')).toBeNull();
  });

  it('keeps working across more than three dictionaries (LRU eviction)', async () => {
    expect((await lookupWord('fr', 'cheval'))?.lemma).toBe('cheval');
    expect((await lookupWord('en', 'go'))?.lemma).toBe('go');
    expect((await lookupWord('de', 'ging'))?.lemma).toBe('gehen');
    expect((await lookupWord('es', 'casa'))?.lemma).toBe('casa');
    expect((await lookupWord('fr', 'cheval'))?.lemma).toBe('cheval');
    expect((await lookupWord('en', 'went'))?.lemma).toBe('go');
    expect((await lookupWord('de', 'haus'))?.lemma).toBe('Haus');
  });

  it('handles a form mapping to several lemmas', async () => {
    writeDict('fr-en', {
      v: 1,
      src: 'fr',
      gloss: 'en',
      entries: {
        aller: [['verb', 'to go']],
        cheval: [['noun', 'horse']],
        beau: [['adj', 'beautiful']],
        homme: [['noun', 'man']],
      },
      forms: {
        allait: ['missing', 'aller', 'aller2'],
        chevaux: ['cheval'],
        belle: ['beau'],
      },
    });
    setDictionaryDirs([dir]);
    const res = await lookupWord('fr', 'allait');
    expect(res?.lemma).toBe('aller');
    expect(res?.alsoLemmas).toEqual(['missing', 'aller2']);
  });

  it('explains in the preferred language, and falls back word by word', async () => {
    writeDict('fr-ja', {
      v: 1,
      src: 'fr',
      gloss: 'ja',
      formsFrom: 'en',
      entries: { cheval: [['noun', '馬']] },
    });
    setDictionaryDirs([dir]);
    expect(await lookupWord('fr', 'chevaux', ['ja', 'en'])).toMatchObject({
      lemma: 'cheval',
      viaForm: 'chevaux',
      gloss: 'ja',
      rows: [['noun', '馬']],
    });
    expect((await lookupWord('fr', 'chevaux', ['en', 'ja']))?.rows).toEqual([['noun', 'horse']]);
    expect(await lookupWord('fr', 'belle', ['ja', 'en'])).toMatchObject({
      lemma: 'beau',
      gloss: 'en',
    });
    expect(await lookupWord('fr', 'zzzz', ['ja', 'en'])).toBeNull();
  });

  it('shows a noun and the verb that share a spelling', async () => {
    writeDict('fr-en', {
      v: 1,
      src: 'fr',
      gloss: 'en',
      entries: { trompe: [['noun', 'trunk']], tromper: [['verb', 'to deceive']] },
      forms: { trompe: ['tromper'] },
    });
    writeDict('fr-ja', {
      v: 1,
      src: 'fr',
      gloss: 'ja',
      formsFrom: 'en',
      entries: { trompe: [['noun', '象の鼻']], tromper: [['verb', 'だます']] },
    });
    setDictionaryDirs([dir]);
    expect(await lookupWord('fr', 'trompe', ['ja', 'en'])).toMatchObject({
      lemma: 'trompe',
      rows: [['noun', '象の鼻']],
      also: [{ lemma: 'tromper', gloss: 'ja', rows: [['verb', 'だます']] }],
    });
    expect((await lookupWord('fr', 'trompe', ['en']))?.also?.[0].rows).toEqual([
      ['verb', 'to deceive'],
    ]);
  });
});

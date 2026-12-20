import { describe, it, expect } from 'vitest';
import {
  parseEjdictLine,
  ejdictFormsFrom,
  glossFromKaikki,
  formsFromKaikki,
  formOfLemmasFromKaikki,
  addKaikkiEntry,
} from '../../scripts/dictBuildLib.mjs';

describe('EJDict line parsing', () => {
  it('parses go', () => {
    const parsed = parseEjdictLine(
      'go\t《自》《方向・場所を表す副詞[句]を伴って》【ɡóu | 英ɡə́u】『行く』,動く;(目的地に関係なく)進む,動く / 《自》(ある事をしに)『行く』 / 《自》『立ち去る』'
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.headword).toBe('go');
    expect(parsed!.pos).toBe('verb');
    expect(parsed!.gloss).toBe(
      '《自》《方向・場所を表す副詞[句]を伴って》行く,動く;(目的地に関係なく)進む,動く; 《自》(ある事をしに)行く'
    );
    expect(parsed!.gloss).not.toContain('【');
    expect(parsed!.gloss).not.toContain('『');
    expect(parsed!.forms).toEqual([]);
  });

  it('parses went and extracts its base form', () => {
    const parsed = parseEjdictLine('went\t《自》【wént】goの過去');
    expect(parsed).not.toBeNull();
    expect(parsed!.headword).toBe('went');
    expect(parsed!.pos).toBe('verb');
    expect(parsed!.gloss).toBe('《自》goの過去');
    expect(parsed!.forms).toEqual(['go']);
    expect(ejdictFormsFrom('《自》【wént】goの過去')).toEqual(['go']);
  });

  it('parses children and extracts its base form', () => {
    const parsed = parseEjdictLine('children\t《C》【tʃíldrən】childの複数形');
    expect(parsed).not.toBeNull();
    expect(parsed!.headword).toBe('children');
    expect(parsed!.pos).toBe('');
    expect(parsed!.gloss).toBe('《C》childの複数形');
    expect(parsed!.forms).toEqual(['child']);
  });
});

describe('Kaikki entry helpers', () => {
  it('builds verb + noun rows for aller', () => {
    const entries: Record<string, [string, string][]> = {};
    const forms: Record<string, string[]> = {};
    addKaikkiEntry(entries, forms, {
      word: 'aller',
      pos: 'verb',
      lang_code: 'fr',
      senses: [
        { glosses: ['to go'], tags: [] },
        { glosses: ['to attend (school, church regularly)'], tags: [] },
        { glosses: ['to suit (someone)'], tags: [] },
        { glosses: ['a fourth sense that is not kept'], tags: [] },
      ],
      forms: [],
    });
    addKaikkiEntry(entries, forms, {
      word: 'aller',
      pos: 'noun',
      lang_code: 'fr',
      senses: [{ glosses: ['outward trip; journey out; trip away'], tags: ['masculine'] }],
      forms: [{ form: 'allers', tags: ['plural'] }],
    });

    expect(entries.aller).toEqual([
      ['verb', 'to go; to attend (school, church regularly); to suit (someone)'],
      ['noun', 'outward trip; journey out; trip away'],
    ]);
    expect(forms.allers).toEqual(['aller']);
  });

  it('puts allait only into forms', () => {
    const entries: Record<string, [string, string][]> = {};
    const forms: Record<string, string[]> = {};
    addKaikkiEntry(entries, forms, {
      word: 'allait',
      pos: 'verb',
      lang_code: 'fr',
      senses: [
        {
          glosses: ['third-person singular imperfect indicative of aller'],
          tags: ['form-of', 'imperfect', 'indicative', 'singular', 'third-person'],
          form_of: [{ word: 'aller' }],
        },
      ],
      forms: [],
    });

    expect(entries.allait).toBeUndefined();
    expect(forms.allait).toEqual(['aller']);
  });

  it('puts belle in both entries and forms', () => {
    const entries: Record<string, [string, string][]> = {};
    const forms: Record<string, string[]> = {};
    addKaikkiEntry(entries, forms, {
      word: 'belle',
      pos: 'adj',
      lang_code: 'fr',
      senses: [
        {
          glosses: ['feminine singular of beau'],
          tags: ['feminine', 'form-of', 'singular'],
          form_of: [{ word: 'beau' }],
        },
      ],
      forms: [],
    });
    addKaikkiEntry(entries, forms, {
      word: 'belle',
      pos: 'noun',
      lang_code: 'fr',
      senses: [
        { glosses: ['beautiful woman, belle, beauty'], tags: ['feminine'] },
        { glosses: ['girlfriend'], tags: ['Louisiana', 'feminine'] },
      ],
      forms: [{ form: 'belles', tags: ['plural'] }],
    });

    expect(entries.belle).toEqual([
      ['noun', 'beautiful woman, belle, beauty; girlfriend'],
    ]);
    expect(forms.belle).toEqual(['beau']);
    expect(forms.belles).toEqual(['belle']);
  });

  it('collects chevaux as a form of cheval and filters bad forms', () => {
    const entries: Record<string, [string, string][]> = {};
    const forms: Record<string, string[]> = {};
    addKaikkiEntry(entries, forms, {
      word: 'cheval',
      pos: 'noun',
      lang_code: 'fr',
      senses: [
        { glosses: ['horse'], tags: ['masculine'] },
        { glosses: ['ellipsis of cheval-vapeur (“horsepower”)'], tags: ['abbreviation', 'alt-of', 'ellipsis', 'masculine'] },
        { glosses: ['ellipsis of cheval fiscal (“tax horsepower”)'], tags: ['abbreviation', 'alt-of', 'ellipsis', 'masculine'] },
        { glosses: ['horse, H (narcotic)'], tags: ['masculine', 'slang'] },
      ],
      forms: [
        { form: 'chevaux', tags: ['plural'] },
        { form: 'cheval', tags: ['singular'] },
        { form: 'table', tags: ['table-tags'] },
        { form: 'tem', tags: ['inflection-template'] },
        { form: 'roman', tags: ['romanization'] },
        { form: 'deux mots', tags: ['plural'] },
        { form: 'a+b', tags: [] },
      ],
    });

    expect(entries.cheval).toEqual([
      [
        'noun',
        'horse; ellipsis of cheval-vapeur (“horsepower”); ellipsis of cheval fiscal (“tax horsepower”)',
      ],
    ]);
    expect(forms.chevaux).toEqual(['cheval']);
    expect(forms.cheval).toBeUndefined();
    expect(forms.table).toBeUndefined();
    expect(forms.tem).toBeUndefined();
    expect(forms.roman).toBeUndefined();
    expect(forms['deux mots']).toBeUndefined();
    expect(forms['a+b']).toBeUndefined();
  });

  it('drops obsolete senses unless nothing else is left and trims glosses', () => {
    expect(
      glossFromKaikki([
        { glosses: ['old meaning'], tags: ['obsolete'] },
        { glosses: ['current meaning'], tags: [] },
      ])
    ).toBe('current meaning');
    expect(glossFromKaikki([{ glosses: ['rare meaning'], tags: ['rare'] }])).toBe('rare meaning');
    const long = 'x'.repeat(100);
    expect(glossFromKaikki([{ glosses: [long], tags: [] }])).toBe('x'.repeat(80));
  });

  it('extracts form-of lemmas and filtered forms directly', () => {
    expect(
      formOfLemmasFromKaikki([{ form_of: [{ word: 'beau' }, { word: 'bel' }] }])
    ).toEqual(['beau', 'bel']);
    expect(
      formsFromKaikki({
        word: 'cheval',
        forms: [
          { form: 'chevaux', tags: ['plural'] },
          { form: 'deux mots', tags: [] },
          { form: 'a+b', tags: [] },
        ],
      })
    ).toEqual(['chevaux']);
  });
});

/**
 * 学習者向け辞書（learnerDict.json）の参照モジュール。
 *
 * データ出典:
 * - 英訳グロス: JMdict © Electronic Dictionary Research and Development Group
 *   (EDRDG, https://www.edrdg.org/) — Creative Commons Attribution-ShareAlike
 * - ピッチアクセント: kanjium (https://github.com/mifunetoshiro/kanjium) —
 *   Creative Commons Attribution-ShareAlike
 * - JLPT レベル: OpenJLPT (CC BY-SA 4.0、Jonathan Waller のレベル別単語リストに基づく)
 *
 * learnerDict.json は [表記, 読み(ひらがな), 英訳, アクセント型|null, JLPT(1-5)|null]
 * のタプルの配列。JLPT は数値がそのまま N の番号（5=N5 が最もやさしい、1=N1）。
 */
import rows from './learnerDict.json';

export interface LearnerWordInfo {
  /** 英訳グロス（JMdict） */
  gloss: string;
  /** Entry in a dictionary with meanings in another language: "体積【たいせき】". */
  key: string;
  /** ピッチアクセント型（0=平板, 1=頭高, 2以上=その拍の直後で下がる）。無ければ null */
  pitch: number | null;
  /** JLPT レベル（1=N1 … 5=N5）。無ければ null */
  jlpt: number | null;
}

type LearnerRow = [surface: string, reading: string, gloss: string, pitch: number | null, jlpt: number | null];

// JSON モジュールの default の包み方はバンドラによって違うため、配列そのものにそろえる
const imported = rows as unknown as LearnerRow[] | { default: LearnerRow[] };
const DATA: LearnerRow[] = Array.isArray(imported) ? imported : imported.default;

/** カタカナをひらがなにそろえる（ー・ヽなどはそのまま） */
function toHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

const KANJI_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ〇]/;

interface Indexes {
  bySurfaceReading: Map<string, LearnerRow>;
  bySurface: Map<string, LearnerRow>;
  byReading: Map<string, LearnerRow>;
  /** Every row with this reading, for words written half in kana (黄いろ for 黄色). */
  allByReading: Map<string, LearnerRow[]>;
}

let indexes: Indexes | null = null;

function buildIndexes(): Indexes {
  indexes ??= indexRows(DATA);
  return indexes;
}

function indexRows(rows: LearnerRow[]): Indexes {
  // JLPT 付き → アクセント付き → 先勝ち、の優先度で並べてから最初に現れた行を採用する
  const scored = rows.map((row, i) => ({
    row,
    i,
    score: (row[4] != null ? 2 : 0) + (row[3] != null ? 1 : 0),
  })).sort((a, b) => b.score - a.score || a.i - b.i);
  const bySurfaceReading = new Map<string, LearnerRow>();
  const bySurface = new Map<string, LearnerRow>();
  const byReading = new Map<string, LearnerRow>();
  const allByReading = new Map<string, LearnerRow[]>();
  for (const { row } of scored) {
    const key = `${row[0]}\u0001${row[1]}`;
    if (!bySurfaceReading.has(key)) bySurfaceReading.set(key, row);
    if (!bySurface.has(row[0])) bySurface.set(row[0], row);
    if (!byReading.has(row[1])) byReading.set(row[1], row);
    const same = allByReading.get(row[1]);
    if (same) same.push(row);
    else allByReading.set(row[1], [row]);
  }
  return { bySurfaceReading, bySurface, byReading, allByReading };
}

/**
 * Words that the learner dictionary does not have (白熊, 山奥…). They come from a separate file,
 * loaded when a Japanese book is open, and are only used where a meaning is shown:
 * the level of a book is still counted with the learner dictionary alone.
 */
let moreIndexes: Indexes | null = null;

export function setMoreJapaneseWords(glosses: Record<string, string>): void {
  const rows: LearnerRow[] = [];
  for (const [key, gloss] of Object.entries(glosses)) {
    const open = key.indexOf('【');
    if (open > 0 && key.endsWith('】')) {
      rows.push([key.slice(0, open), key.slice(open + 1, -1), gloss, null, null]);
    }
  }
  moreIndexes = rows.length > 0 ? indexRows(rows) : null;
}

function toInfo(row: LearnerRow): LearnerWordInfo {
  return { gloss: row[2], key: `${row[0]}【${row[1]}】`, pitch: row[3], jlpt: row[4] };
}

/**
 * 表記から代表的な読み（ひらがな）を返す。辞書フォームの読み自動補完用。
 * 表記のみの索引で最初に採用された行の読みを返し、無ければ null。
 */
export function lookupLearnerReading(surface: string): string | null {
  const idx = buildIndexes();
  const surf = surface.trim();
  if (!surf) return null;
  const hit = idx.bySurface.get(surf);
  return hit ? hit[1] : null;
}

/**
 * 表記（と読み）から学習者辞書を引く。
 * 読みはカタカナでもよい（ひらがなに直して照合する）。
 * (表記+読み) → 表記のみ → 読みのみ、の順に探し、無ければ null。
 * ただし読みのみの照合は、表記に漢字を含まない語（かな表記の語）に限る。
 * 漢字の語を読みだけで引くと、佐藤（さとう）に砂糖の意味・アクセントが
 * 付くような別語への誤マッチになるため。
 */
export function lookupLearnerWord(surface: string, reading?: string): LearnerWordInfo | null {
  return lookupIn(buildIndexes(), surface, reading);
}

function lookupIn(idx: Indexes, surface: string, reading?: string): LearnerWordInfo | null {
  const surf = surface.trim();
  const hira = reading ? toHiragana(reading.trim()) : '';
  if (surf && hira) {
    const hit = idx.bySurfaceReading.get(`${surf}\u0001${hira}`);
    if (hit) return toInfo(hit);
  }
  if (surf) {
    const hit = idx.bySurface.get(surf);
    if (hit) return toInfo(hit);
  }
  if (hira && !KANJI_REGEX.test(surf)) {
    const hit = idx.byReading.get(hira);
    if (hit) return toInfo(hit);
  }
  return null;
}

/** 黄いろ → 黄色, 切りあげる → 切り上げる: same reading, and the kanji written are all there. */
function lookupMixedSpelling(
  idx: Indexes,
  surface: string,
  reading: string,
  pos = '',
): LearnerWordInfo | null {
  const kanji = Array.from(surface).filter((ch) => KANJI_REGEX.test(ch));
  if (kanji.length === 0 || !reading) return null;
  const hit = idx.allByReading
    .get(toHiragana(reading))
    ?.find(
      (row) =>
        kanji.every((ch) => row[0].includes(ch)) &&
        // 入ろう is a form of 入る, not 入牢
        !(/^(?:動詞|形容詞)/.test(pos) && KANJI_REGEX.test(row[0].slice(-1))),
    );
  return hit ? toInfo(hit) : null;
}

/** Reading of the dictionary form when the analyser gives none: きりあげよ → きりあげる. */
function dictionaryFormReading(token: LearnerTokenRef): string {
  if (token.baseReading) return token.baseReading.trim();
  const base = token.baseForm?.trim() ?? '';
  const surface = token.surface.trim();
  const hira = toHiragana(token.hiragana?.trim() ?? '');
  if (!base) return hira;
  if (!KANJI_REGEX.test(base)) return base;
  let same = 0;
  while (same < base.length && same < surface.length && base[same] === surface[same]) same += 1;
  const ending = toHiragana(surface.slice(same));
  const baseEnding = base.slice(same);
  if (same === 0 || !hira || KANJI_REGEX.test(ending + baseEnding) || !hira.endsWith(ending)) {
    return '';
  }
  return hira.slice(0, hira.length - ending.length) + baseEnding;
}

export interface LearnerTokenRef {
  surface: string;
  hiragana?: string;
  baseForm?: string;
  baseReading?: string;
  pos?: string;
}

export const GRAMMAR_GLOSSES: Record<string, string> = {
  は: 'topic marker',
  が: 'subject marker; but',
  を: 'object marker',
  に: 'at; to; in (target, time, place)',
  で: 'at; in; by means of',
  へ: 'towards',
  と: 'and; with; quotation marker',
  の: 'possessive “of”; nominalizer',
  も: 'also; even',
  や: 'and (non-exhaustive list)',
  から: 'from; because',
  まで: 'until; as far as',
  より: 'than; from',
  か: 'question marker; or',
  ね: 'right? (seeking agreement)',
  よ: 'emphasis (I tell you)',
  ば: 'if (conditional)',
  て: 'te-form: and / then (connects verbs)',
  ても: 'even if',
  けれど: 'but; although',
  けれども: 'but; although',
  ので: 'because; so',
  のに: 'although; in order to',
  だけ: 'only',
  しか: 'only (with negative)',
  ばかり: 'only; just',
  など: 'and so on',
  って: 'quotation; topic (casual)',
  た: 'past tense',
  だ: 'is (copula)',
  です: 'is (polite copula)',
  ます: 'polite verb ending',
  ない: 'not (negative)',
  ぬ: 'not (classical negative)',
  ん: 'not (negative, contracted)',
  れる: 'passive / potential / honorific',
  られる: 'passive / potential / honorific',
  せる: 'causative (make/let do)',
  させる: 'causative (make/let do)',
  たい: 'want to',
  う: "volitional (let's; will)",
  よう: "volitional (let's); seems",
  らしい: 'seems; apparently',
  そうだ: 'looks like; I hear',
  べし: 'should; must (classical)',
  まい: 'will not; probably not',
  ながら: 'while; although',
  たり: 'doing things like…; now…, now…',
  だり: 'doing things like…; now…, now…',
  でも: 'even; or something; even if',
  だって: 'even; too',
  という: 'called; that (quotation)',
  として: 'as; in the role of',
  じゃ: 'contraction of では: then; is (not)',
  ちゃ: 'contraction of ては: if; doing',
  では: 'in; then; is (not)',
  な: 'don’t (prohibition); isn’t it',
  なあ: 'isn’t it; I wish (feeling)',
  ねえ: 'isn’t it; you know',
  さ: 'you know (casual emphasis)',
  ぜ: 'I tell you (masculine emphasis)',
  ぞ: 'I tell you (strong emphasis)',
  わ: 'emphasis, feeling',
  かしら: 'I wonder',
  し: 'and what’s more; and so',
  くらい: 'about; to the extent of',
  ぐらい: 'about; to the extent of',
  ほど: 'about; as much as; the more',
  とも: 'of course; even if; both',
  なんか: 'things like; such as',
  なんて: 'such a thing as',
  なんぞ: 'things like; such as',
  なぞ: 'things like; such as',
  こそ: 'precisely; indeed (emphasis)',
  さえ: 'even; if only',
  すら: 'even',
  とか: 'and such; or something',
  やら: 'and such; I wonder',
  なり: 'or; as soon as',
  つつ: 'while; although',
  きり: 'only; since',
  のみ: 'only',
  ずつ: 'each; at a time',
  にて: 'at; in; by',
  かも: 'maybe',
  かい: 'question (familiar)',
  だの: 'and such; and so on',
  っけ: 'was it…? (trying to remember)',
  け: 'was it…? (trying to remember)',
  について: 'about; concerning',
  といった: 'such as',
  たって: 'even if',
  んだ: 'it is that… (short for の: explains, stresses)',
};

const GRAMMAR_KEY = '助詞:';

/** The same explanations in other languages. */
const GRAMMAR_GLOSSES_BY_LANG: Record<string, Record<string, string>> = {
  fr: {
    は: 'marque le thème',
    が: 'marque le sujet ; mais',
    を: 'marque l’objet',
    に: 'à ; vers ; dans (but, moment, lieu)',
    で: 'à ; dans ; au moyen de',
    へ: 'vers',
    と: 'et ; avec ; marque la citation',
    の: 'de (possession) ; transforme en nom',
    も: 'aussi ; même',
    や: 'et (liste non exhaustive)',
    から: 'depuis ; parce que',
    まで: 'jusqu’à',
    より: 'que (comparaison) ; depuis',
    か: 'marque la question ; ou',
    ね: 'n’est-ce pas ?',
    よ: 'insistance (je t’assure)',
    ば: 'si (condition)',
    て: 'forme en te : et, puis (relie les verbes)',
    ても: 'même si',
    けれど: 'mais ; bien que',
    けれども: 'mais ; bien que',
    ので: 'parce que ; donc',
    のに: 'bien que ; pour',
    だけ: 'seulement',
    しか: 'seulement (avec négation)',
    ばかり: 'rien que ; à peine',
    など: 'et cetera',
    って: 'citation ; thème (familier)',
    た: 'passé',
    だ: 'est (copule)',
    です: 'est (copule polie)',
    ます: 'terminaison polie du verbe',
    ない: 'ne… pas (négation)',
    ぬ: 'ne… pas (négation classique)',
    ん: 'ne… pas (négation contractée)',
    れる: 'passif, potentiel ou respect',
    られる: 'passif, potentiel ou respect',
    せる: 'causatif (faire ou laisser faire)',
    させる: 'causatif (faire ou laisser faire)',
    たい: 'vouloir (faire)',
    う: 'volonté, proposition (faisons)',
    よう: 'volonté, proposition ; semble',
    らしい: 'semble ; paraît-il',
    そうだ: 'a l’air ; on dit que',
    べし: 'devoir (classique)',
    まい: 'ne… pas (futur) ; sans doute pas',
    ながら: 'tout en ; bien que',
    たり: 'faire tantôt… tantôt… ; des choses comme',
    だり: 'faire tantôt… tantôt… ; des choses comme',
    でも: 'même ; ou quelque chose ; même si',
    だって: 'même ; aussi',
    という: 'appelé ; que (citation)',
    として: 'en tant que',
    じゃ: 'contraction de では : alors ; (ce n’)est (pas)',
    ちゃ: 'contraction de ては : si ; en faisant',
    では: 'dans ; alors ; (ce n’)est (pas)',
    な: 'ne… pas (interdiction) ; hein',
    なあ: 'n’est-ce pas ; si seulement (émotion)',
    ねえ: 'n’est-ce pas ; tu sais',
    さ: 'tu sais (insistance familière)',
    ぜ: 'je te dis (insistance, masculin)',
    ぞ: 'je te dis (insistance forte)',
    わ: 'insistance, émotion',
    かしら: 'je me demande',
    し: 'et en plus ; et donc',
    くらい: 'environ ; au point de',
    ぐらい: 'environ ; au point de',
    ほど: 'environ ; autant que ; plus',
    とも: 'bien sûr ; même si ; ensemble',
    なんか: 'des choses comme ; du genre',
    なんて: 'une chose comme',
    なんぞ: 'des choses comme ; du genre',
    なぞ: 'des choses comme ; du genre',
    こそ: 'justement ; bien (insistance)',
    さえ: 'même ; si seulement',
    すら: 'même',
    とか: 'et ainsi de suite ; ou quelque chose',
    やら: 'et ainsi de suite ; je me demande',
    なり: 'ou bien ; dès que',
    つつ: 'tout en ; bien que',
    きり: 'seulement ; depuis',
    のみ: 'seulement',
    ずつ: 'chacun ; à la fois',
    にて: 'à ; dans ; par',
    かも: 'peut-être',
    かい: 'question (familier)',
    だの: 'et ainsi de suite',
    っけ: 'c’était… déjà ? (on cherche à se souvenir)',
    け: 'c’était… déjà ? (on cherche à se souvenir)',
    について: 'au sujet de',
    といった: 'tels que',
    たって: 'même si',
    んだ: 'c’est que… (abrégé de の : explique, insiste)',
  },
};

/** Meaning of a word in another language, or the English one when it is missing there. */
export function learnerGloss(
  info: LearnerWordInfo,
  lang: string,
  glosses: Record<string, string> | null,
): string {
  if (info.key.startsWith(GRAMMAR_KEY)) {
    return GRAMMAR_GLOSSES_BY_LANG[lang]?.[info.key.slice(GRAMMAR_KEY.length)] ?? info.gloss;
  }
  return glosses?.[info.key] ?? info.gloss;
}

/**
 * 形態素トークンから学習者辞書を引く（MorphemeToken がそのまま渡せる）。
 * 助詞・助動詞は文法用語のグロスだけを返し、一般辞書は引かない（誤マッチ防止）。
 * それ以外はまず辞書形（baseForm + その読み）で引き、外れたら出現形で引き直す。
 */
export function lookupLearnerWordForToken(token: LearnerTokenRef): LearnerWordInfo | null {
  if (token.pos && (token.pos.startsWith('助詞') || token.pos.startsWith('助動詞'))) {
    const word = [token.baseForm ?? token.surface, token.surface].find((w) => GRAMMAR_GLOSSES[w]);
    return word
      ? { gloss: GRAMMAR_GLOSSES[word], key: `${GRAMMAR_KEY}${word}`, pitch: null, jlpt: null }
      : null;
  }
  // Some analysers call these a noun and verbs.
  const grammar =
    token.surface === 'ん'
      ? 'んだ'
      : ['れる', 'られる', 'せる', 'させる'].find((w) => w === token.baseForm);
  if (grammar) {
    return { gloss: GRAMMAR_GLOSSES[grammar], key: `${GRAMMAR_KEY}${grammar}`, pitch: null, jlpt: null };
  }
  return lookupTokenIn(buildIndexes(), token);
}

function lookupTokenIn(idx: Indexes, token: LearnerTokenRef): LearnerWordInfo | null {
  const surface = token.surface.trim();
  const base = token.baseForm?.trim() ?? '';
  const reading = dictionaryFormReading(token);
  if (base && base !== surface) {
    const fromBase = lookupIn(idx, base, reading || undefined);
    if (fromBase) return fromBase;
  }
  return (
    lookupIn(idx, surface, token.hiragana || undefined) ??
    lookupMixedSpelling(idx, base || surface, reading, token.pos)
  );
}

/** For showing a meaning: the learner dictionary first, then the longer list when it is loaded. */
export function lookupMeaningForToken(token: LearnerTokenRef): LearnerWordInfo | null {
  const known = lookupLearnerWordForToken(token);
  if (known || !moreIndexes || /^助(?:詞|動詞)/.test(token.pos ?? '')) return known;
  const surface = token.surface.trim();
  const found = lookupTokenIn(moreIndexes, token);
  // The long list has a word for nearly every single character: only trust the right reading.
  if (found && surface.length === 1) {
    const reading = toHiragana(token.hiragana ?? '');
    const same = KANJI_REGEX.test(surface) && found.key.endsWith(`【${reading}】`);
    return same || token.baseForm?.startsWith(surface) && KANJI_REGEX.test(surface) ? found : null;
  }
  return found;
}

/** The same for a word typed or selected by hand. */
export function lookupMeaning(surface: string, reading?: string): LearnerWordInfo | null {
  return (
    lookupLearnerWord(surface, reading) ??
    (moreIndexes ? lookupIn(moreIndexes, surface, reading) : null)
  );
}

/**
 * 活用形の語なら辞書形を「辞書形（よみ）」の形で返す。活用形でなければ null。
 */
export function dictionaryFormLabel(token: LearnerTokenRef): string | null {
  const base = token.baseForm?.trim() ?? '';
  if (!base || base === token.surface.trim()) return null;
  const reading =
    (token.baseReading ? toHiragana(token.baseReading.trim()) : '') ||
    lookupLearnerReading(base);
  return reading ? `${base}（${reading}）` : base;
}

export interface LearnerPitch {
  /** アクセントが付いている見出しの表記（辞書形で引いた場合は辞書形） */
  surface: string;
  /** その見出しの読み（ひらがな）。グラフの拍はこの読みで描く */
  reading: string;
  /** ピッチアクセント型（0=平板, 1=頭高, 2以上=その拍の直後で下がる） */
  pitch: number;
}

/**
 * 形態素トークンのピッチアクセントを、誤マッチしない引き方だけで探す。
 * ホバーの抑揚グラフ用。見つからなければ null（推測で埋めない）。
 *
 * - 出現形（表記+読み）の完全一致
 * - 辞書形（baseForm+baseReading）の完全一致
 * - 辞書形の表記のみ一致。ただし辞書の読みと出現形の読みが語幹を
 *   共有している場合だけ（渡って→渡る は可、行か（ゆか）→行く（いく）は不可。
 *   同じ表記で読み違いの語のアクセントを付けないため）
 *
 * 読みだけの照合はしない（佐藤に砂糖のアクセントが付くのを防ぐ）。
 * 完全一致した行にアクセントが無い場合は、読み違いの行で代用しない。
 */
export function lookupLearnerPitchForToken(token: LearnerTokenRef): LearnerPitch | null {
  const idx = buildIndexes();
  const exact = (surface: string, reading: string): LearnerPitch | null | undefined => {
    const row = idx.bySurfaceReading.get(`${surface}\u0001${reading}`);
    if (!row) return undefined; // 行そのものが無い
    return row[3] != null ? { surface: row[0], reading: row[1], pitch: row[3] } : null;
  };

  const surf = token.surface.trim();
  const hira = token.hiragana ? toHiragana(token.hiragana.trim()) : '';
  if (surf && hira) {
    const hit = exact(surf, hira);
    if (hit) return hit;
    if (hit === null && !token.baseForm) return null;
  }

  const base = token.baseForm?.trim() ?? '';
  if (base && base !== surf) {
    const baseHira = token.baseReading ? toHiragana(token.baseReading.trim()) : '';
    if (baseHira) {
      const hit = exact(base, baseHira);
      if (hit !== undefined) return hit;
    }
    const row = idx.bySurface.get(base);
    if (row && row[3] != null && hira) {
      // 語幹の共有確認：辞書の読みと出現形の読みの共通接頭辞が
      // 1拍以上あり、辞書の読みの残り（活用語尾）が2拍以内であること
      const dictMorae = splitMorae(row[1]);
      const tokenMorae = splitMorae(hira);
      let common = 0;
      while (
        common < dictMorae.length &&
        common < tokenMorae.length &&
        dictMorae[common] === tokenMorae[common]
      ) {
        common += 1;
      }
      if (common >= 1 && dictMorae.length - common <= 2) {
        return { surface: row[0], reading: row[1], pitch: row[3] };
      }
    }
  }
  return null;
}

const SMALL_KANA = new Set(['ゃ', 'ゅ', 'ょ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'ゎ']);

/** 読みを拍（モーラ）に分ける。小さい ゃゅょ 等は直前の拍にくっつく。 */
export function splitMorae(reading: string): string[] {
  const hira = toHiragana(reading);
  const morae: string[] = [];
  for (const ch of hira) {
    if (SMALL_KANA.has(ch) && morae.length > 0) {
      morae[morae.length - 1] += ch;
    } else {
      morae.push(ch);
    }
  }
  return morae;
}

/**
 * アクセント型から各拍の高低（true=高）を返す。
 * 0型: 低高高… / 1型: 高低低… / n型(n>=2): 低のあと n 拍目まで高く、そこから低。
 */
export function pitchHeights(reading: string, accent: number): boolean[] {
  const morae = splitMorae(reading);
  return morae.map((_, i) => {
    const m = i + 1; // 1始まりの拍番号
    if (accent === 0) return m >= 2;
    if (accent === 1) return m === 1;
    return m >= 2 && m <= accent;
  });
}

/**
 * グロスを先頭 maxSenses 個の意味だけに切り詰める（意味の区切りは '; '）。
 * ホバーの吹き出しなど狭い表示用。切り詰めた結果が長すぎる場合は
 * maxLength 文字で切って '…' を付ける。
 */
export function trimGlossSenses(gloss: string, maxSenses = 2, maxLength = 100): string {
  const parts = gloss.split('; ');
  let trimmed = parts.length > maxSenses ? parts.slice(0, maxSenses).join('; ') : gloss;
  if (trimmed.length > maxLength) {
    trimmed = `${trimmed.slice(0, maxLength)}…`;
  }
  return trimmed;
}

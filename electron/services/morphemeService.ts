import path from 'node:path';
import kuromoji, { type IpadicFeatures, type Tokenizer } from 'kuromoji';
import type {
  MorphemeEnginePreference,
  MorphemeEngineSetting,
  MorphemeToken,
} from '../../src/shared/types';
import {
  analyzeBatchWithExtraEngine,
  getExtraMorphemeEngineStatuses,
  type GenericRawToken,
} from './extraMorphemeEngines';
import { applyNumericReadingsToTokens } from './japaneseNumberReading';
import {
  computeMorphemeCacheSaveDelayMs,
  loadMorphemeCacheSync,
  MAX_MORPHEME_CACHE_ENTRIES,
  MORPHEME_CACHE_SAVE_MAX_WAIT_MS,
  saveMorphemeCacheSync,
} from './morphemeCacheStore';
import {
  analyzeBatchWithSudachi,
  analyzeWithSudachi,
  getSudachiStatus,
  type SudachiRawToken,
} from './sudachiService';

let tokenizerPromise: Promise<Tokenizer<IpadicFeatures>> | null = null;
const analysisCache = new Map<string, MorphemeToken[]>();
// ユーザー設定（未保存時の既定は 'auto' = 自動選択）。
// 保存済みのエンジン名があれば、メイン側が起動時に手動ピンとして流し込む。
let morphemeEngineSetting: MorphemeEngineSetting = 'auto';
// エンジン切り替えや辞書導入のたびに増える番号。
// 切り替え前に始まった解析の結果を、切り替え後のキャッシュに混ぜないために使う。
let cacheGeneration = 0;

// 解析結果の永続化（userData/morpheme-cache.json）。
// アプリを閉じても解析内容が残り、次回起動時に再解析なしで表示できるようにする。
// 解析のたびに書き出すと重いので、変更後しばらくしてからまとめて保存し、
// 終了時（before-quit / ウィンドウ close）は flushMorphemeCacheSync で確実に書き出す。
// ただしデバウンスだけだと解析が続く間一度も書かれず、強制終了で全部失われるため、
// 最初の未保存変更から最大待ち（30秒）が過ぎたら解析中でも強制保存する。
let cachePersistDir: string | null = null;
let cacheDirty = false;
// 最初の未保存変更が出た時刻（最大待ちの起点）。保存成功で null に戻す
let cacheDirtySinceMs: number | null = null;
let cacheSaveTimer: NodeJS.Timeout | null = null;
// 診断ログの記録先（main 側が app-diagnostic.log への書き込みを渡す）
let morphemeLogger: ((message: string) => void) | null = null;

function armCacheSaveTimer(delayMs: number) {
  if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    flushMorphemeCacheSync();
  }, delayMs);
  // 保存待ちタイマーだけでプロセスを生かし続けない
  cacheSaveTimer.unref?.();
}

function scheduleCacheSave() {
  cacheDirty = true;
  const now = Date.now();
  if (cacheDirtySinceMs === null) cacheDirtySinceMs = now;
  if (!cachePersistDir) return;
  armCacheSaveTimer(computeMorphemeCacheSaveDelayMs(cacheDirtySinceMs, now));
}

/**
 * 起動時に保存済み解析キャッシュを読み込み、以降の変更を保存対象にする。
 * エンジン設定を流し込んだあとに呼ぶこと（設定が違う保存分は読み捨てられる）。
 */
export function initMorphemeCachePersistence(
  userDataDir: string,
  onLog?: (message: string) => void,
) {
  cachePersistDir = userDataDir;
  morphemeLogger = onLog ?? null;
  const loaded = loadMorphemeCacheSync(userDataDir, morphemeEngineSetting);
  // 初期化前に解析済みだった分（保存分に無い・内容が違うもの）だけ未保存として残す。
  // エンジン設定の流し込みだけで立った未保存フラグは、ここで落とす
  // （落とさないと、キャッシュヒットだけの起動でも終了時に毎回書き直してしまう）。
  let hasUnsaved = false;
  for (const [text, tokens] of analysisCache) {
    if (loaded.get(text) !== tokens) hasUnsaved = true;
  }
  for (const [text, tokens] of loaded) {
    if (!analysisCache.has(text)) analysisCache.set(text, tokens);
  }
  cacheDirty = hasUnsaved;
  cacheDirtySinceMs = hasUnsaved ? Date.now() : null;
  morphemeLogger?.(
    `morpheme cache loaded: ${loaded.size} entries engine=${morphemeEngineSetting}`,
  );
}

/**
 * 保存済みキャッシュにある分だけを返し、無い分を missing として返す（解析はしない）。
 * レンダラーが「キャッシュ済みは一括取得・未解析だけ進捗表示」に分けるために使う。
 */
export function getCachedMorphemes(texts: string[]): {
  cached: Record<string, MorphemeToken[]>;
  missing: string[];
} {
  const uniqueTexts = Array.from(new Set(texts.filter((t) => t.trim().length > 0)));
  const cached: Record<string, MorphemeToken[]> = Object.create(null);
  const missing: string[] = [];
  for (const text of uniqueTexts) {
    const hit = cacheGet(text);
    if (hit) {
      cached[text] = hit;
    } else {
      missing.push(text);
    }
  }
  // 未解析分はこのあと解析側で数えるので、ここではヒット分だけ記録する
  recordMorphemeStats(0, uniqueTexts.length - missing.length);
  return { cached, missing };
}

/** 未保存の解析キャッシュを今すぐ書き出す（終了時に呼ぶ） */
export function flushMorphemeCacheSync() {
  if (cacheSaveTimer) {
    clearTimeout(cacheSaveTimer);
    cacheSaveTimer = null;
  }
  if (!cachePersistDir || !cacheDirty) return;
  try {
    saveMorphemeCacheSync(cachePersistDir, analysisCache, morphemeEngineSetting);
    cacheDirty = false;
    cacheDirtySinceMs = null;
  } catch (error) {
    // 保存に失敗しても解析自体は再計算で復旧できるので、終了は妨げない。
    // ただし黙って握りつぶすと「保存されない」原因が追えないため記録し、
    // 未保存のままにして、しばらく後に再試行する（終了時ならタイマーは
    // unref 済みなのでプロセス終了を妨げない）。
    morphemeLogger?.(
      `morpheme cache save failed: ${error instanceof Error ? error.stack : String(error)}`,
    );
    cacheDirtySinceMs = Date.now();
    armCacheSaveTimer(MORPHEME_CACHE_SAVE_MAX_WAIT_MS);
  }
}

// 解析行数とキャッシュヒット行数の集計（診断ログ用）。
// 「表示を消しただけで裏では解析しているのでは」という疑いを数字で切り分けられるよう、
// 実際にエンジンで解析した行数と、キャッシュから返した行数を数えて記録する。
// チャンクごとに大量に出さないよう、最後の記録から2秒静かになった時点で
// まとめて1行だけ出す（解析が長く続く場合は最初の記録から30秒で途中経過を出す）。
// 数えるのは重複を除いた行数（同じ文が複数行あっても1行分）。
let pendingAnalyzedLines = 0;
let pendingCacheHitLines = 0;
let sessionAnalyzedLines = 0;
let sessionCacheHitLines = 0;
let statsPendingSinceMs: number | null = null;
let statsLogTimer: NodeJS.Timeout | null = null;
const MORPHEME_STATS_LOG_DEBOUNCE_MS = 2000;
const MORPHEME_STATS_LOG_MAX_WAIT_MS = 30000;

/** 集計中の解析行数・ヒット行数を診断ログへ1行で書き出す（終了時にも呼ぶ） */
export function flushMorphemeAnalysisStatsLog() {
  if (statsLogTimer) {
    clearTimeout(statsLogTimer);
    statsLogTimer = null;
  }
  if (pendingAnalyzedLines === 0 && pendingCacheHitLines === 0) return;
  morphemeLogger?.(
    `morpheme analysis: analyzed=${pendingAnalyzedLines} cacheHits=${pendingCacheHitLines}` +
      ` (session: analyzed=${sessionAnalyzedLines} cacheHits=${sessionCacheHitLines})`,
  );
  pendingAnalyzedLines = 0;
  pendingCacheHitLines = 0;
  statsPendingSinceMs = null;
}

function recordMorphemeStats(analyzedLines: number, cacheHitLines: number) {
  if (analyzedLines === 0 && cacheHitLines === 0) return;
  pendingAnalyzedLines += analyzedLines;
  pendingCacheHitLines += cacheHitLines;
  sessionAnalyzedLines += analyzedLines;
  sessionCacheHitLines += cacheHitLines;
  const now = Date.now();
  if (statsPendingSinceMs === null) statsPendingSinceMs = now;
  const maxWaitRemainingMs = MORPHEME_STATS_LOG_MAX_WAIT_MS - (now - statsPendingSinceMs);
  if (statsLogTimer) clearTimeout(statsLogTimer);
  statsLogTimer = setTimeout(
    flushMorphemeAnalysisStatsLog,
    Math.max(0, Math.min(MORPHEME_STATS_LOG_DEBOUNCE_MS, maxWaitRemainingMs)),
  );
  // 集計ログのタイマーだけでプロセスを生かし続けない
  statsLogTimer.unref?.();
}

function cacheGet(text: string): MorphemeToken[] | undefined {
  const cached = analysisCache.get(text);
  if (cached) {
    // 最近使った文として末尾へ移し、上限の間引きで消されにくくする（LRU）
    analysisCache.delete(text);
    analysisCache.set(text, cached);
  }
  return cached;
}

function cacheSet(generation: number, text: string, tokens: MorphemeToken[]) {
  if (generation !== cacheGeneration) return;
  // 上限を超えたら古いものから間引く（以前は全消しだったが、永続化後は
  // 全消しすると保存分まで失われるため、少しずつ捨てる）
  while (analysisCache.size >= MAX_MORPHEME_CACHE_ENTRIES) {
    const oldest = analysisCache.keys().next().value;
    if (oldest === undefined) break;
    analysisCache.delete(oldest);
  }
  analysisCache.delete(text);
  analysisCache.set(text, tokens);
  scheduleCacheSave();
}

export function getMorphemeEngineSetting(): MorphemeEngineSetting {
  return morphemeEngineSetting;
}

export function setMorphemeEngineSetting(setting: MorphemeEngineSetting) {
  if (morphemeEngineSetting !== setting) {
    morphemeEngineSetting = setting;
    analysisCache.clear();
    cacheGeneration++;
    // 別エンジンの解析結果を次回起動に持ち越さないよう、保存分も消す
    scheduleCacheSave();
    flushMorphemeCacheSync();
  }
}

/** 従来名の互換エイリアス（設定そのものを返す） */
export function getPreferredMorphemeEngine(): MorphemeEngineSetting {
  return morphemeEngineSetting;
}

export function setPreferredMorphemeEngine(engine: MorphemeEngineSetting) {
  setMorphemeEngineSetting(engine);
}

/** 形態素解析エンジンの精度順（自動選択とフォールバックの並び） */
export const MORPHEME_ENGINE_QUALITY_ORDER: MorphemeEnginePreference[] = [
  'sudachi',
  'vibrato',
  'lindera',
  'ginza',
  'kuromoji',
];

/**
 * 設定からエンジンの試行順を決める純関数。
 * - 'auto': 利用可能なエンジンだけを精度順に並べる（kuromoji は常時利用可能として末尾に必ず入る）
 * - 手動指定: 指定エンジンを先頭に置き、従来どおり kuromoji を最終フォールバックにする
 */
export function resolveMorphemeEngineOrder(
  setting: MorphemeEngineSetting,
  isAvailable: (engine: MorphemeEnginePreference) => boolean,
): MorphemeEnginePreference[] {
  if (setting === 'auto') {
    const order = MORPHEME_ENGINE_QUALITY_ORDER.filter(
      (engine) => engine === 'kuromoji' || isAvailable(engine),
    );
    return order.length > 0 ? order : ['kuromoji'];
  }
  return setting === 'kuromoji' ? ['kuromoji'] : [setting, 'kuromoji'];
}

function isMorphemeEngineAvailable(engine: MorphemeEnginePreference): boolean {
  if (engine === 'kuromoji') return true;
  if (engine === 'sudachi') return getSudachiStatus().available;
  return getExtraMorphemeEngineStatuses()[engine].available;
}

export function clearMorphemeCache() {
  analysisCache.clear();
  cacheGeneration++;
  // 辞書導入などで解析結果が古くなった場合、保存分も一緒に消す
  scheduleCacheSave();
  flushMorphemeCacheSync();
}

const KANJI_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ〇]/;
const SYMBOL_ONLY_REGEX = /^[\s、。，．・！？!?「」『』（）()［］[\]【】…―ー\-—,.:"';/\\]+$/;

const DIGRAPH_MAP: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho', しぇ: 'she',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho', ちぇ: 'che',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo', じぇ: 'je',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', ふゅ: 'fyu',
  てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
  つぁ: 'tsa', つぃ: 'tsi', つぇ: 'tse', つぉ: 'tso',
};

const MONOGRAPH_MAP: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
};

const MACRON_MAP: Record<string, string> = {
  a: 'ā',
  i: 'ī',
  u: 'ū',
  e: 'ē',
  o: 'ō',
};

export function katakanaToHiragana(input: string): string {
  return input.replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
}

/**
 * ひらがな・カタカナをヘボン式ローマ字へ高精度変換する
 */
export function kanaToHepburnRomaji(kanaInput: string): string {
  const hira = katakanaToHiragana(kanaInput);
  let out = '';

  for (let i = 0; i < hira.length; i++) {
    const ch = hira[i];
    const pair = hira.slice(i, i + 2);

    // 促音（っ）
    if (ch === 'っ') {
      const nextPair = hira.slice(i + 1, i + 3);
      const nextRomaji = DIGRAPH_MAP[nextPair] ?? MONOGRAPH_MAP[hira[i + 1] ?? ''] ?? '';
      if (nextRomaji.startsWith('ch')) {
        out += 't';
      } else if (nextRomaji && /^[a-z]/.test(nextRomaji) && !/^[aeiou]/.test(nextRomaji)) {
        out += nextRomaji[0];
      }
      continue;
    }

    // 長音記号（ー）
    if (ch === 'ー') {
      const last = out[out.length - 1];
      if (last && MACRON_MAP[last]) {
        out = out.slice(0, -1) + MACRON_MAP[last];
      }
      continue;
    }

    // 撥音（ん）：直後が母音またはyのときは n' にして区切りを明確化
    if (ch === 'ん') {
      const nextCh = hira[i + 1] ?? '';
      const nextRomaji = MONOGRAPH_MAP[nextCh] ?? '';
      if (nextRomaji && /^[aiueoy]/.test(nextRomaji)) {
        out += "n'";
      } else {
        out += 'n';
      }
      continue;
    }

    // 2文字拗音
    if (DIGRAPH_MAP[pair]) {
      out += DIGRAPH_MAP[pair];
      i++;
      continue;
    }

    // 1文字かな
    if (MONOGRAPH_MAP[ch]) {
      out += MONOGRAPH_MAP[ch];
      continue;
    }

    out += ch;
  }

  return out;
}

function resolveKuromojiDictPath(): string {
  const pkgPath = require.resolve('kuromoji/package.json');
  return path.join(path.dirname(pkgPath), 'dict').replace(/app\.asar([/\\])/, 'app.asar.unpacked$1');
}

function getTokenizer(): Promise<Tokenizer<IpadicFeatures>> {
  if (!tokenizerPromise) {
    const dicPath = resolveKuromojiDictPath();
    tokenizerPromise = new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, tokenizer) => {
        if (err || !tokenizer) {
          tokenizerPromise = null;
          reject(err ?? new Error('kuromoji 辞書の読み込みに失敗しました。'));
          return;
        }
        resolve(tokenizer);
      });
    });
  }
  return tokenizerPromise;
}

export function sudachiTokensToMorphemes(rawTokens: SudachiRawToken[]): MorphemeToken[] {
  const mapped: MorphemeToken[] = rawTokens.map((t) => {
    const surface = t.surface;
    const isSymbol =
      t.pos === '補助記号' || t.pos === '記号' || t.pos === '空白' || SYMBOL_ONLY_REGEX.test(surface);
    const hasKanji = KANJI_REGEX.test(surface);

    if (isSymbol) {
      return {
        surface,
        hiragana: surface,
        romaji: surface,
        pos: t.pos,
        hasKanji: false,
        isSymbol: true,
      };
    }

    const readingKana =
      t.reading && t.reading !== '*' ? katakanaToHiragana(t.reading) : katakanaToHiragana(surface);

    let romaji: string;
    if (t.pos === '助詞' && surface === 'は') {
      romaji = 'wa';
    } else if (t.pos === '助詞' && surface === 'へ') {
      romaji = 'e';
    } else if (t.pos === '助詞' && surface === 'を') {
      romaji = 'o';
    } else {
      romaji = kanaToHepburnRomaji(readingKana);
    }

    return {
      surface,
      hiragana: readingKana,
      romaji,
      pos: t.pos,
      hasKanji,
      isSymbol: false,
      // 活用語は辞書形（走っ→走る）も持たせ、学習者辞書の見出し引きに使う
      ...(t.dictionaryForm && t.dictionaryForm !== surface
        ? { baseForm: t.dictionaryForm }
        : {}),
    };
  });

  return applyNumericReadingsToTokens(mapped, kanaToHepburnRomaji);
}

function kuromojiTokensToMorphemes(rawTokens: IpadicFeatures[]): MorphemeToken[] {
  const tokens: MorphemeToken[] = rawTokens.map((t) => {
    const surface = t.surface_form;
    const isSymbol = t.pos === '記号' || SYMBOL_ONLY_REGEX.test(surface);
    const hasKanji = KANJI_REGEX.test(surface);

    if (isSymbol) {
      return {
        surface,
        hiragana: surface,
        romaji: surface,
        pos: t.pos,
        hasKanji: false,
        isSymbol: true,
      };
    }

    // ひらがな読み
    const readingKana =
      t.reading && t.reading !== '*' ? katakanaToHiragana(t.reading) : katakanaToHiragana(surface);

    // 助詞の発音補正（は→wa、へ→e、を→o）
    let romaji: string;
    if (t.pos === '助詞' && surface === 'は') {
      romaji = 'wa';
    } else if (t.pos === '助詞' && surface === 'へ') {
      romaji = 'e';
    } else if (t.pos === '助詞' && surface === 'を') {
      romaji = 'o';
    } else {
      // pronunciation があれば優先しつつ、長音（ー）が自然に出る場合は活用
      const pronSource =
        t.pronunciation && t.pronunciation !== '*' ? t.pronunciation : readingKana;
      romaji = kanaToHepburnRomaji(pronSource);
    }

    return {
      surface,
      hiragana: readingKana,
      romaji,
      pos: t.pos,
      hasKanji,
      isSymbol: false,
      // kuromoji の basic_form が原形（'*' のときは無し）
      ...(t.basic_form && t.basic_form !== '*' && t.basic_form !== surface
        ? { baseForm: t.basic_form }
        : {}),
    };
  });

  return applyNumericReadingsToTokens(tokens, kanaToHepburnRomaji);
}

export function genericTokensToMorphemes(rawTokens: GenericRawToken[]): MorphemeToken[] {
  const mapped: MorphemeToken[] = rawTokens.map((t) => {
    const surface = t.surface;
    const isSymbol =
      t.pos === '補助記号' ||
      t.pos === '記号' ||
      t.pos === '特殊' ||
      t.pos === '空白' ||
      t.pos === 'PUNCT' ||
      SYMBOL_ONLY_REGEX.test(surface);
    const hasKanji = KANJI_REGEX.test(surface);

    if (isSymbol) {
      return {
        surface,
        hiragana: surface,
        romaji: surface,
        pos: t.pos,
        hasKanji: false,
        isSymbol: true,
      };
    }

    const readingKana =
      t.reading && t.reading !== '*' ? katakanaToHiragana(t.reading) : katakanaToHiragana(surface);

    let romaji: string;
    if (t.pos === '助詞' && surface === 'は') {
      romaji = 'wa';
    } else if (t.pos === '助詞' && surface === 'へ') {
      romaji = 'e';
    } else if (t.pos === '助詞' && surface === 'を') {
      romaji = 'o';
    } else {
      const pronSource =
        t.pronunciation && t.pronunciation !== '*' ? t.pronunciation : readingKana;
      romaji = kanaToHepburnRomaji(pronSource);
    }

    return {
      surface,
      hiragana: readingKana,
      romaji,
      pos: t.pos,
      hasKanji,
      isSymbol: false,
      // 辞書形と、その読み（UniDic の語彙素読みなど。エンジンが返す場合のみ）
      ...(t.baseForm && t.baseForm !== surface
        ? {
            baseForm: t.baseForm,
            ...(t.baseReading ? { baseReading: katakanaToHiragana(t.baseReading) } : {}),
          }
        : {}),
    };
  });

  return applyNumericReadingsToTokens(mapped, kanaToHepburnRomaji);
}

type ResidentEngineId = Exclude<MorphemeEnginePreference, 'kuromoji'>;

/** 常駐エンジン1つで1文を解析する。未導入・失敗・空結果なら null。 */
async function analyzeWithResidentEngine(
  engine: ResidentEngineId,
  text: string,
): Promise<MorphemeToken[] | null> {
  if (engine === 'sudachi') {
    const raw = await analyzeWithSudachi(text);
    return raw && raw.length > 0 ? sudachiTokensToMorphemes(raw) : null;
  }
  const batch = await analyzeBatchWithExtraEngine(engine, [text]);
  const raw = batch?.[0];
  return raw && raw.length > 0 ? genericTokensToMorphemes(raw) : null;
}

/**
 * 常駐エンジン1つで複数行を一括解析する。
 * バッチ自体が使えない（未導入・失敗・行数不一致）場合は null、
 * 使えた場合は行ごとのトークン配列（空の行は空配列）を返す。
 */
async function analyzeBatchWithResidentEngine(
  engine: ResidentEngineId,
  texts: string[],
): Promise<MorphemeToken[][] | null> {
  if (engine === 'sudachi') {
    const batch = await analyzeBatchWithSudachi(texts);
    if (!batch || batch.length !== texts.length) return null;
    return batch.map((raw) => (raw.length > 0 ? sudachiTokensToMorphemes(raw) : []));
  }
  const batch = await analyzeBatchWithExtraEngine(engine, texts);
  if (!batch || batch.length !== texts.length) return null;
  return batch.map((raw) => (raw.length > 0 ? genericTokensToMorphemes(raw) : []));
}

/**
 * 1文を形態素解析して、ふりがな・ヘボン式ローマ字付きのトークン配列に変換する
 * 設定が「自動」なら利用可能な常駐エンジンを精度順に、手動指定ならそのエンジンを優先使用し、最後は kuromoji へ自動フォールバック
 */
export async function analyzeMorphemes(text: string): Promise<MorphemeToken[]> {
  const cached = cacheGet(text);
  if (cached) {
    recordMorphemeStats(0, 1);
    return cached;
  }
  const generation = cacheGeneration;

  // 1. 常駐エンジン（Sudachi / Vibrato / Lindera / GiNZA）を設定の試行順に試す
  const order = resolveMorphemeEngineOrder(morphemeEngineSetting, isMorphemeEngineAvailable);
  for (const engine of order) {
    if (engine === 'kuromoji') break;
    const tokens = await analyzeWithResidentEngine(engine, text);
    if (tokens) {
      cacheSet(generation, text, tokens);
      recordMorphemeStats(1, 0);
      return tokens;
    }
  }

  // 2. フォールバック: 内蔵 kuromoji
  const tokenizer = await getTokenizer();
  const mergedTokens = kuromojiTokensToMorphemes(tokenizer.tokenize(text));
  // メモリ肥大防止（最大10000文キャッシュ）
  cacheSet(generation, text, mergedTokens);
  recordMorphemeStats(1, 0);
  return mergedTokens;
}

export async function analyzeMorphemesBatch(
  texts: string[],
): Promise<Record<string, MorphemeToken[]>> {
  const uniqueTexts = Array.from(new Set(texts.filter((t) => t.trim().length > 0)));
  // 本文が「__proto__」などの語でも普通のキーとして扱えるよう、素の表を使う
  const result: Record<string, MorphemeToken[]> = Object.create(null);
  const uncached: string[] = [];

  for (const text of uniqueTexts) {
    const cached = cacheGet(text);
    if (cached) {
      result[text] = cached;
    } else {
      uncached.push(text);
    }
  }

  recordMorphemeStats(0, uniqueTexts.length - uncached.length);
  if (uncached.length === 0) {
    return result;
  }
  const generation = cacheGeneration;

  // 設定の試行順に常駐エンジン（Sudachi / Vibrato / Lindera / GiNZA）で一括解析し、
  // 解けなかった行だけを次のエンジンへ回す
  const order = resolveMorphemeEngineOrder(morphemeEngineSetting, isMorphemeEngineAvailable);
  for (const engine of order) {
    if (engine === 'kuromoji') break;
    const targets = uncached.filter((t) => !Object.prototype.hasOwnProperty.call(result, t));
    if (targets.length === 0) break;
    const batch = await analyzeBatchWithResidentEngine(engine, targets);
    if (!batch) continue;
    let analyzedByEngine = 0;
    for (let i = 0; i < targets.length; i++) {
      const tokens = batch[i] ?? [];
      // 空の結果になった行は、あとで次のエンジン／内蔵 kuromoji で補う
      // （集計は最終結果になった行だけ数え、二重に数えない）
      if (tokens.length === 0) continue;
      cacheSet(generation, targets[i], tokens);
      result[targets[i]] = tokens;
      analyzedByEngine++;
    }
    recordMorphemeStats(analyzedByEngine, 0);
  }

  // 選択中のエンジンで1行も解析できなかったときは全行、一部だけ空だったときはその行だけを kuromoji で解析する
  const kuromojiTargets = uncached.filter((t) => !Object.prototype.hasOwnProperty.call(result, t));

  // Sudachi 未導入・失敗時は内蔵 kuromoji へフォールバック
  // メインプロセスのイベントループ（ウィンドウ描画・IPC応答）をブロックしないよう10行ごとに譲る
  if (kuromojiTargets.length === 0) return result;
  const tokenizer = await getTokenizer();
  for (let i = 0; i < kuromojiTargets.length; i++) {
    const text = kuromojiTargets[i];
    const tokens = kuromojiTokensToMorphemes(tokenizer.tokenize(text));
    cacheSet(generation, text, tokens);
    result[text] = tokens;
    if ((i + 1) % 10 === 0 && i + 1 < kuromojiTargets.length) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  recordMorphemeStats(kuromojiTargets.length, 0);
  return result;
}

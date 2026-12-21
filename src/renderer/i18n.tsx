import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isUiLocale, UI_LOCALES, type UiLocale } from '@shared/locales';
import { KO_MESSAGES, ZH_MESSAGES, ZH_TW_MESSAGES } from './locales/asianLocales';
import {
  DE_MESSAGES,
  ES_MESSAGES,
  FR_MESSAGES,
  IT_MESSAGES,
  PT_MESSAGES,
} from './locales/euroLocales';

export { UI_LOCALES, type UiLocale };

const LOCALE_STORAGE_KEY = 'aozora-voice:ui-locale';

export const JA_MESSAGES = {
  // App / Header
  'app.subtitle': '青空文庫 オーディオブックスタジオ',
  'tts.engineLabel': '音声エンジン',
  'tts.connected': '接続済',
  'tts.disconnected': '未接続',
  'tts.recheck': '再確認',

  // Sidebar Tabs
  'tab.works': '作品',
  'tab.voice': '声',
  'tab.ai': 'AI配役',
  'tab.dict': '辞書',

  // My Library
  'library.title': 'マイライブラリ',
  'library.emptyHint':
    '読み込んだ本は右上の「マイライブラリに保存」ボタン（または Ctrl+S）でいつでも保存できます。',
  'library.linesUnit': '行',
  'library.deleteTitle': 'マイライブラリから削除',

  // Source Tab
  'source.open50on': '作家別・作品別 50音一覧から探す',
  'source.urlLabel': '青空文庫 URL から直接読み込む',
  'source.urlSubmit': 'URLから取り込む',
  'source.loading': '読み込み中...',
  'source.urlHint': '図書カードページ・XHTML・ZIPのどれでも自動対応します。',
  'source.localTitle': '手元のファイルを開く',
  'source.localButton': '.txt / .html / .zip / .epub を選択',
  'source.samplesTitle': '名作サンプル',
  'source.offlineDemo': 'オフラインデモ',

  // Catalog Search
  'catalog.title': '青空文庫 作品検索',
  'catalog.worksCount': '{count}作品',
  'catalog.fetchCatalog': 'カタログ取得',
  'catalog.placeholder': '作品名・著者名（ひらがな可）',
  'catalog.modernKanaOnly': '新字新仮名のみ',
  'catalog.publicDomainOnly': '著作権なしのみ',
  'catalog.hits': 'ヒット: {count} 件',
  'catalog.topShown': '（上位{limit}件表示）',
  'catalog.noResults': '該当する作品が見つかりませんでした',
  'catalog.loadAction': '読み込む →',
  'catalog.firstSyncHint':
    '初回検索時に青空文庫の公式全作品カタログを自動取得してキャッシュします（2回目以降は即検索）。',

  // Bulk Download (catalog cache)
  'bulk.button': '全冊ダウンロード',
  'bulk.noticeTitle': '全冊ダウンロードの前に',
  'bulk.noticeIntro': '青空文庫の全作品を、この端末にまとめてダウンロードします。主なダウンロード元は青空文庫公式 GitHub ミラーの複製で、そこから取得できない作品だけ、本家サーバー（www.aozora.gr.jp）から間隔を空けて取得します。著作権について、次の点をご確認ください。',
  'bulk.noticePoint1': '青空文庫には、著作権の存続している作品も含まれています。そうした作品も、ダウンロードして読むことと、私的使用の範囲で複製することはできます。',
  'bulk.noticePoint2': '私的使用の範囲を超える再配布は、著作権者の許諾がない限りできません。',
  'bulk.noticePoint3': '図書カードにクリエイティブ・コモンズ・ライセンスなどの特別な許諾が明記されている作品は、その範囲内で利用や再配布ができます。',
  'bulk.noticePoint4': '翻訳作品では、原作者の著作権が切れていても、訳者の著作権が存続していれば『著作権の切れていない作品』となります。',
  'bulk.noticeSource': '出典：青空文庫『青空文庫収録ファイルの取り扱い規準』',
  'bulk.noticeCancel': 'キャンセル',
  'bulk.noticeConfirm': '理解してダウンロード',
  'bulk.progress': '{done} / {total} 冊',
  'bulk.summary': 'ダウンロード {downloaded} 冊 ・ スキップ {skipped} 冊 ・ 失敗 {failed} 冊',
  'bulk.phaseFallback': '本家サーバーから補完中',
  'bulk.fallbackCount': '本家から補完 {count} 冊',
  'bulk.cancelledNote': 'ダウンロードを中止しました',
  'bulk.cancelButton': '中止する',
  'bulk.cacheInfo': 'キャッシュ： {count} 冊 / {size}',
  'bulk.clearButton': 'キャッシュをすべて削除',
  'bulk.clearConfirmTitle': 'キャッシュを削除しますか？',
  'bulk.clearConfirmBody': 'ダウンロード済みの全作品ファイル（{count} 冊 / {size}）を削除します。ライブラリに保存した本は消えません。',
  'bulk.clearConfirmOk': '削除する',
  'bulk.cachedBadge': 'DL済み',
  'level.chip': '語彙 {level}',
  'level.filterLabel': '語彙レベル',
  'level.filterAll': 'すべて',
  'level.judgeButton': 'レベル判定',
  'level.judgedCount': '判定済み {count} 冊',
  'level.progress': '{done} / {total} 冊',
  'level.failedCount': '失敗 {count} 冊',
  'level.summary': 'レベル判定： {judged} 冊を判定 ・ 失敗 {failed} 冊',
  'level.cancelledNote': 'レベル判定を中止しました',

  // Voice Tab
  'voice.engineSelect': '使用する音声合成エンジン',
  'voice.narrator': 'ナレーター（地の文）の声',
  'voice.dialogue': 'セリフ（「……」部分）の声',
  'voice.sameAsNarrator': 'ナレーターと同じ声を使う',
  'voice.noVoices': '{engine} 未接続（話者なし）',
  'voice.aivisHubTitle': 'AivisHub 追加モデル導入',
  'voice.aivisHubOpen': 'AivisHubを開く',
  'voice.aivisHubDesc':
    'AivisHubのモデルページURL または UUID を貼ると、AivisSpeech へ自動ダウンロード＆追加します。',
  'voice.aivisInstallUrl': 'URL/UUID導入',
  'voice.aivisInstallFile': '.aivmxを選択',
  'voice.paramsTitle': '声の調整',
  'voice.speed': '話す速さ',
  'voice.pitch': '声の高さ',
  'voice.intonation': '抑揚',
  'voice.styleWeight': '感情スタイル強度 (style_weight)',
  'voice.pausesTitle': '間（無音時間）の調整',
  'voice.pauseSentence': '文末の間',
  'voice.pauseParagraph': '段落の間',
  'voice.pauseChapter': '見出しの間',
  'voice.seconds': '{sec}秒',
  'voice.endpointLabel': '{engine} 接続先URL',

  // Dictionary Tab
  'dict.desc':
    'ルビのない人名や古語の読み間違いをまとめて修正できます。音声合成時に自動で置換されます。',
  'dict.surfacePlaceholder': '元の表記（例: 邪智暴虐）',
  'dict.readingPlaceholder': '読み仮名（例: じゃちぼうぎゃく）',
  'dict.add': '辞書に追加',
  'dict.empty': 'まだ単語が登録されていません',

  // AI & Cast Tab
  'ai.cancelTask': '処理を中断',
  'ai.castTitle': '登場人物の声分け（配役）',
  'ai.castDesc':
    'AIが小説のセリフから登場人物を自動推定し、キャラごとに別々の声を割り当てられます。',
  'ai.runCast': 'AI自動キャスティング',
  'ai.autoAssign': '自動割当',
  'ai.linesCount': '{count}セリフ',
  'ai.useDefaultDialogue': '既定のセリフ声を使う',
  'ai.translateTitle': '高精度一括翻訳（多言語版）',
  'ai.translateDesc':
    '文脈や口調を保って作品全体を翻訳します。翻訳後はカードの3段目・多言語音声・バイリンガル字幕に反映されます。',
  'ai.translateMissing': '未翻訳を翻訳',
  'ai.translateAll': '全行を再翻訳',
  'ai.apiSettingsTitle': 'APIキー設定（BYOK）',
  'ai.encryptedHint': 'APIキーはOS標準の暗号化機能でローカル保存されます',
  'ai.castingProvider': 'キャスティングAI',
  'ai.translationProvider': '翻訳エンジン',
  'ai.localTitle': 'ローカル / Google Colab AI',
  'ai.localCheck': '接続＆モデル取得',
  'ai.localUrlLabel': '接続先URL（Ollama / LM Studio / Colab の trycloudflare・ngrok URL）',
  'ai.localModelLabel': '使用モデル名',
  'ai.localTokenLabel': '認証トークン（不要なら空欄）',
  'ai.registered': '登録済',
  'ai.delete': '削除',
  'ai.saveSettings': '設定を保存',
  'ai.saving': '保存中...',
  'ai.plamoTitle': 'PLaMo（ローカル / Ollama経由）',
  'ai.plamoUrlLabel': 'Ollama URL',
  'ai.plamoModelLabel': 'PLaMoモデル',
  'ai.plamoAutomatic': '自動（このMacに最適）',
  'ai.plamoCheck': '確認',
  'ai.plamoHelp':
    'ターミナルでモデルをインストール: ollama pull hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M（2B: 軽量・高速、31B: 最高精度・64GB以上のメモリが必要）',
  'ai.plamoConnected': '接続OK（{count}個のモデルを検出）',

  // Script Editor
  'editor.emptyTitle': '青空文庫を読み込んで始めましょう',
  'editor.emptyDesc':
    '左サイドバーから青空文庫の作品検索・URL・ローカルのテキストファイルを選ぶと、ルビと注記を自動処理した「読み上げ台本」が作成されます。',
  'editor.totalLines': '全 {count} 行',
  'editor.chaptersCount': '{count} チャプター',
  'editor.vocabLevelTitle': '語彙レベル',
  'editor.vocabLevel': '語彙レベル {level}相当',
  'editor.vocabTaggedShare': 'JLPT判定 {percent}%',
  'vocab.pitchLabel': 'ピッチアクセント',
  'vocab.jlptLabel': 'JLPT',
  'editor.playingProgress': '再生中: {current} / {total} 行目',
  'editor.playOriginal': '原文再生',
  'editor.playTranslation': '翻訳再生 ({lang})',
  'editor.readAloudLabel': '読み上げ:',
  'editor.readAloudOriginal': '原文',
  'editor.readAloudTip':
    'ナレーターが読むテキストを選びます：作品の原文か翻訳か。画面の表示は変わりません。',
  'editor.translationUnavailableTip': '翻訳を聞くには、先に本を翻訳してください。',
  'editor.practiceLabel': 'リピート練習:',
  'editor.practiceTip':
    '各行の小さなリピートボタンが、その行をこの回数だけ再生し、毎回のあとに同じくらいの間をあけて、自分で言えるようにします。通常の再生には影響しません。',
  'editor.practiceOff': 'オフ',
  'editor.repeatLineTip': 'この行を{count}回、間をあけて繰り返す',
  'editor.playFromStart': '先頭から連続再生',
  'editor.playContinue': '続きから再生',
  'editor.pause': '一時停止',
  'editor.resume': '再開',
  'editor.stop': '停止',
  'editor.sleepTimer': 'スリープタイマー',
  'editor.sleepOff': 'オフ',
  'editor.sleepMinutes': '{count}分',
  'editor.sleepChapterEnd': '章の終わり',
  'editor.sleepRemaining': 'あと {time}',
  'editor.miniPlayer': 'ミニプレイヤー',
  'editor.saveLibrary': 'マイライブラリに保存*',
  'editor.savedLibrary': '保存済',
  'editor.export': '書き出し',
  'editor.cardDisplay': 'カード表示:',
  'editor.layerBody': '本文',
  'editor.hoverGloss': 'マウスで意味',
  'engine.modeAuto': '自動（推奨）',
  'engine.modeManual': '手動で指定',
  'engine.detailLabel': '詳細設定',
  'engine.autoDesc': '利用できる中で最も精度の高いエンジンを自動で選びます。',
  'editor.layerReading': '読み',
  'editor.layerTranslation': '翻訳',
  'editor.chapterJump': '章ジャンプ:',
  'editor.badgeChapter': '見出し',
  'editor.readingEdited': '読み手動修正済',
  'editor.playFromHere': 'ここから連続再生 ▶',
  'editor.readingPrefix': '読み:',
  'editor.translationPrefix': '翻訳 ({lang}):',
  'editor.untranslated': '未翻訳（右の編集ボタンで入力、または「AI配役」タブで一括翻訳）',
  'editor.save': '保存',
  'editor.cancel': 'キャンセル',
  'editor.resetRuby': '自動ルビに戻す',
  'editor.analyzing': '形態素解析中...',
  'editor.font.serif': '明朝体（小説向け）',
  'editor.font.sans': 'ゴシック体（標準）',
  'editor.font.ud': 'UD教科書体',
  'editor.font.mono': '等幅フォント',
  'editor.size.sm': '小',
  'editor.size.base': '中',
  'editor.size.lg': '大',
  'editor.size.xl': '特大',
  'editor.readingMode.plain': '読み: 通常テキスト',
  'editor.readingMode.romaji-ruby': '読み: ローマ字ルビ（形態素）',
  'editor.readingMode.furigana': '読み: ふりがなルビ（形態素）',
  'editor.readingMode.romaji-line': '読み: ローマ字文（形態素）',
  'editor.writingHorizontal': '横書き',
  'editor.writingVertical': '縦書き',
  'editor.verticalHint': '行をクリックするとそこから再生（ホイールで右→左へスクロール）',
  'editor.repeatLine': '1行リピート（シャドーイング練習）',
  'editor.findPlaceholder': '作品内を検索（本文・読み・翻訳）...',
  'editor.bookmarkResume': 'しおりの位置へジャンプ',

  // Export Modal
  'export.title': 'オーディオブック・字幕（.srt）一括書き出し',
  'export.outputDir': '出力先フォルダ',
  'export.outputDirPlaceholder': '書き出し先フォルダを選択してください',
  'export.selectDir': '選択',
  'export.audioSettings': 'オーディオ設定',
  'export.m4bTitle': 'M4B（チャプター付き）',
  'export.m4bDesc': 'オーディオブック標準形式・章ジャンプ対応',
  'export.mp3Title': 'MP3（192kbps）',
  'export.mp3Desc': '動画編集ソフト・あらゆる機器で再生可能',
  'export.speechText': '読み上げテキスト:',
  'export.speechOriginal': '原文（日本語）',
  'export.speechTranslation': '翻訳文 ({lang}) ※多言語TTS推奨',
  'export.normalize': '音量正規化（ラウドネス均一化・声量差を自動補正）',
  'export.splitChapter': '章ごとの分割MP3も同時に出力する（全 {count} 章）',
  'export.srtToggle': '動画用 同期字幕ファイル (.srt) を出力',
  'export.srtSpeaker': 'セリフに話者名を表示',
  'export.srtMaxChars': '1行の最大文字数:',
  'export.srtModeLabel': '字幕テキスト:',
  'export.srtOriginal': '原文（日本語）',
  'export.srtTranslation': '翻訳文 ({lang})',
  'export.srtBilingual': 'バイリンガル（原文 ＋ {lang}）',
  'export.creditsToggle': 'クレジット表記ファイル（_credits.txt）を自動出力',
  'export.cacheInfo':
    'キャッシュ再利用: {hits} 行（中断しても次回は続きから高速再開できます）',
  'export.doneSummary': '書き出し完了！（再生時間: {duration} / キャッシュ再利用: {hits}行）',
  'export.openFolder': '出力フォルダを開く',
  'export.cancel': '書き出しをキャンセル',
  'export.close': '閉じる',
  'export.start': '書き出し開始',
  'export.tabAudio': 'オーディオブック・字幕',
  'export.tabBook': '翻訳本・電子書籍',
  'export.bookFormat': '本の出力形式',
  'export.bookHtmlTitle': 'HTML（書籍・PDF印刷向け）',
  'export.bookHtmlDesc': 'ブラウザで綺麗に閲覧・そのままPDF保存可能',
  'export.bookMdTitle': 'Markdown (.md)',
  'export.bookMdDesc': 'Notion / Obsidian / ブログ等にそのまま利用',
  'export.bookTxtTitle': 'プレーンテキスト (.txt)',
  'export.bookTxtDesc': '軽量・あらゆる環境で開けるテキスト形式',
  'export.bookContentMode': '収録内容:',
  'export.bookModeTranslation': '翻訳文のみ ({lang})',
  'export.bookModeBilingual': '対訳（日本語 ＋ {lang}）',
  'export.bookModeOriginal': '原文のみ（日本語・ルビ整理済）',
  'export.bookColophon':
    '青空文庫の出典・底本・翻訳クレジット（奥付）を末尾に自動挿入する（取り扱い規準準拠）',
  'export.bookStart': '本を書き出す',
  'export.bookDone': '本の書き出しが完了しました！（翻訳済: {translated} / {total} 行）',

  // Unsaved Modal
  'unsaved.title': '未保存の変更があります',
  'unsaved.body':
    '「{title}」の変更（読み修正・配役・翻訳・辞書など）がマイライブラリに保存されていません。保存してから別の本を開きますか？',
  'unsaved.discard': '保存せず破棄',
  'unsaved.saveAndContinue': '保存して移動',

  // 50-on Browser Modal
  'browser.title': '青空文庫 50音インデックス',
  'browser.subtitle': '作家別・作品別の50音順から選んで1クリックで取り込めます',
  'browser.tabAuthors': '作家別（50音）',
  'browser.tabWorks': '作品別（50音）',
  'browser.refresh': '更新',
  'browser.search': '検索',
  'browser.clear': 'クリア',
  'browser.kanaNote':
    '※ 濁音・半濁音は清音に含まれます（例：太宰治「だ」→「た」、宮沢賢治「み」→「み」）。',
  'browser.pickWork': 'この本を読み込む →',
  'browser.loadMore': 'さらに表示（残り {count} 件）',

  // Help Modal
  'help.button': 'ヘルプ',
  'help.title': 'Entrelignes ヘルプ・青空文庫への支援',
  'help.donateTitle': '青空文庫を応援・寄付する（本の未来基金）',
  'help.donateDesc':
    'このアプリで楽しめる膨大な文学作品は、青空文庫のボランティアと運営の皆さまの活動によって支えられています。もしこのアプリを気に入っていただけたら、青空文庫を支援する「本の未来基金」へのご寄付をご検討ください。',
  'help.donateButton': '本の未来基金（honnomirai.net）を開く',
  'help.aozoraSiteButton': '青空文庫 公式サイトを開く',
  'help.guideTitle': 'かんたん使い方ガイド',
  'help.guideStep1': '1. 左の「作品」タブから青空文庫を検索・50音一覧で選んで読み込みます。',
  'help.guideStep2': '2. 「声」タブで VOICEVOX / AivisSpeech / Edge TTS などの音声エンジンと声を選びます。',
  'help.guideStep3': '3. 「AI配役」タブで登場人物ごとの自動声分けや多言語翻訳ができます。',
  'help.guideStep4': '4. 右上の「書き出し」から MP3 / チャプター付き M4B と同期字幕 (.srt) を出力できます。',
  'help.tipsTitle': 'ヒント・クレジットについて',
  'help.tipsShortcut': '• Ctrl+S（または右上の保存ボタン）で編集内容・翻訳・配役をマイライブラリに保存できます。',
  'help.tipsCredit':
    '• 生成した音声を動画やポッドキャストで公開する際は、各音声合成キャラクターの利用規約およびクレジット表記ルールをご確認ください。',

  // Library storage
  'libraryStorage.title': 'ライブラリの保存先',
  'libraryStorage.current': '本の保存先: {path}',
  'libraryStorage.internal': 'アプリ内（既定）',
  'libraryStorage.chooseFolder': 'フォルダを選ぶ…',
  'libraryStorage.showInFinder': 'Finder で表示',
  'libraryStorage.useInternal': 'アプリ内のフォルダを使う',
  'libraryStorage.tip':
    'ヒント: Syncthing や iCloud Drive で同期しているフォルダを選ぶと、すべての Mac で同じ本を表示できます。',
  'libraryStorage.copyConfirm': 'このフォルダに {count} 冊の本をコピーしますか？',
  'libraryStorage.copy': 'コピーする',
  'libraryStorage.dontCopy': 'コピーしない',
  'libraryStorage.useInternalConfirm':
    'アプリ内のフォルダに戻しますか？選んだフォルダにある本は移動も削除もされません。',
  'libraryStorage.confirm': '続ける',
  'libraryStorage.cancel': 'キャンセル',
  'libraryStorage.copied': '{copied} 冊をコピーしました（スキップ {skipped} 冊）。',

  // Top Notices
  'notice.savedLibrary': '「{title}」をマイライブラリに保存しました。',
  'notice.openedLibrary': 'マイライブラリから「{title}」を開きました。',
  'notice.deletedLibrary': 'マイライブラリから削除しました。',
  'notice.confirmDeleteLibrary': '「{title}」をマイライブラリから削除しますか？',
  'notice.savedAiSettings': 'AI・APIキー設定を暗号化して保存しました。',
  'notice.castDone': '自動キャスティング完了：{count}人の登場人物を検出しました。',
  'notice.castCancelled': '自動キャスティングを中断しました（推定済みの行のみ反映しました）。',
  'notice.autoAssigned': '{count}人の登場人物に声を自動割り当てしました。',
  'notice.translateDone': '翻訳が完了しました（{count}行を {lang} に翻訳）。',
  'notice.translateCancelled': '翻訳を中断しました（{count}行まで保存しました）。',
  'notice.translatePartialError':
    '{count}行まで翻訳して反映しました（途中で一時エラー: {error}）。少し待ってから「未翻訳を翻訳」を押すと続きから再開できます。',
  'notice.audioPlayError': '音声の再生中にエラーが発生しました。',
  'notice.ttsError': '音声合成エラー ({engine}): {error}',
  'notice.loadFailed': '読み込みに失敗しました。',
  'notice.saveFailed': '保存に失敗しました。',
  'notice.deleteFailed': '削除に失敗しました。',

  // New book wizard
  'wizard.title': 'この本を準備する',
  'wizard.stepLanguage': '本の言語',
  'wizard.stepTranslations': '翻訳',
  'wizard.stepAudio': '音声',
  'wizard.stepSummary': '確認',
  'wizard.languageHint': '本の言語を自動で判定しました。違っていれば変更できます。',
  'wizard.languageOther': 'その他',
  'wizard.languageOtherPlaceholder': '言語コード（例: pt）',
  'wizard.showTranslation': '各行の下に翻訳を表示しますか？',
  'wizard.noTranslation': '翻訳なし',
  'wizard.secondLanguage': '2つ目の言語（任意）',
  'wizard.none': 'なし',
  'wizard.engine': '翻訳エンジン',
  'wizard.translateNow': '今すぐ翻訳する',
  'wizard.engine.gemini.hint': 'Gemini：オンライン・APIキーが必要',
  'wizard.engine.openai.hint': 'OpenAI：オンライン・APIキーが必要',
  'wizard.engine.deepl.hint': 'DeepL：オンライン・APIキーが必要',
  'wizard.engine.local.hint': 'ローカル：無料・自分のAIサーバーを使用',
  'wizard.engine.plamo.hint': 'PLaMo：無料・このMac内・Ollamaが必要',
  'wizard.readAloud': '本を音声で読み上げますか？',
  'wizard.audioEngine': '音声エンジン',
  'wizard.audioVoice': '声',
  'wizard.audioSpeed': '速さ',
  'wizard.noVoices': '声が見つかりません。エンジンが起動しているか確認してください。',
  'wizard.prepareAudioNow':
    '今すぐ全音声を準備する（時間はかかりますが、すぐ再生でき、オフラインでも使えます）',
  'wizard.summaryTranslateAudio':
    'Entrelignes は {count} 行を {engine} で {langs} に翻訳し、その後 {voice} で音声を準備します。',
  'wizard.summaryTranslateOnly': 'Entrelignes は {count} 行を {engine} で {langs} に翻訳します。',
  'wizard.summaryAudioOnly': 'Entrelignes は {voice} で音声を準備します。',
  'wizard.summaryNothing': 'Entrelignes はこの本をライブラリに保存します。',
  'wizard.estimatedTime': '所要時間の目安：約 {time}',
  'wizard.minutes': '{count} 分',
  'wizard.seconds': '{count} 秒',
  'wizard.listAnd': 'と',
  'wizard.start': '開始',
  'wizard.back': '戻る',
  'wizard.next': '次へ',
  'wizard.skip': 'スキップ',
  'wizard.dontShowAgain': '今後この画面を表示しない',
  'editor.prepareBook': 'この本を準備…',
  'editor.bookSettings': '本の設定',

  // Book settings panel
  'bookSettings.title': '本の設定',
  'bookSettings.translations': '翻訳',
  'bookSettings.audio': '音声',
  'bookSettings.active': '使用中',
  'bookSettings.noActive': '翻訳なし',
  'bookSettings.unknown': '不明',
  'bookSettings.olderVersions': '以前の版',
  'bookSettings.use': '使用',
  'bookSettings.delete': '削除',
  'bookSettings.redoWith': 'やり直す…',
  'bookSettings.start': '開始',
  'bookSettings.addLanguage': '言語を追加',
  'bookSettings.remove': '削除',
  'bookSettings.confirmRemoveLanguage': '{lang} の翻訳と過去の版をすべて削除しますか？',
  'bookSettings.keepReplaceTitle': '今の翻訳を、後から戻せる以前の版として残しますか？',
  'bookSettings.keepIt': '残す',
  'bookSettings.replaceIt': '置き換える',
  'bookSettings.currentNarrator': '現在のナレーター',
  'bookSettings.linesReady': '{ready} / {total} 行 準備済み',
  'bookSettings.redoAudioWith': '音声をやり直す…',
  'bookSettings.prepareAllAudioNow': '今すぐ全音声を準備',
  'bookSettings.archivedNarrators': '以前のナレーター',
  'bookSettings.confirmDeleteNarrator': 'このナレーターと音声ファイルを削除しますか？',
  'bookSettings.keepAudioTitle': '今の音声を、後から戻せる以前のナレーターとして残しますか？',
  'bookSettings.close': '閉じる',
  'bookSettings.engineLocal': 'ローカルAI',
} as const;

export type MessageKey = keyof typeof JA_MESSAGES;

export const EN_MESSAGES: Record<MessageKey, string> = {
  // App / Header
  'app.subtitle': 'Aozora Bunko Audiobook Studio',
  'tts.engineLabel': 'TTS Engine',
  'tts.connected': 'Connected',
  'tts.disconnected': 'Offline',
  'tts.recheck': 'Retry',

  // Sidebar Tabs
  'tab.works': 'Books',
  'tab.voice': 'Voice',
  'tab.ai': 'AI Cast',
  'tab.dict': 'Dict',

  // My Library
  'library.title': 'My Library',
  'library.emptyHint':
    'Save any loaded book anytime with the "Save to Library" button (or Ctrl+S).',
  'library.linesUnit': 'lines',
  'library.deleteTitle': 'Remove from My Library',

  // Source Tab
  'source.open50on': 'Browse Aozora 50-on Index (Authors / Works)',
  'source.urlLabel': 'Load directly from Aozora URL',
  'source.urlSubmit': 'Import from URL',
  'source.loading': 'Loading...',
  'source.urlHint': 'Supports book card pages, XHTML, and ZIP automatically.',
  'source.localTitle': 'Open local file',
  'source.localButton': 'Choose .txt / .html / .zip / .epub',
  'source.samplesTitle': 'Classic Samples',
  'source.offlineDemo': 'Offline Demo',

  // Catalog Search
  'catalog.title': 'Aozora Catalog Search',
  'catalog.worksCount': '{count} works',
  'catalog.fetchCatalog': 'Fetch Catalog',
  'catalog.placeholder': 'Title or author (kanji / kana)',
  'catalog.modernKanaOnly': 'Modern Kana only',
  'catalog.publicDomainOnly': 'Public domain only',
  'catalog.hits': 'Matches: {count}',
  'catalog.topShown': ' (top {limit})',
  'catalog.noResults': 'No matching works found',
  'catalog.loadAction': 'Load →',
  'catalog.firstSyncHint':
    'Downloads & caches the official Aozora catalog on first search for instant offline search.',

  // Bulk Download (catalog cache)
  'bulk.button': 'Download All Works',
  'bulk.noticeTitle': 'Before You Download All Works',
  'bulk.noticeIntro': 'All Aozora Bunko works will be downloaded to this device in one go. The main source is a copy of Aozora Bunko\'s official GitHub mirror; only works that cannot be obtained there are fetched from the main server (www.aozora.gr.jp), at spaced intervals. Please review the following points about copyright.',
  'bulk.noticePoint1': 'Aozora Bunko also includes works that are still under copyright. Such works may still be downloaded and read, and may be copied within the scope of private use.',
  'bulk.noticePoint2': 'Redistribution beyond the scope of private use is not permitted without the permission of the copyright holder.',
  'bulk.noticePoint3': 'Works whose book card states a special permission, such as a Creative Commons license, may be used and redistributed within that scope.',
  'bulk.noticePoint4': 'For translated works, even if the original author\'s copyright has expired, the work counts as \'still under copyright\' if the translator\'s copyright remains in force.',
  'bulk.noticeSource': 'Source: Aozora Bunko, \'Rules for Handling Files Stored in Aozora Bunko\'',
  'bulk.noticeCancel': 'Cancel',
  'bulk.noticeConfirm': 'I Understand — Download',
  'bulk.progress': '{done} / {total} works',
  'bulk.summary': 'Downloaded {downloaded} · Skipped {skipped} · Failed {failed}',
  'bulk.phaseFallback': 'Fetching the rest from the official server',
  'bulk.fallbackCount': '{count} from the official server',
  'bulk.cancelledNote': 'Download cancelled',
  'bulk.cancelButton': 'Cancel',
  'bulk.cacheInfo': 'Cache: {count} works / {size}',
  'bulk.clearButton': 'Delete Entire Cache',
  'bulk.clearConfirmTitle': 'Delete the cache?',
  'bulk.clearConfirmBody': 'All downloaded work files ({count} works / {size}) will be deleted. Books saved in your library will not be removed.',
  'bulk.clearConfirmOk': 'Delete',
  'bulk.cachedBadge': 'Downloaded',
  'level.chip': 'Vocab {level}',
  'level.filterLabel': 'Vocabulary level',
  'level.filterAll': 'All',
  'level.judgeButton': 'Judge Levels',
  'level.judgedCount': '{count} works judged',
  'level.progress': '{done} / {total}',
  'level.failedCount': '{count} failed',
  'level.summary': 'Level judging: {judged} judged · {failed} failed',
  'level.cancelledNote': 'Level judging cancelled',

  // Voice Tab
  'voice.engineSelect': 'Text-to-Speech Engine',
  'voice.narrator': 'Narrator (Narration) Voice',
  'voice.dialogue': 'Dialogue ("...") Voice',
  'voice.sameAsNarrator': 'Same as narrator',
  'voice.noVoices': '{engine} offline (no voices)',
  'voice.aivisHubTitle': 'AivisHub Add-on Models',
  'voice.aivisHubOpen': 'Open AivisHub',
  'voice.aivisHubDesc':
    'Paste an AivisHub model URL or UUID to download and install into AivisSpeech.',
  'voice.aivisInstallUrl': 'Install URL/UUID',
  'voice.aivisInstallFile': 'Select .aivmx',
  'voice.paramsTitle': 'Voice Tuning',
  'voice.speed': 'Speed',
  'voice.pitch': 'Pitch',
  'voice.intonation': 'Intonation',
  'voice.styleWeight': 'Style Weight (style_weight)',
  'voice.pausesTitle': 'Pause Timing (Silence)',
  'voice.pauseSentence': 'After sentence',
  'voice.pauseParagraph': 'After paragraph',
  'voice.pauseChapter': 'After heading',
  'voice.seconds': '{sec}s',
  'voice.endpointLabel': '{engine} Endpoint URL',

  // Dictionary Tab
  'dict.desc':
    'Fix pronunciation of names or archaic words globally. Applied automatically during synthesis.',
  'dict.surfacePlaceholder': 'Original text (e.g. 邪智暴虐)',
  'dict.readingPlaceholder': 'Reading (e.g. じゃちぼうぎゃく)',
  'dict.add': 'Add Entry',
  'dict.empty': 'No dictionary entries yet',

  // AI & Cast Tab
  'ai.cancelTask': 'Cancel task',
  'ai.castTitle': 'Character Voice Casting',
  'ai.castDesc':
    'AI detects characters from dialogue lines so you can assign a distinct voice to each character.',
  'ai.runCast': 'AI Auto-Casting',
  'ai.autoAssign': 'Auto Assign',
  'ai.linesCount': '{count} lines',
  'ai.useDefaultDialogue': 'Use default dialogue voice',
  'ai.translateTitle': 'Batch Literary Translation',
  'ai.translateDesc':
    'Translates the book while preserving tone and context. Reflected in cards, multilingual audio, and subtitles.',
  'ai.translateMissing': 'Translate Remaining',
  'ai.translateAll': 'Retranslate All',
  'ai.apiSettingsTitle': 'API Keys & AI Settings (BYOK)',
  'ai.encryptedHint': 'API keys are encrypted locally with OS secure storage',
  'ai.castingProvider': 'Casting AI',
  'ai.translationProvider': 'Translation Engine',
  'ai.localTitle': 'Local / Google Colab AI',
  'ai.localCheck': 'Test & Fetch Models',
  'ai.localUrlLabel': 'Endpoint URL (Ollama / LM Studio / Colab trycloudflare or ngrok)',
  'ai.localModelLabel': 'Model Name',
  'ai.localTokenLabel': 'Auth Token (optional)',
  'ai.registered': 'Saved',
  'ai.delete': 'Remove',
  'ai.saveSettings': 'Save Settings',
  'ai.saving': 'Saving...',
  'ai.plamoTitle': 'PLaMo (local, via Ollama)',
  'ai.plamoUrlLabel': 'Ollama URL',
  'ai.plamoModelLabel': 'PLaMo model',
  'ai.plamoAutomatic': 'Automatic (best for this Mac)',
  'ai.plamoCheck': 'Check',
  'ai.plamoHelp':
    'Install a model in Terminal: ollama pull hf.co/pfnet/plamo-3-translate-8b-GGUF:Q4_K_M (2B: smaller/faster, 31B: best, needs 64 GB+)',
  'ai.plamoConnected': 'Connected ({count} models found)',

  // Script Editor
  'editor.emptyTitle': 'Load a book from Aozora Bunko to begin',
  'editor.emptyDesc':
    'Search the catalog, paste an Aozora URL, or open a local text file from the sidebar to generate a ruby-cleaned script.',
  'editor.totalLines': '{count} lines',
  'editor.chaptersCount': '{count} chapters',
  'editor.vocabLevelTitle': 'Vocabulary level',
  'editor.vocabLevel': 'Vocabulary ≈ {level}',
  'editor.vocabTaggedShare': 'JLPT-tagged {percent}%',
  'vocab.pitchLabel': 'Pitch accent',
  'vocab.jlptLabel': 'JLPT',
  'editor.playingProgress': 'Playing: {current} / {total}',
  'editor.playOriginal': 'Original',
  'editor.playTranslation': 'Translated ({lang})',
  'editor.readAloudLabel': 'Read aloud:',
  'editor.readAloudOriginal': 'Original',
  'editor.readAloudTip':
    "Choose which text the narrator reads: the book's original text or its translation. The display does not change.",
  'editor.translationUnavailableTip': 'Translate the book first to hear the translation.',
  'editor.practiceLabel': 'Repeat after me:',
  'editor.practiceTip':
    "Each line's small repeat button plays the line this many times, leaving a pause after each so you can say it yourself. Normal playback is not affected.",
  'editor.practiceOff': 'Off',
  'editor.repeatLineTip': 'Repeat this line ×{count} with pauses',
  'editor.playFromStart': 'Play All',
  'editor.playContinue': 'Resume Play',
  'editor.pause': 'Pause',
  'editor.resume': 'Resume',
  'editor.stop': 'Stop',
  'editor.sleepTimer': 'Sleep Timer',
  'editor.sleepOff': 'Off',
  'editor.sleepMinutes': '{count} min',
  'editor.sleepChapterEnd': 'End of chapter',
  'editor.sleepRemaining': '{time} left',
  'editor.miniPlayer': 'Mini Player',
  'editor.saveLibrary': 'Save to Library*',
  'editor.savedLibrary': 'Saved',
  'editor.export': 'Export',
  'editor.cardDisplay': 'Card:',
  'editor.layerBody': 'Text',
  'editor.hoverGloss': 'Hover meaning',
  'engine.modeAuto': 'Auto (recommended)',
  'engine.modeManual': 'Manual',
  'engine.detailLabel': 'Advanced',
  'engine.autoDesc': 'Automatically uses the most accurate engine available.',
  'editor.layerReading': 'Reading',
  'editor.layerTranslation': 'Trans',
  'editor.chapterJump': 'Chapters:',
  'editor.badgeChapter': 'Heading',
  'editor.readingEdited': 'Edited',
  'editor.playFromHere': 'Play from here ▶',
  'editor.readingPrefix': 'Reading:',
  'editor.translationPrefix': 'Trans ({lang}):',
  'editor.untranslated':
    'Not translated yet (click edit to enter, or batch-translate in the AI Cast tab)',
  'editor.save': 'Save',
  'editor.cancel': 'Cancel',
  'editor.resetRuby': 'Reset to auto ruby',
  'editor.analyzing': 'Analyzing morphemes...',
  'editor.font.serif': 'Serif (Mincho)',
  'editor.font.sans': 'Sans-serif (Gothic)',
  'editor.font.ud': 'UD Kyokasho',
  'editor.font.mono': 'Monospace',
  'editor.size.sm': 'S',
  'editor.size.base': 'M',
  'editor.size.lg': 'L',
  'editor.size.xl': 'XL',
  'editor.readingMode.plain': 'Reading: Plain',
  'editor.readingMode.romaji-ruby': 'Reading: Romaji Ruby (Morph)',
  'editor.readingMode.furigana': 'Reading: Furigana Ruby (Morph)',
  'editor.readingMode.romaji-line': 'Reading: Romaji Line (Morph)',
  'editor.writingHorizontal': 'Horizontal',
  'editor.writingVertical': 'Vertical',
  'editor.verticalHint': 'Click any line to play (scroll wheel moves right-to-left)',
  'editor.repeatLine': 'Repeat single line (Shadowing)',
  'editor.findPlaceholder': 'Find in book (text / reading / translation)...',
  'editor.bookmarkResume': 'Jump to bookmark',

  // Export Modal
  'export.title': 'Export Audiobook & Subtitles (.srt)',
  'export.outputDir': 'Output Folder',
  'export.outputDirPlaceholder': 'Select destination folder',
  'export.selectDir': 'Browse',
  'export.audioSettings': 'Audio Settings',
  'export.m4bTitle': 'M4B (With Chapters)',
  'export.m4bDesc': 'Standard audiobook format with chapter markers',
  'export.mp3Title': 'MP3 (192kbps)',
  'export.mp3Desc': 'Universal format for video editors & players',
  'export.speechText': 'Speech Source:',
  'export.speechOriginal': 'Original (Japanese)',
  'export.speechTranslation': 'Translation ({lang}) *Use Multilingual TTS',
  'export.normalize': 'Loudness Normalization (equalize volume across voices)',
  'export.splitChapter': 'Also export chapter-split MP3s ({count} chapters)',
  'export.srtToggle': 'Export synced subtitles (.srt)',
  'export.srtSpeaker': 'Include character name on dialogue',
  'export.srtMaxChars': 'Max chars/line:',
  'export.srtModeLabel': 'Subtitle text:',
  'export.srtOriginal': 'Original (Japanese)',
  'export.srtTranslation': 'Translation ({lang})',
  'export.srtBilingual': 'Bilingual (Original + {lang})',
  'export.creditsToggle': 'Export credits text file (_credits.txt)',
  'export.cacheInfo': 'Cache reused: {hits} lines (safe to cancel & resume later)',
  'export.doneSummary': 'Export complete! (Duration: {duration} / Cache reused: {hits} lines)',
  'export.openFolder': 'Open Output Folder',
  'export.cancel': 'Cancel Export',
  'export.close': 'Close',
  'export.start': 'Start Export',
  'export.tabAudio': 'Audiobook & .srt',
  'export.tabBook': 'Translated Book',
  'export.bookFormat': 'Book Format',
  'export.bookHtmlTitle': 'HTML (Book / Print to PDF)',
  'export.bookHtmlDesc': 'Styled reader layout, ready to print or save as PDF',
  'export.bookMdTitle': 'Markdown (.md)',
  'export.bookMdDesc': 'Clean headings & quotes for Notion / Obsidian',
  'export.bookTxtTitle': 'Plain Text (.txt)',
  'export.bookTxtDesc': 'Simple universal text file',
  'export.bookContentMode': 'Content:',
  'export.bookModeTranslation': 'Translation only ({lang})',
  'export.bookModeBilingual': 'Bilingual (Japanese + {lang})',
  'export.bookModeOriginal': 'Original Japanese only',
  'export.bookColophon':
    'Include Aozora Bunko source, colophon & translation credits (recommended)',
  'export.bookStart': 'Export Book',
  'export.bookDone': 'Book exported! (Translated: {translated} / {total} lines)',

  // Unsaved Modal
  'unsaved.title': 'Unsaved Changes',
  'unsaved.body':
    '"{title}" has unsaved changes (readings, cast, translations, or dictionary). Save to My Library before switching?',
  'unsaved.discard': 'Discard',
  'unsaved.saveAndContinue': 'Save & Continue',

  // 50-on Browser Modal
  'browser.title': 'Aozora Bunko 50-on Index',
  'browser.subtitle': 'Browse by Japanese syllabary (Authors or Works) and import with 1 click',
  'browser.tabAuthors': 'By Author (50-on)',
  'browser.tabWorks': 'By Work (50-on)',
  'browser.refresh': 'Refresh',
  'browser.search': 'Search',
  'browser.clear': 'Clear',
  'browser.kanaNote':
    'Note: Voiced kana (da/ga/ba/pa) are grouped under their base kana (e.g. Dazai "da" → "た").',
  'browser.pickWork': 'Load book →',
  'browser.loadMore': 'Load more ({count} remaining)',

  // Help Modal
  'help.button': 'Help',
  'help.title': 'Entrelignes Help & Support Aozora Bunko',
  'help.donateTitle': 'Support / Donate to Aozora Bunko (Hon no Mirai Fund)',
  'help.donateDesc':
    'The vast collection of Japanese literature available in this app is sustained by the dedicated volunteers and maintainers of Aozora Bunko. If you enjoy this app, please consider supporting them via the Hon no Mirai Fund.',
  'help.donateButton': 'Open Hon no Mirai Fund (honnomirai.net)',
  'help.aozoraSiteButton': 'Open Aozora Bunko Official Site',
  'help.guideTitle': 'Quick Start Guide',
  'help.guideStep1': '1. Search or browse the 50-on index in the "Books" tab to load a work.',
  'help.guideStep2': '2. Choose a TTS engine (VOICEVOX / AivisSpeech / Edge TTS / Kokoro, etc.) in the "Voice" tab.',
  'help.guideStep3': '3. Use the "AI Cast" tab for automatic character casting and literary translation.',
  'help.guideStep4': '4. Click "Export" at the top right to generate MP3 / M4B audiobooks and synced .srt subtitles.',
  'help.tipsTitle': 'Tips & Credits',
  'help.tipsShortcut': '• Press Ctrl+S (or click Save) to save readings, cast, and translations to My Library.',
  'help.tipsCredit':
    '• Before publishing generated audio (YouTube, podcasts, etc.), please check the license and credit rules of each TTS voice character.',

  // Library storage
  'libraryStorage.title': 'Library storage',
  'libraryStorage.current': 'Books are stored in: {path}',
  'libraryStorage.internal': 'inside the app (default)',
  'libraryStorage.chooseFolder': 'Choose a folder…',
  'libraryStorage.showInFinder': 'Show in Finder',
  'libraryStorage.useInternal': "Use the app's internal folder",
  'libraryStorage.tip':
    'Tip: choose a folder synced by Syncthing or iCloud Drive to see the same books on all your Macs.',
  'libraryStorage.copyConfirm': 'Copy your {count} books there?',
  'libraryStorage.copy': 'Copy',
  'libraryStorage.dontCopy': "Don't copy",
  'libraryStorage.useInternalConfirm':
    "Switch back to the app's internal folder? Books in the chosen folder will not be moved or deleted.",
  'libraryStorage.confirm': 'Continue',
  'libraryStorage.cancel': 'Cancel',
  'libraryStorage.copied': 'Copied {copied} books (skipped {skipped}).',

  // Top Notices
  'notice.savedLibrary': 'Saved "{title}" to My Library.',
  'notice.openedLibrary': 'Opened "{title}" from My Library.',
  'notice.deletedLibrary': 'Removed from My Library.',
  'notice.confirmDeleteLibrary': 'Remove "{title}" from My Library?',
  'notice.savedAiSettings': 'AI & API key settings encrypted and saved.',
  'notice.castDone': 'Auto-casting complete: detected {count} characters.',
  'notice.castCancelled': 'Auto-casting cancelled (partial results applied).',
  'notice.autoAssigned': 'Automatically assigned voices to {count} characters.',
  'notice.translateDone': 'Translation complete ({count} lines translated to {lang}).',
  'notice.translateCancelled': 'Translation cancelled ({count} lines saved).',
  'notice.translatePartialError':
    'Translated {count} lines (temporary error: {error}). Wait a moment and click "Translate Remaining" to resume.',
  'notice.audioPlayError': 'An error occurred during audio playback.',
  'notice.ttsError': 'TTS synthesis error ({engine}): {error}',
  'notice.loadFailed': 'Failed to load.',
  'notice.saveFailed': 'Failed to save.',
  'notice.deleteFailed': 'Failed to delete.',

  // New book wizard
  'wizard.title': 'Prepare this book',
  'wizard.stepLanguage': 'Language of the book',
  'wizard.stepTranslations': 'Translations',
  'wizard.stepAudio': 'Audio',
  'wizard.stepSummary': 'Summary',
  'wizard.languageHint': 'We detected the language of this book. Change it if it is wrong.',
  'wizard.languageOther': 'Other',
  'wizard.languageOtherPlaceholder': 'Language code (e.g. pt)',
  'wizard.showTranslation': 'Show a translation under each line?',
  'wizard.noTranslation': 'No translation',
  'wizard.secondLanguage': 'Second language (optional)',
  'wizard.none': 'None',
  'wizard.engine': 'Translation engine',
  'wizard.translateNow': 'Translate now',
  'wizard.engine.gemini.hint': 'Gemini: online, needs a key',
  'wizard.engine.openai.hint': 'OpenAI: online, needs a key',
  'wizard.engine.deepl.hint': 'DeepL: online, needs a key',
  'wizard.engine.local.hint': 'Local: free, uses your own AI server',
  'wizard.engine.plamo.hint': 'PLaMo: free, on this Mac, needs Ollama',
  'wizard.readAloud': 'Read the book aloud?',
  'wizard.audioEngine': 'Voice engine',
  'wizard.audioVoice': 'Voice',
  'wizard.audioSpeed': 'Speed',
  'wizard.noVoices': 'No voices found. Check that the engine is running.',
  'wizard.prepareAudioNow':
    'Prepare all audio now (takes a while, then plays instantly and works offline)',
  'wizard.summaryTranslateAudio':
    'Entrelignes will translate {count} lines into {langs} with {engine}, then prepare the audio with {voice}.',
  'wizard.summaryTranslateOnly':
    'Entrelignes will translate {count} lines into {langs} with {engine}.',
  'wizard.summaryAudioOnly': 'Entrelignes will prepare the audio with {voice}.',
  'wizard.summaryNothing': 'Entrelignes will save this book to your library.',
  'wizard.estimatedTime': 'Estimated time: about {time}',
  'wizard.minutes': '{count} min',
  'wizard.seconds': '{count} sec',
  'wizard.listAnd': 'and',
  'wizard.start': 'Start',
  'wizard.back': 'Back',
  'wizard.next': 'Next',
  'wizard.skip': 'Skip',
  'wizard.dontShowAgain': "Don't show this again",
  'editor.prepareBook': 'Prepare this book…',
  'editor.bookSettings': 'Book settings',

  // Book settings panel
  'bookSettings.title': 'Book settings',
  'bookSettings.translations': 'Translations',
  'bookSettings.audio': 'Audio',
  'bookSettings.active': 'Active',
  'bookSettings.noActive': 'No active translation',
  'bookSettings.unknown': 'unknown',
  'bookSettings.olderVersions': 'Older versions',
  'bookSettings.use': 'Use',
  'bookSettings.delete': 'Delete',
  'bookSettings.redoWith': 'Redo with…',
  'bookSettings.start': 'Start',
  'bookSettings.addLanguage': 'Add a language',
  'bookSettings.remove': 'Remove',
  'bookSettings.confirmRemoveLanguage': 'Remove all {lang} translations and older versions?',
  'bookSettings.keepReplaceTitle':
    'Keep the current translation as an older version you can switch back to?',
  'bookSettings.keepIt': 'Keep it',
  'bookSettings.replaceIt': 'Replace it',
  'bookSettings.currentNarrator': 'Current narrator',
  'bookSettings.linesReady': '{ready} / {total} lines ready',
  'bookSettings.redoAudioWith': 'Redo the audio with…',
  'bookSettings.prepareAllAudioNow': 'Prepare all audio now',
  'bookSettings.archivedNarrators': 'Older narrators',
  'bookSettings.confirmDeleteNarrator': 'Delete this narrator and its audio files?',
  'bookSettings.keepAudioTitle':
    'Keep the current audio as an older narrator you can switch back to?',
  'bookSettings.close': 'Close',
  'bookSettings.engineLocal': 'Local AI',
};

export const ALL_MESSAGES: Record<UiLocale, Record<MessageKey, string>> = {
  ja: JA_MESSAGES,
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
  'zh-TW': ZH_TW_MESSAGES,
  ko: KO_MESSAGES,
  fr: FR_MESSAGES,
  es: ES_MESSAGES,
  de: DE_MESSAGES,
  it: IT_MESSAGES,
  pt: PT_MESSAGES,
};

export function formatMessage(
  locale: UiLocale,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const dict = ALL_MESSAGES[locale] ?? JA_MESSAGES;
  let template: string = dict[key] ?? JA_MESSAGES[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.split(`{${k}}`).join(String(v));
    }
  }
  return template;
}

interface I18nContextValue {
  locale: UiLocale;
  setLocale: (next: UiLocale) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'ja',
  setLocale: () => {},
  t: (key, params) => formatMessage('ja', key, params),
});

function loadInitialLocale(): UiLocale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isUiLocale(saved)) return saved;
  } catch {
    // 無視
  }
  return 'ja';
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<UiLocale>(loadInitialLocale);

  // Electron メインプロセスのメニューバー・右クリックメニューへ現在言語を同期
  useEffect(() => {
    window.aozoraApi?.setUiLocale?.(locale);
  }, [locale]);

  const setLocale = useCallback((next: UiLocale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // 無視
    }
  }, []);

  const t = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => formatMessage(locale, key, params),
    [locale],
  );

  return <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

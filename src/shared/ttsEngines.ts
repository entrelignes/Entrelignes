export type TtsEngineId =
  | 'voicevox'
  | 'voicevox-nemo'
  | 'sharevox'
  | 'aivisspeech'
  | 'coeiroink'
  | 'style-bert-vits2'
  | 'voiceger'
  | 'kokoro'
  | 'qwen-local'
  | 'edge-tts'
  | 'google-tts'
  | 'openai-tts'
  | 'gemini-tts'
  | 'openrouter-tts';

export interface TtsEnginePreset {
  id: TtsEngineId;
  name: string;
  shortName: string;
  defaultUrl: string;
  description: string;
  guideHint: string;
  supportsAivisHub?: boolean;
  supportsStyleWeight?: boolean;
  requiresOpenAiKey?: boolean;
  requiresGeminiKey?: boolean;
  requiresOpenRouterKey?: boolean;
  isMultilingual?: boolean;
}

export const TTS_ENGINE_PRESETS: TtsEnginePreset[] = [
  {
    id: 'voicevox',
    name: 'VOICEVOX',
    shortName: 'VOICEVOX',
    defaultUrl: 'http://127.0.0.1:50021',
    description: 'ずんだもん・四国めたん等の定番日本語音声合成',
    guideHint: 'VOICEVOXアプリを起動した状態で「再確認」を押してください（既定ポート: 50021）。',
  },
  {
    id: 'voicevox-nemo',
    name: 'VOICEVOX Nemo',
    shortName: 'Nemo',
    defaultUrl: 'http://127.0.0.1:50121',
    description: 'ナレーション・朗読向けの落ち着いた高品質ボイス群',
    guideHint: 'VOICEVOX Nemo エンジンを起動した状態で「再確認」を押してください（既定ポート: 50121）。',
  },
  {
    id: 'aivisspeech',
    name: 'AivisSpeech',
    shortName: 'AivisSpeech',
    defaultUrl: 'http://127.0.0.1:10101',
    description: '感情表現豊かな次世代TTS。AivisHubの追加モデルに対応',
    guideHint: 'AivisSpeechを起動した状態で「再確認」を押してください（既定ポート: 10101）。',
    supportsAivisHub: true,
  },
  {
    id: 'sharevox',
    name: 'SHAREVOX',
    shortName: 'SHAREVOX',
    defaultUrl: 'http://127.0.0.1:50025',
    description: '小春音アミ・白痴ー等の個性豊かなVOICEVOX互換エンジン',
    guideHint: 'SHAREVOXを起動した状態で「再確認」を押してください（既定ポート: 50025）。',
  },
  {
    id: 'coeiroink',
    name: 'COEIROINK (v2)',
    shortName: 'COEIROINK',
    defaultUrl: 'http://127.0.0.1:50032',
    description: 'つくよみちゃん・MYCOEIROINK等の豊富なコミュニティ音声',
    guideHint: 'COEIROINK v2を起動した状態で「再確認」を押してください（既定ポート: 50032）。',
  },
  {
    id: 'style-bert-vits2',
    name: 'Style-Bert-VITS2',
    shortName: 'SBV2',
    defaultUrl: 'http://127.0.0.1:5000',
    description: '自然な抑揚とスタイル制御が可能なローカルAI音声合成',
    guideHint: 'server_fastapi.py を起動した状態で「再確認」を押してください（既定ポート: 5000）。',
    supportsStyleWeight: true,
  },
  {
    id: 'voiceger',
    name: 'Voiceger（ずんだもん多言語TTS）',
    shortName: 'Voiceger',
    defaultUrl: 'http://127.0.0.1:9880',
    description: 'GPT-SoVITS系ローカル多言語TTS（Voiceger API / VOICEVOX互換コネクター両対応）',
    guideHint:
      'Voiceger ローカルサーバー（既定: 9880番）または VOICEVOX互換コネクターのURLを指定して「再確認」を押してください。',
    isMultilingual: true,
  },
  {
    id: 'kokoro',
    name: 'Kokoro TTS（海外OSS・多言語）',
    shortName: 'Kokoro',
    defaultUrl: 'http://127.0.0.1:8880/v1',
    description: '超軽量・高品質な海外版VOICEVOX（Kokoro-FastAPI / Colab対応・英日中仏西伊葡）',
    guideHint:
      'Kokoro-FastAPI（既定: 8880番ポート）または Colab の trycloudflare URL を設定して「再確認」を押してください。',
    isMultilingual: true,
  },
  {
    id: 'qwen-local',
    name: 'Qwen3-TTS（ローカル・無料・多言語）',
    shortName: 'Qwen3-TTS (local)',
    defaultUrl: 'http://127.0.0.1:8880',
    description: 'Mac上で動作する無料のローカル多言語音声合成。インターネット不要でオフラインでも使えます',
    guideHint:
      '`uv tool install \'mlx-audio[tts,server]\'` でインストールしてください。アプリがサーバーを自動起動します。',
    isMultilingual: true,
  },
  {
    id: 'edge-tts',
    name: 'Microsoft Edge TTS（無料・多言語）',
    shortName: 'MS Edge TTS',
    defaultUrl: 'https://speech.platform.bing.com',
    description: 'Microsoft製の無料ニューラル音声。APIキー不要で英語・中国語・韓国語・欧州語・日本語に対応',
    guideHint: 'インターネット接続があればAPIキー不要ですぐ利用できます。「再確認」を押してください。非公式の仕組みのため、急に使えなくなることがあります。その場合はアプリを最新版に更新してください。',
    isMultilingual: true,
  },
  {
    id: 'google-tts',
    name: 'Google TTS（無料・多言語）',
    shortName: 'Google TTS',
    defaultUrl: 'https://translate.googleapis.com',
    description: 'Google翻訳の無料音声合成。APIキー不要で日本語・英語・中国語・韓国語・欧州語に対応',
    guideHint: 'インターネット接続があればAPIキー不要ですぐ利用できます。「再確認」を押してください。非公式の仕組みのため、急に使えなくなることがあります。その場合はアプリを最新版に更新してください。',
    isMultilingual: true,
  },
  {
    id: 'openai-tts',
    name: 'OpenAI TTS（有料・多言語対応）',
    shortName: 'OpenAI TTS',
    defaultUrl: 'https://api.openai.com/v1',
    description: '英語・中国語・韓国語・欧州語などの多言語版オーディオブック向けクラウド音声',
    guideHint: '「AI・配役」タブで OpenAI APIキー を登録すると利用できます。',
    requiresOpenAiKey: true,
    isMultilingual: true,
  },
  {
    id: 'gemini-tts',
    name: 'Gemini TTS（有料・多言語対応）',
    shortName: 'Gemini TTS',
    defaultUrl: 'https://generativelanguage.googleapis.com',
    description: 'Google Gemini の多言語クラウド音声（APIキーが必要）',
    guideHint: '「AI・配役」タブで Gemini APIキーを登録すると利用できます。',
    requiresGeminiKey: true,
    isMultilingual: true,
  },
  {
    id: 'openrouter-tts',
    name: 'OpenRouter TTS（有料・多言語対応）',
    shortName: 'OpenRouter TTS',
    defaultUrl: 'https://openrouter.ai/api/v1',
    description: 'OpenRouter 経由の多言語クラウド音声（Qwen TTS など）',
    guideHint: '「AI・配役」タブで OpenRouter APIキーを登録すると利用できます。',
    requiresOpenRouterKey: true,
    isMultilingual: true,
  },
];

export const DEFAULT_ENGINE_URLS: Record<TtsEngineId, string> = TTS_ENGINE_PRESETS.reduce(
  (acc, item) => {
    acc[item.id] = item.defaultUrl;
    return acc;
  },
  {} as Record<TtsEngineId, string>,
);

export function getEnginePreset(engineId: TtsEngineId): TtsEnginePreset {
  return TTS_ENGINE_PRESETS.find((e) => e.id === engineId) ?? TTS_ENGINE_PRESETS[0];
}

export interface TtsKeyAvailability {
  hasGeminiKey?: boolean;
  hasOpenRouterKey?: boolean;
}

export function isTtsEngineAvailable(
  engineId: TtsEngineId,
  availability: TtsKeyAvailability,
  currentEngine?: TtsEngineId,
): boolean {
  if (engineId === currentEngine) return true;
  if (engineId === 'gemini-tts') return Boolean(availability.hasGeminiKey);
  if (engineId === 'openrouter-tts') return Boolean(availability.hasOpenRouterKey);
  return true;
}

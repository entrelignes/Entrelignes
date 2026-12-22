import type { UiLocale } from './locales';
import { getEnginePreset, type TtsEngineId, type TtsEnginePreset } from './ttsEngines';
import type { CastCharacter, TtsVoiceOption } from './types';

const ENGINE_NAMES: Record<'en' | 'fr', Record<TtsEngineId, string>> = {
  en: {
    voicevox: 'VOICEVOX',
    'voicevox-nemo': 'VOICEVOX Nemo',
    aivisspeech: 'AivisSpeech',
    sharevox: 'SHAREVOX',
    coeiroink: 'COEIROINK (v2)',
    'style-bert-vits2': 'Style-Bert-VITS2',
    voiceger: 'Voiceger (Multilingual)',
    kokoro: 'Kokoro TTS (OSS)',
    'qwen-local': 'Qwen3-TTS (local, free, multilingual)',
    'edge-tts': 'Microsoft Edge TTS (Free)',
    'google-tts': 'Google TTS (Free)',
    'openai-tts': 'OpenAI TTS (Paid)',
    'gemini-tts': 'Gemini TTS (Paid)',
    'openrouter-tts': 'OpenRouter TTS (Paid)',
  },
  fr: {
    voicevox: 'VOICEVOX',
    'voicevox-nemo': 'VOICEVOX Nemo',
    aivisspeech: 'AivisSpeech',
    sharevox: 'SHAREVOX',
    coeiroink: 'COEIROINK (v2)',
    'style-bert-vits2': 'Style-Bert-VITS2',
    voiceger: 'Voiceger (multilingue)',
    kokoro: 'Kokoro TTS (open source)',
    'qwen-local': 'Qwen3-TTS (local, gratuit, multilingue)',
    'edge-tts': 'Microsoft Edge TTS (gratuit)',
    'google-tts': 'Google TTS (gratuit)',
    'openai-tts': 'OpenAI TTS (payant)',
    'gemini-tts': 'Gemini TTS (payant)',
    'openrouter-tts': 'OpenRouter TTS (payant)',
  },
};

interface EngineLocaleText {
  description: string;
  guideHint: string;
}

const ENGINE_LOCALE_TEXTS: Record<
  Exclude<UiLocale, 'ja'>,
  Partial<Record<TtsEngineId, EngineLocaleText>>
> = {
  en: {
    voicevox: {
      description: 'Popular Japanese TTS featuring Zundamon, Shikoku Metan, and more.',
      guideHint: 'Start VOICEVOX and click "Recheck" (default port: 50021).',
    },
    'voicevox-nemo': {
      description: 'Calm, high-quality Japanese narration voices for audiobooks.',
      guideHint: 'Start VOICEVOX Nemo Engine and click "Recheck" (default port: 50121).',
    },
    aivisspeech: {
      description: 'Expressive next-gen TTS with AivisHub custom voice model support.',
      guideHint: 'Start AivisSpeech and click "Recheck" (default port: 10101).',
    },
    sharevox: {
      description: 'VOICEVOX-compatible engine with unique community voices.',
      guideHint: 'Start SHAREVOX and click "Recheck" (default port: 50025).',
    },
    coeiroink: {
      description: 'Rich community Japanese TTS including Tsukuyomi-chan and MYCOEIROINK.',
      guideHint: 'Start COEIROINK v2 and click "Recheck" (default port: 50032).',
    },
    'style-bert-vits2': {
      description: 'Local AI speech synthesis with natural prosody and style control.',
      guideHint: 'Start server_fastapi.py and click "Recheck" (default port: 5000).',
    },
    voiceger: {
      description: 'Local multilingual GPT-SoVITS TTS (Voiceger API & VOICEVOX-compatible bridge).',
      guideHint: 'Start Voiceger (default port: 9880) or its VOICEVOX-compatible connector, then click "Recheck".',
    },
    kokoro: {
      description: 'Ultra-lightweight open-source multilingual TTS (Kokoro-FastAPI / Colab).',
      guideHint: 'Start Kokoro-FastAPI (default port: 8880) or enter your Colab URL, then click "Recheck".',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: 'Free Microsoft Neural TTS. No API key required; supports Japanese, English, Chinese, Korean, and European languages.',
      guideHint: 'Works out of the box with an internet connection. Click "Recheck".',
    },
    'google-tts': {
      description: 'Free Google Translate TTS. No API key required; supports Japanese, English, Chinese, Korean, and European languages.',
      guideHint: 'Works out of the box with an internet connection. Click "Recheck".',
    },
    'openai-tts': {
      description: 'Cloud multilingual neural TTS ideal for translated audiobooks.',
      guideHint: 'Register your OpenAI API key in the "AI" tab to use this engine.',
    },
    'gemini-tts': {
      description: 'Google Gemini cloud multilingual voices (paid, API key required).',
      guideHint: 'Register your Gemini API key in the "AI" tab to use this engine.',
    },
    'openrouter-tts': {
      description: 'OpenRouter cloud multilingual voices such as Qwen TTS (paid, API key required).',
      guideHint: 'Register your OpenRouter API key in the "AI" tab to use this engine.',
    },
  },
  zh: {
    voicevox: {
      description: '经典日语语音合成，内置俊达萌、四国美炭等热门声库。',
      guideHint: '请启动 VOICEVOX 后点击“重新检测”（默认端口：50021）。',
    },
    'voicevox-nemo': {
      description: '适合朗读与有声书的沉稳高品质日语旁白声库。',
      guideHint: '请启动 VOICEVOX Nemo 引擎后点击“重新检测”（默认端口：50121）。',
    },
    aivisspeech: {
      description: '情感表现丰富的新一代 TTS，支持 AivisHub 扩展声库模型。',
      guideHint: '请启动 AivisSpeech 后点击“重新检测”（默认端口：10101）。',
    },
    sharevox: {
      description: 'VOICEVOX 兼容引擎，提供丰富个性的社区角色声库。',
      guideHint: '请启动 SHAREVOX 后点击“重新检测”（默认端口：50025）。',
    },
    coeiroink: {
      description: '拥有月读酱、MYCOEIROINK 等丰富社区语音的日语 TTS。',
      guideHint: '请启动 COEIROINK v2 后点击“重新检测”（默认端口：50032）。',
    },
    'style-bert-vits2': {
      description: '支持自然抑扬与风格控制的本地 AI 语音合成。',
      guideHint: '请启动 server_fastapi.py 后点击“重新检测”（默认端口：5000）。',
    },
    voiceger: {
      description: '基于 GPT-SoVITS 的本地多语言 TTS（兼容 Voiceger API 与 VOICEVOX 桥接）。',
      guideHint: '请启动 Voiceger 本地服务（默认端口：9880）或兼容连接器后点击“重新检测”。',
    },
    kokoro: {
      description: '超轻量高品质开源多语言 TTS（支持 Kokoro-FastAPI / Colab）。',
      guideHint: '请启动 Kokoro-FastAPI（默认端口：8880）或填写 Colab URL 后点击“重新检测”。',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: '微软免费神经网络语音，无需 API 密钥，支持中英日韩及多种欧洲语言。',
      guideHint: '联网即可免费使用，请点击“重新检测”。',
    },
    'google-tts': {
      description: 'Google 翻译免费语音合成，无需 API 密钥，支持中英日韩及多种欧洲语言。',
      guideHint: '联网即可免费使用，请点击“重新检测”。',
    },
    'openai-tts': {
      description: '适合多语言有声书的高品质云端神经网络语音。',
      guideHint: '请在“AI”标签页填写 OpenAI API 密钥后使用。',
    },
  },
  'zh-TW': {
    voicevox: {
      description: '經典日語語音合成，內建俊達萌、四國美炭等熱門聲庫。',
      guideHint: '請啟動 VOICEVOX 後點擊「重新檢測」（預設連接埠：50021）。',
    },
    'voicevox-nemo': {
      description: '適合朗讀與有聲書的沉穩高品質日語旁白聲庫。',
      guideHint: '請啟動 VOICEVOX Nemo 引擎後點擊「重新檢測」（預設連接埠：50121）。',
    },
    aivisspeech: {
      description: '情感表現豐富的新世代 TTS，支援 AivisHub 擴充聲庫模型。',
      guideHint: '請啟動 AivisSpeech 後點擊「重新檢測」（預設連接埠：10101）。',
    },
    sharevox: {
      description: 'VOICEVOX 相容引擎，提供豐富個性的社群角色聲庫。',
      guideHint: '請啟動 SHAREVOX 後點擊「重新檢測」（預設連接埠：50025）。',
    },
    coeiroink: {
      description: '擁有月讀醬、MYCOEIROINK 等豐富社群語音的日語 TTS。',
      guideHint: '請啟動 COEIROINK v2 後點擊「重新檢測」（預設連接埠：50032）。',
    },
    'style-bert-vits2': {
      description: '支援自然抑揚與風格控制的本機 AI 語音合成。',
      guideHint: '請啟動 server_fastapi.py 後點擊「重新檢測」（預設連接埠：5000）。',
    },
    voiceger: {
      description: '基於 GPT-SoVITS 的本機多語言 TTS（相容 Voiceger API 與 VOICEVOX 橋接）。',
      guideHint: '請啟動 Voiceger 本機伺服器（預設連接埠：9880）或相容連接器後點擊「重新檢測」。',
    },
    kokoro: {
      description: '超輕量高品質開源多語言 TTS（支援 Kokoro-FastAPI / Colab）。',
      guideHint: '請啟動 Kokoro-FastAPI（預設連接埠：8880）或填入 Colab URL 後點擊「重新檢測」。',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: '微軟免費神經網路語音，免 API 金鑰，支援中英日韓及多種歐洲語言。',
      guideHint: '連網即可免費使用，請點擊「重新檢測」。',
    },
    'google-tts': {
      description: 'Google 翻譯免費語音合成，免 API 金鑰，支援中英日韓及多種歐洲語言。',
      guideHint: '連網即可免費使用，請點擊「重新檢測」。',
    },
    'openai-tts': {
      description: '適合多語言有聲書的高品質雲端神經網路語音。',
      guideHint: '請在「AI」分頁設定 OpenAI API 金鑰後使用。',
    },
  },
  ko: {
    voicevox: {
      description: '즌다몬, 시코쿠 메탄 등 인기 일본어 음성을 제공하는 대표 TTS입니다.',
      guideHint: 'VOICEVOX를 실행한 뒤 "재확인"을 눌러주세요 (기본 포트: 50021).',
    },
    'voicevox-nemo': {
      description: '오디오북과 내레이션에 어울리는 차분한 고품질 일본어 음성입니다.',
      guideHint: 'VOICEVOX Nemo 엔진을 실행한 뒤 "재확인"을 눌러주세요 (기본 포트: 50121).',
    },
    aivisspeech: {
      description: '감정 표현이 풍부한 차세대 TTS로 AivisHub 추가 모델을 지원합니다.',
      guideHint: 'AivisSpeech를 실행한 뒤 "재확인"을 눌러주세요 (기본 포트: 10101).',
    },
    sharevox: {
      description: '개성 있는 커뮤니티 음성을 제공하는 VOICEVOX 호환 엔진입니다.',
      guideHint: 'SHAREVOX를 실행한 뒤 "재확인"을 눌러주세요 (기본 포트: 50025).',
    },
    coeiroink: {
      description: '츠쿠요미짱, MYCOEIROINK 등 풍부한 커뮤니티 일본어 TTS입니다.',
      guideHint: 'COEIROINK v2를 실행한 뒤 "재확인"을 눌러주세요 (기본 포트: 50032).',
    },
    'style-bert-vits2': {
      description: '자연스러운 억양과 스타일 제어가 가능한 로컬 AI 음성 합성입니다.',
      guideHint: 'server_fastapi.py를 실행한 뒤 "재확인"을 눌러주세요 (기본 포트: 5000).',
    },
    voiceger: {
      description: 'GPT-SoVITS 기반 로컬 다국어 TTS (Voiceger API / VOICEVOX 호환 커넥터 지원).',
      guideHint: 'Voiceger 서버(기본 포트: 9880) 또는 호환 커넥터를 실행한 뒤 "재확인"을 눌러주세요.',
    },
    kokoro: {
      description: '초경량 고품질 오픈소스 다국어 TTS (Kokoro-FastAPI / Colab 지원).',
      guideHint: 'Kokoro-FastAPI(기본 포트: 8880) 또는 Colab URL을 입력한 뒤 "재확인"을 눌러주세요.',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: 'API 키 없이 무료로 사용할 수 있는 Microsoft 뉴럴 다국어 음성입니다.',
      guideHint: '인터넷에 연결되어 있으면 바로 사용할 수 있습니다. "재확인"을 눌러주세요.',
    },
    'google-tts': {
      description: 'API 키 없이 무료로 사용할 수 있는 Google 번역 다국어 음성 합성입니다.',
      guideHint: '인터넷에 연결되어 있으면 바로 사용할 수 있습니다. "재확인"을 눌러주세요.',
    },
    'openai-tts': {
      description: '번역 오디오북에 적합한 고품질 클라우드 다국어 음성입니다.',
      guideHint: '"AI" 탭에서 OpenAI API 키를 등록하면 사용할 수 있습니다.',
    },
  },
  fr: {
    voicevox: {
      description: 'Synthèse vocale japonaise populaire (Zundamon, Shikoku Metan, etc.).',
      guideHint: 'Lancez VOICEVOX puis cliquez sur « Vérifier » (port par défaut : 50021).',
    },
    'voicevox-nemo': {
      description: 'Voix japonaises calmes et soignées, idéales pour la narration.',
      guideHint: 'Lancez VOICEVOX Nemo puis cliquez sur « Vérifier » (port par défaut : 50121).',
    },
    aivisspeech: {
      description: 'TTS expressif nouvelle génération compatible avec les modèles AivisHub.',
      guideHint: 'Lancez AivisSpeech puis cliquez sur « Vérifier » (port par défaut : 10101).',
    },
    sharevox: {
      description: 'Moteur compatible VOICEVOX doté de voix communautaires variées.',
      guideHint: 'Lancez SHAREVOX puis cliquez sur « Vérifier » (port par défaut : 50025).',
    },
    coeiroink: {
      description: 'TTS japonais riche en voix communautaires (Tsukuyomi-chan, MYCOEIROINK).',
      guideHint: 'Lancez COEIROINK v2 puis cliquez sur « Vérifier » (port par défaut : 50032).',
    },
    'style-bert-vits2': {
      description: 'Synthèse vocale IA locale avec prosodie naturelle et contrôle de style.',
      guideHint: 'Lancez server_fastapi.py puis cliquez sur « Vérifier » (port par défaut : 5000).',
    },
    voiceger: {
      description: 'TTS multilingue local GPT-SoVITS (API Voiceger et pont compatible VOICEVOX).',
      guideHint: 'Lancez Voiceger (port 9880) ou son connecteur compatible, puis cliquez sur « Vérifier ».',
    },
    kokoro: {
      description: 'TTS multilingue open-source ultra-léger (Kokoro-FastAPI / Colab).',
      guideHint: 'Lancez Kokoro-FastAPI (port 8880) ou saisissez l’URL Colab, puis cliquez sur « Vérifier ».',
    },
    'qwen-local': {
      description: 'Synthèse vocale multilingue locale gratuite sur Apple Silicon. Fonctionne hors ligne sans connexion Internet.',
      guideHint: 'Installez avec `uv tool install \'mlx-audio[tts,server]\'`. L’application démarre le serveur automatiquement.',
    },
    'edge-tts': {
      description: 'Voix neuronales Microsoft gratuites sans clé API (japonais, français, anglais, etc.).',
      guideHint: 'Fonctionne immédiatement avec une connexion Internet. Cliquez sur « Vérifier ».',
    },
    'google-tts': {
      description: 'Synthèse vocale gratuite de Google Traduction sans clé API, multilingue.',
      guideHint: 'Fonctionne immédiatement avec une connexion Internet. Cliquez sur « Vérifier ».',
    },
    'openai-tts': {
      description: 'Voix neuronales cloud multilingues idéales pour les livres audio traduits.',
      guideHint: 'Enregistrez votre clé API OpenAI dans l’onglet « IA ».',
    },
    'gemini-tts': {
      description: 'Voix cloud multilingues Google Gemini (payantes, clé API requise).',
      guideHint: 'Enregistrez votre clé API Gemini dans l’onglet « IA ».',
    },
    'openrouter-tts': {
      description: 'Voix cloud multilingues via OpenRouter, comme Qwen TTS (payantes, clé API requise).',
      guideHint: 'Enregistrez votre clé API OpenRouter dans l’onglet « IA ».',
    },
  },
  es: {
    voicevox: {
      description: 'TTS japonés muy popular con voces como Zundamon y Shikoku Metan.',
      guideHint: 'Inicia VOICEVOX y pulsa «Recomprobar» (puerto predeterminado: 50021).',
    },
    'voicevox-nemo': {
      description: 'Voces japonesas serenas y de alta calidad ideales para narración.',
      guideHint: 'Inicia VOICEVOX Nemo y pulsa «Recomprobar» (puerto predeterminado: 50121).',
    },
    aivisspeech: {
      description: 'TTS expresivo de nueva generación compatible con modelos de AivisHub.',
      guideHint: 'Inicia AivisSpeech y pulsa «Recomprobar» (puerto predeterminado: 10101).',
    },
    sharevox: {
      description: 'Motor compatible con VOICEVOX con voces comunitarias únicas.',
      guideHint: 'Inicia SHAREVOX y pulsa «Recomprobar» (puerto predeterminado: 50025).',
    },
    coeiroink: {
      description: 'TTS japonés con amplia variedad de voces comunitarias (Tsukuyomi-chan, etc.).',
      guideHint: 'Inicia COEIROINK v2 y pulsa «Recomprobar» (puerto predeterminado: 50032).',
    },
    'style-bert-vits2': {
      description: 'Síntesis de voz IA local con prosodia natural y control de estilo.',
      guideHint: 'Inicia server_fastapi.py y pulsa «Recomprobar» (puerto predeterminado: 5000).',
    },
    voiceger: {
      description: 'TTS multilingüe local GPT-SoVITS (API Voiceger y conector compatible VOICEVOX).',
      guideHint: 'Inicia Voiceger (puerto 9880) o su conector compatible y pulsa «Recomprobar».',
    },
    kokoro: {
      description: 'TTS multilingüe open-source ultraligero (Kokoro-FastAPI / Colab).',
      guideHint: 'Inicia Kokoro-FastAPI (puerto 8880) o introduce tu URL de Colab y pulsa «Recomprobar».',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: 'Voces neuronales gratuitas de Microsoft sin clave API (japonés, español, inglés y más).',
      guideHint: 'Listo para usar con conexión a Internet. Pulsa «Recomprobar».',
    },
    'google-tts': {
      description: 'Síntesis de voz gratuita de Google Translate sin clave API, multilingüe.',
      guideHint: 'Listo para usar con conexión a Internet. Pulsa «Recomprobar».',
    },
    'openai-tts': {
      description: 'Voces neuronales multilingües en la nube para audiolibros traducidos.',
      guideHint: 'Registra tu clave API de OpenAI en la pestaña «IA».',
    },
  },
  de: {
    voicevox: {
      description: 'Beliebtes japanisches TTS mit Stimmen wie Zundamon und Shikoku Metan.',
      guideHint: 'Starte VOICEVOX und klicke auf „Neu prüfen“ (Standardport: 50021).',
    },
    'voicevox-nemo': {
      description: 'Ruhige, hochwertige japanische Sprecherstimmen für Hörbücher.',
      guideHint: 'Starte VOICEVOX Nemo und klicke auf „Neu prüfen“ (Standardport: 50121).',
    },
    aivisspeech: {
      description: 'Ausdrucksstarkes TTS der nächsten Generation mit AivisHub-Modellunterstützung.',
      guideHint: 'Starte AivisSpeech und klicke auf „Neu prüfen“ (Standardport: 10101).',
    },
    sharevox: {
      description: 'VOICEVOX-kompatible Engine mit vielfältigen Community-Stimmen.',
      guideHint: 'Starte SHAREVOX und klicke auf „Neu prüfen“ (Standardport: 50025).',
    },
    coeiroink: {
      description: 'Japanisches TTS mit zahlreichen Community-Stimmen (Tsukuyomi-chan usw.).',
      guideHint: 'Starte COEIROINK v2 und klicke auf „Neu prüfen“ (Standardport: 50032).',
    },
    'style-bert-vits2': {
      description: 'Lokale KI-Sprachsynthese mit natürlicher Betonung und Stilsteuerung.',
      guideHint: 'Starte server_fastapi.py und klicke auf „Neu prüfen“ (Standardport: 5000).',
    },
    voiceger: {
      description: 'Lokales mehrsprachiges GPT-SoVITS-TTS (Voiceger-API & VOICEVOX-Bridge).',
      guideHint: 'Starte Voiceger (Port 9880) oder den kompatiblen Connector und klicke auf „Neu prüfen“.',
    },
    kokoro: {
      description: 'Ultraleichtes Open-Source-TTS für mehrere Sprachen (Kokoro-FastAPI / Colab).',
      guideHint: 'Starte Kokoro-FastAPI (Port 8880) oder gib deine Colab-URL ein und klicke auf „Neu prüfen“.',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: 'Kostenlose Microsoft-Neuralstimmen ohne API-Key (Japanisch, Deutsch, Englisch u. a.).',
      guideHint: 'Sofort einsatzbereit mit Internetverbindung. Klicke auf „Neu prüfen“.',
    },
    'google-tts': {
      description: 'Kostenloses Google-Translate-TTS ohne API-Key für zahlreiche Sprachen.',
      guideHint: 'Sofort einsatzbereit mit Internetverbindung. Klicke auf „Neu prüfen“.',
    },
    'openai-tts': {
      description: 'Mehrsprachige Cloud-Stimmen für übersetzte Hörbücher.',
      guideHint: 'Hinterlege deinen OpenAI-API-Key im Tab „KI“.',
    },
  },
  it: {
    voicevox: {
      description: 'Popolare TTS giapponese con voci come Zundamon e Shikoku Metan.',
      guideHint: 'Avvia VOICEVOX e fai clic su «Ricontrolla» (porta predefinita: 50021).',
    },
    'voicevox-nemo': {
      description: 'Voci giapponesi pacate e curate, ideali per la narrazione di audiolibri.',
      guideHint: 'Avvia VOICEVOX Nemo e fai clic su «Ricontrolla» (porta predefinita: 50121).',
    },
    aivisspeech: {
      description: 'TTS espressivo di nuova generazione con supporto ai modelli AivisHub.',
      guideHint: 'Avvia AivisSpeech e fai clic su «Ricontrolla» (porta predefinita: 10101).',
    },
    sharevox: {
      description: 'Motore compatibile con VOICEVOX con voci della community.',
      guideHint: 'Avvia SHAREVOX e fai clic su «Ricontrolla» (porta predefinita: 50025).',
    },
    coeiroink: {
      description: 'TTS giapponese ricco di voci della community (Tsukuyomi-chan, ecc.).',
      guideHint: 'Avvia COEIROINK v2 e fai clic su «Ricontrolla» (porta predefinita: 50032).',
    },
    'style-bert-vits2': {
      description: 'Sintesi vocale IA locale con prosodia naturale e controllo dello stile.',
      guideHint: 'Avvia server_fastapi.py e fai clic su «Ricontrolla» (porta predefinita: 5000).',
    },
    voiceger: {
      description: 'TTS multilingue locale GPT-SoVITS (API Voiceger e bridge VOICEVOX).',
      guideHint: 'Avvia Voiceger (porta 9880) o il connettore compatibile, quindi clicca «Ricontrolla».',
    },
    kokoro: {
      description: 'TTS multilingue open-source ultraleggero (Kokoro-FastAPI / Colab).',
      guideHint: 'Avvia Kokoro-FastAPI (porta 8880) o inserisci l’URL Colab, quindi clicca «Ricontrolla».',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: 'Voci neurali Microsoft gratuite senza chiave API (giapponese, italiano, inglese, ecc.).',
      guideHint: 'Pronto all’uso con connessione Internet. Fai clic su «Ricontrolla».',
    },
    'google-tts': {
      description: 'Sintesi vocale gratuita di Google Traduttore senza chiave API, multilingue.',
      guideHint: 'Pronto all’uso con connessione Internet. Fai clic su «Ricontrolla».',
    },
    'openai-tts': {
      description: 'Voci neurali cloud multilingue ideali per audiolibri tradotti.',
      guideHint: 'Inserisci la tua chiave API OpenAI nella scheda «IA».',
    },
  },
  pt: {
    voicevox: {
      description: 'TTS japonês popular com vozes como Zundamon e Shikoku Metan.',
      guideHint: 'Inicie o VOICEVOX e clique em “Verificar” (porta padrão: 50021).',
    },
    'voicevox-nemo': {
      description: 'Vozes japonesas calmas e de alta qualidade para narração de audiolivros.',
      guideHint: 'Inicie o VOICEVOX Nemo e clique em “Verificar” (porta padrão: 50121).',
    },
    aivisspeech: {
      description: 'TTS expressivo de nova geração com suporte a modelos do AivisHub.',
      guideHint: 'Inicie o AivisSpeech e clique em “Verificar” (porta padrão: 10101).',
    },
    sharevox: {
      description: 'Motor compatível com VOICEVOX com vozes variadas da comunidade.',
      guideHint: 'Inicie o SHAREVOX e clique em “Verificar” (porta padrão: 50025).',
    },
    coeiroink: {
      description: 'TTS japonês com amplo catálogo de vozes da comunidade (Tsukuyomi-chan, etc.).',
      guideHint: 'Inicie o COEIROINK v2 e clique em “Verificar” (porta padrão: 50032).',
    },
    'style-bert-vits2': {
      description: 'Síntese de voz IA local com entonação natural e controle de estilo.',
      guideHint: 'Inicie server_fastapi.py e clique em “Verificar” (porta padrão: 5000).',
    },
    voiceger: {
      description: 'TTS multilíngue local GPT-SoVITS (API Voiceger e conector compatível VOICEVOX).',
      guideHint: 'Inicie o Voiceger (porta 9880) ou o conector compatível e clique em “Verificar”.',
    },
    kokoro: {
      description: 'TTS multilíngue open-source ultraleve (Kokoro-FastAPI / Colab).',
      guideHint: 'Inicie o Kokoro-FastAPI (porta 8880) ou informe a URL do Colab e clique em “Verificar”.',
    },
    'qwen-local': {
      description: 'Free local multilingual TTS running on Apple Silicon. Works offline without an internet connection.',
      guideHint: 'Install with `uv tool install \'mlx-audio[tts,server]\'`. The app starts the server automatically.',
    },
    'edge-tts': {
      description: 'Vozes neurais gratuitas da Microsoft sem chave de API (japonês, português, inglês e mais).',
      guideHint: 'Pronto para uso com conexão à Internet. Clique em “Verificar”.',
    },
    'google-tts': {
      description: 'Síntese de voz gratuita do Google Tradutor sem chave de API, multilíngue.',
      guideHint: 'Pronto para uso com conexão à Internet. Clique em “Verificar”.',
    },
    'openai-tts': {
      description: 'Vozes neurais multilíngues na nuvem ideais para audiolivros traduzidos.',
      guideHint: 'Cadastre sua chave de API da OpenAI na aba “IA”.',
    },
  },
};

export function getLocalizedEngineName(preset: TtsEnginePreset, locale: UiLocale): string {
  if (locale === 'ja') return preset.name;
  const names = locale === 'fr' ? ENGINE_NAMES.fr : ENGINE_NAMES.en;
  return names[preset.id] ?? preset.name;
}

export function getLocalizedEngineDescription(engineId: TtsEngineId, locale: UiLocale): string {
  const preset = getEnginePreset(engineId);
  if (locale === 'ja') return preset.description;
  return ENGINE_LOCALE_TEXTS[locale]?.[engineId]?.description ?? ENGINE_LOCALE_TEXTS.en[engineId]?.description ?? preset.description;
}

export function getLocalizedEngineGuideHint(engineId: TtsEngineId, locale: UiLocale): string {
  const preset = getEnginePreset(engineId);
  if (locale === 'ja') return preset.guideHint;
  return ENGINE_LOCALE_TEXTS[locale]?.[engineId]?.guideHint ?? ENGINE_LOCALE_TEXTS.en[engineId]?.guideHint ?? preset.guideHint;
}

const VOICE_LABEL_REPLACEMENTS: Array<[string, string]> = [
  // 言語＋性別（Kokoro）
  ['[英語(米) 女]', '[EN-US F]'],
  ['[英語(米) 男]', '[EN-US M]'],
  ['[英語(英) 女]', '[EN-GB F]'],
  ['[英語(英) 男]', '[EN-GB M]'],
  ['[日本語 女]', '[JA F]'],
  ['[日本語 男]', '[JA M]'],
  ['[中国語 女]', '[ZH F]'],
  ['[中国語 男]', '[ZH M]'],
  ['[スペイン語 女]', '[ES F]'],
  ['[スペイン語 男]', '[ES M]'],
  ['[フランス語 女]', '[FR F]'],
  ['[フランス語 男]', '[FR M]'],
  ['[イタリア語 女]', '[IT F]'],
  ['[イタリア語 男]', '[IT M]'],
  ['[ポルトガル語 女]', '[PT F]'],
  ['[ポルトガル語 男]', '[PT M]'],
  ['[ヒンディー語 女]', '[HI F]'],
  ['[ヒンディー語 男]', '[HI M]'],
  // 言語タグ（Edge / Google / Voiceger）
  ['[英語(米)]', '[EN-US]'],
  ['[英語(英)]', '[EN-GB]'],
  ['[英語]', '[EN]'],
  ['[日本語]', '[JA]'],
  ['[中国語]', '[ZH]'],
  ['[韓国語]', '[KO]'],
  ['[広東語]', '[YUE]'],
  ['[日英混在]', '[JA+EN]'],
  ['[フランス語]', '[FR]'],
  ['[スペイン語]', '[ES]'],
  ['[ドイツ語]', '[DE]'],
  ['[イタリア語]', '[IT]'],
  ['[ポルトガル語]', '[PT]'],
  // 音声スタイル（Google / OpenAI）
  ['Google 標準音声', 'Google Standard'],
  ['（標準 (tts-1)）', ' (Standard / tts-1)'],
  ['（高音質 (tts-1-hd)）', ' (HD / tts-1-hd)'],
];

/**
 * 日本語表示以外のとき、話者ラベルに含まれる日本語タグ・全角括弧をコンパクトな英語表記へ変換する
 */
export function getLocalizedVoiceLabel(voice: TtsVoiceOption, locale: UiLocale): string {
  if (locale === 'ja') return voice.label;
  let out = voice.label;
  for (const [ja, en] of VOICE_LABEL_REPLACEMENTS) {
    if (out.includes(ja)) {
      out = out.split(ja).join(en);
    }
  }
  // 残っている全角括弧（例: （Male）/（Female））を半角括弧に整える
  out = out.replace(/（([^）]+)）/g, ' ($1)');
  return out;
}

/**
 * 日本語表示以外のとき、エンジン接続状態帯のバージョン文字列に含まれる日本語を英語表記へ変換する
 */
export function getLocalizedEngineVersion(
  version: string | undefined,
  locale: UiLocale,
): string {
  if (!version) return '';
  if (locale === 'ja') return version;
  return version
    .replace(/無料・/g, 'Free, ')
    .replace(/多言語対応/g, 'Multilingual')
    .replace(/互換API/g, 'Compat API')
    .replace(/(\d+)\s*話者/g, '$1 voices')
    .replace(/(\d+)\s*言語/g, '$1 langs')
    .replace(/(\d+)\s*モデル/g, '$1 models');
}

const NARRATOR_LABELS: Record<UiLocale, string> = {
  ja: 'ナレーター',
  en: 'Narrator',
  zh: '旁白',
  'zh-TW': '旁白',
  ko: '내레이터',
  fr: 'Narrateur',
  es: 'Narrador',
  de: 'Erzähler',
  it: 'Narratore',
  pt: 'Narrador',
};

/**
 * 登場人物名を現在のUI言語に合わせて表示する（日本語UIでは元の日本語名、他言語では翻訳名→英語名→ローマ字名へフォールバック）
 */
export function getLocalizedCharacterName(
  character: CastCharacter | undefined,
  rawName: string,
  locale: UiLocale,
  fallbackRomaji?: string,
): string {
  if (locale === 'ja') return rawName;
  if (rawName === 'ナレーター') {
    return NARRATOR_LABELS[locale] ?? 'Narrator';
  }
  const localized = character?.localizedNames?.[locale]?.trim();
  if (localized) return localized;
  const enName = character?.localizedNames?.en?.trim();
  if (enName) return enName;
  const romaji = character?.romajiName?.trim() || fallbackRomaji?.trim();
  if (romaji) return romaji;
  return rawName;
}

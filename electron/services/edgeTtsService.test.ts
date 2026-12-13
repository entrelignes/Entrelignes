import { describe, expect, it } from 'vitest';
import {
  escapeSsmlText,
  formatEdgeVoices,
  isTransientEdgeTtsError,
  pitchScaleToEdgePitch,
  speedScaleToEdgeRate,
} from './edgeTtsService';

describe('edgeTtsService', () => {
  it('速度・音高パラメータをEdge TTSのSSML形式に正しく変換できる', () => {
    expect(speedScaleToEdgeRate(1.0)).toBe('+0%');
    expect(speedScaleToEdgeRate(1.25)).toBe('+25%');
    expect(speedScaleToEdgeRate(0.75)).toBe('-25%');

    expect(pitchScaleToEdgePitch(0.0)).toBe('+0Hz');
    expect(pitchScaleToEdgePitch(0.1)).toBe('+20Hz');
    expect(pitchScaleToEdgePitch(-0.05)).toBe('-10Hz');
  });

  it('SSMLの特殊文字を正しくエスケープできる', () => {
    expect(escapeSsmlText('A & B <C> "D"')).toBe('A &amp; B &lt;C&gt; &quot;D&quot;');
  });

  it('主要言語の話者を優先ソートしてラベル整形できる', () => {
    const list = formatEdgeVoices([
      {
        Name: 'ja',
        ShortName: 'ja-JP-NanamiNeural',
        Gender: 'Female',
        Locale: 'ja-JP',
        SuggestedCodec: '',
        FriendlyName: '',
        Status: 'GA',
      },
      {
        Name: 'en',
        ShortName: 'en-US-AndrewMultilingualNeural',
        Gender: 'Male',
        Locale: 'en-US',
        SuggestedCodec: '',
        FriendlyName: '',
        Status: 'GA',
      },
      {
        Name: 'other',
        ShortName: 'xx-XX-OtherNeural',
        Gender: 'Male',
        Locale: 'xx-XX',
        SuggestedCodec: '',
        FriendlyName: '',
        Status: 'GA',
      },
    ]);
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe('en-US-AndrewMultilingualNeural');
    expect(list[0].label).toBe('[英語(米)] AndrewMultilingual（Male）');
    expect(list[1].id).toBe('ja-JP-NanamiNeural');
  });

  it('接続が途中で切れたエラーを再試行対象として判定できる', () => {
    expect(
      isTransientEdgeTtsError(
        new Error(
          'Stream closed before the synthesis completed (no turn.end received). The audio is likely truncated.',
        ),
      ),
    ).toBe(true);
    expect(isTransientEdgeTtsError(new Error('socket hang up'))).toBe(true);
    expect(isTransientEdgeTtsError(new Error('Edge TTS から空の音声が返されました。'))).toBe(true);
    expect(isTransientEdgeTtsError(new Error('Invalid voice name'))).toBe(false);
  });
});

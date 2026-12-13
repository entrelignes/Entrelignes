import React from 'react';
import { pitchHeights, splitMorae } from '@shared/learnerDict';

/**
 * 読みの拍ごとに高低を示す小さなピッチアクセント（抑揚）図。
 * 単語帳カードと本文ホバーの吹き出しで共用する。
 * 大きさはem基準なので、親のフォントサイズに追従する
 * （単語帳では10px、ホバーでは吹き出しの文字サイズに合わせる）。
 */
export const PitchAccentView: React.FC<{
  reading: string;
  pitch: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({ reading, pitch, className, style }) => {
  const morae = splitMorae(reading);
  const heights = pitchHeights(reading, pitch);
  if (morae.length === 0) return null;
  const step = 15;
  const points = heights.map((h, i) => `${i * step + step / 2},${h ? 2 : 9}`).join(' ');
  return (
    <span className={`inline-flex flex-col ${className ?? ''}`} style={style}>
      <svg
        viewBox={`0 0 ${morae.length * step} 11`}
        style={{ width: `${morae.length * 1.5}em`, height: '1.1em' }}
        className="text-sky-300"
        aria-hidden="true"
      >
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" />
        {heights.map((h, i) => (
          <circle key={i} cx={i * step + step / 2} cy={h ? 2 : 9} r="1.7" fill="currentColor" />
        ))}
      </svg>
      <span className="flex leading-tight text-slate-300">
        {morae.map((m, i) => (
          <span key={i} className="text-center" style={{ width: '1.5em' }}>
            {m}
          </span>
        ))}
      </span>
    </span>
  );
};

/** アクセント型の名前（平板型・頭高型・中高型・尾高型）。学習者向けに日英のみ */
export function pitchPatternLabel(reading: string, pitch: number, locale: string): string {
  const morae = splitMorae(reading).length;
  const ja = locale === 'ja';
  if (pitch === 0) return ja ? '平板型' : 'heiban';
  if (pitch === 1) return ja ? '頭高型' : 'atamadaka';
  if (pitch >= morae) return ja ? '尾高型' : 'odaka';
  return ja ? '中高型' : 'nakadaka';
}

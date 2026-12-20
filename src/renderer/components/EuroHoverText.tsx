import React, { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { WordLookupResult } from '@shared/types';
import { useI18n } from '../i18n';
import { SpeakWordContext } from '../speakWordContext';
import { useHoverTip } from '../useHoverTip';

const lookupCache = new Map<string, WordLookupResult | null>();

const EuroHoverWord: React.FC<{ word: string; lang: string }> = ({ word, lang }) => {
  const { locale } = useI18n();
  const speakWord = useContext(SpeakWordContext);
  const { wordRef, tipRef, tipPos, openTip, cancelClose, scheduleClose } = useHoverTip();
  const [result, setResult] = useState<WordLookupResult | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const hoverRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);

  const clearTimer = () => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  };

  const handleEnter = () => {
    hoverRef.current = true;
    cancelClose();
    clearTimer();
    const key = `${lang}:${word}`;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = undefined;
      void (async () => {
        let res: WordLookupResult | null;
        if (lookupCache.has(key)) {
          res = lookupCache.get(key) ?? null;
        } else {
          try {
            res = await window.aozoraApi.lookupWord(lang, word);
          } catch {
            res = null;
          }
          lookupCache.set(key, res);
        }
        if (!hoverRef.current) return;
        if (res) {
          setResult(res);
          openTip();
        } else {
          setResult(null);
        }
      })();
    }, 150);
  };

  const handleLeave = () => {
    hoverRef.current = false;
    clearTimer();
    scheduleClose();
  };

  useEffect(
    () => () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleSpeak = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!speakWord || speaking || !result) return;
    setSpeaking(true);
    try {
      await speakWord(result.lemma);
    } finally {
      setSpeaking(false);
    }
  };

  return (
    <span
      ref={wordRef}
      className="aozora-hover-word"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      {word}
      {result &&
        tipPos &&
        createPortal(
          <span
            ref={tipRef}
            className={`aozora-hover-tip${tipPos.below ? ' aozora-hover-tip-below' : ''}`}
            role="tooltip"
            style={{ left: tipPos.left, top: tipPos.top, fontSize: tipPos.fontPx }}
            onMouseEnter={() => {
              hoverRef.current = true;
              cancelClose();
            }}
            onMouseLeave={() => {
              hoverRef.current = false;
              scheduleClose();
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="aozora-hover-tip-main">
              <span className="aozora-hover-tip-reading">
                {result.lemma}
                {result.viaForm && (
                  <span
                    style={{
                      fontSize: '0.62em',
                      color: 'rgb(165 180 252)',
                      marginLeft: '0.4em',
                    }}
                  >
                    ← {result.viaForm}
                  </span>
                )}
              </span>
              {speakWord && (
                <button
                  type="button"
                  className="aozora-hover-tip-speak"
                  onClick={(e) => void handleSpeak(e)}
                  disabled={speaking}
                  title={locale === 'ja' ? 'この単語を読み上げる' : 'Pronounce this word'}
                  aria-label={locale === 'ja' ? 'この単語を読み上げる' : 'Pronounce this word'}
                >
                  🔊
                </button>
              )}
            </span>
            {result.rows.length > 0 && (
              <span className="aozora-hover-tip-gloss">
                {result.rows.map(([pos, gloss], idx) => (
                  <span key={idx} style={{ display: 'block' }}>
                    {pos && (
                      <span
                        style={{
                          fontVariant: 'small-caps',
                          fontSize: '0.85em',
                          color: 'rgb(148 163 184)',
                          marginRight: '0.3em',
                        }}
                      >
                        {pos}
                      </span>
                    )}
                    {pos ? '· ' : ''}
                    {gloss}
                  </span>
                ))}
              </span>
            )}
          </span>,
          document.body,
        )}
    </span>
  );
};

export const EuroHoverText: React.FC<{ text: string; lang: string }> = ({ text, lang }) => {
  const parts = text.split(/([\p{L}\p{M}][\p{L}\p{M}'’-]*)/u);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <EuroHoverWord key={`${idx}-${part}`} word={part} lang={lang} />
        ) : (
          <React.Fragment key={`${idx}-t`}>{part}</React.Fragment>
        ),
      )}
    </>
  );
};

import { useEffect, useRef, useState } from 'react';

export interface HoverTipPos {
  left: number;
  top: number;
  below: boolean;
  fontPx: number;
}

export function useHoverTip() {
  const wordRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<number | undefined>(undefined);
  const [tipPos, setTipPos] = useState<HoverTipPos | null>(null);

  const cancelClose = () => {
    if (closeTimerRef.current !== undefined) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = undefined;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => setTipPos(null), 150);
  };

  const openTip = () => {
    cancelClose();
    const el = wordRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const bodyPx = parseFloat(window.getComputedStyle(el).fontSize) || 16;
    const fontPx = Math.min(30, Math.max(18, bodyPx * 1.25));
    const below = rect.top < fontPx * 6.5;
    setTipPos({
      left: rect.left + rect.width / 2,
      top: below ? rect.bottom : rect.top,
      below,
      fontPx,
    });
  };

  useEffect(() => {
    if (!tipPos || !tipRef.current) return;
    const rect = tipRef.current.getBoundingClientRect();
    const margin = 8;
    let dx = 0;
    if (rect.left < margin) dx = margin - rect.left;
    else if (rect.right > window.innerWidth - margin) {
      dx = window.innerWidth - margin - rect.right;
    }
    if (dx !== 0) {
      setTipPos((prev) => (prev ? { ...prev, left: prev.left + dx } : prev));
    }
  }, [tipPos]);

  useEffect(() => {
    if (!tipPos) return;
    const close = () => setTipPos(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [tipPos]);

  useEffect(
    () => () => {
      if (closeTimerRef.current !== undefined) {
        window.clearTimeout(closeTimerRef.current);
      }
    },
    [],
  );

  return { wordRef, tipRef, tipPos, openTip, cancelClose, scheduleClose };
}

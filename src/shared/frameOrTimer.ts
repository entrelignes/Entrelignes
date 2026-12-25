/**
 * Runs the callback at the next animation frame, or after maxDelayMs if no frame comes.
 * macOS stops the frames of a window that is hidden or fully covered: work that must go on
 * (showing and saving finished translations) may not wait for a frame alone.
 * Returns a function that cancels it.
 */
export function onNextFrameOrTimer(callback: () => void, maxDelayMs = 400): () => void {
  let finished = false;
  let frame: number | null = null;
  const stop = () => {
    finished = true;
    clearTimeout(timer);
    if (frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
  };
  const run = () => {
    if (finished) return;
    stop();
    callback();
  };
  const timer = setTimeout(run, maxDelayMs);
  if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(run);
  return stop;
}

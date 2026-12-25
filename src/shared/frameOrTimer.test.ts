import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onNextFrameOrTimer } from './frameOrTimer';

describe('onNextFrameOrTimer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs even when the window is hidden and no frame ever comes', () => {
    vi.stubGlobal('requestAnimationFrame', () => 7);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const done = vi.fn();
    onNextFrameOrTimer(done, 400);
    vi.advanceTimersByTime(399);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('runs at the frame, and only once', () => {
    let frame: () => void = () => {};
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      frame = cb;
      return 7;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const done = vi.fn();
    onNextFrameOrTimer(done, 400);
    frame();
    vi.advanceTimersByTime(1000);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('can be cancelled', () => {
    vi.stubGlobal('requestAnimationFrame', () => 7);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const done = vi.fn();
    onNextFrameOrTimer(done, 400)();
    vi.advanceTimersByTime(1000);
    expect(done).not.toHaveBeenCalled();
  });
});

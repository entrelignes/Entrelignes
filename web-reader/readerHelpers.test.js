import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyPracticeFillPauseState,
  areValidDocumentLines,
  filterValidDocumentLines,
  practiceElapsedMs,
  resolveEndedAudioPos,
  shouldSyncExternalPause,
  shouldSyncExternalPlay,
} from './readerHelpers.js';

describe('web-reader playback & import helpers (#58)', () => {
  it('validates and filters document.lines so non-object entries cannot crash openBook', () => {
    expect(areValidDocumentLines([{ displayText: 'Hello' }, { displayText: 'World' }])).toBe(true);
    expect(areValidDocumentLines([null])).toBe(false);
    expect(areValidDocumentLines(['plain string'])).toBe(false);
    expect(areValidDocumentLines([[]])).toBe(false);
    expect(areValidDocumentLines(null)).toBe(false);

    expect(filterValidDocumentLines([{ displayText: 'ok' }, null, 'bad', [], { displayText: 'ok2' }])).toEqual([
      { displayText: 'ok' },
      { displayText: 'ok2' },
    ]);
  });

  it('uses audioPos instead of currentPos when audio ended fires after tapping another line', () => {
    expect(resolveEndedAudioPos({ audioPos: 5, currentPos: 50 })).toBe(5);
    expect(resolveEndedAudioPos({ audioPos: 0, currentPos: 12 })).toBe(0);
    expect(resolveEndedAudioPos({ audioPos: null, currentPos: 12 })).toBe(12);
  });

  it('syncs external headphone/lock-screen pause and play events without interfering with practice pause or ended', () => {
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: null }, { paused: true, ended: false })).toBe(true);
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: null }, { paused: true, ended: true })).toBe(false);
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: { pos: 1 } }, { paused: true, ended: false })).toBe(false);
    expect(shouldSyncExternalPause({ isPlaying: false, practicePause: null }, { paused: true, ended: false })).toBe(false);

    // A pause event that arrives after the next line has started must not show the player as paused.
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: null }, { paused: false, ended: false })).toBe(false);

    expect(shouldSyncExternalPlay({ isPlaying: false, practicePause: null })).toBe(true);
    expect(shouldSyncExternalPlay({ isPlaying: true, practicePause: null })).toBe(false);
    expect(shouldSyncExternalPlay({ isPlaying: false, practicePause: { pos: 1 } })).toBe(false);
  });

  it('cancels Repeat-After-Me practice on chapter jump and guards concurrent package imports in app.js', () => {
    const src = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');

    const chapterIdx = src.indexOf("class: 'chapter-select'");
    expect(chapterIdx).toBeGreaterThan(-1);
    const chapterBlock = src.slice(chapterIdx, chapterIdx + 600);
    expect(chapterBlock).toContain('clearPractice(s)');
    expect(chapterBlock).toContain('playToken += 1');

    expect(src).toContain("audio.addEventListener('pause'");
    expect(src).toContain("audio.addEventListener('play'");
    expect(src).toContain('importingPackage');
  });
});

describe('web-reader CSS safe-area & practice pause bar (#60)', () => {
  it('applies safe-area-inset-top to .top-bar and top (not bottom) of .notes-header', () => {
    const css = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');

    const topBarMatch = css.match(/\.top-bar\s*\{[^}]+\}/);
    expect(topBarMatch).not.toBeNull();
    expect(topBarMatch[0]).toContain('safe-area-inset-top');

    const notesHeaderMatch = css.match(/\.notes-header\s*\{[^}]+\}/);
    expect(notesHeaderMatch).not.toBeNull();
    expect(notesHeaderMatch[0]).toMatch(/padding:\s*calc\(8px \+ env\(safe-area-inset-top, 0px\)\)\s+12px\s+8px;/);
    expect(notesHeaderMatch[0]).not.toMatch(/padding:\s*8px\s+12px\s+calc\(8px \+ env\(safe-area-inset-top/);
  });

  it('toggles animationPlayState in place on pause/resume without resetting progress', () => {
    const classes = new Set();
    const fill = {
      classList: {
        toggle(name, force) {
          if (force) classes.add(name);
          else classes.delete(name);
        },
      },
      style: { animationPlayState: 'running' },
    };

    applyPracticeFillPauseState(fill, true);
    expect(classes.has('paused')).toBe(true);
    expect(fill.style.animationPlayState).toBe('paused');

    applyPracticeFillPauseState(fill, false);
    expect(classes.has('paused')).toBe(false);
    expect(fill.style.animationPlayState).toBe('running');

    expect(practiceElapsedMs({ durationMs: 4000, remainingMs: 1500 })).toBe(2500);
    expect(practiceElapsedMs({ durationMs: 4000, remainingMs: 4000 })).toBe(0);
  });
});

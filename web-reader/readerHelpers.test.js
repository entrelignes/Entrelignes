import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  areValidDocumentLines,
  filterValidDocumentLines,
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
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: null }, { ended: false })).toBe(true);
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: null }, { ended: true })).toBe(false);
    expect(shouldSyncExternalPause({ isPlaying: true, practicePause: { pos: 1 } }, { ended: false })).toBe(false);
    expect(shouldSyncExternalPause({ isPlaying: false, practicePause: null }, { ended: false })).toBe(false);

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

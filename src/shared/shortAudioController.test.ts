import { describe, expect, it, vi } from 'vitest';
import { createShortAudioController, type ShortAudioLike } from './shortAudioController';

interface FakeAudio extends ShortAudioLike {
  paused: boolean;
  played: boolean;
  triggerEnded: () => void;
  triggerError: () => void;
}

function makeFakeAudio(playResult: Promise<void> = Promise.resolve()): FakeAudio {
  const audio: FakeAudio = {
    volume: 1,
    defaultPlaybackRate: 1,
    playbackRate: 1,
    onended: null,
    onerror: null,
    paused: false,
    played: false,
    pause() {
      this.paused = true;
    },
    play() {
      this.played = true;
      return playResult;
    },
    triggerEnded() {
      this.onended?.();
    },
    triggerError() {
      this.onerror?.();
    },
  };
  return audio;
}

describe('createShortAudioController', () => {
  it('revokes the previous blob URL when interrupted by a second play call', async () => {
    const revoked: string[] = [];
    const created: FakeAudio[] = [];
    let urlCounter = 0;

    const controller = createShortAudioController({
      createUrl: () => `blob:test-${++urlCounter}`,
      revokeUrl: (url) => revoked.push(url),
      createAudio: () => {
        const audio = makeFakeAudio();
        created.push(audio);
        return audio;
      },
    });

    await controller.play({
      synthesize: async () => ({ audioBase64: 'AAA', mimeType: 'audio/wav' }),
      volume: 1,
      playbackRate: 1,
    });
    expect(created).toHaveLength(1);
    expect(revoked).toEqual([]);

    await controller.play({
      synthesize: async () => ({ audioBase64: 'BBB', mimeType: 'audio/wav' }),
      volume: 1,
      playbackRate: 1,
    });

    expect(created[0].paused).toBe(true);
    expect(revoked).toEqual(['blob:test-1']);

    created[1].triggerEnded();
    expect(revoked).toEqual(['blob:test-1', 'blob:test-2']);
    // Idempotent: a second stop does not double-revoke
    controller.stop();
    expect(revoked).toEqual(['blob:test-1', 'blob:test-2']);
  });

  it('revokes the blob URL when audio.play() rejects', async () => {
    const revoked: string[] = [];
    const controller = createShortAudioController({
      createUrl: () => 'blob:fail-1',
      revokeUrl: (url) => revoked.push(url),
      createAudio: () => makeFakeAudio(Promise.reject(new Error('NotAllowedError'))),
    });

    await expect(
      controller.play({
        synthesize: async () => ({ audioBase64: 'AAA', mimeType: 'audio/wav' }),
        volume: 1,
        playbackRate: 1,
      }),
    ).rejects.toThrow('NotAllowedError');

    expect(revoked).toEqual(['blob:fail-1']);
  });

  it('discards stale synthesis responses so rapid clicks do not overlap', async () => {
    const revoked: string[] = [];
    const playedUrls: string[] = [];
    let resolveFirst!: (v: { audioBase64: string; mimeType: string }) => void;
    let resolveSecond!: (v: { audioBase64: string; mimeType: string }) => void;

    const controller = createShortAudioController({
      createUrl: (base64) => `blob:${base64}`,
      revokeUrl: (url) => revoked.push(url),
      createAudio: (url) => {
        playedUrls.push(url);
        return makeFakeAudio();
      },
    });

    const p1 = controller.play({
      synthesize: () =>
        new Promise((r) => {
          resolveFirst = r;
        }),
      volume: 1,
      playbackRate: 1,
    });

    const p2 = controller.play({
      synthesize: () =>
        new Promise((r) => {
          resolveSecond = r;
        }),
      volume: 1,
      playbackRate: 1,
    });

    resolveSecond({ audioBase64: 'SECOND', mimeType: 'audio/wav' });
    await p2;
    resolveFirst({ audioBase64: 'FIRST', mimeType: 'audio/wav' });
    await p1;

    expect(playedUrls).toEqual(['blob:SECOND']);
    expect(revoked).toEqual([]);
  });

  it('aborts playback if stop() is called while synthesis is in flight', async () => {
    const createAudio = vi.fn(() => makeFakeAudio());
    let resolveSynth!: (v: { audioBase64: string; mimeType: string }) => void;

    const controller = createShortAudioController({
      createUrl: () => 'blob:aborted',
      revokeUrl: vi.fn(),
      createAudio,
    });

    const p = controller.play({
      synthesize: () =>
        new Promise((r) => {
          resolveSynth = r;
        }),
      volume: 1,
      playbackRate: 1,
    });

    controller.stop();
    resolveSynth({ audioBase64: 'LATE', mimeType: 'audio/wav' });
    await p;

    expect(createAudio).not.toHaveBeenCalled();
  });
});

export interface ShortAudioLike {
  volume: number;
  defaultPlaybackRate: number;
  playbackRate: number;
  onended: ((...args: never[]) => unknown) | null;
  onerror: ((...args: never[]) => unknown) | null;
  pause(): void;
  play(): Promise<void>;
}

export interface ShortAudioAdapter {
  createUrl: (audioBase64: string, mimeType: string) => string;
  revokeUrl: (url: string) => void;
  createAudio: (url: string) => ShortAudioLike;
}

export interface ShortAudioPlayRequest {
  synthesize: () => Promise<{ audioBase64: string; mimeType: string }>;
  volume: number;
  playbackRate: number;
}

export interface ShortAudioController {
  play: (req: ShortAudioPlayRequest) => Promise<void>;
  stop: () => void;
  setVolume: (volume: number) => void;
  setPlaybackRate: (rate: number) => void;
}

export function createShortAudioController(
  adapter: ShortAudioAdapter,
): ShortAudioController {
  let seq = 0;
  let active: { audio: ShortAudioLike; url: string; released: boolean } | null = null;

  const releaseEntry = (entry: { audio: ShortAudioLike; url: string; released: boolean }) => {
    if (entry.released) return;
    entry.released = true;
    entry.audio.onended = null;
    entry.audio.onerror = null;
    adapter.revokeUrl(entry.url);
    if (active === entry) active = null;
  };

  const stop = () => {
    seq += 1;
    if (!active) return;
    const prev = active;
    active = null;
    prev.audio.pause();
    releaseEntry(prev);
  };

  const play = async (req: ShortAudioPlayRequest) => {
    stop();
    const mySeq = seq;
    const res = await req.synthesize();
    if (mySeq !== seq) return;
    const url = adapter.createUrl(res.audioBase64, res.mimeType);
    const audio = adapter.createAudio(url);
    audio.volume = req.volume;
    audio.defaultPlaybackRate = req.playbackRate;
    audio.playbackRate = req.playbackRate;
    const entry = { audio, url, released: false };
    active = entry;
    const release = () => releaseEntry(entry);
    audio.onended = release;
    audio.onerror = release;
    try {
      await audio.play();
    } catch (err) {
      releaseEntry(entry);
      if (mySeq !== seq) return;
      throw err;
    }
  };

  return {
    play,
    stop,
    setVolume(volume: number) {
      if (active) active.audio.volume = volume;
    },
    setPlaybackRate(rate: number) {
      if (active) active.audio.playbackRate = rate;
    },
  };
}

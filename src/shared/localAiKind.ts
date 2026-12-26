/** Where the "own AI server" engine really runs: Ollama can also hand the text to its cloud. */
export type LocalAiKind = 'cloud' | 'mac' | 'other';

export function localAiKind(baseUrl: string | undefined, model: string | undefined): LocalAiKind {
  if (/[-:]cloud$/i.test((model ?? '').trim())) return 'cloud';
  try {
    const host = new URL((baseUrl ?? '').trim()).hostname;
    return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(host) ? 'mac' : 'other';
  } catch {
    return 'other';
  }
}

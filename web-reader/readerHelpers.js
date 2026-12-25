export function isValidDocumentLine(line) {
  return Boolean(line && typeof line === 'object' && !Array.isArray(line));
}

export function areValidDocumentLines(lines) {
  return Array.isArray(lines) && lines.every(isValidDocumentLine);
}

export function filterValidDocumentLines(lines) {
  return Array.isArray(lines) ? lines.filter(isValidDocumentLine) : [];
}

export function resolveEndedAudioPos(session) {
  if (!session) return 0;
  return session.audioPos !== null && session.audioPos !== undefined
    ? session.audioPos
    : session.currentPos;
}

export function shouldSyncExternalPause(session, audio) {
  if (!session || !audio) return false;
  return Boolean(session.isPlaying && !audio.ended && !session.practicePause);
}

export function shouldSyncExternalPlay(session) {
  if (!session) return false;
  return Boolean(!session.isPlaying && !session.practicePause);
}

export function applyPracticeFillPauseState(fill, paused) {
  if (!fill) return;
  fill.classList.toggle('paused', Boolean(paused));
  fill.style.animationPlayState = paused ? 'paused' : 'running';
}

export function practiceElapsedMs(info) {
  if (!info) return 0;
  const duration = Number(info.durationMs) || 0;
  const remaining = Number(info.remainingMs);
  if (!Number.isFinite(remaining)) return 0;
  return Math.max(0, Math.min(duration, duration - remaining));
}

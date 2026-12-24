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

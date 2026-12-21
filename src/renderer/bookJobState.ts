export function isBookJobRunning(aiRunning: boolean, prepareAudioRunning: boolean): boolean {
  return aiRunning || prepareAudioRunning;
}

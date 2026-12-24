export interface SearchSequence {
  startNew: () => number;
  current: () => number;
  isCurrent: (token: number) => boolean;
  invalidate: () => void;
}

export function createSearchSequence(): SearchSequence {
  let seq = 0;
  return {
    startNew() {
      seq += 1;
      return seq;
    },
    current() {
      return seq;
    },
    isCurrent(token: number) {
      return token === seq;
    },
    invalidate() {
      seq += 1;
    },
  };
}

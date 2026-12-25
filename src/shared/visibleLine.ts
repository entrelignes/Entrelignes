/**
 * The line at the start of the screen, for remembering the place of someone who reads by scrolling.
 * startOf gives where a line begins along the reading direction (it grows from line to line),
 * or null if the line is not on the page.
 */
export function firstVisibleLine(
  lineCount: number,
  startOf: (index: number) => number | null,
  viewStart: number,
  viewSize: number,
): number | null {
  if (lineCount <= 0 || viewSize <= 0) return null;
  let low = 0;
  let high = lineCount;
  while (low < high) {
    const mid = (low + high) >> 1;
    const start = startOf(mid);
    if (start === null) return null;
    if (start >= viewStart - 4) high = mid;
    else low = mid + 1;
  }
  if (low >= lineCount) return lineCount - 1;
  // A long paragraph may fill the screen: then it is the one being read, not the next.
  const start = startOf(low);
  if (low > 0 && start !== null && start > viewStart + viewSize * 0.6) return low - 1;
  return low;
}

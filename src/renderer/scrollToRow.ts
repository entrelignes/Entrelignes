let currentJump = 0;

/**
 * Brings a line of the book into view. Lines that are off screen only have an estimated
 * height until they are drawn, so one scroll over a long distance stops at the wrong place:
 * far jumps are immediate and corrected a few times while the lines take their real size.
 */
export function scrollToRow(
  row: HTMLElement | null | undefined,
  block: ScrollLogicalPosition = 'center',
): void {
  if (!row) return;
  currentJump += 1;
  const jump = currentJump;
  const box = row.getBoundingClientRect();
  const far =
    Math.abs(box.top - window.innerHeight / 2) > window.innerHeight * 1.2 ||
    Math.abs(box.left - window.innerWidth / 2) > window.innerWidth * 1.2;
  if (!far) {
    row.scrollIntoView({ behavior: 'smooth', block, inline: 'center' });
    return;
  }
  const stop = () => {
    if (jump === currentJump) currentJump += 1;
  };
  window.addEventListener('wheel', stop, { once: true, passive: true });
  const place = () => {
    if (jump === currentJump && row.isConnected) {
      row.scrollIntoView({ behavior: 'auto', block, inline: 'center' });
    }
  };
  place();
  for (const delay of [40, 120, 300, 700]) window.setTimeout(place, delay);
  window.setTimeout(() => window.removeEventListener('wheel', stop), 800);
}

/** The time a reader has for a choice. */

/** How often it looks, in milliseconds. */
const often = 100;

/**
 * Counts down, and stops by itself at the end. Returns what stops it before.
 * Time only goes by while the page can be seen and played: a computer that
 * sleeps, or a question from the browser, takes none of it.
 */
export function countDown(
  seconds: number,
  isPaused: () => boolean,
  onTick: (left: number) => void,
  onEnd: () => void,
): () => void {
  let left = seconds * 1000;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    if (!isPaused()) left -= Math.min(now - last, often * 3);
    last = now;
    onTick(Math.max(0, left) / 1000);
    if (left <= 0) {
      clearInterval(timer);
      onEnd();
    }
  }, often);
  return () => clearInterval(timer);
}

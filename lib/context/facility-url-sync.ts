/**
 * Only sync the URL if the original route is still safe to write when the
 * debounce fires. A tab switch can begin after the effect queues this work.
 */
export function scheduleFacilityUrlSync(
  sync: () => void,
  isNavigating: () => boolean,
  delayMs: number,
): () => void {
  const timer = setTimeout(() => {
    if (!isNavigating()) sync();
  }, delayMs);
  return () => clearTimeout(timer);
}

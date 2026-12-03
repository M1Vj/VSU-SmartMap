type MarkerTarget = Readonly<{
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

function containsCenter(bounds: MarkerTarget, target: MarkerTarget): boolean {
  const x = (target.left + target.right) / 2;
  const y = (target.top + target.bottom) / 2;
  return x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
}

function hasVisibleArea(target: MarkerTarget): boolean {
  return target.left < target.right && target.top < target.bottom;
}

/**
 * Return the activated marker and only its immediate peers whose centers can
 * be intercepted. Ignore corner-only overlap and never join distant markers
 * through a chain. Geographic coordinates are not part of hit testing.
 */
export function overlappingMarkerTargetIds(
  targets: readonly MarkerTarget[],
  activatedId: string,
): string[] {
  const source = targets.filter((target) => target.id === activatedId && hasVisibleArea(target));
  if (!source.length) return [];
  const peers = targets.filter((target) =>
    target.id !== activatedId && hasVisibleArea(target) &&
    source.some((part) => containsCenter(part, target) || containsCenter(target, part)),
  ).map((target) => target.id);
  return [activatedId, ...new Set(peers)];
}

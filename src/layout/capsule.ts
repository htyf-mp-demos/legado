/** Window coordinates in React Native logical points. */
export type Rect = { left: number; top: number; right: number; bottom: number };

/** SDK values are already logical. Out-of-window stale layouts must not be rescaled. */
export function normalizeCapsule(raw: Partial<Rect> | null | undefined, window: { width: number; height: number }): Rect | null {
  if (!raw) return null;
  const { left, right, top, bottom } = raw as Rect;
  if (![left, top, right, bottom, window.width, window.height].every(Number.isFinite)
    || left < 0 || top < 0 || right <= left || bottom <= top
    || right > window.width || bottom > window.height) return null;
  return { left, top, right, bottom };
}

/** Restrict only the portion of this row whose touch bounds meet the capsule. */
export function rightBoundaryForElement(el: Pick<Rect, 'top' | 'bottom'> & { left?: number },
  cap: Rect | null, right: number, gap = 10) {
  return cap && el.top < cap.bottom && el.bottom > cap.top &&
    (el.left ?? 0) < cap.right && right > cap.left
    ? Math.min(right, cap.left - gap) : right;
}

/** Header height is independent of the capsule, which occludes only local controls. */
export function headerGeometry(safeTop: number, _cap: Rect | null, width: number) {
  return { top: safeTop, bottom: safeTop + 52, fullWidth: width };
}

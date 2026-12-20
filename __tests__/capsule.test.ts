import { headerGeometry, normalizeCapsule, rightBoundaryForElement } from '../src/layout/capsule';

const w = { width: 390, height: 844 };
const cap = { left: 280, top: 12, right: 370, bottom: 44 };
test.each([1, 3])('uses unscaled logical points at %ix', scale => {
  const window = { ...w, scale };
  expect(normalizeCapsule(cap, window)).toEqual(cap);
  expect(normalizeCapsule({ left: 840, top: 36, right: 1110, bottom: 132 }, window)).toBeNull();
});
test('invalid fallback and rotation keep safe-area geometry independent', () => {
  expect(normalizeCapsule(null, w)).toBeNull();
  expect(normalizeCapsule({ ...cap, left: 380 }, w)).toBeNull();
  expect(normalizeCapsule({ ...cap, bottom: NaN }, w)).toBeNull();
  expect(headerGeometry(20, { ...cap, bottom: 130 }, 390)).toEqual({ top: 20, bottom: 72, fullWidth: 390 });
  expect(headerGeometry(0, null, 844).fullWidth).toBe(844);
});
test('only intersecting title/action groups give up width, with room for 44pt controls', () => {
  const right = rightBoundaryForElement({ top: 8, bottom: 52 }, cap, 378);
  expect(right).toBe(270);
  expect(right - 44 * 2).toBeGreaterThan(0);
  expect(rightBoundaryForElement({ top: 0, bottom: 52 }, cap, 277)).toBe(277);
  expect(rightBoundaryForElement({ top: 0, bottom: 52, left: 371 }, cap, 430)).toBe(430);
  expect(rightBoundaryForElement({ top: 50, bottom: 100 }, cap, 378)).toBe(378);
});

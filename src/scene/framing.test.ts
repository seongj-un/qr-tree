import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { applyFrame, extentOf, flatFrameSnapped, treeFrame, viewQuaternion } from './framing';

/** Where a world point lands in a widthPx x heightPx buffer (y down). */
function pixel(camera: OrthographicCamera, w: number, h: number, x: number, y: number, z: number) {
  const ndc = new Vector3(x, y, z).project(camera);
  return { x: ((ndc.x + 1) / 2) * w, y: ((1 - ndc.y) / 2) * h };
}

describe('flat view', () => {
  const q = viewQuaternion(-90, 90);

  it.each([
    [29, 1440, 634],
    [29, 720, 1044],
    [57, 720, 1044],
    [25, 1001, 667],
    [57, 333, 517],
  ])('puts every module edge of a %i-module code on a pixel (%ix%i)', (n, w, h) => {
    const frame = flatFrameSnapped(n, 4, w, h);
    expect(Number.isInteger(frame.modulePx)).toBe(true);
    expect(frame.modulePx * (n + 8)).toBeLessThanOrEqual(Math.min(w, h));
    const camera = new OrthographicCamera();
    applyFrame(camera, q, frame, w / h);
    for (let k = 0; k <= n; k++) {
      const edge = -n / 2 + k;
      const p = pixel(camera, w, h, edge, 0.55, edge);
      expect(Math.abs(p.x - Math.round(p.x))).toBeLessThan(1e-6);
      expect(Math.abs(p.y - Math.round(p.y))).toBeLessThan(1e-6);
    }
    // At least four modules of background on every side.
    const a = pixel(camera, w, h, -n / 2, 0, -n / 2);
    const b = pixel(camera, w, h, n / 2, 0, n / 2);
    for (const v of [a.x, a.y, b.x, b.y]) {
      expect(v).toBeGreaterThanOrEqual(4 * frame.modulePx - 1e-6);
      expect(v).toBeLessThanOrEqual(Math.max(w, h) - 4 * frame.modulePx + 1e-6);
    }
  });

  it('shows the code turned 90 degrees: module (row 0, col 0) bottom left', () => {
    const n = 29;
    const camera = new OrthographicCamera();
    applyFrame(camera, q, flatFrameSnapped(n, 4, 600, 600), 1);
    // World: column c at x = c - n/2 + 0.5, row r at z = r - n/2 + 0.5.
    const at = (r: number, c: number) =>
      pixel(camera, 600, 600, c - n / 2 + 0.5, 0.55, r - n / 2 + 0.5);
    const origin = at(0, 0);
    const lastCol = at(0, n - 1);
    const lastRow = at(n - 1, 0);
    expect(origin.x).toBeLessThan(300);
    expect(origin.y).toBeGreaterThan(300);
    // Columns run up the screen, rows run right.
    expect(lastCol.y).toBeLessThan(origin.y);
    expect(Math.abs(lastCol.x - origin.x)).toBeLessThan(1e-6);
    expect(lastRow.x).toBeGreaterThan(origin.x);
    expect(Math.abs(lastRow.y - origin.y)).toBeLessThan(1e-6);
  });
});

describe('tree view', () => {
  const q = viewQuaternion(-135, 30);
  const slab = [-10, -0.55, -10, 10, -0.55, -10, -10, -0.55, 10, 10, -0.55, 10];
  const points = [...slab, ...slab.map((v, i) => (i % 3 === 1 ? 20 : v))];

  it('looks down from 30 degrees', () => {
    const forward = new Vector3(0, 0, -1).applyQuaternion(q);
    expect(Math.asin(-forward.y) * (180 / Math.PI)).toBeCloseTo(30, 6);
  });

  it('fills 94% of the limiting side', () => {
    const extent = extentOf(points, q);
    const wide = treeFrame(extent, 2, 0.94);
    expect(wide.size).toBeCloseTo(extent.hh / 0.94);
    expect(wide.cy).toBeCloseTo(extent.cy);
  });

  it('moves the tree down on a tall stage, by 80% of the spare height', () => {
    const extent = extentOf(points, q);
    const tall = treeFrame(extent, 0.5, 0.94);
    const spare = tall.size - extent.hh / 0.94;
    expect(spare).toBeGreaterThan(0);
    expect(tall.cy).toBeCloseTo(extent.cy + spare * 0.8);
    expect(treeFrame(extent, 0.5, 0.94, false).cy).toBeCloseTo(extent.cy);
  });
});

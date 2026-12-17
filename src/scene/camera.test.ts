import { Box3, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { applyView, fitBox, lerpView, topOrientation, treeOrientation } from './camera';

/** Where a world point lands on screen, in normalized device coordinates (-1..1). */
function ndc(camera: OrthographicCamera, x: number, y: number, z: number): Vector3 {
  return new Vector3(x, y, z).project(camera);
}

describe('top view', () => {
  const half = 22.5; // a 37-module symbol plus 4 quiet modules each side
  const box = new Box3(new Vector3(-half, 0, -half), new Vector3(half, 1, half));

  it.each([
    ['landscape', 1440 / 800],
    ['portrait', 360 / 600],
  ])('shows the whole symbol with a margin, unmirrored (%s)', (_name, aspect) => {
    const camera = new OrthographicCamera();
    applyView(camera, fitBox(box, topOrientation(), aspect, 0.06), aspect, 200);
    const topLeft = ndc(camera, -half, 1, -half);
    const bottomRight = ndc(camera, half, 1, half);
    // Row 0 (z = -half) at the top, column 0 (x = -half) on the left.
    expect(topLeft.x).toBeLessThan(0);
    expect(topLeft.y).toBeGreaterThan(0);
    expect(bottomRight.x).toBeGreaterThan(0);
    expect(bottomRight.y).toBeLessThan(0);
    for (const p of [topLeft, bottomRight]) {
      expect(Math.abs(p.x)).toBeLessThan(1);
      expect(Math.abs(p.y)).toBeLessThan(1);
    }
    // The tighter axis is filled up to the margin.
    const fill = Math.max(Math.abs(topLeft.x), Math.abs(topLeft.y));
    expect(fill).toBeCloseTo(1 / 1.06, 3);
    // Square cells stay square.
    expect(Math.abs(topLeft.x) * aspect).toBeCloseTo(Math.abs(topLeft.y), 5);
  });
});

describe('tree view', () => {
  it('keeps every corner of the scene on screen', () => {
    const box = new Box3(new Vector3(-20, 0, -20), new Vector3(20, 35, 20));
    const camera = new OrthographicCamera();
    applyView(camera, fitBox(box, treeOrientation(), 360 / 600, 0.08), 360 / 600, 300);
    for (let i = 0; i < 8; i++) {
      const p = ndc(camera, i & 1 ? 20 : -20, i & 2 ? 35 : 0, i & 4 ? 20 : -20);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });
});

describe('lerpView', () => {
  it('ends exactly on both views', () => {
    const box = new Box3(new Vector3(-10, 0, -10), new Vector3(10, 20, 10));
    const a = fitBox(box, treeOrientation(), 1, 0.08);
    const b = fitBox(box, topOrientation(), 1, 0.06);
    expect(lerpView(a, b, 0).quaternion.angleTo(a.quaternion)).toBeCloseTo(0, 6);
    expect(lerpView(a, b, 1).quaternion.angleTo(b.quaternion)).toBeCloseTo(0, 6);
    expect(lerpView(a, b, 1).halfHeight).toBeCloseTo(b.halfHeight, 9);
  });
});

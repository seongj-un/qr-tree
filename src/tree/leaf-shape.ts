/**
 * The maple leaf card (design handoff, leaf cards, shape maple5): one flat card in the XY plane,
 * tip toward +Y, radius 1, facing +Z. The outline is 24 points, given as [angle from the
 * tip in degrees, radius] for one side and mirrored; a fan from the centre makes 24
 * triangles. Vertex shade 0.86 at the centre, 1.0 on the lobes and 0.94 in the notches,
 * so the instance color reads darker at the leaf's heart.
 */
export const LEAF_OUTLINE: readonly (readonly [number, number])[] = [
  [0, 1.0],
  [10, 0.95],
  [22, 0.62],
  [36, 0.86],
  [50, 0.92],
  [62, 0.8],
  [80, 0.54],
  [98, 0.7],
  [114, 0.74],
  [128, 0.62],
  [148, 0.4],
  [166, 0.32],
  [180, 0.2],
];

/** Widest extent of the outline at scale 1 (fallen leaves are sized by it). */
export const LEAF_SPAN = 1.42;

/** The full outline, [angle, radius] going round once (24 points). */
function outline(): [number, number][] {
  const points: [number, number][] = LEAF_OUTLINE.map(([a, r]) => [a, r]);
  for (let i = LEAF_OUTLINE.length - 2; i >= 1; i--) {
    const [a, r] = LEAF_OUTLINE[i] ?? [0, 0];
    points.push([-a, r]);
  }
  return points;
}

/** The outline as unit XY points (x = sin, y = cos of the angle from the tip). */
export function leafOutlinePoints(): [number, number][] {
  return outline().map(([a, r]) => {
    const t = (a * Math.PI) / 180;
    return [Math.sin(t) * r, Math.cos(t) * r];
  });
}

export interface LeafGeometryData {
  /** xyz per vertex: the centre, then the outline. */
  positions: Float32Array;
  /** Grey shade per vertex, as rgb. */
  colors: Float32Array;
  normals: Float32Array;
  /** Fan triangles from the centre. */
  index: Uint16Array;
}

export function leafGeometryData(): LeafGeometryData {
  const points = outline();
  const count = points.length + 1;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3).fill(0.86, 0, 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) normals[i * 3 + 2] = 1;
  points.forEach(([a, r], k) => {
    const t = (a * Math.PI) / 180;
    const o = (k + 1) * 3;
    positions[o] = Math.sin(t) * r;
    positions[o + 1] = Math.cos(t) * r;
    colors.fill(r > 0.6 ? 1 : 0.94, o, o + 3);
  });
  const index = new Uint16Array(points.length * 3);
  for (let i = 1; i <= points.length; i++) {
    index.set([0, i, (i % points.length) + 1], (i - 1) * 3);
  }
  return { positions, colors, normals, index };
}

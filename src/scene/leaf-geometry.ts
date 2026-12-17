/**
 * The leaf card (design handoff, tree and ground sections; shape `maple5` in scene.js
 * `makeLeafGeometry`). Shared by the tree's crown and the fallen leaves on the ground.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three';

/**
 * One half of a maple-like outline with five rounded lobes: [degrees from the tip,
 * radius]. The other half is its mirror image.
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

/** Widest extent of the card at scale 1: scale a card by `size / LEAF_SPAN` to make it `size` across. */
export const LEAF_SPAN = 1.42;

/** The whole outline, tip first, going round through one half and back up the other. */
export function leafOutlinePoints(): [number, number][] {
  const polar: (readonly [number, number])[] = [...LEAF_OUTLINE];
  for (let i = LEAF_OUTLINE.length - 2; i >= 1; i--) {
    const [angle, radius] = LEAF_OUTLINE[i] as readonly [number, number];
    polar.push([-angle, radius]);
  }
  return polar.map(([angle, radius]) => {
    const a = (angle * Math.PI) / 180;
    return [Math.sin(a) * radius, Math.cos(a) * radius];
  });
}

/**
 * The leaf card in the XY plane, tip toward +Y, radius 1, facing +Z: a triangle fan from
 * the centre. Vertex color 0.86 at the centre, 0.94 at the notches and 1.0 at the lobes
 * gives the reel's darker leaf heart; the instance color multiplies it. Draw it with
 * `vertexColors` and `DoubleSide`.
 */
export function makeLeafGeometry(): BufferGeometry {
  const position = [0, 0, 0];
  const color = [0.86, 0.86, 0.86];
  const normal = [0, 0, 1];
  const points = leafOutlinePoints();
  for (const [x, y] of points) {
    position.push(x, y, 0);
    const shade = Math.hypot(x, y) > 0.6 ? 1 : 0.94;
    color.push(shade, shade, shade);
    normal.push(0, 0, 1);
  }
  const index: number[] = [];
  for (let i = 1; i <= points.length; i++) index.push(0, i, (i % points.length) + 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

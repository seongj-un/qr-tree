/**
 * The leaf card as a three.js geometry (design handoff, tree and ground sections; shape
 * `maple5` in scene.js `makeLeafGeometry`). The tree's crown and the fallen leaves on the
 * ground both draw this one geometry with PartlyFlatMaterial. The outline and the vertex
 * shades live in ../tree/leaf-shape, which has no three.js, so the tree worker and the
 * crown measure use the same card.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import { leafGeometryData } from '../tree/leaf-shape';

/**
 * The leaf card in the XY plane, tip toward +Y, radius 1, facing +Z: a triangle fan from
 * the centre with the darker leaf heart in the vertex colors. Draw it with `vertexColors`
 * and `DoubleSide`.
 */
export function makeLeafGeometry(): BufferGeometry {
  const data = leafGeometryData();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(data.normals, 3));
  geometry.setAttribute('color', new BufferAttribute(data.colors, 3));
  geometry.setIndex(new BufferAttribute(data.index, 1));
  return geometry;
}

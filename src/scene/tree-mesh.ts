/**
 * The tree as two InstancedMeshes (design handoff, tree section): the wood as 6-sided cylinder pieces
 * (cast and receive shadows) and the leaves as maple cards (cast shadows, stay bright:
 * lit color pulled toward the unlit leaf color by `tree.leaf.flatten`).
 *
 * Folding (design handoff, leaf cards while folding): each card falls onto a nearby leaf module, turning
 * flat as it drops and shrinking to nothing at block height, top of the crown first;
 * the wood sinks into the ground. Unfolding plays the same in reverse.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
  type IUniform,
} from 'three';
import { PALETTE, type Hex, type Triple } from '../theme/palette';
import { leafGeometryData } from '../tree/leaf-shape';
import {
  clamp01,
  easeInOutCubic,
  easeInQuad,
  easeOutCubic,
  lerp,
  seg,
  SEGMENTS,
  TREE_HIDDEN_AT,
} from './timeline';
import { LEAF_STRIDE, WOOD_STRIDE, type TreeInstances } from './tree-instances';

const { tileHeight, foldBlockHeight, treeLattice } = PALETTE.voxel;
const LEAF = PALETTE.tree.leaf;

/** The maple card as a geometry (fan of 24 triangles, vertex shade). */
export function leafGeometry(): BufferGeometry {
  const data = leafGeometryData();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(data.normals, 3));
  geometry.setAttribute('color', new BufferAttribute(data.colors, 3));
  geometry.setIndex(new BufferAttribute(data.index, 1));
  return geometry;
}

/**
 * Lambert, then pulled `flatten` of the way toward the unlit color x `albedo`: the cards
 * face the camera, which looks away from the sun, and plain Lambert turns the crown dull.
 */
export class LeafMaterial extends MeshLambertMaterial {
  private readonly flattenUniform: IUniform<number>;
  private readonly albedoUniform: IUniform<number>;

  constructor(flatten: number, albedo: number) {
    super({ color: 0xffffff, vertexColors: true, side: 2 /* DoubleSide */ });
    this.flattenUniform = { value: flatten };
    this.albedoUniform = { value: albedo };
    this.onBeforeCompile = (shader) => {
      shader.uniforms['uLeafFlatten'] = this.flattenUniform;
      shader.uniforms['uLeafAlbedo'] = this.albedoUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          'uniform float uLeafFlatten;\nuniform float uLeafAlbedo;\nvoid main() {',
        )
        .replace(
          '#include <opaque_fragment>',
          '#include <opaque_fragment>\n\tgl_FragColor.rgb = mix( gl_FragColor.rgb, diffuseColor.rgb * uLeafAlbedo, uLeafFlatten );',
        );
    };
  }

  override customProgramCacheKey(): string {
    return 'leaf-flatten-lambert';
  }
}

export class TreeMesh {
  readonly group = new Group();
  readonly leaves: InstancedMesh;
  readonly wood: InstancedMesh;
  /** World y of the top of the standing crown. */
  readonly topY: number;
  private readonly leafGeometry = leafGeometry();
  private readonly woodGeometry = new CylinderGeometry(1, 1, 1, 6, 1, false);
  private readonly leafMaterial = new LeafMaterial(LEAF.flatten, LEAF.albedo);
  private readonly woodMaterial = new MeshLambertMaterial({ color: 0xffffff });
  private readonly leafData: Float32Array;
  private readonly leafTones: Uint8Array;
  private readonly woodData: Float32Array;

  /** `tree` comes from prepareTree, usually built in the worker with the tree itself. */
  constructor(tree: TreeInstances, shades: Triple<Hex>) {
    this.group.name = 'tree';
    this.woodData = tree.wood;
    this.leafData = tree.leaves;
    this.leafTones = tree.tones;
    this.topY = tree.topY;

    const woodCount = tree.woodColor.length;
    this.wood = new InstancedMesh(this.woodGeometry, this.woodMaterial, Math.max(1, woodCount));
    const bark = PALETTE.scene.trunk.map((hex) => new Color(hex));
    tree.woodColor.forEach((band, k) => this.wood.setColorAt(k, bark[band] ?? (bark[0] as Color)));
    this.wood.name = 'tree-wood';
    this.wood.count = woodCount;
    this.wood.castShadow = true;
    this.wood.receiveShadow = PALETTE.light.receiveShadow.wood;
    this.wood.frustumCulled = false;

    const leafCount = tree.tones.length;
    this.leaves = new InstancedMesh(this.leafGeometry, this.leafMaterial, Math.max(1, leafCount));
    this.leaves.name = 'tree-leaves';
    this.leaves.count = leafCount;
    this.leaves.castShadow = true;
    this.leaves.receiveShadow = PALETTE.light.receiveShadow.leaves;
    this.leaves.frustumCulled = false;
    this.setShades(shades);

    this.group.add(this.wood, this.leaves);
    this.setT(0);
  }

  get leafCount(): number {
    return this.leaves.count;
  }

  get instanceCount(): number {
    return this.leaves.count + this.wood.count;
  }

  /** Recolor the leaves (another color or season) without rebuilding anything. */
  setShades(shades: Triple<Hex>): void {
    const palette = shades.map((hex) => new Color(hex));
    for (let i = 0; i < this.leafTones.length; i++) {
      this.leaves.setColorAt(i, palette[this.leafTones[i] ?? 1] as Color);
    }
    if (this.leaves.instanceColor) this.leaves.instanceColor.needsUpdate = true;
  }

  setT(t: number): void {
    this.group.visible = t < TREE_HIDDEN_AT;
    if (!this.group.visible) return;
    const m = new Matrix4();
    const p = new Vector3();
    const q = new Quaternion();
    const qa = new Quaternion();
    const qb = new Quaternion();
    const s = new Vector3();
    const D = this.leafData;
    const fall = seg(t, ...SEGMENTS.leafFall);
    for (let i = 0; i < this.leaves.count; i++) {
      const o = i * LEAF_STRIDE;
      const at = (k: number): number => D[o + k] ?? 0;
      const lp = clamp01((fall - at(12)) / 0.62);
      const across = easeOutCubic(lp);
      p.set(
        lerp(at(0), at(13), across),
        lerp(at(1), foldBlockHeight, easeInQuad(lp)),
        lerp(at(2), at(14), across),
      );
      qa.set(at(3), at(4), at(5), at(6));
      qb.set(at(7), at(8), at(9), at(10));
      q.slerpQuaternions(qa, qb, easeInOutCubic(lp));
      s.setScalar(Math.max(at(11) * (1 - lp ** 4), 1e-4));
      this.leaves.setMatrixAt(i, m.compose(p, q, s));
    }
    this.leaves.instanceMatrix.needsUpdate = true;

    const sink = easeInQuad(seg(t, ...SEGMENTS.wood));
    const keep = Math.max(1 - sink, 1e-4);
    const W = this.woodData;
    for (let i = 0; i < this.wood.count; i++) {
      const o = i * WOOD_STRIDE;
      const at = (k: number): number => W[o + k] ?? 0;
      p.set(at(0), at(1) * (1 - sink), at(2));
      q.set(at(3), at(4), at(5), at(6));
      s.set(at(7) * keep, at(8) * keep, at(9) * keep);
      this.wood.setMatrixAt(i, m.compose(p, q, s));
    }
    this.wood.instanceMatrix.needsUpdate = true;
  }

  /**
   * The top of every standing leaf card (centre raised by its radius) and the crown top,
   * for framing the tree view: every leaf, not a sample, because from 30 degrees up the
   * highest point on screen can be a leaf at the back of the crown.
   */
  framePoints(): number[] {
    const out: number[] = [];
    const D = this.leafData;
    for (let i = 0; i < this.leaves.count; i++) {
      const o = i * LEAF_STRIDE;
      out.push(D[o] ?? 0, (D[o + 1] ?? 0) + (D[o + 11] ?? 0), D[o + 2] ?? 0);
    }
    out.push(0, this.topY, 0);
    return out;
  }

  dispose(): void {
    this.leafGeometry.dispose();
    this.woodGeometry.dispose();
    this.leafMaterial.dispose();
    this.woodMaterial.dispose();
    this.leaves.dispose();
    this.wood.dispose();
  }
}

/**
 * Points that frame the tree view before the tree has grown (generation runs off the main
 * thread): the crown envelope, from the palette, so the ground shows where it will stand.
 */
export function envelopePoints(size: number): number[] {
  const T = PALETTE.tree;
  const v = size / treeLattice;
  const r = (treeLattice * T.envelope.radiusOfSlab + T.leaf.sprig.out[1]) * v;
  const top = (treeLattice * T.heightOfSlab + LEAF.size[1]) * v + tileHeight;
  const out: number[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    out.push(Math.cos(a) * r, top * 0.4, Math.sin(a) * r);
  }
  out.push(0, top, 0);
  return out;
}

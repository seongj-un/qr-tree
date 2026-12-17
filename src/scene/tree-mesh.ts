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
import { CELL, hashText, mulberry32, type Cells } from '../cells';
import { PALETTE, type Hex, type Triple } from '../theme/palette';
import { leafGeometryData } from '../tree/leaf-shape';
import type { TreeModel } from '../tree/types';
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

/** Floats per leaf: standing position 3, standing and flat rotation 4 + 4, size, delay, landing x, z. */
const LEAF_STRIDE = 15;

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
  /** Per wood piece: middle 3, rotation 4, scale 3. */
  private readonly woodData: Float32Array;

  constructor(model: TreeModel, cells: Cells, url: string, shades: Triple<Hex>) {
    this.group.name = 'tree';
    const n = cells.size;
    const half = n / 2;
    const v = n / treeLattice;
    const mx = (c: number): number => c - half + 0.5;

    // Wood: unit cylinders scaled per piece, a little longer so joints never open up.
    const Y = new Vector3(0, 1, 0);
    const a = new Vector3();
    const b = new Vector3();
    const d = new Vector3();
    const q = new Quaternion();
    this.woodData = new Float32Array(model.wood.length * 10);
    this.wood = new InstancedMesh(
      this.woodGeometry,
      this.woodMaterial,
      Math.max(1, model.wood.length),
    );
    const color = new Color();
    model.wood.forEach((w, k) => {
      a.set(w.a[0] * v, w.a[1] * v + tileHeight, w.a[2] * v);
      b.set(w.b[0] * v, w.b[1] * v + tileHeight, w.b[2] * v);
      d.subVectors(b, a);
      const len = d.length();
      q.setFromUnitVectors(Y, d.normalize());
      const o = k * 10;
      this.woodData.set([(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], o);
      this.woodData.set([q.x, q.y, q.z, q.w], o + 3);
      this.woodData.set([w.r * v, len + w.r * v * 0.6, w.r * v], o + 7);
      this.wood.setColorAt(k, color.set(PALETTE.scene.trunk[w.color]));
    });
    this.wood.name = 'tree-wood';
    this.wood.count = model.wood.length;
    this.wood.castShadow = true;
    this.wood.receiveShadow = PALETTE.light.receiveShadow.wood;
    this.wood.frustumCulled = false;

    // Leaves: each lands on a leaf module near below it (design draw order kept).
    const leafCells: number[] = [];
    for (let i = 0; i < n * n; i++) if (cells.kind[i] === CELL.leaf) leafCells.push(i);
    const fr = mulberry32(hashText(`${url}#f`));
    const nearestLeafCell = (x: number, z: number): number | null => {
      const c0 = Math.floor(x + half);
      const r0 = Math.floor(z + half);
      let best: number | null = null;
      let bestDistance = Infinity;
      for (let dr = -3; dr <= 3; dr++) {
        for (let dc = -3; dc <= 3; dc++) {
          const c = c0 + dc;
          const r = r0 + dr;
          if (c < 0 || r < 0 || c >= n || r >= n || cells.kind[r * n + c] !== CELL.leaf) continue;
          const dist = (mx(c) - x) ** 2 + (mx(r) - z) ** 2;
          if (dist < bestDistance) {
            bestDistance = dist;
            best = r * n + c;
          }
        }
      }
      return best ?? leafCells[Math.floor(fr() * leafCells.length)] ?? null;
    };
    let ymax = 1;
    for (const c of model.leaves) ymax = Math.max(ymax, c.y);
    const Z = new Vector3(0, 0, 1);
    const normal = new Vector3();
    const roll = new Quaternion();
    const q0 = new Quaternion();
    const q1 = new Quaternion();
    this.leafData = new Float32Array(model.leaves.length * LEAF_STRIDE);
    this.leafTones = new Uint8Array(model.leaves.length);
    let top = tileHeight;
    model.leaves.forEach((c, k) => {
      roll.setFromAxisAngle(Z, c.roll);
      q0.setFromUnitVectors(Z, normal.set(c.n[0], c.n[1], c.n[2])).multiply(roll);
      q1.setFromUnitVectors(Z, Y).multiply(roll);
      const px = c.x * v;
      const py = c.y * v + tileHeight;
      const pz = c.z * v;
      const target = nearestLeafCell(px, pz);
      const delay = (1 - c.y / ymax) * 0.22 + fr() * 0.12;
      const tx = (target === null ? px : mx(target % n)) + (fr() - 0.5) * 0.6;
      const tz = (target === null ? pz : mx(Math.floor(target / n))) + (fr() - 0.5) * 0.6;
      this.leafData.set(
        [px, py, pz, q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w, c.size * v, delay, tx, tz],
        k * LEAF_STRIDE,
      );
      this.leafTones[k] = c.tone;
      top = Math.max(top, py + c.size * v);
    });
    this.topY = top;
    this.leaves = new InstancedMesh(
      this.leafGeometry,
      this.leafMaterial,
      Math.max(1, model.leaves.length),
    );
    this.leaves.name = 'tree-leaves';
    this.leaves.count = model.leaves.length;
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
      const o = i * 10;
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

/**
 * The tree as two InstancedMeshes: wood (trunk and branches, which receive shadows) and
 * leaves (every leaf voxel in one mesh with per-instance colors, which cast shadows but
 * stay bright). The leaf mesh takes any number of voxels, so a denser generator only
 * changes the instance count.
 *
 * Folding (design handoff, "전환"): each leaf drops onto the nearest leaf module and
 * shrinks away, top of the tree first; wood sinks into the ground.
 */
import { BoxGeometry, Color, Group, InstancedMesh, MeshLambertMaterial } from 'three';
import { CELL, hashText, mulberry32, type Cells } from '../cells';
import { PALETTE, type Hex, type Triple } from '../theme/palette';
import type { TreeModel, Voxel } from '../tree/types';
import { clamp01, easeInQuad, easeOutCubic, lerp, seg, SEGMENTS, TREE_HIDDEN_AT } from './timeline';

const { tileHeight, foldBlockHeight } = PALETTE.voxel;

/** Leaf tone (0 lit, 1 base, 2 shade) from the generator's per-voxel shade value. */
export function leafTone(voxel: Voxel): 0 | 1 | 2 {
  if (voxel.kind === 'blossom') return 0;
  return voxel.shade >= 0.62 ? 0 : voxel.shade < 0.2 ? 2 : 1;
}

/** Bark: root, then alternating bands every `barkBand` voxels; branches in the light band. */
function woodColor(voxel: Voxel): Hex {
  const [lightBand, baseBand, root] = PALETTE.scene.trunk;
  if (voxel.kind !== 'trunk') return lightBand;
  if (voxel.y < 2) return root;
  return Math.floor(voxel.y / 2) % 2 ? baseBand : lightBand;
}

export interface TreeMeshOptions {
  /** Leaf voxel height as a share of its width (the design's flat leaves use 0.72). */
  leafHeight?: number;
}

export class TreeMesh {
  readonly group = new Group();
  readonly leaves: InstancedMesh;
  readonly wood: InstancedMesh;
  private readonly geometry = new BoxGeometry(1, 1, 1);
  private readonly leafMaterial = new MeshLambertMaterial({ color: 0xffffff });
  private readonly woodMaterial = new MeshLambertMaterial({ color: 0xffffff });
  /** Per leaf: standing x, y, z, landing x, z, delay. */
  private readonly leafData: Float32Array;
  private readonly leafTones: Uint8Array;
  /** Per wood voxel: standing x, y, z. */
  private readonly woodData: Float32Array;
  private readonly unit: number;
  private readonly leafHeight: number;
  /** World y of the top of the standing tree. */
  readonly topY: number;

  constructor(
    model: TreeModel,
    cells: Cells,
    url: string,
    shades: Triple<Hex>,
    options: TreeMeshOptions = {},
  ) {
    this.group.name = 'tree';
    this.unit = model.unit;
    this.leafHeight = options.leafHeight ?? 1;
    const leafVoxels = model.voxels.filter((v) => v.kind === 'leaf' || v.kind === 'blossom');
    // Trunk and branches; the generator's ground tufts give way to the grass modules.
    const woodVoxels = model.voxels.filter((v) => v.kind === 'trunk' || v.kind === 'branch');
    const u = this.unit;
    const world = (v: Voxel): [number, number, number] => [
      v.x * u,
      tileHeight + (v.y + 0.5) * u,
      v.z * u,
    ];

    let top = 0;
    for (const v of model.voxels) top = Math.max(top, v.y);
    this.topY = tileHeight + (top + 1) * u;

    const n = cells.size;
    const leafCells: number[] = [];
    for (let i = 0; i < n * n; i++) if (cells.kind[i] === CELL.leaf) leafCells.push(i);
    const rand = mulberry32(hashText(`${url}#fall`));
    const nearestLeafCell = (x: number, z: number): number | null => {
      const c0 = Math.floor(x + n / 2);
      const r0 = Math.floor(z + n / 2);
      let best: number | null = null;
      let bestDistance = Infinity;
      for (let dr = -3; dr <= 3; dr++) {
        for (let dc = -3; dc <= 3; dc++) {
          const c = c0 + dc;
          const r = r0 + dr;
          if (c < 0 || r < 0 || c >= n || r >= n || cells.kind[r * n + c] !== CELL.leaf) continue;
          const d = (c - n / 2 + 0.5 - x) ** 2 + (r - n / 2 + 0.5 - z) ** 2;
          if (d < bestDistance) {
            bestDistance = d;
            best = r * n + c;
          }
        }
      }
      return best ?? leafCells[Math.floor(rand() * leafCells.length)] ?? null;
    };

    this.leafData = new Float32Array(leafVoxels.length * 6);
    this.leafTones = new Uint8Array(leafVoxels.length);
    leafVoxels.forEach((v, i) => {
      const [x, y, z] = world(v);
      const target = nearestLeafCell(x, z);
      const delay = (1 - v.y / Math.max(1, top)) * 0.22 + rand() * 0.12;
      const jitterX = (rand() - 0.5) * 0.6;
      const jitterZ = (rand() - 0.5) * 0.6;
      const o = i * 6;
      this.leafData[o] = x;
      this.leafData[o + 1] = y;
      this.leafData[o + 2] = z;
      this.leafData[o + 3] = target === null ? x * 0.3 : (target % n) - n / 2 + 0.5 + jitterX;
      this.leafData[o + 4] =
        target === null ? z * 0.3 : Math.floor(target / n) - n / 2 + 0.5 + jitterZ;
      this.leafData[o + 5] = delay;
      this.leafTones[i] = leafTone(v);
    });

    this.woodData = new Float32Array(woodVoxels.length * 3);
    woodVoxels.forEach((v, i) => this.woodData.set(world(v), i * 3));

    this.leaves = new InstancedMesh(
      this.geometry,
      this.leafMaterial,
      Math.max(1, leafVoxels.length),
    );
    this.leaves.name = 'tree-leaves';
    this.leaves.count = leafVoxels.length;
    this.leaves.castShadow = true;
    this.leaves.receiveShadow = PALETTE.light.receiveShadow.leaves;
    this.leaves.frustumCulled = false;
    this.setShades(shades);

    this.wood = new InstancedMesh(this.geometry, this.woodMaterial, Math.max(1, woodVoxels.length));
    this.wood.name = 'tree-wood';
    this.wood.count = woodVoxels.length;
    this.wood.castShadow = true;
    this.wood.receiveShadow = PALETTE.light.receiveShadow.wood;
    this.wood.frustumCulled = false;
    const color = new Color();
    woodVoxels.forEach((v, i) => this.wood.setColorAt(i, color.set(woodColor(v))));

    this.group.add(this.wood, this.leaves);
    this.setT(0);
  }

  get leafCount(): number {
    return this.leaves.count;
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
    const u = this.unit;
    const fall = seg(t, ...SEGMENTS.leafFall);
    const leaves = this.leaves.instanceMatrix.array;
    for (let i = 0; i < this.leaves.count; i++) {
      const o = i * 6;
      const p = clamp01((fall - (this.leafData[o + 5] ?? 0)) / 0.62);
      const across = easeOutCubic(p);
      const scale = Math.max(1 - p ** 4, 1e-4) * u;
      writeMatrix(
        leaves,
        i,
        scale,
        scale * this.leafHeight,
        lerp(this.leafData[o] ?? 0, this.leafData[o + 3] ?? 0, across),
        lerp(this.leafData[o + 1] ?? 0, foldBlockHeight, easeInQuad(p)),
        lerp(this.leafData[o + 2] ?? 0, this.leafData[o + 4] ?? 0, across),
      );
    }
    this.leaves.instanceMatrix.needsUpdate = true;

    const sink = easeInQuad(seg(t, ...SEGMENTS.wood));
    const wood = this.wood.instanceMatrix.array;
    const scale = Math.max(1 - sink, 1e-4) * u;
    for (let i = 0; i < this.wood.count; i++) {
      const o = i * 3;
      writeMatrix(
        wood,
        i,
        scale,
        scale,
        this.woodData[o] ?? 0,
        (this.woodData[o + 1] ?? 0) * (1 - sink),
        this.woodData[o + 2] ?? 0,
      );
    }
    this.wood.instanceMatrix.needsUpdate = true;
  }

  /**
   * The top face center of every standing leaf, for framing the tree view. Every leaf,
   * not a sample: from 30 degrees up, the highest point on screen is a leaf at the back
   * of the crown, which a sample can miss (the crown touched the stage edge).
   */
  framePoints(): number[] {
    const out: number[] = [];
    const half = (this.unit * this.leafHeight) / 2;
    for (let i = 0; i < this.leafData.length / 6; i++) {
      out.push(
        this.leafData[i * 6] ?? 0,
        (this.leafData[i * 6 + 1] ?? 0) + half,
        this.leafData[i * 6 + 2] ?? 0,
      );
    }
    out.push(0, this.topY, 0);
    return out;
  }

  dispose(): void {
    this.geometry.dispose();
    this.leafMaterial.dispose();
    this.woodMaterial.dispose();
    this.leaves.dispose();
    this.wood.dispose();
  }
}

/** Scale (sxz, sy) and translation, no rotation, written straight into a matrix array. */
function writeMatrix(
  array: { [index: number]: number },
  index: number,
  sxz: number,
  sy: number,
  x: number,
  y: number,
  z: number,
): void {
  const o = index * 16;
  array[o] = sxz;
  array[o + 1] = 0;
  array[o + 2] = 0;
  array[o + 3] = 0;
  array[o + 4] = 0;
  array[o + 5] = sy;
  array[o + 6] = 0;
  array[o + 7] = 0;
  array[o + 8] = 0;
  array[o + 9] = 0;
  array[o + 10] = sxz;
  array[o + 11] = 0;
  array[o + 12] = x;
  array[o + 13] = y;
  array[o + 14] = z;
  array[o + 15] = 1;
}

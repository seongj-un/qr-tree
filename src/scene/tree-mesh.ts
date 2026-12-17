import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshLambertMaterial,
  Vector3,
} from 'three';
import { VOXEL_KINDS, type TreeModel, type VoxelKind } from '../tree/types';
import type { Hex, TreeColors } from '../theme/palette';

/** Placeholder fold motion until Apollo-Jun's storyboard; change here. */
export const FOLD = {
  /** Share of the fold over which voxel start times are spread (top first, trunk last). */
  stagger: 0.55,
  /** How far voxels are drawn towards the trunk axis by the end of their fold. */
  pullIn: 0.6,
  /** Darkest shade variation applied on top of the kind color. */
  shadeFloor: 0.84,
} as const;

interface KindLayer {
  mesh: InstancedMesh;
  material: MeshLambertMaterial;
  /** Standing position (x, y, z) and fold delay per instance. */
  base: Float32Array;
  total: number;
}

/**
 * The tree as one InstancedMesh per voxel kind. Colors, density and visibility per
 * kind change without regenerating the tree; `setFold` drives the fold animation.
 */
export class TreeMesh {
  readonly group = new Group();
  private readonly layers = new Map<VoxelKind, KindLayer>();
  private readonly geometry = new BoxGeometry(1, 1, 1);
  private readonly density = new Map<VoxelKind, number>();
  private fold = 0;

  constructor(
    private readonly model: TreeModel,
    colors: TreeColors,
    /** World y of the top of the ground blocks. */
    private readonly groundTop: number,
  ) {
    this.group.name = 'tree';
    const shade = new Color();
    const height = Math.max(1, model.stats.height);
    for (const kind of VOXEL_KINDS) {
      const voxels = model.voxels.filter((v) => v.kind === kind);
      if (voxels.length === 0) continue;
      const material = new MeshLambertMaterial({ color: colors[kind] });
      const mesh = new InstancedMesh(this.geometry, material, voxels.length);
      mesh.name = `tree-${kind}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Instances move during the fold; the standing bounds are not kept up to date.
      mesh.frustumCulled = false;
      const base = new Float32Array(voxels.length * 4);
      voxels.forEach((v, i) => {
        base[i * 4] = v.x;
        base[i * 4 + 1] = v.y;
        base[i * 4 + 2] = v.z;
        // Top of the tree folds first, the base of the trunk last.
        base[i * 4 + 3] = (1 - v.y / height) * FOLD.stagger;
        const s = FOLD.shadeFloor + (1 - FOLD.shadeFloor) * v.shade;
        mesh.setColorAt(i, shade.setRGB(s, s, s));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.layers.set(kind, { mesh, material, base, total: voxels.length });
      this.group.add(mesh);
    }
    this.setFold(0);
  }

  setKindColor(kind: VoxelKind, color: Hex): void {
    this.layers.get(kind)?.material.color.set(color);
  }

  /** Show the share `d` (0-1) of a kind's voxels, lowest rank first. */
  setDensity(kind: VoxelKind, d: number): void {
    const layer = this.layers.get(kind);
    if (!layer) return;
    const value = Math.min(1, Math.max(0, d));
    this.density.set(kind, value);
    layer.mesh.count = Math.round(layer.total * value);
  }

  setKindVisible(kind: VoxelKind, visible: boolean): void {
    const layer = this.layers.get(kind);
    if (layer) layer.mesh.visible = visible;
  }

  /** 0 = standing, 1 = folded away; nothing of the tree is drawn at 1. */
  setFold(amount: number): void {
    const f = Math.min(1, Math.max(0, amount));
    this.fold = f;
    this.group.visible = f < 1;
    if (f >= 1) return;
    const unit = this.model.unit;
    for (const layer of this.layers.values()) {
      const array = layer.mesh.instanceMatrix.array;
      for (let i = 0; i < layer.total; i++) {
        const x = layer.base[i * 4] ?? 0;
        const y = layer.base[i * 4 + 1] ?? 0;
        const z = layer.base[i * 4 + 2] ?? 0;
        const delay = layer.base[i * 4 + 3] ?? 0;
        const local = Math.min(1, Math.max(0, (f - delay) / (1 - FOLD.stagger)));
        const p = local * local * (3 - 2 * local);
        const scale = unit * (1 - p);
        const pull = 1 - FOLD.pullIn * p;
        const o = i * 16;
        array[o] = scale;
        array[o + 1] = 0;
        array[o + 2] = 0;
        array[o + 3] = 0;
        array[o + 4] = 0;
        array[o + 5] = scale;
        array[o + 6] = 0;
        array[o + 7] = 0;
        array[o + 8] = 0;
        array[o + 9] = 0;
        array[o + 10] = scale;
        array[o + 11] = 0;
        array[o + 12] = x * unit * pull;
        // Sink towards the ground while shrinking.
        array[o + 13] = this.groundTop + (y + 0.5) * unit * (1 - p);
        array[o + 14] = z * unit * pull;
        array[o + 15] = 1;
      }
      layer.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  get folded(): number {
    return this.fold;
  }

  /** World-space top of the standing tree. */
  get topY(): number {
    return this.groundTop + this.model.stats.height * this.model.unit;
  }

  /** World-space bounds of the standing tree, for framing. */
  bounds(): Box3 {
    const box = new Box3();
    const u = this.model.unit;
    for (const v of this.model.voxels) {
      box.expandByPoint(new Vector3((v.x - 0.5) * u, this.groundTop + v.y * u, (v.z - 0.5) * u));
      box.expandByPoint(
        new Vector3((v.x + 0.5) * u, this.groundTop + (v.y + 1) * u, (v.z + 0.5) * u),
      );
    }
    return box;
  }

  dispose(): void {
    this.geometry.dispose();
    for (const layer of this.layers.values()) {
      layer.material.dispose();
      layer.mesh.dispose();
    }
    this.layers.clear();
  }
}

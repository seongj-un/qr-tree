/**
 * Grass on the grass modules (finder patterns and the edge band) and the fallen leaves
 * or petals around the trunk (design handoff, ground and grass section, palette
 * version 6; scene.js `makeBlades`, `makeBladeGeometry`, `makeFallen`).
 */
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { CELL, hashText, mulberry32, type Cells } from '../cells';
import { PALETTE, type Hex, type SeasonPalette, type Triple } from '../theme/palette';
import { LEAF_SPAN } from '../tree/leaf-shape';
import { makeLeafGeometry } from './leaf-geometry';
import { PartlyFlatMaterial } from './partly-flat-material';
import { easeInQuad, easeOutCubic, lerp, seg, SEGMENTS } from './timeline';

const { tileHeight, foldBlockHeight } = PALETTE.voxel;
const UP = new Vector3(0, 1, 0);

export interface Blade {
  x: number;
  z: number;
  /** Height and base width, in modules. */
  h: number;
  w: number;
  /** Horizontal axis the blade tilts about: it leans toward its offset from the module centre. */
  axis: readonly [number, number, number];
  tilt: number;
  /** Turn about the vertical axis, so the crossed cards face every way. */
  yaw: number;
  color: Hex;
  tipColor: Hex;
}

/**
 * 7-9 blades per grass module, seeded by the link. Each leans outward from the module
 * centre (0.22-0.55 rad), so a module reads as a tuft and the finder rings stay
 * readable. The random draws follow scene.js `makeBlades` in order.
 */
export function makeBlades(cells: Cells, url: string, season: SeasonPalette): Blade[] {
  const G = PALETTE.grass;
  const { blades: colors, tip, tipShare, tipLight } = season.grass;
  const rand = mulberry32(hashText(`${url}#grass`));
  const n = cells.size;
  const out: Blade[] = [];
  for (let i = 0; i < n * n; i++) {
    if (cells.kind[i] !== CELL.grass) continue;
    const cx = (i % n) - n / 2 + 0.5;
    const cz = Math.floor(i / n) - n / 2 + 0.5;
    const count = G.perModule[0] + Math.floor(rand() * (G.perModule[1] - G.perModule[0] + 1));
    for (let k = 0; k < count; k++) {
      const ox = (rand() - 0.5) * G.spread;
      const oz = (rand() - 0.5) * G.spread;
      const dir = Math.atan2(oz, ox) + (rand() - 0.5) * 0.8;
      // No draw when the season has no pink tips, as in the design.
      const pink = tip !== null && rand() < tipShare;
      const h = lerp(G.height[0], G.height[1], rand());
      const w = lerp(G.width[0], G.width[1], rand());
      const tilt = lerp(G.lean[0], G.lean[1], rand());
      const yaw = rand() * Math.PI;
      const color = colors[Math.floor(rand() * colors.length)] ?? colors[0];
      out.push({
        x: cx + ox,
        z: cz + oz,
        h,
        w,
        axis: [Math.sin(dir), 0, -Math.cos(dir)],
        tilt,
        yaw,
        color,
        tipColor: pink && tip ? tip : tipLight,
      });
    }
  }
  return out;
}

/**
 * A blade: two triangles crossed at 90 degrees (base 1 wide, apex at height 1), split at
 * `tipFrom` into the lower trapezoid and the tip, so the tip can take its own instance
 * color. Normals point up, so every blade is lit like the ground it grows from; vertex
 * color 0.8 at the base and 1.0 from the split up darkens the foot a little.
 */
export function makeBladeGeometry(tipFrom: number): [BufferGeometry, BufferGeometry] {
  const hw = 0.5 * (1 - tipFrom);
  const part = (corners: readonly (readonly [number, number, number])[]): BufferGeometry => {
    const position: number[] = [];
    const color: number[] = [];
    const normal: number[] = [];
    const index: number[] = [];
    for (const turn of [0, Math.PI / 2]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const base = position.length / 3;
      for (const [x, y, shade] of corners) {
        position.push(x * c, y, -x * s);
        color.push(shade, shade, shade);
        normal.push(0, 1, 0);
      }
      if (corners.length === 4) index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else index.push(base, base + 1, base + 2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
    geometry.setIndex(index);
    return geometry;
  };
  const lower = part([
    [-0.5, 0, 0.8],
    [0.5, 0, 0.8],
    [hw, tipFrom, 1],
    [-hw, tipFrom, 1],
  ]);
  const tip = part([
    [-hw, tipFrom, 1],
    [hw, tipFrom, 1],
    [0, 1, 1],
  ]);
  return [lower, tip];
}

export class Grass {
  /** Lower parts and tips, one InstancedMesh each, sharing one matrix per blade. */
  readonly mesh = new Group();
  private readonly lower: InstancedMesh;
  private readonly tips: InstancedMesh;
  private readonly geometries: [BufferGeometry, BufferGeometry];
  private readonly material = new PartlyFlatMaterial(PALETTE.grass, {
    color: 0xffffff,
    vertexColors: true,
    side: DoubleSide,
  });
  private readonly blades: Blade[];

  constructor(cells: Cells, url: string, season: SeasonPalette) {
    this.blades = makeBlades(cells, url, season);
    this.geometries = makeBladeGeometry(PALETTE.grass.tipFrom);
    const size = Math.max(1, this.blades.length);
    this.lower = new InstancedMesh(this.geometries[0], this.material, size);
    this.tips = new InstancedMesh(this.geometries[1], this.material, size);
    const color = new Color();
    this.blades.forEach((blade, k) => {
      this.lower.setColorAt(k, color.set(blade.color));
      this.tips.setColorAt(k, color.set(blade.tipColor));
    });
    for (const part of [this.lower, this.tips]) {
      part.count = this.blades.length;
      part.castShadow = true;
      part.receiveShadow = PALETTE.light.receiveShadow.grass;
      part.frustumCulled = false;
    }
    this.lower.name = 'grass';
    this.tips.name = 'grass-tips';
    this.mesh.name = 'grass';
    this.mesh.add(this.lower, this.tips);
    this.setT(0);
  }

  get count(): number {
    return this.blades.length;
  }

  /** Blades straighten and press down into their rising blocks (t 0.12-0.5). */
  setT(t: number): void {
    const down = easeInQuad(seg(t, ...SEGMENTS.grass));
    const base = lerp(tileHeight, foldBlockHeight, easeOutCubic(seg(t, ...SEGMENTS.rise)));
    const m = new Matrix4();
    const q = new Quaternion();
    const turn = new Quaternion();
    const axis = new Vector3();
    const p = new Vector3();
    const s = new Vector3();
    this.blades.forEach((b, k) => {
      q.setFromAxisAngle(axis.set(...b.axis), b.tilt * (1 - down));
      q.multiply(turn.setFromAxisAngle(UP, b.yaw));
      p.set(b.x, base, b.z);
      s.set(b.w, Math.max(b.h * (1 - down), 1e-4), b.w);
      m.compose(p, q, s);
      this.lower.setMatrixAt(k, m);
      this.tips.setMatrixAt(k, m);
    });
    this.lower.instanceMatrix.needsUpdate = true;
    this.tips.instanceMatrix.needsUpdate = true;
    this.mesh.visible = down < 1 && this.blades.length > 0;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.material.dispose();
    this.lower.dispose();
    this.tips.dispose();
  }
}

export interface FallenLeaf {
  x: number;
  z: number;
  /** Width across, in modules. */
  size: number;
  yaw: number;
  /** Which of the leaf color's two lighter shades. */
  tone: 0 | 1;
}

/**
 * The leaf card lying flat around the trunk, `size` modules across (0.7-1.0 in spring
 * and autumn, 0.6-0.9 in summer). Leaves too close to the slab edge are dropped before
 * their size is drawn, as in scene.js `makeFallen`.
 */
export function makeFallen(size: number, url: string, season: SeasonPalette): FallenLeaf[] {
  const rand = mulberry32(hashText(`${url}#fallen`));
  const { count, radiusOfSlab, size: range } = season.fallen;
  const half = size / 2;
  const out: FallenLeaf[] = [];
  for (let k = 0; k < count; k++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * size * radiusOfSlab;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.abs(x) > half - 0.6 || Math.abs(z) > half - 0.6) continue;
    const across = lerp(range[0], range[1], rand());
    const yaw = rand() * Math.PI * 2;
    const tone = rand() < 0.5 ? 0 : 1;
    out.push({ x, z, size: across, yaw, tone });
  }
  return out;
}

export class Fallen {
  readonly mesh: InstancedMesh;
  private readonly geometry = makeLeafGeometry();
  private readonly material = new PartlyFlatMaterial(PALETTE.tree.leaf, {
    color: 0xffffff,
    vertexColors: true,
    side: DoubleSide,
  });
  private readonly leaves: FallenLeaf[];
  /** Each card turned to lie flat (its face up), then about the vertical axis. */
  private readonly turns: Quaternion[];

  /** Leaf cards on the ground around the trunk, in the leaf color's lit tones. */
  constructor(size: number, url: string, season: SeasonPalette, shades: Triple<Hex>) {
    this.leaves = makeFallen(size, url, season);
    const lie = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), UP);
    this.turns = this.leaves.map((leaf) =>
      new Quaternion().setFromAxisAngle(UP, leaf.yaw).multiply(lie),
    );
    this.mesh = new InstancedMesh(this.geometry, this.material, Math.max(1, this.leaves.length));
    this.mesh.name = 'fallen';
    this.mesh.count = this.leaves.length;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = PALETTE.light.receiveShadow.fallen;
    this.mesh.frustumCulled = false;
    this.setShades(shades);
    this.setT(0);
  }

  get count(): number {
    return this.leaves.length;
  }

  setShades(shades: Triple<Hex>): void {
    const lit = new Color(shades[0]);
    const base = new Color(shades[1]);
    this.leaves.forEach((leaf, k) => this.mesh.setColorAt(k, leaf.tone === 0 ? lit : base));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Leaves shrink away at the start of the fold (t 0-0.3). */
  setT(t: number): void {
    const gone = easeInQuad(seg(t, ...SEGMENTS.fallen));
    const m = new Matrix4();
    const p = new Vector3();
    const s = new Vector3();
    this.leaves.forEach((leaf, k) => {
      p.set(leaf.x, tileHeight + 0.02, leaf.z);
      s.setScalar(Math.max((leaf.size / LEAF_SPAN) * (1 - gone), 1e-4));
      this.mesh.setMatrixAt(k, m.compose(p, this.turns[k] as Quaternion, s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = gone < 1 && this.leaves.length > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

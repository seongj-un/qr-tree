/**
 * Grass on the grass modules (finder patterns and the edge band) and the fallen leaves
 * or petals around the trunk (design handoff, "땅과 풀"). One InstancedMesh each.
 */
import {
  BoxGeometry,
  Color,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { CELL, hashText, mulberry32, type Cells } from '../cells';
import { PALETTE, type Hex, type SeasonPalette, type Triple } from '../theme/palette';
import { easeInQuad, easeOutCubic, lerp, seg, SEGMENTS } from './timeline';

const { tileHeight, foldBlockHeight } = PALETTE.voxel;

interface Blade {
  x: number;
  z: number;
  h: number;
  w: number;
  rx: number;
  rz: number;
}

export class Grass {
  readonly mesh: InstancedMesh;
  private readonly geometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private readonly material = new MeshLambertMaterial({ color: 0xffffff });
  private readonly blades: Blade[] = [];

  /** 11-14 blades per grass module, 0.8-1.75 high, leaning up to 0.3 rad; seeded by link. */
  constructor(cells: Cells, url: string, season: SeasonPalette) {
    const n = cells.size;
    const rand = mulberry32(hashText(`${url}#grass`));
    const colors: Hex[] = [];
    const { blades, tip, tipShare } = season.grass;
    for (let i = 0; i < n * n; i++) {
      if (cells.kind[i] !== CELL.grass) continue;
      const x = (i % n) - n / 2 + 0.5;
      const z = Math.floor(i / n) - n / 2 + 0.5;
      const count = 11 + Math.floor(rand() * 4);
      for (let k = 0; k < count; k++) {
        const pink = tip !== null && rand() < tipShare;
        this.blades.push({
          x: x + (rand() - 0.5) * 0.86,
          z: z + (rand() - 0.5) * 0.86,
          h: 0.8 + rand() * 0.95,
          w: 0.13 + rand() * 0.07,
          rx: (rand() - 0.5) * 0.6,
          rz: (rand() - 0.5) * 0.6,
        });
        colors.push(pink && tip ? tip : (blades[Math.floor(rand() * blades.length)] ?? blades[0]));
      }
    }
    this.mesh = new InstancedMesh(this.geometry, this.material, Math.max(1, this.blades.length));
    this.mesh.name = 'grass';
    this.mesh.count = this.blades.length;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = PALETTE.light.receiveShadow.grass;
    this.mesh.frustumCulled = false;
    const color = new Color();
    colors.forEach((hex, k) => this.mesh.setColorAt(k, color.set(hex)));
    this.setT(0);
  }

  get count(): number {
    return this.blades.length;
  }

  /** Blades lie down into their rising blocks (t 0.12-0.5). */
  setT(t: number): void {
    const down = easeInQuad(seg(t, ...SEGMENTS.grass));
    const base = lerp(tileHeight, foldBlockHeight, easeOutCubic(seg(t, ...SEGMENTS.rise)));
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    this.blades.forEach((b, k) => {
      e.set(b.rx * (1 - down), 0, b.rz * (1 - down));
      q.setFromEuler(e);
      p.set(b.x, base, b.z);
      s.set(b.w, Math.max(b.h * (1 - down), 1e-4), b.w);
      this.mesh.setMatrixAt(k, m.compose(p, q, s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = down < 1 && this.blades.length > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

interface Plate {
  x: number;
  z: number;
  s: number;
  yaw: number;
  tone: 0 | 1;
}

export class Fallen {
  readonly mesh: InstancedMesh;
  private readonly geometry = new BoxGeometry(1, 0.06, 1);
  private readonly material = new MeshLambertMaterial({ color: 0xffffff });
  private readonly plates: Plate[] = [];

  /** Flat plates around the trunk, about one module wide, in the leaf color's lit tones. */
  constructor(size: number, url: string, season: SeasonPalette, shades: Triple<Hex>) {
    const rand = mulberry32(hashText(`${url}#fallen`));
    const { count, radiusOfSlab, size: range } = season.fallen;
    const half = size / 2;
    for (let k = 0; k < count; k++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * size * radiusOfSlab;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = lerp(range[0], range[1], rand());
      const yaw = rand() * Math.PI;
      const tone = rand() < 0.5 ? 0 : 1;
      if (Math.abs(x) > half - 0.6 || Math.abs(z) > half - 0.6) continue;
      this.plates.push({ x, z, s, yaw, tone });
    }
    this.mesh = new InstancedMesh(this.geometry, this.material, Math.max(1, this.plates.length));
    this.mesh.name = 'fallen';
    this.mesh.count = this.plates.length;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = PALETTE.light.receiveShadow.fallen;
    this.mesh.frustumCulled = false;
    this.setShades(shades);
    this.setT(0);
  }

  get count(): number {
    return this.plates.length;
  }

  setShades(shades: Triple<Hex>): void {
    const lit = new Color(shades[0]);
    const base = new Color(shades[1]);
    this.plates.forEach((plate, k) => this.mesh.setColorAt(k, plate.tone === 0 ? lit : base));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** Plates shrink away at the start of the fold (t 0-0.3). */
  setT(t: number): void {
    const gone = easeInQuad(seg(t, ...SEGMENTS.fallen));
    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const p = new Vector3();
    const s = new Vector3();
    this.plates.forEach((plate, k) => {
      e.set(0, plate.yaw, 0);
      q.setFromEuler(e);
      p.set(plate.x, tileHeight + 0.02, plate.z);
      const size = Math.max(plate.s * (1 - gone), 1e-4);
      s.set(size, 1, size);
      this.mesh.setMatrixAt(k, m.compose(p, q, s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = gone < 1 && this.plates.length > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

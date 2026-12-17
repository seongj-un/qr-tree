/**
 * The QR slab: one tile per module on a thin slab (design handoff, "땅과 풀"). There is
 * no quiet zone in 3D; the flat view leaves the page background around the code.
 *
 * In the tree view every tile is 0.06 high in `tileLight` or `tileDark`. Folding raises
 * dark tiles into 0.55 blocks and turns every tile to its flat color; with `uFlat` at 1
 * the canvas shows those palette colors exactly.
 */
import { BoxGeometry, Color, Group, InstancedMesh, Mesh, MeshLambertMaterial } from 'three';
import { CELL, flatColorAt, mulberry32, hashText, type Cells } from '../cells';
import { PALETTE, type FlatColors } from '../theme/palette';
import { FlattenableMaterial } from './flat-material';
import { clamp01, easeInOutCubic, easeOutCubic, lerp, seg, SEGMENTS } from './timeline';

const { slabThickness, tileHeight, foldBlockHeight } = PALETTE.voxel;

export class Board {
  readonly group = new Group();
  readonly material = new FlattenableMaterial({ color: 0xffffff });
  /** Modules per side; the board spans -size/2..size/2 on x and z. */
  readonly size: number;
  private readonly tiles: InstancedMesh;
  private readonly slab: Mesh;
  private readonly geometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private readonly slabGeometry: BoxGeometry;
  private readonly slabMaterial = new MeshLambertMaterial({ color: PALETTE.scene.slabSide });
  private readonly base: Color[];
  private flat: Color[] = [];
  private readonly delay: Float32Array;
  private t = 0;

  constructor(
    private readonly cells: Cells,
    url: string,
    colors: FlatColors,
  ) {
    const n = cells.size;
    this.size = n;
    this.group.name = 'board';

    this.slabGeometry = new BoxGeometry(n, slabThickness, n);
    this.slab = new Mesh(this.slabGeometry, this.slabMaterial);
    this.slab.position.y = -slabThickness / 2;
    this.slab.receiveShadow = PALETTE.light.receiveShadow.slab;
    this.slab.castShadow = true;

    this.tiles = new InstancedMesh(this.geometry, this.material, n * n);
    this.tiles.name = 'tiles';
    this.tiles.receiveShadow = PALETTE.light.receiveShadow.tiles;
    this.tiles.castShadow = true;
    this.tiles.frustumCulled = false;

    const light = new Color(PALETTE.scene.tileLight);
    const dark = new Color(PALETTE.scene.tileDark);
    const rand = mulberry32(hashText(`${url}#tiles`));
    this.base = [];
    this.delay = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) {
      this.base.push(cells.kind[i] === CELL.light ? light : dark);
      this.delay[i] = rand() * 0.12;
    }
    this.setFlatColors(colors);
    this.group.add(this.slab, this.tiles);
  }

  /** New flat colors (another season or color); the tiles follow at once. */
  setFlatColors(colors: FlatColors): void {
    const cache = new Map<string, Color>();
    this.flat = Array.from({ length: this.cells.kind.length }, (_, i) => {
      const hex = flatColorAt(this.cells, i, colors);
      let color = cache.get(hex);
      if (!color) {
        color = new Color(hex);
        cache.set(hex, color);
      }
      return color;
    });
    this.setT(this.t);
  }

  setT(t: number): void {
    this.t = t;
    const n = this.size;
    const rise = easeOutCubic(seg(t, ...SEGMENTS.rise));
    const lightAmount = seg(t, 0.6, 1);
    const matrix = this.tiles.instanceMatrix.array;
    const colors = this.tiles.instanceColor?.array;
    const mixed = new Color();
    for (let i = 0; i < n * n; i++) {
      const isLight = this.cells.kind[i] === CELL.light;
      const delay = this.delay[i] ?? 0;
      const height = isLight
        ? tileHeight
        : lerp(tileHeight, foldBlockHeight, clamp01((rise - delay) / (1 - delay)));
      const o = i * 16;
      matrix.fill(0, o, o + 16);
      matrix[o] = 1;
      matrix[o + 5] = height;
      matrix[o + 10] = 1;
      matrix[o + 12] = (i % n) - n / 2 + 0.5;
      matrix[o + 14] = Math.floor(i / n) - n / 2 + 0.5;
      matrix[o + 15] = 1;

      const [a, b] = SEGMENTS.tileColor;
      const amount = isLight ? lightAmount : easeInOutCubic(seg(t, a + delay, b + delay));
      const base = this.base[i] as Color;
      const flat = this.flat[i] as Color;
      // Exactly the flat color at the end, not a float-rounded mix.
      const color = amount >= 1 ? flat : amount <= 0 ? base : mixed.copy(base).lerp(flat, amount);
      if (colors) {
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      } else {
        this.tiles.setColorAt(i, color);
      }
    }
    this.tiles.instanceMatrix.needsUpdate = true;
    if (this.tiles.instanceColor) this.tiles.instanceColor.needsUpdate = true;
    this.material.flat = easeInOutCubic(seg(t, ...SEGMENTS.flat));
  }

  /** Corners of the slab, for framing the tree view (y from the slab bottom to grass height). */
  framePoints(top: number): number[] {
    const h = this.size / 2;
    const out: number[] = [];
    for (const x of [-h, h])
      for (const z of [-h, h]) for (const y of [-slabThickness, top]) out.push(x, y, z);
    return out;
  }

  dispose(): void {
    this.geometry.dispose();
    this.slabGeometry.dispose();
    this.material.dispose();
    this.slabMaterial.dispose();
    this.tiles.dispose();
  }
}

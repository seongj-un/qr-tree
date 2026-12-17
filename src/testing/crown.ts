/**
 * The design's crown acceptance check (tools/measure_tree.py, fix 6) on a tree mask drawn
 * the way tools/preview_tree.mjs draws it: tree camera, orthographic, 1080 x 700 px, the
 * slab 600 px wide, leaves 255, wood 128, slab 64, background 0, depth-tested.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three';
import { PALETTE } from '../theme/palette';
import { leafGeometryData } from '../tree/leaf-shape';
import type { TreeModel } from '../tree/types';

export const MASK_W = 1080;
export const MASK_H = 700;
const SLAB_PX = 600;
const CROWN_ROWS = 360;

type Tri = [Vector3, Vector3, Vector3, number];

/** Draw the mask of `model` on a slab of `size` modules (preview_tree.mjs with MASK, SLABPX=600). */
export function crownMask(model: TreeModel, size: number): Uint8Array {
  const V = PALETTE.voxel;
  const v = size / V.treeLattice;
  const C = PALETTE.camera.tree;
  const cq = new Quaternion().setFromEuler(
    new Euler((-C.elevationDeg * Math.PI) / 180, (C.azimuthDeg * Math.PI) / 180, 0, 'YXZ'),
  );
  const view = new Matrix4().makeRotationFromQuaternion(cq).invert();
  const tris: Tri[] = [];
  const push = (geometry: BufferGeometry, matrix: Matrix4, value: number): void => {
    const pos = geometry.getAttribute('position');
    const index = geometry.getIndex();
    if (!index) return;
    const points: Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      points.push(
        new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(matrix).applyMatrix4(view),
      );
    }
    for (let i = 0; i < index.count; i += 3) {
      const a = points[index.getX(i)];
      const b = points[index.getX(i + 1)];
      const c = points[index.getX(i + 2)];
      if (a && b && c) tris.push([a, b, c, value]);
    }
  };
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const box = new BoxGeometry(1, 1, 1);
  push(
    box,
    m.compose(
      p.set(0, -V.slabThickness / 2 + V.tileHeight / 2, 0),
      q.identity(),
      s.set(size, V.slabThickness + V.tileHeight, size),
    ),
    64,
  );
  const cylinder = new CylinderGeometry(1, 1, 1, 6, 1, false);
  const Y = new Vector3(0, 1, 0);
  for (const w of model.wood) {
    const a = new Vector3(w.a[0] * v, w.a[1] * v + V.tileHeight, w.a[2] * v);
    const b = new Vector3(w.b[0] * v, w.b[1] * v + V.tileHeight, w.b[2] * v);
    const d = new Vector3().subVectors(b, a);
    const len = d.length();
    push(
      cylinder,
      m.compose(
        a.clone().add(b).multiplyScalar(0.5),
        new Quaternion().setFromUnitVectors(Y, d.normalize()),
        s.set(w.r * v, len + w.r * v * 0.6, w.r * v),
      ),
      128,
    );
  }
  const leaf = leafGeometryData();
  const leafPos = leaf.positions;
  const Z = new Vector3(0, 0, 1);
  const n = new Vector3();
  const leafPoints: Vector3[] = [];
  for (let i = 0; i < leafPos.length; i += 3) {
    leafPoints.push(new Vector3(leafPos[i], leafPos[i + 1], leafPos[i + 2]));
  }
  for (const c of model.leaves) {
    const qq = new Quaternion()
      .setFromUnitVectors(Z, n.set(c.n[0], c.n[1], c.n[2]))
      .multiply(new Quaternion().setFromAxisAngle(Z, c.roll));
    m.compose(p.set(c.x * v, c.y * v + V.tileHeight, c.z * v), qq, s.setScalar(c.size * v));
    const pts = leafPoints.map((pt) => pt.clone().applyMatrix4(m).applyMatrix4(view));
    for (let i = 0; i < leaf.index.length; i += 3) {
      const a = pts[leaf.index[i] ?? 0];
      const b = pts[leaf.index[i + 1] ?? 0];
      const cc = pts[leaf.index[i + 2] ?? 0];
      if (a && b && cc) tris.push([a, b, cc, 255]);
    }
  }
  box.dispose();
  cylinder.dispose();

  let y0 = Infinity;
  let y1 = -Infinity;
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const [a, b, c] of tris) {
    for (const pt of [a, b, c]) {
      x0 = Math.min(x0, pt.x);
      x1 = Math.max(x1, pt.x);
      y0 = Math.min(y0, pt.y);
      y1 = Math.max(y1, pt.y);
    }
  }
  const scale = SLAB_PX / (size * Math.SQRT2);
  const ox = MASK_W / 2 - ((x0 + x1) / 2) * scale;
  const oy = MASK_H - 40 + y0 * scale;
  const W = MASK_W;
  const H = MASK_H;
  const depth = new Float32Array(W * H).fill(-1e9);
  const mask = new Uint8Array(W * H);
  for (const [A, B, Cc, value] of tris) {
    const ax = ox + A.x * scale;
    const ay = oy - A.y * scale;
    const bx = ox + B.x * scale;
    const by = oy - B.y * scale;
    const cx = ox + Cc.x * scale;
    const cy = oy - Cc.y * scale;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) continue;
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const miny = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = miny; y <= maxy; y++) {
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * A.z + w1 * B.z + w2 * Cc.z;
        const k = y * W + x;
        if (z <= (depth[k] ?? -1e9)) continue;
        depth[k] = z;
        mask[k] = value;
      }
    }
  }
  return mask;
}

export interface CrownMetrics {
  components: number;
  gap: number;
  crack: number;
  holes: number;
  outline: number;
  wood: number;
  width: number;
  slabPx: number;
  crownPx: number;
}

/** The acceptance rules (measure_tree.py CRIT), on the rounded values it prints. */
export const CROWN_RULES: Readonly<
  Record<keyof Omit<CrownMetrics, 'slabPx' | 'crownPx'>, (v: number) => boolean>
> = {
  components: (v) => v === 1,
  gap: (v) => v <= 0.1,
  crack: (v) => v <= 0.2,
  holes: (v) => v >= 0.03 && v <= 0.05,
  outline: (v) => v >= 8,
  wood: (v) => v >= 0.008,
  width: (v) => v >= 0.62 && v <= 0.72,
};

/** PIL MaxFilter/MinFilter(size): square window, edge pixels replicated. */
function rankFilter(src: Uint8Array, W: number, H: number, size: number, max: boolean): Uint8Array {
  const r = (size - 1) / 2;
  const tmp = new Uint8Array(W * H);
  const out = new Uint8Array(W * H);
  const pick = max ? Math.max : Math.min;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let best = max ? 0 : 255;
      for (let d = -r; d <= r; d++) {
        const xx = Math.min(W - 1, Math.max(0, x + d));
        best = pick(best, src[y * W + xx] ?? 0);
      }
      tmp[y * W + x] = best;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let best = max ? 0 : 255;
      for (let d = -r; d <= r; d++) {
        const yy = Math.min(H - 1, Math.max(0, y + d));
        best = pick(best, tmp[yy * W + x] ?? 0);
      }
      out[y * W + x] = best;
    }
  }
  return out;
}

const closing = (m: Uint8Array, W: number, H: number, size: number): Uint8Array =>
  rankFilter(rankFilter(m, W, H, size, true), W, H, size, false);

/** 4-connected regions of cells where `on(s)`: their sizes and bounding-box heights. */
function regions(W: number, H: number, on: Uint8Array): { n: number; h: number }[] {
  const seen = new Uint8Array(W * H);
  const out: { n: number; h: number }[] = [];
  for (let s0 = 0; s0 < W * H; s0++) {
    if (!on[s0] || seen[s0]) continue;
    seen[s0] = 1;
    const stack = [s0];
    let n = 0;
    let ya = H;
    let yb = -1;
    while (stack.length) {
      const c = stack.pop() as number;
      n++;
      const x = c % W;
      const y = (c / W) | 0;
      ya = Math.min(ya, y);
      yb = Math.max(yb, y);
      for (const t of [c - W, c + W, x ? c - 1 : -1, x < W - 1 ? c + 1 : -1]) {
        if (t >= 0 && t < W * H && on[t] && !seen[t]) {
          seen[t] = 1;
          stack.push(t);
        }
      }
    }
    out.push({ n, h: yb - ya + 1 });
  }
  return out;
}

const round = (x: number, digits: number): number => Number(x.toFixed(digits));

/** measure_tree.py `metrics`, same definitions and rounding. */
export function measureCrown(mask: Uint8Array, W = MASK_W, H = MASK_H): CrownMetrics {
  let slab = 0;
  for (let y = 0; y < H; y++) {
    let a = -1;
    let b = -1;
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) {
        if (a < 0) a = x;
        b = x;
      }
    }
    if (a >= 0) slab = Math.max(slab, b - a + 1);
  }
  const leaf = new Uint8Array(W * H);
  const tree = new Uint8Array(W * H);
  for (let s = 0; s < W * H; s++) {
    leaf[s] = mask[s] === 255 ? 255 : 0;
    tree[s] = (mask[s] ?? 0) >= 128 ? 255 : 0;
  }
  // 7 width: crown rows, columns with 5+ leaf pixels.
  let first = -1;
  let last = -1;
  for (let x = 0; x < W; x++) {
    let count = 0;
    for (let y = 0; y < CROWN_ROWS; y++) if (leaf[y * W + x]) count++;
    if (count >= 5) {
      if (first < 0) first = x;
      last = x;
    }
  }
  const crownPx = first >= 0 ? last - first : 0;
  // 1 parts, 2-3 gaps and cracks: whole image, tree closed 7 px.
  const closedTree = closing(tree, W, H, 7);
  const parts = regions(W, H, closedTree).filter((r) => r.n >= 40).length;
  const inside = new Uint8Array(W * H);
  for (let x = 0; x < W; x++) {
    let top = -1;
    let bot = -1;
    for (let y = 0; y < H; y++) {
      if (leaf[y * W + x]) {
        if (top < 0) top = y;
        bot = y;
      }
    }
    if (top < 0) continue;
    for (let y = top + 1; y < bot; y++) if (!closedTree[y * W + x]) inside[y * W + x] = 1;
  }
  const gaps = regions(W, H, inside);
  const gapDiameter = Math.max(0, ...gaps.map((g) => 2 * Math.sqrt(g.n / Math.PI)));
  const crackHeight = Math.max(0, ...gaps.map((g) => g.h));
  // 4-6: crown rows, leaf closed 3 px.
  const crownLeaf = leaf.slice(0, W * CROWN_ROWS);
  const cl = closing(crownLeaf, W, CROWN_ROWS, 3);
  let span = 0;
  let holes = 0;
  let wood = 0;
  let area = 0;
  for (let y = 0; y < CROWN_ROWS; y++) {
    let a = -1;
    let b = -1;
    let count = 0;
    for (let x = 0; x < W; x++) {
      if (cl[y * W + x] === 255) {
        count++;
        if (a < 0) a = x;
        b = x;
      }
    }
    area += count;
    if (count < 5) continue;
    span += b - a + 1;
    holes += b - a + 1 - count;
    for (let x = a; x <= b; x++) if (mask[y * W + x] === 128) wood++;
  }
  let edge = 0;
  for (let y = 1; y < CROWN_ROWS - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const s = y * W + x;
      if (cl[s] !== 255) continue;
      if (!cl[s - 1] || !cl[s + 1] || !cl[s - W] || !cl[s + W]) edge++;
    }
  }
  return {
    components: parts,
    gap: crownPx ? round(gapDiameter / crownPx, 3) : 9,
    crack: crownPx ? round(crackHeight / crownPx, 3) : 9,
    holes: span ? round(holes / span, 4) : 0,
    outline: area ? round(edge / Math.sqrt(area), 2) : 0,
    wood: span ? round(wood / span, 4) : 0,
    width: slab ? round(crownPx / slab, 3) : 0,
    slabPx: slab,
    crownPx,
  };
}

/**
 * Everything the tree meshes need, as flat typed arrays in world units: standing pose,
 * folded pose and landing spot of every leaf card, and the transform of every wood piece.
 * Built where the tree is grown (the worker), so when the tree arrives the page only hands
 * the arrays to two InstancedMeshes; the arrays move across with postMessage (transferred,
 * not copied).
 */
import { CELL, hashText, mulberry32 } from '../cells';
import { PALETTE } from '../theme/palette';
import type { TreeModel } from '../tree/types';

const { tileHeight, treeLattice } = PALETTE.voxel;

/** Floats per leaf: standing position 3, standing and flat rotation 4 + 4, size, delay, landing x, z. */
export const LEAF_STRIDE = 15;
/** Floats per wood piece: middle 3, rotation 4, scale 3. */
export const WOOD_STRIDE = 10;

/** The part of the QR cells the leaves land on. */
export interface LandingCells {
  readonly size: number;
  /** Row-major CELL values. */
  readonly kind: ArrayLike<number>;
}

export interface TreeInstances {
  /** WOOD_STRIDE floats per wood piece. */
  readonly wood: Float32Array;
  /** Bark band per wood piece (index into palette scene.trunk). */
  readonly woodColor: Uint8Array;
  /** LEAF_STRIDE floats per leaf card. */
  readonly leaves: Float32Array;
  /** Shade per leaf card (index into the leaf option's shades). */
  readonly tones: Uint8Array;
  /** World y of the top of the standing crown. */
  readonly topY: number;
}

type Quat = [x: number, y: number, z: number, w: number];

/**
 * The shortest rotation taking unit vector `from` to unit vector `to` (three.js
 * Quaternion.setFromUnitVectors). Written out so the worker does not load three.js.
 */
function fromUnitVectors(
  fx: number,
  fy: number,
  fz: number,
  tx: number,
  ty: number,
  tz: number,
): Quat {
  const r = fx * tx + fy * ty + fz * tz + 1;
  let q: Quat;
  if (r < Number.EPSILON) {
    q = Math.abs(fx) > Math.abs(fz) ? [-fy, fx, 0, 0] : [0, -fz, fy, 0];
  } else {
    q = [fy * tz - fz * ty, fz * tx - fx * tz, fx * ty - fy * tx, r];
  }
  const l = Math.hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** a x b (three.js Quaternion.multiplyQuaternions). */
function multiply(a: Quat, b: Quat): Quat {
  return [
    a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1],
    a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
    a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function prepareTree(model: TreeModel, cells: LandingCells, url: string): TreeInstances {
  const n = cells.size;
  const half = n / 2;
  const v = n / treeLattice;
  const mx = (c: number): number => c - half + 0.5;

  // Wood: unit cylinders scaled per piece, a little longer so joints never open up.
  const wood = new Float32Array(model.wood.length * WOOD_STRIDE);
  const woodColor = new Uint8Array(model.wood.length);
  model.wood.forEach((w, k) => {
    const a = [w.a[0] * v, w.a[1] * v + tileHeight, w.a[2] * v] as const;
    const b = [w.b[0] * v, w.b[1] * v + tileHeight, w.b[2] * v] as const;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    const q = fromUnitVectors(
      0,
      1,
      0,
      (b[0] - a[0]) / len,
      (b[1] - a[1]) / len,
      (b[2] - a[2]) / len,
    );
    const o = k * WOOD_STRIDE;
    wood[o] = (a[0] + b[0]) / 2;
    wood[o + 1] = (a[1] + b[1]) / 2;
    wood[o + 2] = (a[2] + b[2]) / 2;
    wood.set(q, o + 3);
    wood[o + 7] = w.r * v;
    wood[o + 8] = len + w.r * v * 0.6;
    wood[o + 9] = w.r * v;
    woodColor[k] = w.color;
  });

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
  const leaves = new Float32Array(model.leaves.length * LEAF_STRIDE);
  const tones = new Uint8Array(model.leaves.length);
  let top = tileHeight;
  model.leaves.forEach((c, k) => {
    // Roll about the card's own axis (Z), then turn Z to the normal (standing) or up (folded).
    const roll: Quat = [0, 0, Math.sin(c.roll / 2), Math.cos(c.roll / 2)];
    const q0 = multiply(fromUnitVectors(0, 0, 1, c.n[0], c.n[1], c.n[2]), roll);
    const q1 = multiply(fromUnitVectors(0, 0, 1, 0, 1, 0), roll);
    const px = c.x * v;
    const py = c.y * v + tileHeight;
    const pz = c.z * v;
    const target = nearestLeafCell(px, pz);
    const delay = (1 - c.y / ymax) * 0.22 + fr() * 0.12;
    const tx = (target === null ? px : mx(target % n)) + (fr() - 0.5) * 0.6;
    const tz = (target === null ? pz : mx(Math.floor(target / n))) + (fr() - 0.5) * 0.6;
    const o = k * LEAF_STRIDE;
    leaves[o] = px;
    leaves[o + 1] = py;
    leaves[o + 2] = pz;
    leaves.set(q0, o + 3);
    leaves.set(q1, o + 7);
    leaves[o + 11] = c.size * v;
    leaves[o + 12] = delay;
    leaves[o + 13] = tx;
    leaves[o + 14] = tz;
    tones[k] = c.tone;
    top = Math.max(top, py + c.size * v);
  });
  return { wood, woodColor, leaves, tones, topY: top };
}

/** The buffers to transfer with postMessage. */
export function transferables(tree: TreeInstances): ArrayBuffer[] {
  return [tree.wood.buffer, tree.woodColor.buffer, tree.leaves.buffer, tree.tones.buffer].filter(
    (buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer,
  );
}

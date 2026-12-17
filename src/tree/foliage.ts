/**
 * Leaf cards on the surface of one crown volume (design handoff, leaf card placement, fix 6),
 * ported from the design prototype with the same random draws in the same order:
 * 1. paint the clusters on a coarse grid, close the volume, fill each column, trim to the
 *    crown outline, carve the trunk window, keep the largest part;
 * 2. cards on the outer two cell layers, facing a blend of the outward normal and the
 *    tree camera, with low-frequency gaps away from the silhouette; a share of the outer
 *    cards (sprigs) stand far off the surface, clamped near the crown outline;
 * 3. cards in front of the branches; sprigs that float loose on screen are pulled back or
 *    dropped;
 * 4. in screen space (the tree camera is fixed): fill big pockets, open branch windows,
 *    see-through holes and bites in the outline, and fill pockets once more only if a hole
 *    joined one over the limits.
 */
import type { DesignPalette } from '../theme/palette';
import { leafOutlinePoints } from './leaf-shape';
import type { Noise3 } from './noise';
import { clamp01, lerp, norm, type Cluster, type Skeleton } from './skeleton';
import type { LeafCard, Vec3, WoodPiece, WoodTag } from './types';

type Card = { -readonly [K in keyof LeafCard]: LeafCard[K] };

const num = (a: ArrayLike<number>, i: number): number => a[i] ?? 0;

/** Binary closing with a 3x3 box (max then min filter; outside counts as empty). */
function close1(m: Uint8Array, W: number, H: number): Uint8Array {
  const pass = (src: Uint8Array, grow: boolean): Uint8Array => {
    const a = new Uint8Array(W * H);
    const b = new Uint8Array(W * H);
    for (let iy = 0; iy < H; iy++) {
      for (let ix = 0; ix < W; ix++) {
        const s = iy * W + ix;
        const l = ix > 0 ? num(src, s - 1) : 0;
        const r = ix < W - 1 ? num(src, s + 1) : 0;
        a[s] = grow ? num(src, s) | l | r : num(src, s) & l & r;
      }
    }
    for (let iy = 0; iy < H; iy++) {
      for (let ix = 0; ix < W; ix++) {
        const s = iy * W + ix;
        const up = iy > 0 ? num(a, s - W) : 0;
        const dn = iy < H - 1 ? num(a, s + W) : 0;
        b[s] = grow ? num(a, s) | up | dn : num(a, s) & up & dn;
      }
    }
    return b;
  };
  return pass(pass(m, true), false);
}

export function placeLeaves(
  pal: DesignPalette,
  sk: Skeleton,
  lr: () => number,
  noise: Noise3,
  density: number,
): LeafCard[] {
  const T = pal.tree;
  const F = T.leaf;
  const E = T.envelope;
  const L = pal.voxel.treeLattice;
  const { wood, clusters, H, maxR, bottomY, crownR } = sk;
  const R2 = ([a, b]: readonly [number, number]): number => a + (b - a) * lr();
  const camAz = (pal.camera.tree.azimuthDeg * Math.PI) / 180;
  const camEl = (pal.camera.tree.elevationDeg * Math.PI) / 180;
  const toCam: Vec3 = [
    Math.cos(camEl) * Math.sin(camAz),
    Math.sin(camEl),
    Math.cos(camEl) * Math.cos(camAz),
  ];
  const right = norm([toCam[2], 0, -toCam[0]]);
  const up: Vec3 = [
    -Math.sin(camEl) * Math.sin(camAz),
    Math.cos(camEl),
    -Math.sin(camEl) * Math.cos(camAz),
  ];
  const toScreen = (q: Vec3): [number, number] => [
    q[0] * right[0] + q[2] * right[2],
    q[0] * up[0] + q[1] * up[1] + q[2] * up[2],
  ];
  const dotCam = (q: Vec3): number => q[0] * toCam[0] + q[1] * toCam[1] + q[2] * toCam[2];

  // Trunk window: no leaves between the camera and the lower trunk (screen space).
  const windowH = H * F.window.height * Math.cos(camEl);
  const windowW = L * F.window.halfWidth;
  const inWindow = (p: Vec3): boolean => {
    if (p[0] * toCam[0] + p[2] * toCam[2] <= 0) return false;
    const side = Math.abs(p[0] * right[0] + p[2] * right[2]);
    const sy = p[0] * up[0] + p[1] * up[1] + p[2] * up[2];
    if (sy >= windowH * 1.5 || side >= windowW * 1.5) return false;
    const wob = 1 + noise(p[0] * 0.3 + 7.1, p[1] * 0.3, p[2] * 0.3) * 0.5;
    return sy < windowH * wob && side < windowW * wob;
  };

  // ---- 1. the crown volume ----
  const cs = F.grid.cell;
  const gx = Math.ceil((maxR + F.edge + 2 * cs) / cs);
  const gy = Math.ceil((H + 2 * cs) / cs);
  const NX = 2 * gx + 1;
  const NY = gy + 1;
  const NZ = NX;
  const SJ = NX * NZ;
  const at = (i: number, j: number, k: number): number => (j * NZ + k) * NX + i;
  const cx = (i: number): number => (i - gx) * cs;
  const cy = (j: number): number => j * cs;
  const cz = (k: number): number => (k - gx) * cs;
  const camXZ = norm([toCam[0], 0, toCam[2]]);
  const minY = (x: number, z: number): number =>
    lerp(bottomY, H * E.frontBottomShare, clamp01((x * camXZ[0] + z * camXZ[2]) / (maxR * 0.6)));
  const inOutline = (x: number, y: number, z: number): boolean =>
    y >= minY(x, z) && y <= H && Math.hypot(x, z) <= crownR(y) + F.edge;

  let vol = paintClusters(clusters, F.shellScale, cs, gx, NX, NY, NZ, inOutline, cx, cy, cz);
  for (const grow of [true, false]) {
    for (const axisIndex of [0, 1, 2] as const) {
      vol = boxPass(vol, axisIndex, F.grid.close, grow, NX, NY, NZ);
    }
  }
  if (F.grid.fillColumns) {
    for (let k = 0; k < NZ; k++) {
      for (let i = 0; i < NX; i++) {
        let lo = -1;
        let hi = -1;
        for (let j = 0; j < NY; j++) {
          if (vol[at(i, j, k)]) {
            if (lo < 0) lo = j;
            hi = j;
          }
        }
        for (let j = lo + 1; j < hi; j++) vol[at(i, j, k)] = 1;
      }
    }
  }
  for (let j = 0; j < NY; j++) {
    for (let k = 0; k < NZ; k++) {
      for (let i = 0; i < NX; i++) {
        const s = at(i, j, k);
        if (!vol[s]) continue;
        const q: Vec3 = [cx(i), cy(j), cz(k)];
        if (!inOutline(q[0], q[1], q[2]) || inWindow(q)) vol[s] = 0;
      }
    }
  }
  keepLargestPart(vol, NX, NY, NZ);
  const occ = (i: number, j: number, k: number): boolean =>
    i >= 0 && j >= 0 && k >= 0 && i < NX && j < NY && k < NZ && vol[at(i, j, k)] === 1;
  // Layer 1: filled cells with an empty 6-neighbour; layer 2: filled cells next to layer 1.
  const layer = new Uint8Array(vol.length);
  for (let s = 0; s < vol.length; s++) {
    if (
      vol[s] &&
      !(vol[s + 1] && vol[s - 1] && vol[s + SJ] && vol[s - SJ] && vol[s + NX] && vol[s - NX])
    ) {
      layer[s] = 1;
    }
  }
  for (let s = 0; s < vol.length; s++) {
    if (
      vol[s] &&
      !layer[s] &&
      (layer[s + 1] === 1 ||
        layer[s - 1] === 1 ||
        layer[s + SJ] === 1 ||
        layer[s - SJ] === 1 ||
        layer[s + NX] === 1 ||
        layer[s - NX] === 1)
    ) {
      layer[s] = 2;
    }
  }

  // Projected silhouette (1 lattice unit per pixel) for the "near the edge" tests.
  const SR = Math.ceil(maxR + H) + 4;
  const SWD = 2 * SR + 1;
  const scr = new Uint8Array(SWD * SWD);
  const scrAt = (x: number, y: number): number => (Math.round(y) + SR) * SWD + Math.round(x) + SR;
  let sx0 = 0;
  let sy0 = 0;
  let sn = 0;
  for (let s = 0; s < vol.length; s++) {
    if (layer[s] !== 1) continue;
    const i = s % NX;
    const k = ((s / NX) | 0) % NZ;
    const j = (s / SJ) | 0;
    const [x, y] = toScreen([cx(i), cy(j), cz(k)]);
    sx0 += x;
    sy0 += y;
    sn++;
    const c0 = scrAt(x, y);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) scr[c0 + b * SWD + a] = 1;
  }
  const sc = [sx0 / Math.max(1, sn), sy0 / Math.max(1, sn)] as const;
  const nearEdgeXY = (x: number, y: number, mg: number): boolean => {
    const dx = x - sc[0];
    const dy = y - sc[1];
    const l = Math.hypot(dx, dy) || 1;
    const tx = x + (dx / l) * mg;
    const ty = y + (dy / l) * mg;
    if (Math.abs(tx) >= SR || Math.abs(ty) >= SR) return true;
    return !scr[scrAt(tx, ty)];
  };
  const edgeMargin = T.gapEdge * maxR;

  // ---- 2. cards on the surface ----
  const offsets = new Int32Array(125);
  const oa = new Int8Array(125);
  const ob = new Int8Array(125);
  const oc = new Int8Array(125);
  {
    let n = 0;
    for (let a = -2; a <= 2; a++) {
      for (let b = -2; b <= 2; b++) {
        for (let c = -2; c <= 2; c++) {
          oa[n] = a;
          ob[n] = b;
          oc[n] = c;
          offsets[n] = b * SJ + c * NX + a;
          n++;
        }
      }
    }
  }
  const normalAt = (s0: number): Vec3 => {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let n = 0; n < 125; n++) {
      if (vol[s0 + (offsets[n] ?? 0)]) {
        nx -= oa[n] ?? 0;
        ny -= ob[n] ?? 0;
        nz -= oc[n] ?? 0;
      }
    }
    return norm([nx, ny + 1e-6, nz]);
  };
  const leaves: Card[] = [];
  /** Sprig cards and the outward direction they were pushed along. */
  const sprigDir = new Map<Card, Vec3>();
  const facing = (o: Vec3 | null, jn: Vec3, jitter: number): Vec3 =>
    norm(
      [0, 1, 2].map(
        (a) =>
          (o ? (o[a] ?? 0) * F.outward : 0) +
          (toCam[a] ?? 0) * F.face +
          (a === 1 ? F.lift : 0) +
          (jn[a] ?? 0) * jitter,
      ) as Vec3,
    );
  for (let j = 0; j < NY; j++) {
    for (let k = 0; k < NZ; k++) {
      for (let i = 0; i < NX; i++) {
        const s0 = at(i, j, k);
        const L1 = layer[s0];
        if (!L1) continue;
        const o = normalAt(s0);
        const per = (L1 === 1 ? F.perCell[0] : F.perCell[1]) * density;
        const n = Math.floor(per) + (lr() < per % 1 ? 1 : 0);
        for (let m = 0; m < n; m++) {
          const p: Vec3 = [
            cx(i) + (lr() - 0.5) * cs,
            cy(j) + (lr() - 0.5) * cs,
            cz(k) + (lr() - 0.5) * cs,
          ];
          const jn: Vec3 = [lr() - 0.5, lr() - 0.5, lr() - 0.5];
          const roll = lr() * Math.PI * 2;
          const size = R2(F.size);
          const cj = lr();
          const [px, py] = toScreen(p);
          if (
            !nearEdgeXY(px, py, edgeMargin) &&
            noise(p[0] * 0.11 + 31.7, p[1] * 0.11, p[2] * 0.11) < -T.gapNoise
          ) {
            continue;
          }
          // Outer cards stand off the volume; a share (sprigs) much further, for a ragged
          // edge, but never more than `sprig.maxOver` past the crown outline.
          let sprig: Vec3 | null = null;
          if (L1 === 1) {
            const isSprig = lr() < F.sprig.share;
            const out = isSprig ? R2(F.sprig.out) : R2(F.pushOut);
            p[0] += o[0] * out;
            p[1] += o[1] * out;
            p[2] += o[2] * out;
            if (isSprig) {
              sprig = o;
              const lim = crownR(Math.min(H, Math.max(0, p[1]))) + F.sprig.maxOver;
              const hr = Math.hypot(p[0], p[2]);
              if (hr > lim) {
                p[0] *= lim / hr;
                p[2] *= lim / hr;
              }
            }
          }
          if (inWindow(p)) continue;
          const yrel = o[1] + (cj - 0.5) * 0.5;
          const tone = yrel > F.lightAbove ? 0 : yrel < F.shadeBelow && cj < 0.8 ? 2 : 1;
          const card: Card = {
            x: p[0],
            y: p[1],
            z: p[2],
            n: facing(o, jn, F.jitter),
            roll,
            size,
            tone,
          };
          if (sprig) sprigDir.set(card, sprig);
          leaves.push(card);
        }
      }
    }
  }

  // ---- screen raster of cards (and wood as occluders) ----
  const unit = leafOutlinePoints();
  const NU = unit.length;
  // Screen outline and depth per card, cached; delete the outline after moving a card.
  const polyCache = new WeakMap<Card, Float64Array>();
  const depthCache = new WeakMap<Card, number>();
  const cardPoly = (c: Card): Float64Array => {
    const hit = polyCache.get(c);
    if (hit) return hit;
    // Roll about Z, then the shortest rotation from Z to the normal (Rodrigues).
    const n = c.n;
    const cr = Math.cos(c.roll);
    const sr = Math.sin(c.roll);
    const k = 1 / Math.max(1e-6, 1 + n[2]);
    const out = new Float64Array(NU * 2);
    for (let u = 0; u < NU; u++) {
      const [ux, uy] = unit[u] ?? [0, 0];
      const px = (ux * cr - uy * sr) * c.size;
      const py = (ux * sr + uy * cr) * c.size;
      const v0 = -n[1];
      const v1 = n[0];
      const vp = v0 * px + v1 * py;
      const qx = c.x + px * n[2] + v0 * vp * k;
      const qy = c.y + py * n[2] + v1 * vp * k;
      const qz = c.z + v0 * py - v1 * px;
      out[2 * u] = qx * right[0] + qz * right[2];
      out[2 * u + 1] = qx * up[0] + qy * up[1] + qz * up[2];
    }
    polyCache.set(c, out);
    depthCache.set(c, c.x * toCam[0] + c.y * toCam[1] + c.z * toCam[2]);
    return out;
  };
  const depthOf = (c: Card): number => {
    const d = depthCache.get(c);
    if (d !== undefined) return d;
    cardPoly(c);
    return depthCache.get(c) ?? 0;
  };
  const cardGrid = (cards: Card[], res: number, woodTags: readonly WoodTag[]): CardGrid =>
    makeCardGrid(cards, res, woodTags, wood, cardPoly, depthOf, toScreen, dotCam);

  // ---- 3. cards in front of the branches ----
  for (const w of wood) {
    if (w.tag === 'trunk') continue;
    const rate = w.tag === 'twig' ? F.onTwig : F.onBranch;
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1], w.b[2] - w.a[2]);
    const steps = Math.max(1, Math.round(len / F.onBranchStep));
    for (let s = 0; s < steps; s++) {
      const t = (s + lr()) / steps;
      const a = lr();
      const jn: Vec3 = [lr() - 0.5, lr() - 0.5, lr() - 0.5];
      const roll = lr() * Math.PI * 2;
      const size = R2(F.size);
      const cj = lr();
      if (a > rate * density) continue;
      const q = [0, 1, 2].map(
        (k) => lerp(w.a[k as 0], w.b[k as 0], t) + toCam[k as 0] * 0.9 + jn[k as 0],
      ) as Vec3;
      if (q[1] < bottomY) continue;
      if (!occ(Math.round(q[0] / cs) + gx, Math.round(q[1] / cs), Math.round(q[2] / cs) + gx)) {
        continue;
      }
      leaves.push({
        x: q[0],
        y: q[1],
        z: q[2],
        n: facing(null, jn, F.jitter * 2),
        roll,
        size,
        tone: cj < 0.7 ? 1 : 2,
      });
    }
  }

  // ---- 4a. pockets: big empty regions enclosed above and below by cover ----
  /**
   * Regions of uncovered cells on a screen raster (`covered` 1 = covered) with cover above
   * and below in the same column, after closing hairline gaps, whose equivalent diameter is
   * over `patch.minShare` of the crown width or whose height is over `patch.maxCrack` of it.
   * Crown width = columns with at least `colMin` covered cells. `adjust` may move the
   * column ends before the search.
   */
  const findPockets = (
    covered: Uint8Array,
    SW: number,
    SH: number,
    colMin: number,
    adjust?: (colTop: Int32Array, colBot: Int32Array) => void,
  ): number[][] => {
    const P = F.patch;
    const leafCols = new Uint16Array(SW);
    const colTop = new Int32Array(SW).fill(SH);
    const colBot = new Int32Array(SW).fill(-1);
    for (let s = 0; s < SW * SH; s++) {
      if (!covered[s]) continue;
      const ix = s % SW;
      const iy = (s / SW) | 0;
      leafCols[ix] = num(leafCols, ix) + 1;
      if (iy < num(colTop, ix)) colTop[ix] = iy;
      if (iy > num(colBot, ix)) colBot[ix] = iy;
    }
    let cx0 = SW;
    let cx1 = -1;
    for (let ix = 0; ix < SW; ix++) {
      if (num(leafCols, ix) >= colMin) {
        cx0 = Math.min(cx0, ix);
        cx1 = Math.max(cx1, ix);
      }
    }
    const crownCells = cx1 - cx0;
    if (adjust) adjust(colTop, colBot);
    const closedM = close1(covered, SW, SH);
    const inner = new Uint8Array(SW * SH);
    for (let s = 0; s < SW * SH; s++) {
      const ix = s % SW;
      const iy = (s / SW) | 0;
      if (!closedM[s] && num(colTop, ix) < iy && iy < num(colBot, ix)) inner[s] = 1;
    }
    const regions: number[][] = [];
    for (let s0 = 0; s0 < SW * SH; s0++) {
      if (inner[s0] !== 1) continue;
      const stack = [s0];
      const region: number[] = [];
      inner[s0] = 2;
      let iy0 = SH;
      let iy1 = -1;
      while (stack.length) {
        const s = stack.pop() as number;
        region.push(s);
        const ix = s % SW;
        const iy = (s / SW) | 0;
        if (iy < iy0) iy0 = iy;
        if (iy > iy1) iy1 = iy;
        for (const t of [ix + 1 < SW ? s + 1 : -1, ix > 0 ? s - 1 : -1, s + SW, s - SW]) {
          if (t >= 0 && t < SW * SH && inner[t] === 1) {
            inner[t] = 2;
            stack.push(t);
          }
        }
      }
      if (
        2 * Math.sqrt(region.length / Math.PI) > P.minShare * crownCells ||
        iy1 - iy0 + 1 > P.maxCrack * crownCells
      ) {
        regions.push(region);
      }
    }
    return regions;
  };

  /**
   * Fill every pocket with cards facing the camera, at a depth between the cards above and
   * below. Up to `passes` rounds on one raster; later rounds only paint the new cards.
   */
  const patchPockets = (passes: number): void => {
    if (!leaves.length) return;
    const P = F.patch;
    const res = P.res;
    const g = cardGrid(leaves, res, ['trunk']);
    const { SW, SH } = g;
    const depth = new Float32Array(SW * SH).fill(Number.NaN);
    const covered = new Uint8Array(SW * SH);
    const paint = (i: number): void => {
      const c = leaves[i];
      if (!c) return;
      const d = depthOf(c);
      g.cover(i, (s) => {
        if (!((depth[s] ?? Number.NaN) >= d)) depth[s] = d;
        covered[s] = 1;
      });
    };
    for (let i = 0; i < leaves.length; i++) paint(i);
    // The trunk window's top edge counts as leaf, so a lane parted in front of the trunk
    // above the window is a pocket too.
    const channel = (colTop: Int32Array, colBot: Int32Array): void => {
      const vy = Math.max(0, Math.round(g.gy(windowH + P.channel.above)));
      const half = windowW * P.channel.widen;
      for (let ix = 0; ix < SW; ix++) {
        const sx = (ix - 1) * res + g.x0;
        if (Math.abs(sx) <= half && num(colBot, ix) >= 0 && vy < num(colTop, ix)) colTop[ix] = vy;
      }
    };
    const has = (s: number): boolean => !Number.isNaN(depth[s] ?? Number.NaN);
    for (let pass = 0; pass < passes; pass++) {
      const regions = findPockets(covered, SW, SH, 2, channel);
      if (!regions.length) break;
      const from = leaves.length;
      for (const region of regions) {
        for (const s of region) {
          if (lr() > P.perUnit * res * res) continue;
          const ix = s % SW;
          const iy = (s / SW) | 0;
          let da = Number.NaN;
          let db = Number.NaN;
          for (let y = iy - 1; y >= 0; y--) {
            if (has(y * SW + ix)) {
              da = depth[y * SW + ix] ?? Number.NaN;
              break;
            }
          }
          for (let y = iy + 1; y < SH; y++) {
            if (has(y * SW + ix)) {
              db = depth[y * SW + ix] ?? Number.NaN;
              break;
            }
          }
          const sx = (ix - 1) * res + g.x0;
          const sy = (iy - 1) * res + g.y0;
          let d =
            Number.isNaN(da) || Number.isNaN(db)
              ? Math.max(
                  Number.isNaN(da) ? -1e9 : da,
                  Number.isNaN(db) ? -1e9 : db,
                  T.trunkRadius[0] + 1,
                )
              : (da + db) / 2;
          const woodDepth = g.woodD[s] ?? -1e9;
          if (woodDepth > -1e8) d = Math.max(d, woodDepth + 0.6);
          const p = [0, 1, 2].map(
            (k) => right[k as 0] * sx + up[k as 0] * sy + toCam[k as 0] * d,
          ) as Vec3;
          if (!p.every(Number.isFinite) || inWindow(p) || p[1] < bottomY) continue;
          const jn: Vec3 = [lr() - 0.5, lr() - 0.5, lr() - 0.5];
          const cj = lr();
          const n = facing(null, jn, F.jitter);
          leaves.push({
            x: p[0],
            y: p[1],
            z: p[2],
            n,
            roll: lr() * Math.PI * 2,
            size: R2(F.size),
            tone: cj < 0.6 ? 1 : 2,
          });
        }
      }
      if (leaves.length === from) break;
      for (let i = from; i < leaves.length; i++) {
        const c = leaves[i];
        if (c) cardPoly(c);
        paint(i);
      }
    }
  };

  // ---- 4b. branch windows, see-through holes and bites ----
  const HO = F.holes;
  const BW = F.branchWindow;
  const segs: {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    da: number;
    db: number;
    r: number;
  }[] = [];
  for (const w of wood) {
    if (w.tag === 'trunk') continue;
    const mx = (w.a[0] + w.b[0]) / 2;
    const mz = (w.a[2] + w.b[2]) / 2;
    if (Math.hypot(mx, mz) < BW.minReach * maxR) continue;
    const [ax, ay] = toScreen(w.a);
    const [bx, by] = toScreen(w.b);
    segs.push({ ax, ay, bx, by, da: dotCam(w.a), db: dotCam(w.b), r: w.r + BW.width });
  }
  keepSprigsAttached(leaves, sprigDir, F.sprig.attach, F.size[1], toScreen, (c) =>
    polyCache.delete(c),
  );
  patchPockets(F.patch.passes);
  let needRefill = false;
  if (leaves.length) {
    const g = cardGrid(leaves, HO.res, ['trunk', 'branch', 'twig']);
    const W = g.SW;
    const Hh = g.SH;
    const count = new Uint16Array(W * Hh);
    // Each card's covered cells, flat: cellList[cellAt[i] .. cellAt[i + 1]).
    let cellList = new Int32Array(leaves.length * 48);
    let nCells = 0;
    const cellAt = new Int32Array(leaves.length + 1);
    for (let i = 0; i < leaves.length; i++) {
      cellAt[i] = nCells;
      g.cover(i, (s) => {
        if (nCells === cellList.length) {
          const grown = new Int32Array(cellList.length * 2);
          grown.set(cellList);
          cellList = grown;
        }
        cellList[nCells++] = s;
        count[s] = num(count, s) + 1;
      });
    }
    cellAt[leaves.length] = nCells;
    const leafM = new Uint8Array(W * Hh);
    for (let s = 0; s < W * Hh; s++) leafM[s] = count[s] ? 1 : 0;
    const closed = close1(leafM, W, Hh);
    const rowFrom = Math.max(0, Math.floor(g.gy(HO.bandFrom)));
    let spanTotal = 0;
    let empty = 0;
    const rowA = new Int32Array(Hh).fill(-1);
    const rowB = new Int32Array(Hh).fill(-1);
    for (let iy = rowFrom; iy < Hh; iy++) {
      let a = -1;
      let b = -1;
      for (let ix = 0; ix < W; ix++) {
        if (closed[iy * W + ix]) {
          if (a < 0) a = ix;
          b = ix;
        }
      }
      if (a < 0) continue;
      rowA[iy] = a;
      rowB[iy] = b;
      spanTotal += b - a + 1;
      for (let ix = a; ix <= b; ix++) if (!closed[iy * W + ix]) empty++;
    }
    const inBand = (s: number): boolean => {
      const iy = (s / W) | 0;
      const ix = s % W;
      const a = rowA[iy] ?? -1;
      return iy >= rowFrom && a >= 0 && ix >= a && ix <= (rowB[iy] ?? -1);
    };
    const NL = leaves.length;
    const cxs = new Float64Array(NL);
    const cys = new Float64Array(NL);
    const cdep = new Float64Array(NL);
    leaves.forEach((c, i) => {
      [cxs[i], cys[i]] = toScreen([c.x, c.y, c.z]);
      cdep[i] = dotCam([c.x, c.y, c.z]);
    });
    const removed = new Uint8Array(NL);
    const near = bucketGrid(cxs, cys);
    const woodAt = (s: number): boolean => (g.woodD[s] ?? -1e9) > -1e8;
    let woodVis = 0;
    const drop = (i: number, countWood: boolean): void => {
      removed[i] = 1;
      for (let q = num(cellAt, i); q < num(cellAt, i + 1); q++) {
        const s = num(cellList, q);
        const left = num(count, s) - 1;
        count[s] = left;
        if (left === 0 && closed[s] && inBand(s)) {
          empty++;
          if (countWood && woodAt(s)) woodVis++;
        }
      }
    };
    let ya = 1e9;
    let yb = -1e9;
    let xa = 1e9;
    let xb = -1e9;
    for (let s = 0; s < scr.length; s++) {
      if (!scr[s]) continue;
      const x = (s % SWD) - SR;
      const y = ((s / SWD) | 0) - SR;
      ya = Math.min(ya, y);
      yb = Math.max(yb, y);
      xa = Math.min(xa, x);
      xb = Math.max(xb, x);
    }
    // Branch windows, one piece at a time in a seeded order, until visible wood reaches
    // the target share of the crown rows.
    for (let s = 0; s < W * Hh; s++)
      if (closed[s] && !count[s] && woodAt(s) && inBand(s)) woodVis++;
    const order = segs.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(lr() * (i + 1));
      const t = order[i] ?? 0;
      order[i] = order[j] ?? 0;
      order[j] = t;
    }
    for (const si of order) {
      if (woodVis >= BW.target * spanTotal) break;
      const sg = segs[si];
      if (!sg) continue;
      const vx = sg.bx - sg.ax;
      const vy = sg.by - sg.ay;
      const l2 = vx * vx + vy * vy || 1;
      near(
        Math.min(sg.ax, sg.bx) - sg.r,
        Math.min(sg.ay, sg.by) - sg.r,
        Math.max(sg.ax, sg.bx) + sg.r,
        Math.max(sg.ay, sg.by) + sg.r,
        (i) => {
          if (removed[i]) return;
          const x = num(cxs, i);
          const y = num(cys, i);
          const t = clamp01(((x - sg.ax) * vx + (y - sg.ay) * vy) / l2);
          const ex = sg.ax + vx * t - x;
          const ey = sg.ay + vy * t - y;
          if (ex * ex + ey * ey >= sg.r * sg.r || num(cdep, i) <= lerp(sg.da, sg.db, t)) return;
          drop(i, true);
        },
      );
    }
    // Holes until the see-through share reaches the target. A hole shows sky, not a stick:
    // spots where wood covers more than `holes.woodMax` of the disc are skipped.
    const holes: { x: number; y: number }[] = [];
    let tries = 0;
    const addHole = (radius: readonly [number, number]): boolean => {
      for (; tries < HO.max * 60; tries++) {
        const x = xa + lr() * (xb - xa);
        const y = ya + lr() * (yb - ya);
        const r = R2(radius);
        if (!scr[scrAt(x, y)] || nearEdgeXY(x, y, HO.edge * maxR)) continue;
        if (lr() > lerp(1, HO.topShare, (y - ya) / Math.max(1, yb - ya))) continue;
        if (holes.some((h) => Math.hypot(h.x - x, h.y - y) < HO.spacing)) continue;
        if (HO.woodMax < 1) {
          let n = 0;
          let wv = 0;
          const hx = g.gx(x);
          const hy = g.gy(y);
          const rc = r / HO.res;
          for (
            let iy = Math.max(0, Math.floor(hy - rc));
            iy <= Math.min(Hh - 1, Math.ceil(hy + rc));
            iy++
          ) {
            for (
              let ix = Math.max(0, Math.floor(hx - rc));
              ix <= Math.min(W - 1, Math.ceil(hx + rc));
              ix++
            ) {
              if ((ix - hx) ** 2 + (iy - hy) ** 2 > rc * rc) continue;
              n++;
              if (woodAt(iy * W + ix)) wv++;
            }
          }
          if (n && wv > HO.woodMax * n) continue;
        }
        holes.push({ x, y });
        near(x - r, y - r, x + r, y + r, (i) => {
          if (!removed[i] && (num(cxs, i) - x) ** 2 + (num(cys, i) - y) ** 2 < r * r)
            drop(i, false);
        });
        return true;
      }
      return false;
    };
    while (empty < HO.target * spanTotal && holes.length < HO.max && addHole(HO.radius));
    // Bites: small notches in the outline (none on the bottom quarter, where the crown meets
    // the trunk), so the edge is ragged without opening the inside.
    {
      const BI = F.bites;
      const placed: [number, number][] = [];
      for (let t = 0; placed.length < BI.count && t < BI.count * 20; t++) {
        const ang = lr() * Math.PI * 2;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const r = R2(BI.radius);
        if (dy < -0.7) continue;
        let d = 0;
        while (d < 2 * SR && scr[scrAt(sc[0] + dx * (d + 0.5), sc[1] + dy * (d + 0.5))]) d += 0.5;
        const x = sc[0] + dx * (d - BI.depth * r);
        const y = sc[1] + dy * (d - BI.depth * r);
        if (placed.some((p) => Math.hypot(p[0] - x, p[1] - y) < BI.spacing)) continue;
        placed.push([x, y]);
        near(x - r, y - r, x + r, y + r, (i) => {
          if (!removed[i] && (num(cxs, i) - x) ** 2 + (num(cys, i) - y) ** 2 < r * r)
            drop(i, false);
        });
      }
    }
    // Did a hole join a pocket into one over the limits? Wood counts as covered here.
    const covered = new Uint8Array(W * Hh);
    for (let s = 0; s < W * Hh; s++) covered[s] = count[s] || woodAt(s) ? 1 : 0;
    needRefill = findPockets(covered, W, Hh, Math.round((2 * F.patch.res) / HO.res)).length > 0;
    const keep = leaves.filter((_, i) => !removed[i]);
    leaves.length = 0;
    leaves.push(...keep);
  }
  if (needRefill) patchPockets(1);
  return leaves;
}

/**
 * Sprigs must stay attached: on screen a sprig's centre has to lie within `attach` units of
 * another card's cover (0.6 x its size around its centre); otherwise it is pulled back along
 * its outward direction in half-unit steps (up to 6), and dropped if still loose. A loose
 * leaf in the air would count as a second part of the tree.
 */
function keepSprigsAttached(
  leaves: Card[],
  sprigDir: ReadonlyMap<Card, Vec3>,
  attach: number,
  maxSize: number,
  toScreen: (q: Vec3) => [number, number],
  moved: (c: Card) => void,
): void {
  const B = 2;
  const buckets = new Map<number, number[]>();
  const key = (ix: number, iy: number): number => ix * 65536 + iy;
  for (const c of leaves) {
    if (sprigDir.has(c)) continue;
    const [x, y] = toScreen([c.x, c.y, c.z]);
    const k = key(Math.floor(x / B) + 32768, Math.floor(y / B));
    let list = buckets.get(k);
    if (!list) {
      list = [];
      buckets.set(k, list);
    }
    list.push(x, y, attach + 0.6 * c.size);
  }
  const reach = Math.ceil((attach + 0.6 * maxSize) / B);
  const attached = (c: Card): boolean => {
    const [x, y] = toScreen([c.x, c.y, c.z]);
    const bx = Math.floor(x / B) + 32768;
    const by = Math.floor(y / B);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const list = buckets.get(key(bx + dx, by + dy));
        if (!list) continue;
        for (let i = 0; i < list.length; i += 3) {
          const r = list[i + 2] ?? 0;
          if (((list[i] ?? 0) - x) ** 2 + ((list[i + 1] ?? 0) - y) ** 2 <= r * r) return true;
        }
      }
    }
    return false;
  };
  const keep: Card[] = [];
  for (const c of leaves) {
    const o = sprigDir.get(c);
    if (!o) {
      keep.push(c);
      continue;
    }
    let ok = attached(c);
    for (let k = 0; k < 6 && !ok; k++) {
      c.x -= o[0] * 0.5;
      c.y -= o[1] * 0.5;
      c.z -= o[2] * 0.5;
      moved(c);
      ok = attached(c);
    }
    if (ok) keep.push(c);
  }
  leaves.length = 0;
  leaves.push(...keep);
}

/**
 * Card centres in a 2-unit screen bucket grid. The returned query calls `fn(i)` for every
 * card whose centre bucket meets the box [x0, x1] x [y0, y1].
 */
function bucketGrid(
  xs: Float64Array,
  ys: Float64Array,
): (x0: number, y0: number, x1: number, y1: number, fn: (i: number) => void) => void {
  const BK = 2;
  const n = xs.length;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, num(xs, i));
    maxX = Math.max(maxX, num(xs, i));
    minY = Math.min(minY, num(ys, i));
    maxY = Math.max(maxY, num(ys, i));
  }
  const bx0 = Math.floor(minX / BK);
  const by0 = Math.floor(minY / BK);
  const BWk = Math.floor(maxX / BK) - bx0 + 1;
  const BHk = Math.floor(maxY / BK) - by0 + 1;
  const start = new Int32Array(BWk * BHk + 1);
  const items = new Int32Array(n);
  const bucketOf = (i: number): number =>
    (Math.floor(num(ys, i) / BK) - by0) * BWk + (Math.floor(num(xs, i) / BK) - bx0);
  for (let i = 0; i < n; i++) {
    const b = bucketOf(i) + 1;
    start[b] = num(start, b) + 1;
  }
  for (let k = 0; k < BWk * BHk; k++) start[k + 1] = num(start, k + 1) + num(start, k);
  const fill = start.slice(0, -1);
  for (let i = 0; i < n; i++) {
    const b = bucketOf(i);
    items[num(fill, b)] = i;
    fill[b] = num(fill, b) + 1;
  }
  return (x0, y0, x1, y1, fn) => {
    const ia = Math.max(0, Math.floor(x0 / BK) - bx0);
    const ib = Math.min(BWk - 1, Math.floor(x1 / BK) - bx0);
    const ja = Math.max(0, Math.floor(y0 / BK) - by0);
    const jb = Math.min(BHk - 1, Math.floor(y1 / BK) - by0);
    for (let j = ja; j <= jb; j++) {
      for (let k = j * BWk + ia; k <= j * BWk + ib; k++) {
        for (let q = num(start, k); q < num(start, k + 1); q++) fn(num(items, q));
      }
    }
  };
}

/** Paint the cluster ellipsoids into the volume grid, inside the crown outline. */
function paintClusters(
  clusters: readonly Cluster[],
  shellScale: number,
  cs: number,
  gx: number,
  NX: number,
  NY: number,
  NZ: number,
  inOutline: (x: number, y: number, z: number) => boolean,
  cx: (i: number) => number,
  cy: (j: number) => number,
  cz: (k: number) => number,
): Uint8Array {
  const vol = new Uint8Array(NX * NY * NZ);
  for (const { c, r, sy } of clusters) {
    const R0 = r * shellScale;
    const i0 = Math.max(0, Math.floor((c[0] - R0) / cs) + gx);
    const i1 = Math.min(NX - 1, Math.ceil((c[0] + R0) / cs) + gx);
    const j0 = Math.max(0, Math.floor((c[1] - sy) / cs));
    const j1 = Math.min(NY - 1, Math.ceil((c[1] + sy) / cs));
    const k0 = Math.max(0, Math.floor((c[2] - R0) / cs) + gx);
    const k1 = Math.min(NZ - 1, Math.ceil((c[2] + R0) / cs) + gx);
    for (let j = j0; j <= j1; j++) {
      for (let k = k0; k <= k1; k++) {
        for (let i = i0; i <= i1; i++) {
          const x = cx(i);
          const y = cy(j);
          const z = cz(k);
          if (
            ((x - c[0]) / R0) ** 2 + ((y - c[1]) / sy) ** 2 + ((z - c[2]) / R0) ** 2 < 1 &&
            inOutline(x, y, z)
          ) {
            vol[(j * NZ + k) * NX + i] = 1;
          }
        }
      }
    }
  }
  return vol;
}

/** Separable box max (grow) or min filter along one axis; outside counts as empty. */
function boxPass(
  src: Uint8Array,
  axisIndex: 0 | 1 | 2,
  rad: number,
  grow: boolean,
  NX: number,
  NY: number,
  NZ: number,
): Uint8Array {
  const out = new Uint8Array(src.length);
  const SJ = NX * NZ;
  const [n, stride] = axisIndex === 0 ? [NX, 1] : axisIndex === 1 ? [NY, SJ] : [NZ, NX];
  const full = 2 * rad + 1;
  const bases: number[] = [];
  if (axisIndex === 0) {
    for (let j = 0; j < NY; j++) for (let k = 0; k < NZ; k++) bases.push(j * SJ + k * NX);
  } else if (axisIndex === 1) {
    for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) bases.push(k * NX + i);
  } else {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) bases.push(j * SJ + i);
  }
  for (const base of bases) {
    let cnt = 0;
    for (let q = 0; q <= rad && q < n; q++) cnt += src[base + q * stride] ?? 0;
    for (let p = 0; p < n; p++) {
      out[base + p * stride] = grow ? (cnt > 0 ? 1 : 0) : cnt === full ? 1 : 0;
      const addAt = p + rad + 1;
      const dropAt = p - rad;
      if (addAt < n) cnt += src[base + addAt * stride] ?? 0;
      if (dropAt >= 0) cnt -= src[base + dropAt * stride] ?? 0;
    }
  }
  return out;
}

/** Keep only the largest 6-connected part of the volume. */
function keepLargestPart(vol: Uint8Array, NX: number, NY: number, NZ: number): void {
  const label = new Int32Array(vol.length);
  const sizes = [0];
  const step = [1, -1, NX, -NX, NX * NZ, -NX * NZ];
  for (let s = 0; s < vol.length; s++) {
    if (!vol[s] || label[s]) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [s];
    label[s] = id;
    while (stack.length) {
      const c = stack.pop() as number;
      n++;
      const ci = c % NX;
      const ck = Math.floor(c / NX) % NZ;
      const cj = Math.floor(c / (NX * NZ));
      for (let d = 0; d < 6; d++) {
        if (
          (d === 0 && ci === NX - 1) ||
          (d === 1 && ci === 0) ||
          (d === 2 && ck === NZ - 1) ||
          (d === 3 && ck === 0) ||
          (d === 4 && cj === NY - 1) ||
          (d === 5 && cj === 0)
        ) {
          continue;
        }
        const q = c + (step[d] ?? 0);
        if (vol[q] && !label[q]) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
    sizes.push(n);
  }
  let keep = 1;
  for (let id = 2; id < sizes.length; id++) if ((sizes[id] ?? 0) > (sizes[keep] ?? 0)) keep = id;
  for (let s = 0; s < vol.length; s++) if (vol[s] && label[s] !== keep) vol[s] = 0;
}

interface CardGrid {
  SW: number;
  SH: number;
  x0: number;
  y0: number;
  gx: (x: number) => number;
  gy: (y: number) => number;
  /** Front-surface depth of the occluding wood per cell, -1e9 where none. */
  woodD: Float32Array;
  /**
   * Calls `cb` for every cell whose centre lies inside card `i`'s outline (scanline,
   * even-odd) where the card is in front of the wood. Reads `cards[i]` at call time, so
   * cards appended after the grid was made can be painted on it too.
   */
  cover: (i: number, cb: (s: number) => void) => void;
}

function makeCardGrid(
  cards: readonly Card[],
  res: number,
  woodTags: readonly WoodTag[],
  wood: readonly WoodPiece[],
  cardPoly: (c: Card) => Float64Array,
  depthOf: (c: Card) => number,
  toScreen: (q: Vec3) => [number, number],
  dotCam: (q: Vec3) => number,
): CardGrid {
  let x0 = 1e9;
  let x1 = -1e9;
  let y0 = 1e9;
  let y1 = -1e9;
  for (const c of cards) {
    const poly = cardPoly(c);
    for (let u = 0; u < poly.length; u += 2) {
      const x = poly[u] ?? 0;
      const y = poly[u + 1] ?? 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const SW = Math.ceil((x1 - x0) / res) + 3;
  const SH = Math.ceil((y1 - y0) / res) + 3;
  const gx = (x: number): number => (x - x0) / res + 1;
  const gy = (y: number): number => (y - y0) / res + 1;
  const woodD = new Float32Array(SW * SH).fill(-1e9);
  for (const w of wood) {
    if (!woodTags.includes(w.tag)) continue;
    const [ax, ay] = toScreen(w.a);
    const [bx, by] = toScreen(w.b);
    const da = dotCam(w.a);
    const db = dotCam(w.b);
    const r = w.r;
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = vx * vx + vy * vy || 1e-9;
    const ix0 = Math.max(0, Math.floor(gx(Math.min(ax, bx) - r)));
    const ix1 = Math.min(SW - 1, Math.ceil(gx(Math.max(ax, bx) + r)));
    const iy0 = Math.max(0, Math.floor(gy(Math.min(ay, by) - r)));
    const iy1 = Math.min(SH - 1, Math.ceil(gy(Math.max(ay, by) + r)));
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = (ix - 1) * res + x0;
        const y = (iy - 1) * res + y0;
        const t = clamp01(((x - ax) * vx + (y - ay) * vy) / l2);
        const ex = ax + vx * t - x;
        const ey = ay + vy * t - y;
        if (ex * ex + ey * ey >= r * r) continue;
        const d = lerp(da, db, t) + Math.sqrt(r * r - ex * ex - ey * ey);
        const s = iy * SW + ix;
        if (d > (woodD[s] ?? -1e9)) woodD[s] = d;
      }
    }
  }
  let gxs = new Float64Array(0);
  let gys = new Float64Array(0);
  let xs = new Float64Array(0);
  const cover = (i: number, cb: (s: number) => void): void => {
    const c = cards[i];
    if (!c) return;
    const poly = cardPoly(c);
    const cd = depthOf(c);
    const NU = poly.length / 2;
    if (gxs.length !== NU) {
      gxs = new Float64Array(NU);
      gys = new Float64Array(NU);
      xs = new Float64Array(NU);
    }
    let ymin = 1e9;
    let ymax = -1e9;
    for (let u = 0; u < NU; u++) {
      const yu = ((poly[2 * u + 1] ?? 0) - y0) / res + 1;
      gxs[u] = ((poly[2 * u] ?? 0) - x0) / res + 1;
      gys[u] = yu;
      if (yu < ymin) ymin = yu;
      if (yu > ymax) ymax = yu;
    }
    const rowEnd = Math.min(SH - 1, Math.floor(ymax));
    for (let iy = Math.max(0, Math.ceil(ymin)); iy <= rowEnd; iy++) {
      let n = 0;
      for (let u = 0, v = NU - 1; u < NU; v = u++) {
        const ya = gys[u] ?? 0;
        const yb = gys[v] ?? 0;
        if ((ya <= iy && iy < yb) || (yb <= iy && iy < ya)) {
          const xu = gxs[u] ?? 0;
          xs[n++] = xu + ((iy - ya) * ((gxs[v] ?? 0) - xu)) / (yb - ya);
        }
      }
      if (n < 2) continue;
      for (let p = 1; p < n; p++) {
        const v = xs[p] ?? 0;
        let q = p - 1;
        while (q >= 0 && (xs[q] ?? 0) > v) {
          xs[q + 1] = xs[q] ?? 0;
          q--;
        }
        xs[q + 1] = v;
      }
      for (let k = 0; k + 1 < n; k += 2) {
        const colEnd = Math.min(SW - 1, Math.floor(xs[k + 1] ?? 0));
        for (let ix = Math.max(0, Math.ceil(xs[k] ?? 0)); ix <= colEnd; ix++) {
          const s = iy * SW + ix;
          if (cd > (woodD[s] ?? -1e9)) cb(s);
        }
      }
    }
  };
  return { SW, SH, x0, y0, gx, gy, woodD, cover };
}

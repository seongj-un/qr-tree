/**
 * The wood and the leaf clusters (design handoff, tree section: trunk, main branches, leaf clusters). Ported from the
 * design prototype's generateTree with the same random draws in the same order, so a link
 * grows the same tree as in the design renders. Units: tree lattice (slab width /
 * treeLattice), y = 0 on the tile tops.
 */
import type { TreeParams } from '../theme/palette';
import type { Vec3, WoodPiece, WoodTag } from './types';

export interface Cluster {
  /** Centre (moved when clusters are joined). */
  c: Vec3;
  r: number;
  /** Vertical half-axis (r x clusterStretch). */
  sy: number;
}

export interface Skeleton {
  wood: WoodPiece[];
  clusters: Cluster[];
  H: number;
  trunkH: number;
  /** Widest crown radius. */
  maxR: number;
  bottomY: number;
  /** Allowed horizontal crown radius at height y. */
  crownR: (y: number) => number;
}

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const norm = (d: Vec3): Vec3 => {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / l, d[1] / l, d[2] / l];
};
const add = (a: Vec3, d: Vec3, s: number): Vec3 => [
  a[0] + d[0] * s,
  a[1] + d[1] * s,
  a[2] + d[2] * s,
];
const dirFrom = (az: number, el: number): Vec3 => [
  Math.cos(az) * Math.cos(el),
  Math.sin(el),
  Math.sin(az) * Math.cos(el),
];
const deg = (d: number): number => (d * Math.PI) / 180;

export function growSkeleton(T: TreeParams, lattice: number, rand: () => number): Skeleton {
  const E = T.envelope;
  const R = (a: number, b: number): number => a + (b - a) * rand();
  const RI = (a: number, b: number): number => Math.floor(R(a, b + 1));
  const H = Math.round(lattice * T.heightOfSlab);
  const trunkH = Math.round(H * T.trunkShare * R(0.94, 1.06));
  const leaderH = Math.round(H * T.leaderShare);
  const maxR = lattice * E.radiusOfSlab;
  const bottomY = H * E.bottomShare;
  // Narrow top, widest a little below the middle.
  const crownR = (y: number): number => {
    const u = y / H;
    if (u < E.bottomShare * 0.8) return 0;
    if (u <= E.widestAt) {
      const k = clamp01((u - E.bottomShare) / (E.widestAt - E.bottomShare));
      return maxR * (0.72 + 0.28 * Math.sin((k * Math.PI) / 2));
    }
    const k = (u - E.widestAt) / (1 - E.widestAt);
    return maxR * (1 - (1 - E.topRadiusShare) * k ** 1.5);
  };

  // Tapered cylinder pieces: trunk bands of `barkBand`, branch pieces of `branchPiece`.
  const wood: { a: Vec3; b: Vec3; r: number; tag: WoodTag }[] = [];
  const segment = (a: Vec3, b: Vec3, r0: number, r1: number, tag: WoodTag, piece: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(1, Math.round(len / piece));
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      wood.push({
        a: [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0), lerp(a[2], b[2], t0)],
        b: [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1), lerp(a[2], b[2], t1)],
        r: lerp(r0, r1, (t0 + t1) / 2),
        tag,
      });
    }
  };

  // Trunk and leader: straight, a very small lean.
  const leanAz = R(0, Math.PI * 2);
  const lean = T.lean * R(0.3, 1);
  const axis = (y: number): Vec3 => [
    Math.cos(leanAz) * lean * (y / H),
    y,
    Math.sin(leanAz) * lean * (y / H),
  ];
  segment(axis(0), axis(trunkH), T.trunkRadius[0], T.trunkRadius[1], 'trunk', T.barkBand);
  segment(axis(trunkH), axis(leaderH), T.leaderRadius[0], T.leaderRadius[1], 'trunk', T.barkBand);
  const trunkPieces = wood.length;

  const clusters: Cluster[] = [];
  const addCluster = (c: Vec3, r: number): void => {
    const sy = r * T.clusterStretch;
    c[1] = Math.min(Math.max(c[1], bottomY + sy * 0.85), H - sy * 0.55);
    const lim = Math.max(2, crownR(c[1]) - r * 0.45);
    const hr = Math.hypot(c[0], c[2]);
    if (hr > lim) {
      c[0] *= lim / hr;
      c[2] *= lim / hr;
    }
    clusters.push({ c, r, sy });
  };
  // Branch tips stay inside the crown outline, so no bare twig sticks out of the leaves.
  const keepInside = (p: Vec3): Vec3 => {
    const lim = Math.max(2, crownR(Math.min(p[1], H - 2)) - 2.5);
    const hr = Math.hypot(p[0], p[2]);
    if (hr > lim) {
      p[0] *= lim / hr;
      p[2] *= lim / hr;
    }
    p[1] = Math.min(p[1], H - 4);
    return p;
  };

  const nb = RI(T.mainBranches[0], T.mainBranches[1]);
  const az0 = R(0, Math.PI * 2);
  const [b0, b1] = T.branchRadius;
  for (let i = 0; i < nb; i++) {
    const f = i / Math.max(1, nb - 1);
    const y0 = Math.min(H * lerp(T.mainFrom[0], T.mainFrom[1], f) + R(-1.5, 1.5), leaderH - 2);
    const start = axis(y0);
    const az = az0 + i * 2.39996 + R(-0.25, 0.25);
    const el = deg(lerp(T.mainElevationDeg[0], T.mainElevationDeg[1], 0.7 * f + 0.3 * rand()));
    const reach = crownR(y0 + 6) * R(T.mainReach[0], T.mainReach[1]);
    const len = reach / Math.cos(el);
    const dir = dirFrom(az, el);
    const mid = add(start, dir, len * 0.6);
    const dir2 = norm([dir[0], dir[1] - 0.4, dir[2]]);
    const tip = keepInside(add(mid, dir2, len * 0.4));
    segment(start, mid, b0, lerp(b0, b1, 0.6), 'branch', T.branchPiece);
    segment(mid, tip, lerp(b0, b1, 0.6), b1, 'branch', T.branchPiece);
    const r = R(T.clusterRadius[0], T.clusterRadius[1]);
    addCluster([tip[0], tip[1] - r * T.clusterHang, tip[2]], r);
    for (const share of T.midClusters) {
      const p = add(start, dir, len * share * R(0.92, 1.05));
      const rm = r * R(0.75, 0.9);
      addCluster([p[0], p[1] + rm * 0.2, p[2]], rm);
    }
    // Curtains: each smaller than the last, only while they stay clear of the ground.
    const nc = RI(T.curtain[0], T.curtain[1]);
    let cy = tip[1] - r * T.clusterHang;
    let rc = r;
    for (let k = 1; k <= nc; k++) {
      rc *= R(0.74, 0.84);
      cy -= rc * T.clusterStretch * 1.25;
      if (cy - rc * T.clusterStretch * 0.85 < bottomY) break;
      const out = R(1.0, 1.08);
      addCluster([tip[0] * out, cy, tip[2] * out], rc);
    }
    const ns = RI(T.subPerBranch[0], T.subPerBranch[1]);
    for (let k = 0; k < ns; k++) {
      const s2 = add(start, dir, len * R(0.35, 0.75));
      const az2 = az + (k % 2 ? 1 : -1) * R(0.5, 1.1);
      const e2 = keepInside(
        add(s2, dirFrom(az2, el + R(-0.2, 0.4)), len * T.subScale * R(0.8, 1.2)),
      );
      segment(s2, e2, T.twigRadius[0], T.twigRadius[1], 'twig', T.branchPiece);
      const r2 = r * R(0.7, 0.9);
      addCluster([e2[0], e2[1] - r2 * T.clusterHang, e2[2]], r2);
    }
  }
  const top = axis(leaderH);
  const rt = R(T.clusterRadius[0], T.clusterRadius[1]);
  addCluster([top[0], H - rt * T.clusterStretch * 0.5, top[2]], rt * 0.7);
  addCluster([top[0] + R(-2, 2), H - rt * T.clusterStretch * 1.5, top[2] + R(-2, 2)], rt * 0.85);

  joinClusters(clusters, T, H);

  const branchColor = T.branchColor === 'dark' ? 1 : 0;
  const pieces: WoodPiece[] = wood.map((w, k) => ({
    ...w,
    color: k >= trunkPieces ? branchColor : k === 0 ? 2 : k % 2 ? 1 : 0,
  }));
  return { wood: pieces, clusters, H, trunkH, maxR, bottomY, crownR };
}

/**
 * One crown (design handoff, joining clusters): every cluster must overlap a neighbour by
 * `clusterOverlap` of the smaller radius (heights divided by clusterStretch). Clusters
 * outside the main group are pulled, nearest first, toward their nearest member.
 */
function joinClusters(clusters: Cluster[], T: TreeParams, H: number): void {
  const st = T.clusterStretch;
  const need = T.clusterOverlap;
  const at = (i: number): Cluster => clusters[i] as Cluster;
  const dist = (a: Cluster, b: Cluster): number =>
    Math.hypot(a.c[0] - b.c[0], (a.c[1] - b.c[1]) / st, a.c[2] - b.c[2]);
  const reach = (a: Cluster, b: Cluster): number => a.r + b.r - need * Math.min(a.r, b.r);
  const main = new Set<number>();
  let seed = 0;
  let best = Infinity;
  clusters.forEach((k, i) => {
    const d = Math.hypot(k.c[0], k.c[2]) + Math.abs(k.c[1] - H * 0.55) * 0.5;
    if (d < best) {
      best = d;
      seed = i;
    }
  });
  const grow = (from: number): void => {
    const queue = [from];
    while (queue.length) {
      const j = queue.shift() as number;
      clusters.forEach((k, i) => {
        if (!main.has(i) && dist(k, at(j)) <= reach(k, at(j))) {
          main.add(i);
          queue.push(i);
        }
      });
    }
  };
  main.add(seed);
  grow(seed);
  while (main.size < clusters.length) {
    let pick = -1;
    let to = -1;
    let gap = Infinity;
    clusters.forEach((k, i) => {
      if (main.has(i)) return;
      for (const j of main) {
        const g = dist(k, at(j)) - reach(k, at(j));
        if (g < gap) {
          gap = g;
          pick = i;
          to = j;
        }
      }
    });
    const k = at(pick);
    const m = at(to);
    const f = 1 - (reach(k, m) - 0.01) / dist(k, m);
    for (const a of [0, 1, 2] as const) k.c[a] += (m.c[a] - k.c[a]) * f;
    main.add(pick);
    grow(pick);
  }
}

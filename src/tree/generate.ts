import { createRng, hash3, hashString, type Rng } from './random';
import { VOXEL_KINDS, type TreeModel, type Voxel, type VoxelKind } from './types';

/** Upper bound on voxels per tree, for phones. */
export const MAX_VOXELS = 6000;
/** Share of the half QR width the tree may cover. */
const FOOTPRINT = 0.85;
/** Bigger QR codes get bigger voxels instead of a larger grid, so voxel counts stay flat. */
const MAX_RADIUS = 22;

export interface TreeOptions {
  /** Modules per side of the QR symbol, quiet zone excluded. */
  qrSize: number;
  maxVoxels?: number;
}

type Vec = [number, number, number];

interface Style {
  name: 'round' | 'tall' | 'wide' | 'twin';
  trunk: [number, number];
  spread: [number, number];
  upBias: [number, number];
  forks: [number, number];
  depth: [number, number];
  decay: [number, number];
  firstLength: [number, number];
  cluster: [number, number];
  flatten: [number, number];
}

const STYLES: readonly Style[] = [
  {
    name: 'round',
    trunk: [0.45, 0.7],
    spread: [30, 50],
    upBias: [0.15, 0.3],
    forks: [2, 3],
    depth: [3, 3],
    decay: [0.66, 0.78],
    firstLength: [0.38, 0.5],
    cluster: [0.2, 0.27],
    flatten: [0.8, 1.05],
  },
  {
    name: 'tall',
    trunk: [0.6, 0.95],
    spread: [16, 30],
    upBias: [0.3, 0.5],
    forks: [2, 3],
    depth: [3, 4],
    decay: [0.68, 0.8],
    firstLength: [0.32, 0.44],
    cluster: [0.16, 0.22],
    flatten: [1.0, 1.35],
  },
  {
    name: 'wide',
    trunk: [0.35, 0.55],
    spread: [48, 68],
    upBias: [0.05, 0.15],
    forks: [3, 4],
    depth: [2, 3],
    decay: [0.62, 0.74],
    firstLength: [0.42, 0.56],
    cluster: [0.2, 0.28],
    flatten: [0.55, 0.75],
  },
  {
    name: 'twin',
    trunk: [0.2, 0.35],
    spread: [22, 40],
    upBias: [0.2, 0.35],
    forks: [2, 2],
    depth: [3, 4],
    decay: [0.7, 0.82],
    firstLength: [0.45, 0.6],
    cluster: [0.18, 0.25],
    flatten: [0.85, 1.15],
  },
];

const KIND_INDEX: Readonly<Record<VoxelKind, number>> = {
  trunk: 0,
  branch: 1,
  leaf: 2,
  blossom: 3,
  grass: 4,
};

/** Tree voxel size and grid radius for a QR symbol of `qrSize` modules. */
export function treeScale(qrSize: number): { unit: number; radius: number } {
  const half = (qrSize / 2) * FOOTPRINT;
  const radius = Math.floor(half - 0.5);
  if (radius <= MAX_RADIUS) return { unit: 1, radius: Math.max(2, radius) };
  return { unit: half / (MAX_RADIUS + 0.5), radius: MAX_RADIUS };
}

const key = (x: number, y: number, z: number): number => x + 512 + (z + 512) * 1024 + y * 1048576;

class Grid {
  readonly cells = new Map<number, { x: number; y: number; z: number; kind: VoxelKind }>();
  constructor(readonly radius: number) {}

  inside(x: number, y: number, z: number): boolean {
    return y >= 0 && Math.abs(x) <= this.radius && Math.abs(z) <= this.radius;
  }

  get(x: number, y: number, z: number): VoxelKind | undefined {
    return this.cells.get(key(x, y, z))?.kind;
  }

  /** Keep the stronger kind where two shapes overlap (trunk beats branch beats leaf). */
  put(x: number, y: number, z: number, kind: VoxelKind): void {
    if (!this.inside(x, y, z)) return;
    const k = key(x, y, z);
    const existing = this.cells.get(k);
    if (existing && KIND_INDEX[existing.kind] <= KIND_INDEX[kind]) return;
    this.cells.set(k, { x, y, z, kind });
  }

  delete(x: number, y: number, z: number): void {
    this.cells.delete(key(x, y, z));
  }
}

const NEIGHBORS: readonly Vec[] = [
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, -1, 0],
];

function normalize(v: Vec): Vec {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** `dir` turned away from itself by `tilt` radians, towards azimuth `azimuth`. */
function turn(dir: Vec, tilt: number, azimuth: number): Vec {
  const helper: Vec = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize([
    dir[1] * helper[2] - dir[2] * helper[1],
    dir[2] * helper[0] - dir[0] * helper[2],
    dir[0] * helper[1] - dir[1] * helper[0],
  ]);
  const v: Vec = [
    dir[1] * u[2] - dir[2] * u[1],
    dir[2] * u[0] - dir[0] * u[2],
    dir[0] * u[1] - dir[1] * u[0],
  ];
  const s = Math.sin(tilt);
  const c = Math.cos(tilt);
  const ca = Math.cos(azimuth);
  const sa = Math.sin(azimuth);
  return normalize([
    dir[0] * c + (u[0] * ca + v[0] * sa) * s,
    dir[1] * c + (u[1] * ca + v[1] * sa) * s,
    dir[2] * c + (u[2] * ca + v[2] * sa) * s,
  ]);
}

/** Fill every voxel whose center is within `radius` of the segment a-b. */
function capsule(grid: Grid, a: Vec, b: Vec, radius: number, kind: VoxelKind): void {
  const reach = radius + 0.45;
  const ab: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
  const lo = (i: 0 | 1 | 2) => Math.floor(Math.min(a[i], b[i]) - reach);
  const hi = (i: 0 | 1 | 2) => Math.ceil(Math.max(a[i], b[i]) + reach);
  for (let x = lo(0); x <= hi(0); x++) {
    for (let y = Math.max(0, lo(1)); y <= hi(1); y++) {
      for (let z = lo(2); z <= hi(2); z++) {
        const t = Math.min(
          1,
          Math.max(0, ((x - a[0]) * ab[0] + (y - a[1]) * ab[1] + (z - a[2]) * ab[2]) / len2),
        );
        const dx = x - (a[0] + ab[0] * t);
        const dy = y - (a[1] + ab[1] * t);
        const dz = z - (a[2] + ab[2] * t);
        if (dx * dx + dy * dy + dz * dz <= reach * reach) grid.put(x, y, z, kind);
      }
    }
  }
}

interface Skeleton {
  segments: { from: Vec; to: Vec; radius: number; kind: VoxelKind }[];
  tips: Vec[];
}

function growSkeleton(rng: Rng, style: Style, radius: number): Skeleton {
  const segments: Skeleton['segments'] = [];
  const tips: Vec[] = [];
  const deg = Math.PI / 180;
  const depth = rng.int(style.depth[0], style.depth[1]);
  const decay = rng.range(style.decay[0], style.decay[1]);
  const upBias = rng.range(style.upBias[0], style.upBias[1]);
  const trunkWidth = Math.max(0.5, radius * rng.range(0.06, 0.1));
  const reachLimit = radius * 0.78;

  const lean = rng.range(0, 7) * deg;
  const trunkDir = turn([0, 1, 0], lean, rng.range(0, Math.PI * 2));
  const trunkLength = Math.max(3, radius * rng.range(style.trunk[0], style.trunk[1]));
  const trunkTop: Vec = [
    trunkDir[0] * trunkLength,
    trunkDir[1] * trunkLength,
    trunkDir[2] * trunkLength,
  ];
  segments.push({ from: [0, 0, 0], to: trunkTop, radius: trunkWidth, kind: 'trunk' });

  const grow = (from: Vec, dir: Vec, length: number, width: number, level: number): void => {
    const forks = rng.int(style.forks[0], style.forks[1]);
    const start = rng.range(0, Math.PI * 2);
    for (let i = 0; i < forks; i++) {
      const azimuth = start + (i / forks) * Math.PI * 2 + rng.range(-0.35, 0.35);
      const tilt = rng.range(style.spread[0], style.spread[1]) * deg;
      let next = turn(dir, tilt, azimuth);
      next = normalize([next[0], next[1] + upBias, next[2]]);
      if (next[1] < 0.08) next = normalize([next[0], 0.08, next[2]]);
      const len = length * rng.range(0.85, 1.15);
      const to: Vec = [from[0] + next[0] * len, from[1] + next[1] * len, from[2] + next[2] * len];
      // Keep the canopy over the QR code: pull tips back towards the trunk axis.
      const horizontal = Math.hypot(to[0], to[2]);
      if (horizontal > reachLimit) {
        to[0] *= reachLimit / horizontal;
        to[2] *= reachLimit / horizontal;
      }
      segments.push({ from, to, radius: width, kind: level === 1 ? 'trunk' : 'branch' });
      if (level >= depth) tips.push(to);
      else grow(to, next, len * decay, Math.max(0.35, width * 0.68), level + 1);
    }
  };

  const firstLength = radius * rng.range(style.firstLength[0], style.firstLength[1]);
  grow(trunkTop, trunkDir, firstLength, Math.max(0.4, trunkWidth * 0.75), 1);
  return { segments, tips };
}

function placeLeaves(
  grid: Grid,
  tips: readonly Vec[],
  clusterRadius: number,
  flatten: number,
  seed: number,
): void {
  for (const [i, tip] of tips.entries()) {
    const r = clusterRadius * (0.8 + 0.4 * hash3(i, 7, 11, seed));
    const ry = r * flatten;
    const cx = tip[0];
    const cy = tip[1] + ry * 0.35;
    const cz = tip[2];
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      for (let y = Math.max(0, Math.floor(cy - ry - 1)); y <= Math.ceil(cy + ry + 1); y++) {
        for (let z = Math.floor(cz - r - 1); z <= Math.ceil(cz + r + 1); z++) {
          const d = Math.hypot((x - cx) / r, (y - cy) / ry, (z - cz) / r);
          // Coarse noise makes lumps, fine noise roughens the edge.
          const lump = hash3(x >> 1, y >> 1, z >> 1, seed ^ 0x51ed27);
          const grain = hash3(x, y, z, seed ^ 0x2f6b3a);
          if (d <= 1.05 - 0.22 * lump - 0.12 * grain) grid.put(x, y, z, 'leaf');
        }
      }
    }
  }
}

/** Hide voxels nobody can see: every face covered by a tree voxel. */
function cullHidden(grid: Grid): void {
  const hidden: Vec[] = [];
  for (const cell of grid.cells.values()) {
    if (cell.kind === 'grass') continue;
    if (cell.y === 0) continue; // The bottom face is on the ground, still visible from the side.
    const covered = NEIGHBORS.every(([dx, dy, dz]) => {
      const kind = grid.get(cell.x + dx, cell.y + dy, cell.z + dz);
      return kind !== undefined && kind !== 'grass' && kind !== 'blossom';
    });
    if (covered) hidden.push([cell.x, cell.y, cell.z]);
  }
  for (const [x, y, z] of hidden) grid.delete(x, y, z);
}

function placeBlossoms(grid: Grid, seed: number): void {
  const spots: Vec[] = [];
  for (const cell of grid.cells.values()) {
    if (cell.kind !== 'leaf' || hash3(cell.x, cell.y, cell.z, seed ^ 0xb105) >= 0.14) continue;
    for (const [dx, dy, dz] of NEIGHBORS.slice(0, 5)) {
      const x = cell.x + dx;
      const y = cell.y + dy;
      const z = cell.z + dz;
      if (grid.inside(x, y, z) && grid.get(x, y, z) === undefined) {
        spots.push([x, y, z]);
        break;
      }
    }
  }
  for (const [x, y, z] of spots) grid.put(x, y, z, 'blossom');
}

function placeGrass(grid: Grid, rng: Rng, radius: number, seed: number): void {
  const reach = radius * rng.range(0.35, 0.6);
  const r = Math.ceil(reach);
  for (let x = -r; x <= r; x++) {
    for (let z = -r; z <= r; z++) {
      const d = Math.hypot(x, z) / reach;
      if (d > 1 || grid.get(x, 0, z) !== undefined) continue;
      const clump = hash3(x >> 1, 0, z >> 1, seed ^ 0x6a55);
      if (clump * (1 - 0.6 * d) > 0.38) grid.put(x, 0, z, 'grass');
    }
  }
}

function addRoots(grid: Grid, width: number, seed: number): void {
  const r = Math.ceil(width + 1);
  for (let x = -r; x <= r; x++) {
    for (let z = -r; z <= r; z++) {
      const d = Math.hypot(x, z);
      if (d > width + 0.45 && d <= width + 1.6 && hash3(x, 0, z, seed ^ 0x7007) < 0.55) {
        grid.put(x, 0, z, 'trunk');
      }
    }
  }
}

function buildGrid(
  skeleton: Skeleton,
  radius: number,
  clusterRadius: number,
  flatten: number,
  rng: Rng,
  seed: number,
): Grid {
  const grid = new Grid(radius);
  placeLeaves(grid, skeleton.tips, clusterRadius, flatten, seed);
  for (const s of skeleton.segments) capsule(grid, s.from, s.to, s.radius, s.kind);
  const trunk = skeleton.segments[0];
  if (trunk) addRoots(grid, trunk.radius, seed);
  cullHidden(grid);
  placeBlossoms(grid, seed);
  placeGrass(grid, rng, radius, seed);
  return grid;
}

export function generateTree(link: string, options: TreeOptions): TreeModel {
  const maxVoxels = options.maxVoxels ?? MAX_VOXELS;
  const { unit, radius } = treeScale(options.qrSize);
  const seedWords = hashString(link);
  const seed = seedWords[0];
  const rng = createRng(seedWords);

  const style = STYLES[rng.int(0, STYLES.length - 1)];
  if (!style) throw new Error('no tree style');
  const skeleton = growSkeleton(rng, style, radius);
  const flatten = rng.range(style.flatten[0], style.flatten[1]);
  let clusterRadius = Math.max(1.6, radius * rng.range(style.cluster[0], style.cluster[1]));

  // Grass placement draws from the generator; give every attempt the same draws.
  const grassSeed = createRng([seedWords[1], seedWords[2], seedWords[3], seed]);
  let grid = buildGrid(skeleton, radius, clusterRadius, flatten, grassSeed, seed);
  for (let attempt = 0; grid.cells.size > maxVoxels && attempt < 6; attempt++) {
    clusterRadius *= 0.88;
    const retry = createRng([seedWords[1], seedWords[2], seedWords[3], seed]);
    grid = buildGrid(skeleton, radius, clusterRadius, flatten, retry, seed);
  }

  let voxels: Voxel[] = [...grid.cells.values()].map((cell) => ({
    ...cell,
    rank: hash3(cell.x, cell.y, cell.z, seed ^ (0x9e3779b9 * (KIND_INDEX[cell.kind] + 1))),
    shade: hash3(cell.x, cell.y, cell.z, seed ^ 0x5ade),
  }));

  // Last resort: drop the highest-ranked leaves, blossoms and grass.
  let trimmed = 0;
  if (voxels.length > maxVoxels) {
    const fixed = voxels.filter((v) => v.kind === 'trunk' || v.kind === 'branch');
    const optional = voxels
      .filter((v) => v.kind !== 'trunk' && v.kind !== 'branch')
      .sort((a, b) => a.rank - b.rank);
    const keep = Math.max(0, maxVoxels - fixed.length);
    trimmed = optional.length - keep;
    voxels = [...fixed, ...optional.slice(0, keep)];
  }

  voxels.sort((a, b) => KIND_INDEX[a.kind] - KIND_INDEX[b.kind] || a.rank - b.rank);
  return {
    voxels,
    unit,
    radius,
    stats: { ...measure(voxels), branchTips: skeleton.tips.length, trimmed },
  };
}

function measure(voxels: readonly Voxel[]): Omit<TreeModel['stats'], 'branchTips' | 'trimmed'> {
  const counts = Object.fromEntries(VOXEL_KINDS.map((k) => [k, 0])) as Record<VoxelKind, number>;
  let maxY = 0;
  let minX = 0;
  let maxX = 0;
  let minZ = 0;
  let maxZ = 0;
  for (const v of voxels) {
    counts[v.kind] += 1;
    maxY = Math.max(maxY, v.y);
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minZ = Math.min(minZ, v.z);
    maxZ = Math.max(maxZ, v.z);
  }
  return { height: maxY + 1, spanX: maxX - minX + 1, spanZ: maxZ - minZ + 1, counts };
}

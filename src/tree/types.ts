export type Vec3 = [number, number, number];

/** Which part of the wood a cylinder piece belongs to. */
export type WoodTag = 'trunk' | 'branch' | 'twig';

/**
 * One tapered cylinder piece of the trunk or a branch, in tree lattice units (slab width /
 * treeLattice), y = 0 on the tile tops. Drawn as a 6-sided unit cylinder from `a` to `b`.
 */
export interface WoodPiece {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly r: number;
  readonly tag: WoodTag;
  /** Index into `scene.trunk`: 0 light band, 1 base band, 2 root. */
  readonly color: 0 | 1 | 2;
}

/** One maple leaf card: centre, facing normal, roll about the normal, radius. */
export interface LeafCard {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly n: Vec3;
  readonly roll: number;
  readonly size: number;
  /** Index into the leaf color's `shades`: 0 lit, 1 base, 2 shade. */
  readonly tone: 0 | 1 | 2;
}

export interface TreeModel {
  readonly wood: readonly WoodPiece[];
  readonly leaves: readonly LeafCard[];
  /** Tree height H in lattice units (slab width x heightOfSlab). */
  readonly height: number;
  readonly trunkHeight: number;
  /** Leaf clusters the crown volume was painted from. */
  readonly clusters: number;
  /** Leaf density actually used (lowered when the instance limit is reached). */
  readonly density: number;
}

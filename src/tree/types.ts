export const VOXEL_KINDS = ['trunk', 'branch', 'leaf', 'blossom', 'grass'] as const;

/**
 * - trunk, branch, leaf: the tree itself.
 * - blossom: a spot on the outside of the canopy where a flower can appear (spring).
 * - grass: a spot on the ground around the trunk where a tuft can appear.
 *   Seasons decide later which of these are shown.
 */
export type VoxelKind = (typeof VOXEL_KINDS)[number];

export interface Voxel {
  /** Tree grid position; y = 0 is the first layer above the ground, x/z = 0 is the trunk. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: VoxelKind;
  /**
   * Fixed per position, uniform in [0, 1). A density `d` for a kind shows the voxels
   * with `rank < d`; voxels of a kind are listed in ascending rank, so that is a prefix.
   */
  readonly rank: number;
  /** Brightness variation in [0, 1), applied by the renderer on top of the kind color. */
  readonly shade: number;
}

export interface TreeModel {
  /** Voxels grouped by kind (VOXEL_KINDS order), ascending rank within a kind. */
  readonly voxels: readonly Voxel[];
  /** Edge length of one tree voxel, in QR modules. */
  readonly unit: number;
  /** Largest |x| and |z| any voxel may have. */
  readonly radius: number;
  readonly stats: TreeStats;
}

export interface TreeStats {
  readonly height: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly branchTips: number;
  readonly counts: Readonly<Record<VoxelKind, number>>;
  /** Leaves, blossoms and grass dropped to stay under the voxel limit. */
  readonly trimmed: number;
}

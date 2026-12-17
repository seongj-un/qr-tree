/**
 * The tree for a link (design handoff, tree section, fix 6): tapered cylinder pieces for the
 * trunk and branches, and maple leaf cards on the surface of one crown volume. The same
 * link always grows the same tree; the random draws follow the design prototype, so the
 * crown matches the design renders and their acceptance numbers.
 */
import { hashText, mulberry32 } from '../cells';
import { PALETTE, type DesignPalette } from '../theme/palette';
import { placeLeaves } from './foliage';
import { makeNoise } from './noise';
import { growSkeleton } from './skeleton';
import type { LeafCard, TreeModel } from './types';

/** Wood pieces plus leaf cards the scene draws at most (Hermes decision, design fix 4). */
export const MAX_TREE_INSTANCES = 8000;

export interface TreeOptions {
  /** Leaf density (palette `tree.leaf.density` by default). */
  density?: number;
  /** Instance limit (MAX_TREE_INSTANCES by default). */
  maxInstances?: number;
  palette?: DesignPalette;
}

/**
 * Grow the tree. When wood plus leaves pass the instance limit, the leaves are grown
 * again at a lower density (the handoff's advice), and as a last resort every k-th card
 * is kept; both are deterministic.
 */
export function generateTree(link: string, options: TreeOptions = {}): TreeModel {
  const pal = options.palette ?? PALETTE;
  const limit = options.maxInstances ?? MAX_TREE_INSTANCES;
  let density = options.density ?? pal.tree.leaf.density;
  for (let attempt = 0; ; attempt++) {
    const model = grow(link, pal, density);
    const total = model.wood.length + model.leaves.length;
    if (total <= limit) return model;
    const room = Math.max(1, limit - model.wood.length);
    if (attempt >= 2) return { ...model, leaves: keepEvery(model.leaves, room) };
    density *= (room / model.leaves.length) * 0.97;
  }
}

function grow(link: string, pal: DesignPalette, density: number): TreeModel {
  const rand = mulberry32(hashText(link));
  const noise = makeNoise(mulberry32(hashText(`${link}#n`)));
  const skeleton = growSkeleton(pal.tree, pal.voxel.treeLattice, rand);
  const lr = mulberry32(hashText(`${link}#leaf`));
  const placed = placeLeaves(pal, skeleton, lr, noise, density);
  const cap = Math.round(pal.tree.leaf.max * density);
  return {
    wood: skeleton.wood,
    leaves: placed.length > cap ? keepEvery(placed, cap) : placed,
    height: skeleton.H,
    trunkHeight: skeleton.trunkH,
    clusters: skeleton.clusters.length,
    density,
  };
}

/** Keep `cap` of the cards, spread evenly over the list (the design's deterministic cut). */
function keepEvery(cards: readonly LeafCard[], cap: number): LeafCard[] {
  return cards.filter((_, k) => (k * cap) % cards.length < cap);
}

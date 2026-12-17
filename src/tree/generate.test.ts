import { describe, expect, it } from 'vitest';
import { hashText } from '../cells';
import { PALETTE } from '../theme/palette';
import { generateTree, MAX_TREE_INSTANCES } from './generate';
import { DESIGN_LINKS } from './test-links';
import type { TreeModel } from './types';

// Generation takes hundreds of milliseconds on a loaded runner: grow each link once.
const grown = new Map<string, TreeModel>();
const treeOf = (url: string): TreeModel => {
  let model = grown.get(url);
  if (!model) {
    model = generateTree(url);
    grown.set(url, model);
  }
  return model;
};

/** A fingerprint of every piece and card, rounded so float noise cannot change it. */
function fingerprint(model: TreeModel): string {
  const r = (x: number): string => x.toFixed(3);
  const wood = model.wood
    .map((w) => [...w.a, ...w.b, w.r].map(r).join(',') + w.tag + w.color)
    .join(';');
  const leaves = model.leaves
    .map((c) => [c.x, c.y, c.z, ...c.n, c.roll, c.size].map(r).join(',') + c.tone)
    .join(';');
  return `${model.wood.length}/${model.leaves.length}/${hashText(wood).toString(16)}/${hashText(leaves).toString(16)}`;
}

// One tree takes about 1-2 s on a loaded runner; the density test grows up to four.
describe('generateTree', { timeout: 30_000 }, () => {
  it.each(DESIGN_LINKS)('grows $key within the 8,000 instance limit', ({ url }) => {
    const model = treeOf(url);
    expect(model.wood.length + model.leaves.length).toBeLessThanOrEqual(MAX_TREE_INSTANCES);
    expect(model.density).toBe(PALETTE.tree.leaf.density);
    // Design fix 6: about 200-270 wood pieces and 3,000-3,500 leaf cards per link.
    expect(model.wood.length).toBeGreaterThan(150);
    expect(model.leaves.length).toBeGreaterThan(2000);
    expect(model.height).toBe(Math.round(PALETTE.voxel.treeLattice * PALETTE.tree.heightOfSlab));
    for (const c of model.leaves) {
      expect(Math.hypot(...c.n)).toBeCloseTo(1, 6);
      expect([0, 1, 2]).toContain(c.tone);
      expect(c.size).toBeGreaterThanOrEqual(PALETTE.tree.leaf.size[0]);
      expect(c.size).toBeLessThanOrEqual(PALETTE.tree.leaf.size[1]);
    }
    for (const w of model.wood) {
      expect(['trunk', 'branch', 'twig']).toContain(w.tag);
      expect(w.r).toBeGreaterThan(0);
    }
  });

  it('grows the same tree for the same link, and another for another link', () => {
    const url = DESIGN_LINKS[0]?.url ?? '';
    expect(fingerprint(generateTree(url))).toBe(fingerprint(treeOf(url)));
    expect(fingerprint(treeOf(DESIGN_LINKS[2]?.url ?? ''))).not.toBe(fingerprint(treeOf(url)));
  });

  it('starts the trunk with the root band and alternates the bark bands', () => {
    const trunk = treeOf(DESIGN_LINKS[0]?.url ?? '').wood.filter((w) => w.tag === 'trunk');
    expect(trunk[0]?.color).toBe(2);
    trunk.slice(1).forEach((w, k) => expect(w.color).toBe((k + 1) % 2 ? 1 : 0));
  });

  it('lowers the leaf density, then thins the cards, to stay under a smaller limit', () => {
    const url = DESIGN_LINKS[6]?.url ?? '';
    const full = treeOf(url);
    const limit = 2000;
    const model = generateTree(url, { maxInstances: limit });
    expect(model.wood.length + model.leaves.length).toBeLessThanOrEqual(limit);
    expect(model.density).toBeLessThan(full.density);
    expect(model.wood).toEqual(full.wood);
  });

  // Shared links show the tree these values pin. Regenerate them only on purpose (a new
  // design version), and say in the PR that shared links grow a different tree.
  it.each([
    ['default', '249/3279/6c1d8c72/1013bc03'],
    ['naver', '219/3074/a9554d95/4aeef8c2'],
    ['long', '253/3463/f1d05ba9/8b89c237'],
  ])('golden tree: %s', (key, expected) => {
    const url = DESIGN_LINKS.find((l) => l.key === key)?.url ?? '';
    expect(fingerprint(treeOf(url))).toBe(expected);
  });
});

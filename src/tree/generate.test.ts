import { describe, expect, it } from 'vitest';
import { encodeQr } from '../qr';
import { generateTree, MAX_VOXELS, treeScale } from './generate';
import { createRng, hash3, hashString } from './random';
import { VOXEL_KINDS, type TreeModel } from './types';

const LINKS = Array.from({ length: 50 }, (_, i) => `https://example.com/item/${i + 1}`);
const QR_SIZES = [21, 25, 29, 37, 45, 57, 61, 65, 101, 177];

function qrSizeOf(url: string): number {
  const result = encodeQr(url);
  if (!result.ok) throw new Error(`did not encode: ${url}`);
  return result.qr.size;
}

/** What a person would notice: height, width both ways, branch tips and rough mass. */
function shapeOf(tree: TreeModel): string {
  const { height, spanX, spanZ, branchTips, counts } = tree.stats;
  const mass = Math.round((counts.trunk + counts.branch + counts.leaf) / 40);
  return [height, spanX, spanZ, branchTips, mass].join(':');
}

describe('random', () => {
  it('hashes and draws the same numbers every time', () => {
    expect(hashString('https://a.io/')).toEqual(hashString('https://a.io/'));
    expect(hashString('https://a.io/')).not.toEqual(hashString('https://a.io/x'));
    const a = createRng(hashString('seed'));
    const b = createRng(hashString('seed'));
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(
      Array.from({ length: 5 }, () => b.next()),
    );
  });

  it('stays in range', () => {
    const rng = createRng(hashString('range'));
    for (let i = 0; i < 1000; i++) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const n = rng.int(2, 4);
      expect(n === 2 || n === 3 || n === 4).toBe(true);
    }
    expect(hash3(1, 2, 3, 99)).toBe(hash3(1, 2, 3, 99));
  });
});

describe('generateTree', () => {
  it('gives the same tree for the same link', () => {
    const url = 'https://github.com/seongj-un/qr-tree';
    const size = qrSizeOf(url);
    expect(generateTree(url, { qrSize: size })).toEqual(generateTree(url, { qrSize: size }));
  });

  it('gives at least 45 different shapes for 50 similar links', () => {
    const shapes = new Set(
      LINKS.map((url) => shapeOf(generateTree(url, { qrSize: qrSizeOf(url) }))),
    );
    console.log(`distinct shapes: ${shapes.size}/50`);
    expect(shapes.size).toBeGreaterThanOrEqual(45);
  });

  it.each(QR_SIZES)(
    'stays inside the QR symbol and under the voxel limit (%i modules)',
    (qrSize) => {
      for (const url of LINKS.slice(0, 12)) {
        const tree = generateTree(url, { qrSize });
        expect(tree.voxels.length).toBeLessThanOrEqual(MAX_VOXELS);
        for (const v of tree.voxels) {
          // Voxel x spans [x - 0.5, x + 0.5] tree units around the symbol center.
          expect((Math.abs(v.x) + 0.5) * tree.unit).toBeLessThanOrEqual(qrSize / 2);
          expect((Math.abs(v.z) + 0.5) * tree.unit).toBeLessThanOrEqual(qrSize / 2);
          expect(v.y).toBeGreaterThanOrEqual(0);
        }
      }
    },
  );

  it('honors a lower voxel limit by trimming leaves, never trunk or branches', () => {
    const url = LINKS[3] ?? '';
    const full = generateTree(url, { qrSize: 41 });
    const small = generateTree(url, { qrSize: 41, maxVoxels: 800 });
    expect(small.voxels.length).toBeLessThanOrEqual(800);
    expect(small.stats.counts.trunk + small.stats.counts.branch).toBeGreaterThan(0);
    expect(full.voxels.length).toBeGreaterThan(small.voxels.length);
  });

  it('has a trunk on the ground, a canopy, and every kind', () => {
    for (const url of LINKS.slice(0, 10)) {
      const tree = generateTree(url, { qrSize: 37 });
      expect(
        tree.voxels.some((v) => v.kind === 'trunk' && v.x === 0 && v.z === 0 && v.y === 0),
      ).toBe(true);
      for (const kind of VOXEL_KINDS) expect(tree.stats.counts[kind]).toBeGreaterThan(0);
      expect(tree.stats.height).toBeGreaterThan(8);
    }
  });

  it('lists voxels by kind, then ascending rank, so a density is a prefix', () => {
    const tree = generateTree(LINKS[0] ?? '', { qrSize: 37 });
    const order = (k: string) => VOXEL_KINDS.indexOf(k as (typeof VOXEL_KINDS)[number]);
    for (let i = 1; i < tree.voxels.length; i++) {
      const a = tree.voxels[i - 1];
      const b = tree.voxels[i];
      if (!a || !b) continue;
      expect(order(a.kind) < order(b.kind) || (a.kind === b.kind && a.rank <= b.rank)).toBe(true);
      expect(b.rank >= 0 && b.rank < 1 && b.shade >= 0 && b.shade < 1).toBe(true);
    }
  });

  it('never puts two voxels in one cell', () => {
    const tree = generateTree(LINKS[7] ?? '', { qrSize: 45 });
    const cells = new Set(tree.voxels.map((v) => `${v.x},${v.y},${v.z}`));
    expect(cells.size).toBe(tree.voxels.length);
  });

  it('keeps the tree size flat across QR versions with bigger voxels', () => {
    expect(treeScale(21)).toEqual({ unit: 1, radius: 8 });
    expect(treeScale(37).unit).toBe(1);
    expect(treeScale(177).unit).toBeGreaterThan(1);
    expect(treeScale(177).radius).toBe(22);
  });

  it('generates one tree in under 50 ms on average', () => {
    const sizes = LINKS.map(qrSizeOf);
    generateTree(LINKS[0] ?? '', { qrSize: sizes[0] ?? 37 }); // warm up the JIT
    const times: number[] = [];
    const counts: number[] = [];
    for (const [i, url] of LINKS.entries()) {
      const start = performance.now();
      const tree = generateTree(url, { qrSize: sizes[i] ?? 37 });
      times.push(performance.now() - start);
      counts.push(tree.voxels.length);
    }
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const sorted = [...times].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const max = sorted.at(-1) ?? 0;
    const meanVoxels = Math.round(counts.reduce((a, b) => a + b, 0) / counts.length);
    console.log(
      `tree generation, ${LINKS.length} links: mean ${mean.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, ` +
        `max ${max.toFixed(1)} ms, voxels mean ${meanVoxels}, max ${Math.max(...counts)}`,
    );
    expect(mean).toBeLessThan(50);
  });
});

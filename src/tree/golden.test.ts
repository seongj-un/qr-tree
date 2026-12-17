import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodeQr } from '../qr';
import { scanCase } from '../testing/scan-cases';
import { generateTree, treeScale } from './generate';
import type { TreeModel } from './types';

/**
 * Fixed trees for fixed links, taken from the deployed code (main 0177ad8; the
 * long-200 entry from main 8ab0560, which has the same generator). A shared
 * link must show the same tree after every deploy; any change to generation that moves
 * a voxel or changes a kind, a rank or a shade changes these hashes. If a change is
 * intended, say so in the PR and update them.
 */
const GOLDEN: readonly { url: string; qrSize: number; voxels: number; sha256: string }[] = [
  {
    url: 'https://github.com/seongj-un/qr-tree',
    qrSize: 37,
    voxels: 618,
    sha256: 'bb2e23f87234e2b18c36b3e82875280baa0ff545a01b5eef00705c78211136dd',
  },
  {
    url: 'https://example.com/search?q=voxel+tree&page=2#top',
    qrSize: 41,
    voxels: 930,
    sha256: 'f59f573f06d9799732250df2833dceafae9baf8d07e4ec01766db5eff3bfc811',
  },
  {
    url: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4',
    qrSize: 41,
    voxels: 1620,
    sha256: '9549536fa343214885cb926ef1fc0b7d81b2bf331d8ddb95ead87bd412b361db',
  },
  // QR 77: past the unit-1 range, so this one covers the scaled-voxel branch.
  {
    url: scanCase('long-200').expected,
    qrSize: 77,
    voxels: 1961,
    sha256: '5a3c4fef77d66cfb250722d542704e996823b999506cffc5f90492e293853a4b',
  },
];

it('covers both voxel-size branches of generateTree', () => {
  const units = GOLDEN.map((g) => treeScale(g.qrSize).unit);
  expect(units.some((u) => u === 1)).toBe(true);
  expect(units.some((u) => u > 1)).toBe(true);
});

function digest(tree: TreeModel): string {
  const hash = createHash('sha256');
  hash.update(`${tree.unit}|${tree.radius}\n`);
  for (const v of tree.voxels) hash.update(`${v.x},${v.y},${v.z},${v.kind},${v.rank},${v.shade}\n`);
  return hash.digest('hex');
}

describe('golden trees', () => {
  it.each(GOLDEN.map((g) => [g.url, g]))('%s', (_url, golden) => {
    const qr = encodeQr(golden.url);
    if (!qr.ok) throw new Error('did not encode');
    const tree = generateTree(golden.url, { qrSize: qr.qr.size });
    expect({ qrSize: qr.qr.size, voxels: tree.voxels.length, sha256: digest(tree) }).toEqual({
      qrSize: golden.qrSize,
      voxels: golden.voxels,
      sha256: golden.sha256,
    });
  });
});

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodeQr } from '../qr';
import { scanCase } from '../testing/scan-cases';
import { generateTree, treeScale } from './generate';
import type { TreeModel } from './types';

/**
 * Fixed trees for fixed links. A shared link must show the same tree after every
 * deploy; any change to generation that moves a voxel or changes a kind, a rank or a
 * shade changes these hashes. If a change is intended, say so in the PR and update them.
 *
 * Updated when the QR code moved to level M (versions 1-10): the generator is
 * unchanged, but it sizes the tree from the QR size, which changed for every link.
 */
const GOLDEN: readonly { url: string; qrSize: number; voxels: number; sha256: string }[] = [
  {
    url: 'https://github.com/seongj-un/qr-tree',
    qrSize: 29,
    voxels: 304,
    sha256: '0834f6fae6db08376df8b3d122e4dcbcbd702378193aed26ed08abb6fa3fed5f',
  },
  {
    url: 'https://example.com/search?q=voxel+tree&page=2#top',
    qrSize: 33,
    voxels: 575,
    sha256: '385b6d6fc540b412e21b24b17a14ae15136018d63e52d54f16b3974de2683a7e',
  },
  {
    url: 'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4',
    qrSize: 33,
    voxels: 997,
    sha256: 'fdfabc152966b69205d27515b198c3e293bb4ca6470235e580de9e0f3166ebfd',
  },
  // QR 57 (version 10): past the unit-1 range, so these cover the scaled-voxel branch.
  {
    url: scanCase('long-200').expected,
    qrSize: 57,
    voxels: 3082,
    sha256: '48ee0e25da171863ed81e50e7843c4767ee997d8bcf9366949562567d5b65dce',
  },
  {
    url: scanCase('limit').expected,
    qrSize: 57,
    voxels: 1742,
    sha256: '44c21fad300860597c8127fe45393e807496b45c38eff86f49a8dab8e2b54b9c',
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

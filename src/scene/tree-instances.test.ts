import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, classifyModules } from '../cells';
import { encodeQr } from '../qr';
import { PALETTE } from '../theme/palette';
import { generateTree } from '../tree/generate';
import { Fallen } from './grass';
import { PartlyFlatMaterial } from './partly-flat-material';
import { LEAF_STRIDE, prepareTree, transferables, WOOD_STRIDE } from './tree-instances';
import { TreeMesh } from './tree-mesh';

const url = PALETTE.qr.defaultUrl;
const encoded = encodeQr(url);
if (!encoded.ok) throw new Error('did not encode');
const cells = classifyModules(encoded.qr, url, PALETTE.voxel.grassBand);
const model = generateTree(url);
const tree = prepareTree(model, cells, url);

describe('prepareTree', { timeout: 30_000 }, () => {
  it('lays out one record per wood piece and per leaf card', () => {
    expect(tree.wood.length).toBe(model.wood.length * WOOD_STRIDE);
    expect(Array.from(tree.woodColor)).toEqual(model.wood.map((w) => w.color));
    expect(tree.leaves.length).toBe(model.leaves.length * LEAF_STRIDE);
    expect(Array.from(tree.tones)).toEqual(model.leaves.map((c) => c.tone));
  });

  it('turns each card to its normal standing, and flat when folded', () => {
    const z = new Vector3();
    const q = new Quaternion();
    model.leaves.forEach((c, k) => {
      const o = k * LEAF_STRIDE;
      const at = (i: number): number => tree.leaves[o + i] ?? Number.NaN;
      z.set(0, 0, 1).applyQuaternion(q.set(at(3), at(4), at(5), at(6)));
      expect(z.distanceTo(new Vector3(...c.n))).toBeLessThan(1e-5);
      z.set(0, 0, 1).applyQuaternion(q.set(at(7), at(8), at(9), at(10)));
      expect(z.distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-5);
    });
  });

  // The rotations are written out so the worker does not load three.js; they must be the
  // ones three.js gives (roll about the card axis, then Z to the normal or to up).
  it('rotates like three.js', () => {
    const Z = new Vector3(0, 0, 1);
    const Y = new Vector3(0, 1, 0);
    const v = cells.size / PALETTE.voxel.treeLattice;
    const close = (data: Float32Array, o: number, q: Quaternion): void => {
      const got = [data[o], data[o + 1], data[o + 2], data[o + 3]] as number[];
      [q.x, q.y, q.z, q.w].forEach((x, i) =>
        expect(Math.abs((got[i] ?? 9) - x)).toBeLessThan(1e-6),
      );
    };
    model.leaves.forEach((c, k) => {
      const roll = new Quaternion().setFromAxisAngle(Z, c.roll);
      const q0 = new Quaternion().setFromUnitVectors(Z, new Vector3(...c.n)).multiply(roll);
      const q1 = new Quaternion().setFromUnitVectors(Z, Y).multiply(roll);
      close(tree.leaves, k * LEAF_STRIDE + 3, q0);
      close(tree.leaves, k * LEAF_STRIDE + 7, q1);
    });
    model.wood.forEach((w, k) => {
      const dir = new Vector3(...w.b)
        .sub(new Vector3(...w.a))
        .multiplyScalar(v)
        .normalize();
      close(tree.wood, k * WOOD_STRIDE + 3, new Quaternion().setFromUnitVectors(Y, dir));
    });
  });

  it('lands every card on a leaf module', () => {
    const n = cells.size;
    for (let k = 0; k < model.leaves.length; k++) {
      const col = Math.floor((tree.leaves[k * LEAF_STRIDE + 13] ?? Number.NaN) + n / 2);
      const row = Math.floor((tree.leaves[k * LEAF_STRIDE + 14] ?? Number.NaN) + n / 2);
      expect(cells.kind[row * n + col]).toBe(CELL.leaf);
    }
  });

  it('is the same for the same link', () => {
    const again = prepareTree(generateTree(url), cells, url);
    expect(again.leaves).toEqual(tree.leaves);
    expect(again.wood).toEqual(tree.wood);
    expect(again.topY).toBe(tree.topY);
  });

  it('hands its four buffers over without copying', () => {
    const copy = prepareTree(model, cells, url);
    const moved = structuredClone(copy, { transfer: transferables(copy) });
    expect(transferables(tree)).toHaveLength(4);
    expect(copy.leaves.byteLength).toBe(0);
    expect(moved.leaves).toEqual(tree.leaves);
    expect(moved.tones).toEqual(tree.tones);
  });
});

describe('leaf cards', () => {
  it('are the same card and material on the tree as on the ground', () => {
    const shades = PALETTE.seasons.autumn.leaf.options[0]?.shades;
    if (!shades) throw new Error('no autumn color');
    const mesh = new TreeMesh(tree, shades);
    const fallen = new Fallen(cells.size, url, PALETTE.seasons.autumn, shades);
    const crown = mesh.leaves.material;
    const ground = fallen.mesh.material;
    expect(crown).toBeInstanceOf(PartlyFlatMaterial);
    expect(ground).toBeInstanceOf(PartlyFlatMaterial);
    if (!(crown instanceof PartlyFlatMaterial) || !(ground instanceof PartlyFlatMaterial)) return;
    expect([crown.flatten, crown.albedo]).toEqual([ground.flatten, ground.albedo]);
    expect([crown.flatten, crown.albedo]).toEqual([
      PALETTE.tree.leaf.flatten,
      PALETTE.tree.leaf.albedo,
    ]);
    expect([crown.vertexColors, crown.side]).toEqual([ground.vertexColors, ground.side]);
    expect(crown.customProgramCacheKey()).toBe(ground.customProgramCacheKey());
    for (const name of ['position', 'normal', 'color']) {
      expect(mesh.leaves.geometry.getAttribute(name).array).toEqual(
        fallen.mesh.geometry.getAttribute(name).array,
      );
    }
    expect(mesh.leaves.geometry.getIndex()?.array).toEqual(fallen.mesh.geometry.getIndex()?.array);
    mesh.dispose();
    fallen.dispose();
  });
});

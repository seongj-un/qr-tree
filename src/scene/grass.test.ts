import { Euler, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CELL, classifyModules, type Cells } from '../cells';
import { encodeQr } from '../qr';
import { PALETTE, type Season } from '../theme/palette';
import { LEAF_SPAN, leafOutlinePoints } from '../tree/leaf-shape';
import { Fallen, Grass, makeBlades, makeFallen } from './grass';
import { makeLeafGeometry } from './leaf-geometry';

/** The design's nine links (tools/render_batch.py LINKS). */
const LINKS = [
  PALETTE.qr.defaultUrl,
  'https://www.instagram.com/reel/Dee1YrKocWA/',
  'https://www.naver.com',
  'https://github.com/seongj-un',
  'https://github.com/seongj-un/qr-tree',
  'https://www.google.com',
  'https://example.com',
  'https://ko.wikipedia.org/wiki/%EB%82%98%EB%AC%B4',
  'https://example.com/a/very/long/path?with=query&and=more-parameters-here-1234567890',
];
const SEASONS: Season[] = ['spring', 'summer', 'autumn'];

function cellsOf(url: string): Cells {
  const result = encodeQr(url);
  if (!result.ok) throw new Error(`did not encode: ${url}`);
  return classifyModules(result.qr, url, PALETTE.voxel.grassBand);
}

const G = PALETTE.grass;

describe('grass blades', () => {
  it('puts 7-9 blades on every grass module and none elsewhere, within the spread', () => {
    for (const url of LINKS) {
      const cells = cellsOf(url);
      const n = cells.size;
      const perModule = new Map<number, number>();
      for (const b of makeBlades(cells, url, PALETTE.seasons.spring)) {
        const c = Math.round(b.x + n / 2 - 0.5);
        const r = Math.round(b.z + n / 2 - 0.5);
        const i = r * n + c;
        expect(cells.kind[i]).toBe(CELL.grass);
        expect(Math.abs(b.x - (c - n / 2 + 0.5))).toBeLessThanOrEqual(G.spread / 2);
        expect(Math.abs(b.z - (r - n / 2 + 0.5))).toBeLessThanOrEqual(G.spread / 2);
        perModule.set(i, (perModule.get(i) ?? 0) + 1);
      }
      const grassModules = cells.kind.filter((k) => k === CELL.grass).length;
      expect(perModule.size).toBe(grassModules);
      for (const count of perModule.values()) {
        expect(count).toBeGreaterThanOrEqual(7);
        expect(count).toBeLessThanOrEqual(9);
      }
    }
  });

  it('keeps height, width and lean in the design ranges, leaning away from the module centre', () => {
    const url = PALETTE.qr.defaultUrl;
    const cells = cellsOf(url);
    const n = cells.size;
    for (const b of makeBlades(cells, url, PALETTE.seasons.summer)) {
      expect(b.h).toBeGreaterThanOrEqual(0.5);
      expect(b.h).toBeLessThanOrEqual(1.1);
      expect(b.w).toBeGreaterThanOrEqual(0.34);
      expect(b.w).toBeLessThanOrEqual(0.48);
      expect(b.tilt).toBeGreaterThanOrEqual(0.22);
      expect(b.tilt).toBeLessThanOrEqual(0.55);
      // Rotating up (0, 1, 0) about the axis moves the tip within 0.4 rad of the offset.
      const ox = b.x - (Math.round(b.x + n / 2 - 0.5) - n / 2 + 0.5);
      const oz = b.z - (Math.round(b.z + n / 2 - 0.5) - n / 2 + 0.5);
      const tip = new Vector3(0, 1, 0).applyAxisAngle(new Vector3(...b.axis), b.tilt);
      const away = Math.atan2(tip.z, tip.x) - Math.atan2(oz, ox);
      const wrapped = Math.atan2(Math.sin(away), Math.cos(away));
      expect(Math.abs(wrapped)).toBeLessThanOrEqual(0.4 + 1e-9);
    }
  });

  it('colors the lower part green and only the tip pink, on about 30% of spring blades', () => {
    for (const season of SEASONS) {
      const palette = PALETTE.seasons[season];
      let pink = 0;
      let total = 0;
      for (const url of LINKS) {
        for (const b of makeBlades(cellsOf(url), url, palette)) {
          expect(palette.grass.blades).toContain(b.color);
          if (b.tipColor === palette.grass.tip) pink++;
          else expect(b.tipColor).toBe(palette.grass.tipLight);
          total++;
        }
      }
      if (season === 'spring') expect(pink / total).toBeCloseTo(0.3, 1);
      else expect(pink).toBe(0);
    }
  });

  it('is the same for the same link and different for another', () => {
    const url = LINKS[1] as string;
    const a = makeBlades(cellsOf(url), url, PALETTE.seasons.spring);
    expect(makeBlades(cellsOf(url), url, PALETTE.seasons.spring)).toEqual(a);
    const other = LINKS[2] as string;
    expect(makeBlades(cellsOf(other), other, PALETTE.seasons.spring)).not.toEqual(a);
  });

  it('draws lower parts and tips with one matrix per blade, and lies down by t 0.5', () => {
    const url = PALETTE.qr.defaultUrl;
    const grass = new Grass(cellsOf(url), url, PALETTE.seasons.spring);
    const [lower, tips] = grass.mesh.children as [InstancedMesh, InstancedMesh];
    expect(lower.count).toBe(grass.count);
    expect(tips.count).toBe(grass.count);
    const a = new Matrix4();
    const b = new Matrix4();
    for (let k = 0; k < grass.count; k += 37) {
      lower.getMatrixAt(k, a);
      tips.getMatrixAt(k, b);
      expect(a.equals(b)).toBe(true);
    }
    grass.setT(0.49);
    expect(grass.mesh.visible).toBe(true);
    grass.setT(0.5);
    expect(grass.mesh.visible).toBe(false);
    grass.dispose();
  });

  /**
   * The finder patterns' light ring, seen from the tree camera: the share of its top face
   * no blade covers. Blades stand above the ground, so any blade that projects onto a
   * ground point is in front of it.
   */
  function finderRingVisible(url: string, season: Season): number[] {
    const cells = cellsOf(url);
    const n = cells.size;
    const grass = new Grass(cells, url, PALETTE.seasons[season]);
    const [lower] = grass.mesh.children as [InstancedMesh];
    const view = new Quaternion().setFromEuler(
      new Euler(
        (-PALETTE.camera.tree.elevationDeg * Math.PI) / 180,
        (PALETTE.camera.tree.azimuthDeg * Math.PI) / 180,
        0,
        'YXZ',
      ),
    );
    const right = new Vector3(1, 0, 0).applyQuaternion(view);
    const up = new Vector3(0, 1, 0).applyQuaternion(view);
    const project = (p: Vector3): [number, number] => [p.dot(right), p.dot(up)];
    // Each blade as its two full crossed triangles (lower part and tip together).
    const cards = [
      [new Vector3(-0.5, 0, 0), new Vector3(0.5, 0, 0), new Vector3(0, 1, 0)],
      [new Vector3(0, 0, 0.5), new Vector3(0, 0, -0.5), new Vector3(0, 1, 0)],
    ];
    const triangles: { tri: [number, number][]; x: number; z: number }[] = [];
    const m = new Matrix4();
    for (let k = 0; k < grass.count; k++) {
      lower.getMatrixAt(k, m);
      const base = new Vector3().setFromMatrixPosition(m);
      for (const card of cards) {
        triangles.push({
          tri: card.map((v) => project(v.clone().applyMatrix4(m))),
          x: base.x,
          z: base.z,
        });
      }
    }
    grass.dispose();
    const inside = (p: [number, number], t: [number, number][]): boolean => {
      const [a, b, c] = t as [[number, number], [number, number], [number, number]];
      const side = (u: [number, number], v: [number, number]) =>
        (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]);
      const d1 = side(a, b);
      const d2 = side(b, c);
      const d3 = side(c, a);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    };
    const shares: number[] = [];
    for (const [c0, r0] of [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ] as const) {
      let seen = 0;
      let total = 0;
      for (let r = r0 + 1; r <= r0 + 5; r++) {
        for (let c = c0 + 1; c <= c0 + 5; c++) {
          if (Math.max(Math.abs(c - c0 - 3), Math.abs(r - r0 - 3)) !== 2) continue;
          const cx = c - n / 2 + 0.5;
          const cz = r - n / 2 + 0.5;
          const near = triangles.filter((t) => Math.hypot(t.x - cx, t.z - cz) < 3);
          for (let v = 0; v < 8; v++) {
            for (let u = 0; u < 8; u++) {
              const p = project(
                new Vector3(
                  cx - 0.4375 + u * 0.125,
                  PALETTE.voxel.tileHeight,
                  cz - 0.4375 + v * 0.125,
                ),
              );
              if (!near.some((t) => inside(p, t.tri))) seen++;
              total++;
            }
          }
        }
      }
      shares.push(seen / total);
    }
    return shares;
  }

  it('leaves the light ring of every finder pattern readable from the tree camera', () => {
    // Measured over 9 links x 3 seasons x 3 finders: at least 59.1% visible, 64.2% on
    // average. Taller or more leaning blades would close the ring.
    const all: number[] = [];
    for (const url of LINKS) {
      for (const season of SEASONS) all.push(...finderRingVisible(url, season));
    }
    const mean = all.reduce((s, v) => s + v, 0) / all.length;
    console.log(
      `finder light ring visible: min ${Math.min(...all).toFixed(3)}, mean ${mean.toFixed(3)}`,
    );
    expect(Math.min(...all)).toBeGreaterThan(0.55);
    expect(mean).toBeGreaterThan(0.6);
  });
});

describe('fallen leaves', () => {
  it('lies leaf cards inside the slab around the trunk, sized by width, in two tones', () => {
    for (const season of SEASONS) {
      const palette = PALETTE.seasons[season];
      for (const url of LINKS) {
        const n = cellsOf(url).size;
        const leaves = makeFallen(n, url, palette);
        expect(leaves.length).toBeGreaterThan(0);
        expect(leaves.length).toBeLessThanOrEqual(palette.fallen.count);
        for (const leaf of leaves) {
          expect(Math.hypot(leaf.x, leaf.z)).toBeLessThanOrEqual(n * palette.fallen.radiusOfSlab);
          expect(Math.abs(leaf.x)).toBeLessThanOrEqual(n / 2 - 0.6);
          expect(Math.abs(leaf.z)).toBeLessThanOrEqual(n / 2 - 0.6);
          expect(leaf.size).toBeGreaterThanOrEqual(palette.fallen.size[0]);
          expect(leaf.size).toBeLessThanOrEqual(palette.fallen.size[1]);
        }
        expect(makeFallen(n, url, palette)).toEqual(leaves);
      }
    }
  });

  it('draws each card flat on the tiles at its width across, and shrinks it away by t 0.3', () => {
    const url = PALETTE.qr.defaultUrl;
    const n = cellsOf(url).size;
    const shades = PALETTE.seasons.autumn.leaf.options[0]?.shades;
    if (!shades) throw new Error('no autumn color');
    const fallen = new Fallen(n, url, PALETTE.seasons.autumn, shades);
    const leaves = makeFallen(n, url, PALETTE.seasons.autumn);
    expect(fallen.count).toBe(leaves.length);
    const m = new Matrix4();
    const p = new Vector3();
    const q = new Quaternion();
    const s = new Vector3();
    leaves.forEach((leaf, k) => {
      fallen.mesh.getMatrixAt(k, m);
      m.decompose(p, q, s);
      // Instance matrices are float32.
      expect(p.y).toBeCloseTo(PALETTE.voxel.tileHeight + 0.02, 6);
      // The card's face (+Z) points up.
      const normal = new Vector3(0, 0, 1).applyQuaternion(q);
      expect(normal.y).toBeCloseTo(1, 6);
      expect(s.x * LEAF_SPAN).toBeCloseTo(leaf.size, 6);
    });
    fallen.setT(0.29);
    expect(fallen.mesh.visible).toBe(true);
    fallen.setT(0.3);
    expect(fallen.mesh.visible).toBe(false);
    fallen.dispose();
  });
});

describe('leaf card', () => {
  it('is LEAF_SPAN wide at scale 1, a fan from the centre with a darker heart', () => {
    const points = leafOutlinePoints();
    const xs = points.map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(LEAF_SPAN, 1);
    expect(Math.max(...points.map(([, y]) => y))).toBeCloseTo(1, 9);
    const geometry = makeLeafGeometry();
    expect(geometry.getAttribute('position').count).toBe(points.length + 1);
    expect(geometry.getIndex()?.count).toBe(points.length * 3);
    expect(geometry.getAttribute('color').getX(0)).toBeCloseTo(0.86, 6);
    geometry.dispose();
  });
});

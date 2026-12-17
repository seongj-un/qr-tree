import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CELL, classifyModules, flatColorAt, hashText, mulberry32 } from './cells';
import { encodeQr } from './qr';
import { flatColors, PALETTE } from './theme/palette';

function cellsOf(url: string) {
  const result = encodeQr(url);
  if (!result.ok) throw new Error('did not encode');
  return { qr: result.qr, cells: classifyModules(result.qr, url, PALETTE.voxel.grassBand) };
}

describe('classifyModules', () => {
  it('marks light, grass (finders and the edge band) and leaf modules', () => {
    const { qr, cells } = cellsOf(PALETTE.qr.defaultUrl);
    const n = qr.size;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        const dark = qr.modules[i] === 1;
        const finder = (c < 7 && r < 7) || (c >= n - 7 && r < 7) || (c < 7 && r >= n - 7);
        const edge = Math.min(c, r, n - 1 - c, n - 1 - r) <= 1;
        const expected = !dark ? CELL.light : finder || edge ? CELL.grass : CELL.leaf;
        expect(cells.kind[i]).toBe(expected);
        expect(cells.tone[i]).toBe(dark ? cells.tone[i] : -1);
        if (dark) expect([0, 1, 2]).toContain(cells.tone[i]);
      }
    }
  });

  it('puts deeper tones toward the middle', () => {
    const { qr, cells } = cellsOf('https://example.com/projects/voxel-tree/releases');
    const n = qr.size;
    const mean = (near: boolean) => {
      let sum = 0;
      let count = 0;
      for (let i = 0; i < n * n; i++) {
        if (cells.kind[i] === CELL.light) continue;
        const d = Math.hypot((i % n) - (n - 1) / 2, Math.floor(i / n) - (n - 1) / 2);
        if (near === d < n / 4) {
          sum += cells.tone[i] ?? 0;
          count++;
        }
      }
      return sum / count;
    };
    expect(mean(true)).toBeGreaterThan(mean(false));
  });

  /**
   * Pinned after a one-off cell-by-cell comparison with the design prototype
   * (mockup/scene.js classifyModules) for five links, 18 to 200 characters: 0 cells
   * differed. Any change to the rule or the random sequence changes the colors of every
   * shared code, so it must be deliberate.
   */
  it.each([
    [PALETTE.qr.defaultUrl, '0f95162e'],
    ['https://naver.com/', '7806df82'],
  ])('matches the pinned cells of %s', (url, prefix) => {
    const { cells } = cellsOf(url);
    const digest = createHash('sha256')
      .update(Buffer.from(cells.kind))
      .update(Buffer.from(new Uint8Array(cells.tone.buffer)))
      .digest('hex');
    expect(digest.slice(0, 8)).toBe(prefix);
  });

  it('keeps FNV-1a and mulberry32 as in the prototype', () => {
    expect(hashText('')).toBe(2166136261);
    expect(hashText('a')).toBe(0xe40c292c);
    const rand = mulberry32(1);
    expect([rand(), rand()].map((v) => v.toFixed(8))).toEqual(['0.62707394', '0.00273572']);
  });
});

describe('flatColorAt', () => {
  it('reads light, grass and leaf colors by tone', () => {
    const { cells } = cellsOf(PALETTE.qr.defaultUrl);
    const colors = flatColors('autumn', 'red');
    for (let i = 0; i < cells.kind.length; i++) {
      const tone = cells.tone[i] as 0 | 1 | 2;
      const expected =
        cells.kind[i] === CELL.light
          ? colors.light
          : cells.kind[i] === CELL.grass
            ? colors.grass[tone]
            : colors.leaf[tone];
      expect(flatColorAt(cells, i, colors)).toBe(expected);
    }
  });
});

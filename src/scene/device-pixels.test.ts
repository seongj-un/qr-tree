import { describe, expect, it } from 'vitest';
import { snapToDevicePixels, type Box } from './device-pixels';

const RATIOS = [1, 1.1, 1.25, 1.5, 1.75, 2, 2.25, 2.625, 3, 1.100000023841858];

/** Deterministic pseudo-random layout boxes with fractional positions and sizes. */
function boxes(count: number): Box[] {
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: count }, () => ({
    left: Math.round(next() * 400 * 64) / 64,
    top: Math.round(next() * 300 * 64) / 64,
    width: 280 + Math.round(next() * 1200 * 64) / 64,
    height: 280 + Math.round(next() * 700 * 64) / 64,
  }));
}

const onPixel = (cssPx: number, dpr: number) =>
  Math.abs(cssPx * dpr - Math.round(cssPx * dpr)) < 1e-6;

describe('snapToDevicePixels', () => {
  it.each(RATIOS)('puts every edge on a device pixel, inside the container (dpr %d)', (dpr) => {
    for (const box of boxes(200)) {
      const s = snapToDevicePixels(box, dpr);
      const left = box.left + s.offsetX;
      const top = box.top + s.offsetY;
      expect(onPixel(left, dpr)).toBe(true);
      expect(onPixel(top, dpr)).toBe(true);
      expect(onPixel(left + s.width, dpr)).toBe(true);
      expect(onPixel(top + s.height, dpr)).toBe(true);
      expect(Number.isInteger(s.deviceWidth) && Number.isInteger(s.deviceHeight)).toBe(true);
      expect(s.deviceWidth).toBeCloseTo(s.width * dpr, 6);
      // Inside the container, losing less than one device pixel per side.
      expect(s.offsetX).toBeGreaterThanOrEqual(0);
      expect(s.offsetY).toBeGreaterThanOrEqual(0);
      expect(left + s.width).toBeLessThanOrEqual(box.left + box.width + 1e-9);
      expect(top + s.height).toBeLessThanOrEqual(box.top + box.height + 1e-9);
      expect(box.width - s.width).toBeLessThan(2 / dpr + 1e-9);
      expect(box.height - s.height).toBeLessThan(2 / dpr + 1e-9);
    }
  });

  it('leaves an already aligned box alone', () => {
    expect(snapToDevicePixels({ left: 0, top: 48, width: 360, height: 522 }, 2)).toEqual({
      offsetX: 0,
      offsetY: 0,
      width: 360,
      height: 522,
      deviceWidth: 720,
      deviceHeight: 1044,
    });
  });

  it('trims a fractional box at 1.5x', () => {
    // 77.5 css = 116.25 device px: start at 117 (78 css), end at floor(1.5 * 600.7) = 901.
    const s = snapToDevicePixels({ left: 10, top: 77.5, width: 300, height: 523.2 }, 1.5);
    expect(s.offsetY).toBeCloseTo(0.5, 9);
    expect(s.deviceHeight).toBe(901 - 117);
    expect(s.deviceWidth).toBe(450);
  });

  it('does not lose a pixel to float noise in the layout', () => {
    // 0.1 + 0.2 is 0.30000000000000004: still device pixel 3 at 10x, not 4.
    const s = snapToDevicePixels({ left: 0.1 + 0.2, top: 0, width: 99.7, height: 100 }, 10);
    expect(s.offsetX).toBeCloseTo(0, 9);
    expect(s.deviceWidth).toBe(997);
  });

  it('falls back to 1 for a broken ratio and never returns a negative size', () => {
    expect(snapToDevicePixels({ left: 0, top: 0, width: 10, height: 10 }, 0).deviceWidth).toBe(10);
    expect(snapToDevicePixels({ left: 0, top: 0, width: 10, height: 10 }, NaN).deviceWidth).toBe(
      10,
    );
    expect(snapToDevicePixels({ left: 5.5, top: 0, width: 0.2, height: 0 }, 1)).toMatchObject({
      deviceWidth: 0,
      deviceHeight: 0,
    });
  });
});

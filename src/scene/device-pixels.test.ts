import { describe, expect, it } from 'vitest';
import { deviceStep, LAYOUT_UNITS_PER_PX, snapToDevicePixels, type Box } from './device-pixels';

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
      // Inside the container, losing less than one step per side.
      const step = deviceStep(dpr);
      expect(s.offsetX).toBeGreaterThanOrEqual(0);
      expect(s.offsetY).toBeGreaterThanOrEqual(0);
      expect(left + s.width).toBeLessThanOrEqual(box.left + box.width + 1e-9);
      expect(top + s.height).toBeLessThanOrEqual(box.top + box.height + 1e-9);
      expect(box.width - s.width).toBeLessThan((2 * step) / dpr + 1e-9);
      expect(box.height - s.height).toBeLessThan((2 * step) / dpr + 1e-9);
    }
  });

  it('finds the shortest run of device pixels that is a whole number of 1/64 css px', () => {
    const steps = Object.fromEntries(RATIOS.map((dpr) => [dpr, deviceStep(dpr)]));
    expect(steps).toEqual({
      1: 1,
      1.1: 11,
      1.25: 5,
      1.5: 3,
      1.75: 7,
      2: 1,
      2.25: 9,
      2.625: 21,
      3: 3,
      // A zoom level stored as a float32: no short run is exact.
      1.100000023841858: 1,
    });
    expect(deviceStep(0)).toBe(1);
    expect(deviceStep(NaN)).toBe(1);
  });

  it.each(RATIOS.filter((dpr) => deviceStep(dpr) > 1 || Number.isInteger(dpr)))(
    'gives css lengths in whole 1/64 px, so the browser keeps the size exact (dpr %d)',
    (dpr) => {
      const step = deviceStep(dpr);
      const whole64 = (cssPx: number) => Number.isInteger(cssPx * LAYOUT_UNITS_PER_PX);
      for (const box of boxes(200)) {
        const s = snapToDevicePixels(box, dpr);
        expect(s.deviceWidth % step).toBe(0);
        expect(s.deviceHeight % step).toBe(0);
        // The container comes from layout (whole 1/64 px), so these are what CSS keeps.
        expect(whole64(s.offsetX) && whole64(s.offsetY)).toBe(true);
        expect(whole64(s.width) && whole64(s.height)).toBe(true);
        // Read back as the browser does: css length x ratio, nothing left to round.
        expect(Math.abs(s.width * dpr - s.deviceWidth)).toBeLessThan(1e-9);
        expect(Math.abs(s.height * dpr - s.deviceHeight)).toBeLessThan(1e-9);
        expect(onPixel(box.left + s.offsetX, dpr) && onPixel(box.top + s.offsetY, dpr)).toBe(true);
      }
    },
  );

  it('fits the 1440 x 634 stage at 1.25 in multiples of 5 device pixels', () => {
    // 634 css = 792.5 device px; 792 is not a whole 1/64 css px at 1.25 (633.6), 790 is.
    expect(snapToDevicePixels({ left: 0, top: 0, width: 1440, height: 634 }, 1.25)).toEqual({
      offsetX: 0,
      offsetY: 0,
      width: 1440,
      height: 632,
      deviceWidth: 1800,
      deviceHeight: 790,
    });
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

  it('trims a fractional box at 1.5x in steps of 3 device pixels', () => {
    // 77.5 css = 116.25 device px: start at 117 (78 css); the end, floor(1.5 * 600.7) = 901,
    // comes back to 900 so the height is whole steps (783 device px = 522 css).
    const s = snapToDevicePixels({ left: 10, top: 77.5, width: 300, height: 523.2 }, 1.5);
    expect(s.offsetY).toBe(0.5);
    expect(s.deviceHeight).toBe(900 - 117);
    expect(s.height).toBe(522);
    expect(s.deviceWidth).toBe(450);
  });

  it('does not lose a pixel to float noise in the layout', () => {
    // 0.1 + 0.2 + 0.7 is 1.0000000000000002: still device pixel 1 at 1x, not 2.
    const s = snapToDevicePixels({ left: 0.1 + 0.2 + 0.7, top: 0, width: 99, height: 100 }, 1);
    expect(s.offsetX).toBe(0);
    expect(s.deviceWidth).toBe(99);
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

import { describe, expect, it } from 'vitest';
import {
  deviceStep,
  LAYOUT_UNITS_PER_PX,
  MAX_STEP_CSS,
  RATIO_SLACK,
  snapToDevicePixels,
  type Box,
} from './device-pixels';

/** Zoom levels as Chromium reports them: the ratio is kept as a float32. */
const ZOOM_110 = Math.fround(1.1);
const ZOOM_90 = Math.fround(0.9);
const RETINA_110 = Math.fround(2 * 1.1);
/** A 1.75x screen at 110 %: its shortest run is 77 device px = 40 CSS px, too long. */
const NO_STEP = Math.fround(1.75 * 1.1);

const RATIOS = [
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.25,
  2.625,
  2.8125,
  3,
  ZOOM_110,
  ZOOM_90,
  RETINA_110,
  Math.fround(1.5 * 1.1),
  NO_STEP,
];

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

/**
 * On a device pixel, as layout sees it: within 1/1000 device px (layout keeps 1/64 px).
 * A float32 ratio puts a whole-step edge a few 1e-5 device px off in double arithmetic.
 */
const onPixel = (cssPx: number, dpr: number) =>
  Math.abs(cssPx * dpr - Math.round(cssPx * dpr)) < 1e-3;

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
      expect(s.deviceWidth).toBeCloseTo(s.width * dpr, 3);
      // Inside the container, losing less than one step per side.
      const step = deviceStep(dpr);
      expect(s.offsetX).toBeGreaterThanOrEqual(0);
      expect(s.offsetY).toBeGreaterThanOrEqual(0);
      // Up to 1/1000 device px past the edge: snapping forgives that much float noise.
      const noise = 1e-3 / dpr;
      expect(left + s.width).toBeLessThanOrEqual(box.left + box.width + noise);
      expect(top + s.height).toBeLessThanOrEqual(box.top + box.height + noise);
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
      // 450 dpi: 45 device px are 16 CSS px.
      2.8125: 45,
      3: 3,
      // Zoom levels stored as a float32 take the step of the exact ratio.
      [ZOOM_110]: 11,
      [ZOOM_90]: 9,
      [RETINA_110]: 11,
      // A 1.5x screen at 110 %: 33 device px are 20 CSS px, the longest step allowed.
      [Math.fround(1.5 * 1.1)]: 33,
      // No run of at most MAX_STEP_CSS: falls back to 1.
      [NO_STEP]: 1,
    });
    expect(deviceStep(0)).toBe(1);
    expect(deviceStep(NaN)).toBe(1);
  });

  it('never takes a step longer than MAX_STEP_CSS', () => {
    for (let density = 100; density <= 640; density++) {
      const dpr = density / 160;
      expect(deviceStep(dpr) / dpr).toBeLessThanOrEqual(MAX_STEP_CSS * (1 + RATIO_SLACK));
    }
    // 1.75 x 1.1 needs 77 device px = 40 CSS px; 2.625 x 1.25 needs 105 = 32.
    expect(deviceStep(NO_STEP)).toBe(1);
    expect(deviceStep(2.625 * 1.25)).toBe(1);
  });

  it('finds a step for every Android density that is a multiple of 10 dpi', () => {
    for (let density = 100; density <= 640; density += 10) {
      const dpr = density / 160;
      const step = deviceStep(dpr);
      const units = (step / dpr) * LAYOUT_UNITS_PER_PX;
      expect(Math.abs(units - Math.round(units)), `${density} dpi`).toBeLessThan(1e-9);
    }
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
        // Read back as the browser does: css length x ratio, nothing left to round (a
        // float32 ratio is off by its own rounding only, far below 1/64 device px).
        const slack = (n: number) => n * RATIO_SLACK + 1e-9;
        expect(Math.abs(s.width * dpr - s.deviceWidth)).toBeLessThan(slack(s.deviceWidth));
        expect(Math.abs(s.height * dpr - s.deviceHeight)).toBeLessThan(slack(s.deviceHeight));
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

  it('fits a 450 dpi phone stage in steps of 45 device pixels (16 css px)', () => {
    // 384 css wide phone, stage 368 x 500 at 8 css from the left: 1035 x 1406.25 device px.
    const s = snapToDevicePixels({ left: 8, top: 120, width: 368, height: 500 }, 2.8125);
    expect(s).toEqual({
      offsetX: 8,
      offsetY: 8,
      width: 352,
      height: 480,
      deviceWidth: 990,
      deviceHeight: 1350,
    });
  });

  it('fits the 1440 x 634 stage at 110 % in steps of 11 device pixels (10 css px)', () => {
    const s = snapToDevicePixels({ left: 0, top: 0, width: 1440, height: 634 }, ZOOM_110);
    expect(s).toEqual({
      offsetX: 0,
      offsetY: 0,
      width: 1440,
      height: 630,
      deviceWidth: 1584,
      deviceHeight: 693,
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

import { describe, expect, it } from 'vitest';
import { flatScreenColors, hexToRgb, PALETTE } from '../theme/palette';
import { checkPalette } from './palette-check';
import { rasterLink } from './raster';

const colors = flatScreenColors('spring', 'cherry');

function image(pixels: [number, number, number][]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
  return data;
}

describe('checkPalette', () => {
  it('allows light modules, the background and the six dark tones of one combination', () => {
    expect(colors).toHaveLength(8);
    expect(new Set(colors).size).toBe(8);
  });

  it('passes a QR drawn in exactly the palette colors', () => {
    const { data } = rasterLink(
      PALETTE.qr.defaultUrl,
      'spring',
      'cherry',
      PALETTE.scene.background,
      3,
    );
    expect(checkPalette(data, colors)).toMatchObject({ off: 0 });
  });

  it('counts a color one step off as off', () => {
    const [r, g, b] = hexToRgb(PALETTE.scene.flatLight);
    const report = checkPalette(image([hexToRgb(colors[2] ?? '#000000'), [r, g, b - 1]]), colors);
    expect(report.off).toBe(1);
    expect(report.samples).toEqual([`${r},${g},${b - 1} x 1`]);
  });

  it('counts a blend of two palette colors as off', () => {
    const dark = hexToRgb(colors[5] ?? '#000000');
    const light = hexToRgb(PALETTE.scene.flatLight);
    const mid = dark.map((c, i) => Math.round((c + (light[i] ?? 0)) / 2)) as [
      number,
      number,
      number,
    ];
    expect(checkPalette(image([dark, mid, light]), colors).off).toBe(1);
  });

  it('counts a lit light cell (light and shadow left on the flat QR) as off', () => {
    expect(checkPalette(image([[252, 250, 242]]), colors).off).toBe(1);
  });

  it('rejects the dark tones of another color of the same season', () => {
    const lilac = flatScreenColors('spring', 'lilac');
    const lilacOnly = lilac.filter((hex) => !colors.includes(hex));
    expect(lilacOnly).toHaveLength(3);
    expect(checkPalette(image(lilacOnly.map(hexToRgb)), colors).off).toBe(3);
  });
});

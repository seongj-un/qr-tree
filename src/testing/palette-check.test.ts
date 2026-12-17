import { describe, expect, it } from 'vitest';
import { encodeQr } from '../qr';
import { getPalette, hexToRgb, type Hex, type Palette } from '../theme/palette';
import { checkPalette, flatQrColors } from './palette-check';
import { rasterize } from './raster';

const palette = getPalette();

function image(colors: [number, number, number][]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(colors.length * 4);
  colors.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
  return data;
}

describe('checkPalette', () => {
  it('passes a QR drawn in exactly the palette colors', () => {
    const result = encodeQr('https://example.com/');
    if (!result.ok) throw new Error('did not encode');
    const { data } = rasterize(result.qr, palette.ground, 3);
    expect(checkPalette(data, flatQrColors(palette))).toMatchObject({ off: 0 });
  });

  it('counts a color one step off as off', () => {
    const [r, g, b] = hexToRgb(palette.ground.light);
    const report = checkPalette(
      image([hexToRgb(palette.ground.dark), [r, g, b - 1]]),
      flatQrColors(palette),
    );
    expect(report.off).toBe(1);
    expect(report.samples).toEqual([`${r},${g},${b - 1} x 1`]);
  });

  it('counts a blend of two palette colors as off', () => {
    const dark = hexToRgb(palette.ground.dark);
    const light = hexToRgb(palette.ground.light);
    const mid = dark.map((c, i) => Math.round((c + (light[i] ?? 0)) / 2)) as [
      number,
      number,
      number,
    ];
    expect(checkPalette(image([dark, mid, light]), flatQrColors(palette)).off).toBe(1);
  });

  it('counts the lit light cell Momus measured with the flat shading removed', () => {
    expect(checkPalette(image([[252, 250, 242]]), flatQrColors(palette)).off).toBe(1);
  });

  it('takes any palette, so seasonal palettes can reuse it', () => {
    const autumn: Palette = {
      ...palette,
      background: '#f0e6d8' as Hex,
      ground: { dark: '#2a1f17', light: '#fbf4e8', quiet: '#fbf4e8' },
    };
    const colors = flatQrColors(autumn);
    expect(colors).toEqual(['#2a1f17', '#fbf4e8', '#fbf4e8', '#f0e6d8']);
    expect(checkPalette(image([hexToRgb('#f0e6d8')]), colors).off).toBe(0);
    expect(checkPalette(image([hexToRgb(palette.background)]), colors).off).toBe(1);
  });
});

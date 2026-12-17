import { hexToRgb, type Hex, type Palette } from '../theme/palette';

/** Every color the flat QR screen may show: the three ground colors and the background. */
export function flatQrColors(palette: Palette): Hex[] {
  return [palette.ground.dark, palette.ground.light, palette.ground.quiet, palette.background];
}

export interface PaletteReport {
  pixels: number;
  /** Pixels whose RGB is not exactly one of the allowed colors. */
  off: number;
  /** The most frequent off colors, as `r,g,b x count`, for failure messages. */
  samples: string[];
}

/**
 * Compare every pixel of RGBA data with the allowed colors, exactly. There is no
 * tolerance and no allowance for blended edges: with module edges on pixel
 * boundaries the flat QR has none, and any other color is something left on the cells
 * (tree, shadow, light) or a palette value that did not come through unchanged.
 * Alpha is ignored; the captures are opaque.
 */
export function checkPalette(
  data: Uint8Array | Uint8ClampedArray,
  colors: readonly Hex[],
): PaletteReport {
  const allowed = new Set(
    colors.map((hex) => {
      const [r, g, b] = hexToRgb(hex);
      return (r << 16) | (g << 8) | b;
    }),
  );
  const pixels = Math.floor(data.length / 4);
  const offColors = new Map<number, number>();
  let off = 0;
  for (let i = 0; i < pixels; i++) {
    const rgb = ((data[i * 4] ?? 0) << 16) | ((data[i * 4 + 1] ?? 0) << 8) | (data[i * 4 + 2] ?? 0);
    if (allowed.has(rgb)) continue;
    off++;
    offColors.set(rgb, (offColors.get(rgb) ?? 0) + 1);
  }
  const samples = [...offColors.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([rgb, count]) => `${(rgb >> 16) & 0xff},${(rgb >> 8) & 0xff},${rgb & 0xff} x ${count}`);
  return { pixels, off, samples };
}

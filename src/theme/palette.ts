/**
 * The one place scene colors come from. Temporary values until Apollo-Jun's
 * palette.json lands; swap the data here, callers read through `getPalette()`.
 */

export type Hex = `#${string}`;

export interface GroundColors {
  /** Dark QR modules. */
  dark: Hex;
  /** Light QR modules. */
  light: Hex;
  /** The 4-module light border around the symbol. Must stay as light as `light`. */
  quiet: Hex;
}

export interface TreeColors {
  trunk: Hex;
  branch: Hex;
  leaf: Hex;
  blossom: Hex;
  grass: Hex;
}

export interface Palette {
  background: Hex;
  ground: GroundColors;
  tree: TreeColors;
}

const TEMP_PALETTE: Palette = {
  background: '#e8ebe4',
  ground: { dark: '#1f2a24', light: '#f4f2ea', quiet: '#f4f2ea' },
  tree: {
    trunk: '#6a4a33',
    branch: '#7b5a3e',
    leaf: '#4f8a43',
    blossom: '#efa9c0',
    grass: '#7fae5e',
  },
};

/** Scanners need dark modules clearly darker than light ones. */
export const MIN_GROUND_CONTRAST = 7;

export function getPalette(): Palette {
  return TEMP_PALETTE;
}

export function hexToRgb(hex: Hex): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) throw new Error(`Not a #rrggbb color: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** WCAG 2 relative luminance of an sRGB color. */
export function relativeLuminance(hex: Hex): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: Hex, b: Hex): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

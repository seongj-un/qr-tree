/**
 * The one place design values come from. `palette.json` is Apollo-Jun's design palette
 * (version 3, 2026-12-17), copied unchanged from the design handoff
 * (`~/work/design/qr-tree/palette.json`); to update it, copy the new file over it.
 * Everything else reads it through the types and helpers below.
 */
import data from './palette.json';

export type Hex = `#${string}`;
export type Season = 'spring' | 'summer' | 'autumn';
export type Triple<T> = readonly [T, T, T];

export interface LeafOption {
  id: string;
  label: string;
  /** The color dot. */
  color: Hex;
  /** Tree leaves: lit side, base, shade. */
  shades: Triple<Hex>;
  /** Flat QR: inner dark modules, by tone 0-2. */
  flat: Triple<Hex>;
}

export interface SeasonPalette {
  label: string;
  icon: 'blossom' | 'sun' | 'rain';
  /** Accessible name of the color group ("꽃 색" or "잎 색"). */
  leafLabel: string;
  grass: {
    blades: Triple<Hex>;
    tip: Hex | null;
    tipShare: number;
    /** Flat QR: grass modules (finder patterns and the edge band), by tone 0-2. */
    flat: Triple<Hex>;
  };
  fallen: { count: number; radiusOfSlab: number; size: readonly [number, number] };
  particles: { kind: 'none' | 'rain'; count: number };
  leaf: { default: string; options: readonly LeafOption[] };
}

export interface DesignPalette {
  version: number;
  qr: {
    ecc: string;
    maxVersion: number;
    maxChars: number;
    exportQuietZone: number;
    viewQuietZone: number;
    defaultUrl: string;
  };
  voxel: {
    slabThickness: number;
    tileHeight: number;
    foldBlockHeight: number;
    grassBand: number;
    treeLattice: number;
  };
  tree: { leafVoxelHeight: number };
  camera: {
    tree: { azimuthDeg: number; elevationDeg: number; fill: number };
    flat: { azimuthDeg: number; elevationDeg: number };
  };
  motion: { foldMs: number; unfoldMs: number; introMs: number; toastMs: number };
  light: {
    hemisphere: { sky: Hex; ground: Hex; intensity: number };
    sun: { color: Hex; intensity: number; direction: readonly [number, number, number] };
    receiveShadow: Readonly<
      Record<'tiles' | 'slab' | 'leaves' | 'wood' | 'grass' | 'fallen', boolean>
    >;
    shadow: { mapSize: number; radius: number; bias: number; normalBias: number };
  };
  scene: {
    background: Hex;
    tileLight: Hex;
    tileDark: Hex;
    slabSide: Hex;
    /** Bark: light band, base band, root. */
    trunk: Triple<Hex>;
    flatLight: Hex;
    vignette: string;
    rain: {
      color: string;
      lengthPx: readonly [number, number];
      per900x700: number;
      speedPxPerSec: number;
    };
  };
  seasons: Readonly<Record<Season, SeasonPalette>>;
  flatContrast: {
    light: Hex;
    pageBackground: Hex;
    minimum: number;
    maxGreySpread: number;
  };
  ui: { color: Readonly<Record<string, Hex>> };
}

// JSON imports type colors as plain strings and arrays as number[]; palette.test.ts
// checks the shapes this cast relies on (#rrggbb colors, three tones, 16 combinations).
export const PALETTE: DesignPalette = data as unknown as DesignPalette;

/**
 * Dark modules must reach this contrast against the light modules and against what
 * surrounds the code (the quiet zone: light modules in exports, the page background
 * on screen). Design decision: 4.5:1, with every color of the palette checked in tests.
 */
export const MIN_GROUND_CONTRAST = PALETTE.flatContrast.minimum;

export function leafOption(season: Season, id: string): LeafOption {
  const options = PALETTE.seasons[season].leaf.options;
  const found = options.find((o) => o.id === id) ?? options[0];
  if (!found) throw new Error(`no leaf options for ${season}`);
  return found;
}

/** Flat QR colors of one season and color: light modules, grass and leaf tones. */
export interface FlatColors {
  light: Hex;
  grass: Triple<Hex>;
  leaf: Triple<Hex>;
}

export function flatColors(season: Season, colorId: string): FlatColors {
  return {
    light: PALETTE.scene.flatLight,
    grass: PALETTE.seasons[season].grass.flat,
    leaf: leafOption(season, colorId).flat,
  };
}

/** Every color the flat QR screen may show for one combination, background included. */
export function flatScreenColors(season: Season, colorId: string): Hex[] {
  const { light, grass, leaf } = flatColors(season, colorId);
  return [light, PALETTE.scene.background, ...grass, ...leaf];
}

/**
 * The engine's first single-color shape, kept only until the scene and the screen read
 * the design palette directly (removed with them).
 */
export interface GroundColors {
  dark: Hex;
  light: Hex;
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

export function getPalette(): Palette {
  const spring = PALETTE.seasons.spring;
  const cherry = leafOption('spring', 'cherry');
  return {
    background: PALETTE.scene.background,
    ground: {
      dark: cherry.flat[1],
      light: PALETTE.scene.flatLight,
      quiet: PALETTE.scene.flatLight,
    },
    tree: {
      trunk: PALETTE.scene.trunk[1],
      branch: PALETTE.scene.trunk[0],
      leaf: cherry.shades[1],
      blossom: cherry.shades[0],
      grass: spring.grass.blades[1],
    },
  };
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

/** The grey level QR readers threshold on (Rec. 709 weights on the 8-bit sRGB values). */
export function greyLevel(hex: Hex): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

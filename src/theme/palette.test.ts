import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  flatColors,
  greyLevel,
  MIN_GROUND_CONTRAST,
  PALETTE,
  type Hex,
} from './palette';
import { COLOR_IDS, defaultColor, SEASONS } from './seasons';

const COMBOS = SEASONS.flatMap((season) => COLOR_IDS[season].map((id) => [season, id] as const));

/** Every dark flat color of the palette, each once: grass tones per season, leaf tones per color. */
const DARK_COLORS: { where: string; hex: Hex }[] = SEASONS.flatMap((season) => [
  ...PALETTE.seasons[season].grass.flat.map((hex, tone) => ({
    where: `${season} grass ${tone}`,
    hex,
  })),
  ...PALETTE.seasons[season].leaf.options.flatMap((option) =>
    option.flat.map((hex, tone) => ({ where: `${season} ${option.id} ${tone}`, hex })),
  ),
]);

describe('design palette', () => {
  it('is version 6 with 16 combinations (spring 6, summer 5, autumn 5)', () => {
    expect(PALETTE.version).toBe(6);
    expect(COMBOS).toHaveLength(16);
    expect(SEASONS.map((s) => COLOR_IDS[s].length)).toEqual([6, 5, 5]);
    for (const season of SEASONS) {
      expect(new Set(COLOR_IDS[season]).size).toBe(COLOR_IDS[season].length);
      expect(COLOR_IDS[season]).toContain(defaultColor(season));
      expect(COLOR_IDS[season][0]).toBe(defaultColor(season));
    }
  });

  it('writes every color as #rrggbb', () => {
    const hexes = JSON.stringify(PALETTE).match(/"#[^"]*"/g) ?? [];
    expect(hexes.length).toBeGreaterThan(100);
    for (const hex of hexes) expect(hex).toMatch(/^"#[0-9A-Fa-f]{6}"$/);
  });

  it('has 57 dark flat colors, all at least 4.5:1 against the light modules and the page', () => {
    expect(MIN_GROUND_CONTRAST).toBe(4.5);
    expect(DARK_COLORS).toHaveLength(57);
    const { light, pageBackground } = PALETTE.flatContrast;
    expect(light).toBe(PALETTE.scene.flatLight);
    expect(pageBackground).toBe(PALETTE.scene.background);
    expect(pageBackground).toBe(PALETTE.ui.color['bg']);
    const failing = DARK_COLORS.filter(
      ({ hex }) =>
        contrastRatio(hex, light) < MIN_GROUND_CONTRAST ||
        contrastRatio(hex, pageBackground) < MIN_GROUND_CONTRAST,
    ).map(({ where, hex }) => `${where} ${hex}`);
    expect(failing).toEqual([]);
  });

  it.each(COMBOS)('keeps the six dark colors of %s %s within 16 grey levels', (season, colorId) => {
    const { grass, leaf } = flatColors(season, colorId);
    const greys = [...grass, ...leaf].map(greyLevel);
    expect(Math.max(...greys) - Math.min(...greys)).toBeLessThanOrEqual(
      PALETTE.flatContrast.maxGreySpread,
    );
  });
});
